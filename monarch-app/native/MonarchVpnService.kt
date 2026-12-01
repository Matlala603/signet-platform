package com.kanairy.monarch.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.net.Network
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.net.VpnService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import java.io.Closeable
import java.io.File
import java.io.FileDescriptor
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Monarch tunnel: Xray core (libgojni) -> local SOCKS 10808; vtun2socks moves the Android TUN into it.
 * DNS goes to a local Xray inbound and leaves through the proxy, never directly over the phone's network.
 * Every engine operation runs on one thread; a generation number cancels work that has been superseded.
 * While reconnecting the TUN stays open, so apps cannot fall back to the unprotected network.
 */
class MonarchVpnService : VpnService() {
    companion object {
        private const val TAG = "MonarchVpn"
        const val ACTION_CONNECT = "com.kanairy.monarch.CONNECT"
        const val ACTION_DISCONNECT = "com.kanairy.monarch.DISCONNECT"
        private const val CHANNEL = "monarch_vpn"
        private const val NOTIF_ID = 3101
        private const val TUN_MTU = 1500
        private const val TUN_CLIENT = "10.18.0.2"
        private const val TUN_ROUTER = "10.18.0.1"
        private const val TUN_PREFIX = 30
        private const val TUN_NETMASK = "255.255.255.252"
        private const val SOCKS_HOST = "127.0.0.1"
        private const val SOCKS_PORT = 10808
        private const val DNS_BIND = "127.0.0.1"
        private const val DNS_PORT = 15053
        private const val HEALTH_SECONDS = 30L
        private val RETRY_SECONDS = longArrayOf(2, 4, 8, 16, 30)
        private val engine = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "monarch-engine") }
        private val generation = AtomicInteger()
        private val ring = ArrayList<String>()

        /** Keeps the last 200 engine events so Diagnostics can show what the core is doing. */
        fun logLine(msg: String) {
            val stamp = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date())
            synchronized(ring) {
                ring.add("$stamp $msg")
                if (ring.size > 200) ring.removeAt(0)
            }
            Log.d(TAG, msg)
        }
        fun logs(): List<String> = synchronized(ring) { ArrayList(ring) }

        @Volatile var state: String = "idle"
        @Volatile var message: String = ""
        @Volatile var connectedAt: Long = 0L
        @Volatile var label: String = ""
        @Volatile private var pending: Session? = null
        @Volatile private var baseRx = 0L
        @Volatile private var baseTx = 0L

        /** Bytes moved through the tunnel since this connection started (the app's own network traffic). */
        fun rxBytes(): Long {
            if (state != "connected") return 0L
            val v = TrafficStats.getUidRxBytes(android.os.Process.myUid())
            return if (v < 0) 0L else (v - baseRx).coerceAtLeast(0L)
        }
        fun txBytes(): Long {
            if (state != "connected") return 0L
            val v = TrafficStats.getUidTxBytes(android.os.Process.myUid())
            return if (v < 0) 0L else (v - baseTx).coerceAtLeast(0L)
        }

        fun start(context: Context, configJson: String, serverLabel: String, autoReconnect: Boolean, dns: String) {
            pending = Session(configJson, autoReconnect, dns)
            label = serverLabel
            state = "starting"
            message = "Preparing"
            connectedAt = 0L
            launch(context, ACTION_CONNECT)
        }

        fun stop(context: Context) {
            if (state == "idle") return
            launch(context, ACTION_DISCONNECT)
        }

        fun uptimeMs(): Long = if (state == "connected" && connectedAt > 0L) SystemClock.elapsedRealtime() - connectedAt else 0L

        private fun launch(context: Context, action: String) {
            val intent = Intent(context, MonarchVpnService::class.java).setAction(action)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        }
    }

    private class Session(val config: String, val autoReconnect: Boolean, val dns: String)
    private class Cancelled : RuntimeException()

    private val main = Handler(Looper.getMainLooper())
    private var session: Session? = null
    private var core: FriendLibv2rayBridge? = null
    private var vtun: ProcHandle? = null
    private var tun: ParcelFileDescriptor? = null
    private var retry: ScheduledFuture<*>? = null
    private var health: ScheduledFuture<*>? = null
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private var network: Network? = null
    private var everConnected = false
    private var attempts = 0
    private var healthFailures = 0
    private var localDnsPort = DNS_PORT
    @Volatile private var engineEpoch = 0
    @Volatile private var probe: Closeable? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_CONNECT -> {
                logLine("connect requested: $label")
                goForeground("Connecting")
                val next = pending
                pending = null
                if (next == null || next.config.isBlank()) {
                    setState("error", "No server config")
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return START_NOT_STICKY
                }
                val g = supersede()
                onEngine {
                    stopSession()
                    if (g != generation.get()) return@onEngine
                    session = next
                    setState("starting", "Preparing")
                    watchNetwork(g)
                    establish(g)
                }
            }
            ACTION_DISCONNECT -> {
                goForeground("Disconnecting")
                shutdown(startId)
            }
            else -> stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onRevoke() = shutdown(null)

    override fun onDestroy() {
        supersede()
        onEngine {
            stopSession()
            if (state != "error" && pending == null) setState("idle", "")
        }
        super.onDestroy()
    }

    /** Cancels whatever the engine thread is doing and returns the new generation number. */
    private fun supersede(): Int {
        val g = generation.incrementAndGet()
        runCatching { probe?.close() }
        return g
    }

    private fun onEngine(block: () -> Unit) {
        engine.execute { try { block() } catch (t: Throwable) { logLine("engine: ${t.javaClass.simpleName}: ${t.message}") } }
    }

    private fun shutdown(startId: Int?) {
        val g = supersede()
        onEngine {
            stopSession()
            if (g != generation.get()) return@onEngine
            setState("idle", "")
            finishService(g, startId)
        }
    }

    private fun finishService(g: Int, startId: Int?) {
        main.post {
            if (g != generation.get()) return@post
            stopForeground(STOP_FOREGROUND_REMOVE)
            if (startId == null) stopSelf() else stopSelf(startId)
        }
    }

    private fun ensureCurrent(g: Int) { if (g != generation.get()) throw Cancelled() }

    private fun establish(g: Int) {
        val s = session ?: return
        if (g != generation.get()) return
        val phase = if (everConnected) "reconnecting" else "starting"
        try {
            setState(phase, "Starting secure core")
            BinaryInstaller.installAll(this)
            localDnsPort = freeUdpPort(DNS_PORT)
            startCore(XrayConfigFactory.withTunnelDns(s.config, localDnsPort, s.dns))
            waitForPort(g, SOCKS_HOST, SOCKS_PORT, 8_000L)
            setState(phase, "Testing the server")
            verifyUpstream()
            ensureCurrent(g)
            setState(phase, "Testing DNS through the server")
            verifyDns(g)
            setState(phase, "Opening tunnel")
            val pfd = tun ?: buildTun(s.dns) ?: throw IllegalStateException("Android did not allow the VPN tunnel")
            tun = pfd
            startTun2Socks(g, pfd)
            ensureCurrent(g)
            if (!everConnected) {
                baseRx = TrafficStats.getUidRxBytes(android.os.Process.myUid()).coerceAtLeast(0L)
                baseTx = TrafficStats.getUidTxBytes(android.os.Process.myUid()).coerceAtLeast(0L)
                connectedAt = SystemClock.elapsedRealtime()
            }
            everConnected = true
            attempts = 0
            healthFailures = 0
            setState("connected", "")
            notify("Connected to $label")
            health?.cancel(false)
            health = engine.scheduleWithFixedDelay({ checkHealth(g) }, HEALTH_SECONDS, HEALTH_SECONDS, TimeUnit.SECONDS)
        } catch (c: Cancelled) {
            // A newer connect or disconnect is queued and cleans up.
        } catch (t: Throwable) {
            if (g != generation.get()) return
            logLine("error: ${t.javaClass.simpleName}: ${t.message}")
            if (everConnected && s.autoReconnect) retryLater(g) else fail(g, t.message?.take(140) ?: "Connection failed")
        }
    }

    private fun checkHealth(g: Int) {
        if (g != generation.get() || state != "connected") return
        try {
            verifyUpstream()
            healthFailures = 0
        } catch (t: Throwable) {
            if (g != generation.get()) return
            healthFailures++
            logLine("health check failed ($healthFailures): ${t.message}")
            if (healthFailures >= 2) dropped(g, "The server stopped responding")
        }
    }

    /** The connection was up and has been lost. */
    private fun dropped(g: Int, reason: String) {
        if (g != generation.get() || state != "connected") return
        logLine("connection lost: $reason")
        if (session?.autoReconnect == true) {
            attempts = 0
            retryLater(g)
        } else fail(g, reason)
    }

    private fun retryLater(g: Int) {
        stopEngine()
        val wait = RETRY_SECONDS[attempts.coerceAtMost(RETRY_SECONDS.size - 1)]
        attempts++
        setState("reconnecting", "Reconnecting in $wait s. Traffic is paused")
        notify("Reconnecting to $label. Traffic is paused")
        retry?.cancel(false)
        retry = engine.schedule({ establish(g) }, wait, TimeUnit.SECONDS)
    }

    private fun fail(g: Int, reason: String) {
        stopSession()
        setState("error", reason)
        finishService(g, null)
    }

    private fun watchNetwork(g: Int) {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        // Monarch itself is excluded from the VPN, so its default network is the physical one.
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(found: Network) {
                onEngine {
                    if (g != generation.get()) return@onEngine
                    if (cm.getNetworkCapabilities(found)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) return@onEngine
                    val before = network
                    network = found
                    if (before == null || before == found) return@onEngine
                    logLine("network changed")
                    if (state == "connected") dropped(g, "The network changed. Tap Connect again")
                    else if (state == "reconnecting") { attempts = 0; retryLater(g) }
                }
            }
        }
        runCatching { cm.registerDefaultNetworkCallback(callback); netCallback = callback }
            .onFailure { logLine("network watch unavailable: ${it.message}") }
    }

    private fun startCore(config: String) {
        val dir = File(filesDir, "xray").apply { mkdirs() }
        val bridge = FriendLibv2rayBridge.createOrNull(this) { line -> logLine("xray: $line") }
            ?: throw IllegalStateException("The secure core is missing from this build")
        try {
            bridge.start(config, dir.absolutePath, 0)
            core = bridge
        } catch (t: Throwable) {
            runCatching { bridge.stop() }
            throw t
        }
    }

    private fun waitForPort(g: Int, host: String, port: Int, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        var last: Throwable? = null
        while (System.currentTimeMillis() < deadline) {
            ensureCurrent(g)
            try {
                Socket().use { it.connect(InetSocketAddress(host, port), 400) }
                return
            } catch (t: Throwable) {
                last = t
                Thread.sleep(150L)
            }
        }
        throw IllegalStateException("The secure core did not start. Check the server config", last)
    }

    /** Sends a tiny real request through the secure core. If the server does not answer, we stop instead of showing a fake Connected. */
    private fun verifyUpstream() {
        val host = "connectivitycheck.gstatic.com"
        try {
            Socket().use { s ->
                probe = s
                s.connect(InetSocketAddress(SOCKS_HOST, SOCKS_PORT), 3_000)
                s.soTimeout = 15_000
                val out = s.getOutputStream()
                val inp = s.getInputStream()
                out.write(byteArrayOf(5, 1, 0)); out.flush()
                val a = ByteArray(2); readFully(inp, a)
                if (a[0].toInt() != 5 || a[1].toInt() != 0) throw IllegalStateException("The secure core did not answer correctly")
                val hb = host.toByteArray(Charsets.US_ASCII)
                val req = ByteArray(7 + hb.size)
                req[0] = 5; req[1] = 1; req[2] = 0; req[3] = 3; req[4] = hb.size.toByte()
                System.arraycopy(hb, 0, req, 5, hb.size)
                req[5 + hb.size] = 0; req[6 + hb.size] = 80
                out.write(req); out.flush()
                val h = ByteArray(4); readFully(inp, h)
                if (h[1].toInt() != 0) throw IllegalStateException("The server refused the connection (code ${h[1]})")
                val rest = when (h[3].toInt()) { 1 -> 6; 4 -> 18; 3 -> inp.read() + 2; else -> 6 }
                readFully(inp, ByteArray(rest))
                out.write("GET /generate_204 HTTP/1.1\r\nHost: $host\r\nConnection: close\r\n\r\n".toByteArray()); out.flush()
                val buf = ByteArray(12)
                val n = inp.read(buf)
                if (n < 5 || !String(buf, 0, n).startsWith("HTTP/")) throw IllegalStateException("The server did not pass traffic")
                logLine("server test passed")
            }
        } catch (e: java.net.SocketTimeoutException) {
            throw IllegalStateException("The server did not answer. Check its config or try another server")
        } catch (e: java.io.IOException) {
            throw IllegalStateException("The server closed the connection. Check its config or try another server")
        }
    }

    private fun readFully(i: java.io.InputStream, b: ByteArray) {
        var off = 0
        while (off < b.size) {
            val n = i.read(b, off, b.size - off)
            if (n < 0) throw java.io.IOException("closed")
            off += n
        }
    }

    /** Asks the local DNS inbound a real question. If no answer comes back through the server, we do not claim Connected. */
    private fun verifyDns(g: Int) {
        val name = "connectivitycheck.gstatic.com"
        val query = java.io.ByteArrayOutputStream()
        query.write(byteArrayOf(0x4d, 0x6e, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0))
        name.split('.').forEach { query.write(it.length); query.write(it.toByteArray(Charsets.US_ASCII)) }
        query.write(byteArrayOf(0, 0, 1, 0, 1))
        val data = query.toByteArray()
        repeat(3) {
            ensureCurrent(g)
            try {
                DatagramSocket().use { socket ->
                    probe = socket
                    socket.soTimeout = 5_000
                    socket.send(DatagramPacket(data, data.size, InetSocketAddress(DNS_BIND, localDnsPort)))
                    val reply = DatagramPacket(ByteArray(1500), 1500)
                    socket.receive(reply)
                    val b = reply.data
                    if (reply.length >= 12 && b[0] == data[0] && b[1] == data[1] && b[2].toInt() and 0x80 != 0 && b[3].toInt() and 0x0f == 0) {
                        logLine("dns test passed")
                        return
                    }
                }
            } catch (e: java.io.IOException) {
                logLine("dns test: ${e.message}")
            }
        }
        ensureCurrent(g)
        throw IllegalStateException("The server does not carry DNS lookups. Try another server")
    }

    private fun buildTun(dnsServer: String): ParcelFileDescriptor? {
        val builder = Builder()
            .setSession("Monarch")
            .addDisallowedApplication(packageName)
            .addAddress(TUN_CLIENT, TUN_PREFIX)
            .addRoute("0.0.0.0", 0)
            .setMtu(TUN_MTU)
        // Every port 53 packet is redirected to the local inbound; this address is only what apps see.
        builder.addDnsServer(if (dnsServer.isBlank() || XrayConfigFactory.isDoh(dnsServer)) XrayConfigFactory.DEFAULT_DNS else dnsServer)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching { builder.setBlocking(false) }
            runCatching { builder.setMetered(false) }
        }
        return builder.establish()
    }

    private fun startTun2Socks(g: Int, pfd: ParcelFileDescriptor) {
        val epoch = engineEpoch
        val dir = File(filesDir, "xray").apply { mkdirs() }
        val sock = File(dir, "vtun.sock").apply { delete() }
        val bin = BinaryInstaller.ensureExecutableFromNativeLib(this, "vtun2socks")
        val args = listOf(
            bin.absolutePath, "--logger", "stdout", "--loglevel", "notice",
            "--sock-path", sock.absolutePath, "--tunmtu", TUN_MTU.toString(),
            "--netif-ipaddr", TUN_ROUTER, "--netif-netmask", TUN_NETMASK,
            "--socks-server-addr", "$SOCKS_HOST:$SOCKS_PORT",
            "--dnsgw", "$DNS_BIND:$localDnsPort", "--enable-udprelay",
        )
        val proc = ProcessBuilder(args).directory(dir).redirectErrorStream(true).start()
        vtun = ProcHandle(proc, "vtun2socks").also { it.startLogPump { l -> logLine("tun: $l") } }
        waitForFile(g, sock, 4_000L)
        sendFd(g, sock, pfd.fileDescriptor)
        Thread({
            val exit = try { proc.waitFor() } catch (_: InterruptedException) { return@Thread }
            onEngine {
                if (epoch != engineEpoch) return@onEngine
                logLine("vtun2socks exited: $exit")
                dropped(g, "The tunnel stopped unexpectedly")
            }
        }, "monarch-vtun").also { it.isDaemon = true; it.start() }
    }

    private fun waitForFile(g: Int, file: File, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            ensureCurrent(g)
            if (file.exists()) return
            Thread.sleep(80L)
        }
        throw IllegalStateException("The tunnel bridge did not start")
    }

    private fun sendFd(g: Int, sock: File, fd: FileDescriptor) {
        val deadline = System.currentTimeMillis() + 4_000L
        var last: Throwable? = null
        while (System.currentTimeMillis() < deadline) {
            ensureCurrent(g)
            try {
                LocalSocket().use { s ->
                    s.connect(LocalSocketAddress(sock.absolutePath, LocalSocketAddress.Namespace.FILESYSTEM))
                    s.setFileDescriptorsForSend(arrayOf(fd))
                    s.outputStream.write(byteArrayOf(42))
                    s.outputStream.flush()
                    s.setFileDescriptorsForSend(null)
                    return
                }
            } catch (t: Throwable) {
                last = t
                Thread.sleep(120L)
            }
        }
        throw IllegalStateException("Could not hand the tunnel to the bridge", last)
    }

    private fun freeUdpPort(preferred: Int): Int {
        fun free(p: Int) = try { DatagramSocket(p).use { true } } catch (_: Throwable) { false }
        if (free(preferred)) return preferred
        return try { DatagramSocket(0).use { it.localPort } } catch (_: Throwable) { preferred }
    }

    /** Stops the core and the bridge but keeps the TUN open. */
    private fun stopEngine() {
        engineEpoch++
        health?.cancel(false)
        health = null
        runCatching { core?.stop() }
        core = null
        runCatching { vtun?.destroy() }
        runCatching { vtun?.destroyForcibly() }
        vtun = null
    }

    private fun stopSession() {
        retry?.cancel(false)
        retry = null
        stopEngine()
        netCallback?.let { cb -> runCatching { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(cb) } }
        netCallback = null
        network = null
        runCatching { tun?.close() }
        tun = null
        session = null
        everConnected = false
        attempts = 0
        connectedAt = 0L
    }

    private fun setState(s: String, m: String) { state = s; message = m; logLine("state: $s ${m}".trim()) }

    private fun goForeground(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Monarch connection", NotificationManager.IMPORTANCE_LOW))
        }
        val n = buildNotification(text)
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(NOTIF_ID, n)
    }

    private fun notify(text: String) {
        (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIF_ID, buildNotification(text))
    }

    private fun buildNotification(text: String): Notification {
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        val off = PendingIntent.getService(this, 1, Intent(this, MonarchVpnService::class.java).setAction(ACTION_DISCONNECT), PendingIntent.FLAG_IMMUTABLE)
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        return b.setContentTitle("Monarch").setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_lock).setOngoing(true)
            .setContentIntent(open)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Disconnect", off)
            .build()
    }
}
