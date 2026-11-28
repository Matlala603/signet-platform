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
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.io.FileDescriptor
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicBoolean

/** Monarch tunnel: Xray core (libgojni) -> local SOCKS 10808, vtun2socks moves the Android TUN into it, pdnsd answers DNS. */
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
        private val FALLBACK_DNS = listOf("1.1.1.1", "8.8.8.8")

        @Volatile var state: String = "idle"
        @Volatile var message: String = ""
        @Volatile var connectedAt: Long = 0L
        @Volatile var label: String = ""
        @Volatile private var pendingConfig: String? = null

        fun start(context: Context, configJson: String, serverLabel: String) {
            pendingConfig = configJson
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

    private val stopping = AtomicBoolean(false)
    private var worker: Thread? = null
    private var core: FriendLibv2rayBridge? = null
    private var pdnsd: ProcHandle? = null
    private var vtun: ProcHandle? = null
    private var tun: ParcelFileDescriptor? = null
    private var localDnsPort = DNS_PORT

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_CONNECT -> {
                goForeground("Connecting")
                val cfg = pendingConfig
                if (cfg.isNullOrBlank()) {
                    setState("error", "No server config")
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return START_NOT_STICKY
                }
                teardown()
                stopping.set(false)
                worker = Thread({ connect(cfg) }, "monarch-connect").also { it.start() }
            }
            ACTION_DISCONNECT -> {
                goForeground("Disconnecting")
                teardown()
                setState("idle", "")
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            else -> stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onRevoke() {
        teardown()
        setState("idle", "")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        teardown()
        if (state != "error") setState("idle", "")
        super.onDestroy()
    }

    private fun connect(configJson: String) {
        try {
            setState("starting", "Starting secure core")
            BinaryInstaller.installAll(this)
            val resolvers = underlyingDns().ifEmpty { FALLBACK_DNS }
            startCore(configJson)
            waitForPort(SOCKS_HOST, SOCKS_PORT, 8_000L)
            setState("starting", "Preparing DNS")
            startPdnsd(resolvers)
            setState("starting", "Opening tunnel")
            val pfd = buildTun() ?: throw IllegalStateException("Android did not allow the VPN tunnel")
            tun = pfd
            startTun2Socks(pfd)
            if (stopping.get()) return
            connectedAt = SystemClock.elapsedRealtime()
            setState("connected", "")
            notify("Connected to $label")
        } catch (t: Throwable) {
            Log.w(TAG, "Connect failed", t)
            if (!stopping.get()) {
                teardown()
                setState("error", t.message?.take(140) ?: "Connection failed")
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    private fun startCore(config: String) {
        val dir = File(filesDir, "xray").apply { mkdirs() }
        val bridge = FriendLibv2rayBridge.createOrNull(this) { line -> Log.d(TAG, "Xray: $line") }
            ?: throw IllegalStateException("The secure core is missing from this build")
        try {
            bridge.start(config, dir.absolutePath, 0)
            core = bridge
        } catch (t: Throwable) {
            runCatching { bridge.stop() }
            throw t
        }
    }

    private fun waitForPort(host: String, port: Int, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        var last: Throwable? = null
        while (System.currentTimeMillis() < deadline) {
            if (stopping.get()) throw IllegalStateException("Cancelled")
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

    private fun startPdnsd(resolvers: List<String>) {
        val dir = File(filesDir, "xray").apply { mkdirs() }
        val cache = File(dir, "pdnsd_cache").apply { mkdirs() }
        localDnsPort = freeUdpPort(DNS_PORT)
        val servers = resolvers.distinct().joinToString("\n\n") { ip ->
            "server {\n    ip = $ip;\n    port = 53;\n    timeout = 6;\n    uptest = none;\n    interval = 10m;\n    purge_cache = off;\n}"
        }
        val conf = File(dir, "pdnsd.conf")
        conf.writeText(
            "global {\n    perm_cache = 2048;\n    cache_dir = \"${cache.absolutePath}\";\n    server_ip = $DNS_BIND;\n    server_port = $localDnsPort;\n" +
                "    status_ctl = off;\n    query_method = tcp_only;\n    min_ttl = 15m;\n    max_ttl = 1w;\n    timeout = 10;\n    daemon = off;\n    tcp_server = on;\n    run_ipv4 = on;\n}\n\n$servers\n"
        )
        val bin = BinaryInstaller.ensureExecutableFromNativeLib(this, "pdnsd")
        val proc = ProcessBuilder(bin.absolutePath, "--nodaemon", "--config-file", conf.absolutePath)
            .directory(dir).redirectErrorStream(true).start()
        pdnsd = ProcHandle(proc, "pdnsd").also { it.startLogPump { l -> Log.d(TAG, l) } }
    }

    private fun buildTun(): ParcelFileDescriptor? {
        val builder = Builder()
            .setSession("Monarch")
            .addDisallowedApplication(packageName)
            .addAddress(TUN_CLIENT, TUN_PREFIX)
            .addRoute("0.0.0.0", 0)
            .setMtu(TUN_MTU)
        val dns = linkedSetOf<String>()
        dns.addAll(FALLBACK_DNS)
        dns.addAll(underlyingDns())
        dns.forEach { runCatching { builder.addDnsServer(it) } }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching { builder.setBlocking(false) }
            runCatching { builder.setMetered(false) }
        }
        return builder.establish()
    }

    private fun startTun2Socks(pfd: ParcelFileDescriptor) {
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
        vtun = ProcHandle(proc, "vtun2socks").also { it.startLogPump { l -> Log.d(TAG, l) } }
        waitForFile(sock, 4_000L)
        sendFd(sock, pfd.fileDescriptor)
        Thread({
            val exit = try { proc.waitFor() } catch (_: InterruptedException) { return@Thread }
            if (!stopping.get()) {
                Log.w(TAG, "vtun2socks exited: $exit")
                teardown()
                setState("error", "The tunnel stopped unexpectedly")
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }, "monarch-vtun").also { it.isDaemon = true; it.start() }
    }

    private fun waitForFile(file: File, timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            if (stopping.get()) throw IllegalStateException("Cancelled")
            if (file.exists()) return
            Thread.sleep(80L)
        }
        throw IllegalStateException("The tunnel bridge did not start")
    }

    private fun sendFd(sock: File, fd: FileDescriptor) {
        val deadline = System.currentTimeMillis() + 4_000L
        var last: Throwable? = null
        while (System.currentTimeMillis() < deadline) {
            if (stopping.get()) throw IllegalStateException("Cancelled")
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

    private fun underlyingDns(): List<String> = try {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork
        if (net == null) emptyList() else cm.getLinkProperties(net)?.dnsServers.orEmpty()
            .mapNotNull { it.hostAddress }.filter { it.isNotBlank() && !it.contains(':') }.distinct()
    } catch (_: Throwable) { emptyList() }

    @Synchronized
    private fun teardown() {
        stopping.set(true)
        runCatching { worker?.interrupt() }
        worker = null
        runCatching { core?.stop() }
        core = null
        runCatching { vtun?.destroy() }
        runCatching { vtun?.destroyForcibly() }
        vtun = null
        runCatching { pdnsd?.destroy() }
        runCatching { pdnsd?.destroyForcibly() }
        pdnsd = null
        runCatching { tun?.close() }
        tun = null
        connectedAt = 0L
    }

    private fun setState(s: String, m: String) { state = s; message = m }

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
