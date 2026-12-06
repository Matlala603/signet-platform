package com.kanairy.monarch.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.LocalSocket
import android.net.LocalSocketAddress
import android.net.TrafficStats
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/** Xray -> loopback SOCKS -> vtun2socks. DNS: vtun -> pdnsd -> Xray TCP forwarding -> proxy. */
class MonarchVpnService : VpnService() {
    companion object {
        private const val TAG = "MonarchVpn"
        const val ACTION_CONNECT = "com.kanairy.monarch.CONNECT"
        const val ACTION_DISCONNECT = "com.kanairy.monarch.DISCONNECT"
        private const val CHANNEL = "monarch_vpn"
        private const val NOTIF_ID = 3101
        private const val TUN_MTU = 1500
        private const val SOCKS_PORT = 10808
        private const val DNS_PORT = 15053
        private const val LOOPBACK = "127.0.0.1"
        private val ring = ArrayList<String>()
        // Process-wide: a destroyed Service must finish closing its JNI core before a new instance starts.
        private val sessionExecutor = Executors.newSingleThreadExecutor { r -> Thread(r, "monarch-session").also { it.isDaemon = true } }
        @Volatile var state = "idle"
        @Volatile var message = ""
        @Volatile var connectedAt = 0L
        @Volatile var label = ""
        @Volatile private var baseRx = 0L
        @Volatile private var baseTx = 0L
        fun logLine(msg: String) {
            val stamp = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date())
            synchronized(ring) { ring.add("$stamp ${msg.take(500)}"); if (ring.size > 200) ring.removeAt(0) }
            Log.d(TAG, msg.take(500))
        }
        fun logs(): List<String> = synchronized(ring) { ArrayList(ring) }
        /** UID transport totals, including core/overhead/app traffic; NOT TUN payload counters. */
        fun rxBytes(): Long = if (state != "connected") 0 else (TrafficStats.getUidRxBytes(android.os.Process.myUid()) - baseRx).coerceAtLeast(0)
        fun txBytes(): Long = if (state != "connected") 0 else (TrafficStats.getUidTxBytes(android.os.Process.myUid()) - baseTx).coerceAtLeast(0)
        fun uptimeMs(): Long = if (state == "connected" && connectedAt > 0) SystemClock.elapsedRealtime() - connectedAt else 0L
        fun start(context: Context, configJson: String, serverLabel: String, engine: String) {
            val intent = Intent(context, MonarchVpnService::class.java).setAction(ACTION_CONNECT)
                .putExtra("config", configJson).putExtra("label", serverLabel).putExtra("engine", engine)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        }
        fun stop(context: Context) {
            val intent = Intent(context, MonarchVpnService::class.java).setAction(ACTION_DISCONNECT)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        }
    }

    private class Session(val id: Long, val label: String, val engine: EngineManager.Engine) {
        val cancelled = AtomicBoolean(false)
        val deadline = SystemClock.elapsedRealtime() + 45_000L
        @Volatile var socket: Socket? = null
        @Volatile var dnsSocket: DatagramSocket? = null
        var core: FriendLibv2rayBridge? = null
        var haRuntime: HaSshRuntime? = null
        var pdnsd: ProcHandle? = null
        var vtun: ProcHandle? = null
        var tun: ParcelFileDescriptor? = null
        fun cancel() { cancelled.set(true); runCatching { socket?.close() }; runCatching { dnsSocket?.close() }; runCatching { haRuntime?.close() } }
        fun close() {
            cancel()
            // All resources belong to this session. Never close a service-global resource from an old callback.
            runCatching { tun?.close() }; tun = null
            runCatching { vtun?.terminate() }; vtun = null
            runCatching { pdnsd?.terminate() }; pdnsd = null
            runCatching { core?.stop() }; core = null
            runCatching { haRuntime?.close() }; haRuntime = null
        }
    }
    private val generation = AtomicLong(0)
    private val serial get() = sessionExecutor
    @Volatile private var active: Session? = null
    @Volatile private var destroyed = false

    @Synchronized
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val id = generation.incrementAndGet()
        active?.cancel() // Close blocking verification IO immediately; core start/stop remains serialized.
        when (intent?.action) {
            ACTION_CONNECT -> {
                goForeground("Connecting")
                val cfg = intent.getStringExtra("config").orEmpty()
                val name = intent.getStringExtra("label").orEmpty()
                val engineName = intent.getStringExtra("engine") ?: "xray"
                state = "starting"; message = "Preparing"; connectedAt = 0L; label = name
                serial.execute {
                    active?.close(); active = null
                    EngineManager.release()
                    if (generation.get() != id || destroyed) return@execute
                    val engine = try { EngineManager.select(engineName) } catch (t: Throwable) { setState("error", t.message ?: "Unknown engine"); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return@execute }
                    val session = Session(id, name, engine); active = session
                    try { EngineManager.acquire(engine.wireName) } catch (t: Throwable) { setState("error", t.message ?: "Engine unavailable"); active = null; stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return@execute }
                    connect(session, cfg, engine)
                }
            }
            ACTION_DISCONNECT -> {
                goForeground("Disconnecting")
                serial.execute {
                    active?.close(); active = null
                    EngineManager.release()
                    synchronized(this) {
                        if (generation.get() == id && !destroyed) {
                            setState("idle", ""); connectedAt = 0L
                            stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(startId)
                        }
                    }
                }
            }
            else -> stopSelf(startId)
        }
        return START_NOT_STICKY
    }
    override fun onRevoke() { shutdown(); super.onRevoke() }
    override fun onDestroy() { shutdown(); super.onDestroy() }
    @Synchronized
    private fun shutdown() {
        if (destroyed) return
        destroyed = true; generation.incrementAndGet(); active?.cancel()
        serial.execute { active?.close(); active = null; EngineManager.release() }
        connectedAt = 0L
        if (state != "error") setState("idle", "")
        stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
    }
    private fun current(s: Session) = !destroyed && !s.cancelled.get() && generation.get() == s.id && active === s
    private fun check(s: Session) {
        if (!current(s)) throw InterruptedException("Connection cancelled")
        if (state != "connected" && SystemClock.elapsedRealtime() > s.deadline) throw IllegalStateException("Startup exceeded 45 seconds. Check proxy, DNS and network access.")
    }
    @Synchronized
    private fun stage(s: Session, text: String) { check(s); setState("starting", text) }
    private fun connect(s: Session, raw: String, engine: EngineManager.Engine) {
        if (engine == EngineManager.Engine.HA) connectHa(s, raw) else connectXray(s, raw)
    }
    private fun connectXray(s: Session, raw: String) {
        try {
            require(raw.isNotBlank()) { "No server config." }
            stage(s, "Installing engine assets")
            BinaryInstaller.installAll(this)
            val config = XrayConfigFactory.withTunnelDns(raw)
            stage(s, "Starting secure core")
            val bridge = FriendLibv2rayBridge.createOrNull(this) { event ->
                if (event == "Monarch core startup" || event == "Monarch core shutdown") logLine(event)
                else logLine("Core status event (details omitted to protect credentials)")
            }
                ?: throw IllegalStateException("Secure core unavailable. Install the ARM64 Android build with its engine assets.")
            s.core = bridge // Publish before start so partial starts are always stopped on failure.
            bridge.start(config, File(filesDir, "xray").absolutePath, 0)
            waitForPort(s, SOCKS_PORT, "SOCKS listener", 8_000)
            waitForPort(s, XrayConfigFactory.DNS_FORWARD_PORT, "DNS forwarding listener", 3_000)
            stage(s, "Testing proxy traffic")
            verifyUpstream(s)
            stage(s, "Checking tunneled DNS")
            startPdnsd(s)
            verifyDns(s)
            stage(s, "Opening Android tunnel")
            s.tun = buildTun() ?: throw IllegalStateException("Android refused the VPN interface. Grant VPN permission and disconnect other VPN apps.")
            startTun2Socks(s)
            // Catch immediate bridge/DNS exits before reporting connected.
            Thread.sleep(250); check(s)
            require(s.vtun?.isAlive() == true && s.pdnsd?.isAlive() == true) { "Tunnel or DNS bridge exited during startup. See Diagnostics." }
            baseRx = TrafficStats.getUidRxBytes(android.os.Process.myUid()).coerceAtLeast(0)
            baseTx = TrafficStats.getUidTxBytes(android.os.Process.myUid()).coerceAtLeast(0)
            synchronized(this) {
                check(s); connectedAt = SystemClock.elapsedRealtime(); setState("connected", "")
                notify("Connected to ${s.label}")
            }
        } catch (t: Throwable) {
            val shouldReport = current(s)
            s.close()
            if (active === s) active = null
            EngineManager.release(s.engine.wireName)
            synchronized(this) {
            if (shouldReport && generation.get() == s.id && !destroyed) {
                // Do not put engine exceptions/config contents (credentials) into diagnostics.
                val text = if (t is IllegalArgumentException || t is IllegalStateException) t.message?.take(180) ?: "Invalid config" else
                    "Startup failed (${t.javaClass.simpleName}). Check server settings, network and Diagnostics."
                connectedAt = 0L; setState("error", text)
                stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
            }
            }
        }
    }
    private fun connectHa(s: Session, raw: String) {
        try {
            require(raw.isNotBlank()) { "No HA server profile." }
            val profile = HaTunnelConfig.parse(raw)
            val mode = profile.optString("mode")
            require(HaTunnelConfig.runtimeAvailable(mode)) {
                "DNS tunnel profile is valid, but the separate DNSTT Android client and DNS worker are not included in this build."
            }
            stage(s, "Preparing HA transport")
            BinaryInstaller.installAll(this)
            stage(s, "Establishing authenticated SSH transport")
            val runtime = HaSshRuntime(profile, { sock -> protect(sock) }, ::logLine)
            s.haRuntime = runtime
            val endpoints = runtime.start()
            waitForPort(s, endpoints.socksPort, "HA SOCKS listener", 3_000)
            waitForPort(s, endpoints.dnsTcpPort, "HA tunneled DNS forwarding", 3_000)
            stage(s, "Testing HA proxy traffic")
            verifyUpstream(s, endpoints.socksPort)
            stage(s, "Checking DNS over SSH")
            startPdnsd(s, endpoints.dnsTcpPort)
            verifyDns(s)
            stage(s, "Opening Android tunnel")
            s.tun = buildTun() ?: throw IllegalStateException("Android refused the VPN interface. Grant VPN permission and disconnect other VPN apps.")
            // This SSH SOCKS adapter is TCP-only. Do not advertise or attempt SOCKS5 UDP ASSOCIATE.
            startTun2Socks(s, endpoints.socksPort, enableUdpRelay = false)
            Thread.sleep(250); check(s)
            require(runtime.isAlive() && s.vtun?.isAlive() == true && s.pdnsd?.isAlive() == true) {
                "HA transport, tunnel bridge or DNS bridge stopped during startup. See Diagnostics."
            }
            baseRx = TrafficStats.getUidRxBytes(android.os.Process.myUid()).coerceAtLeast(0)
            baseTx = TrafficStats.getUidTxBytes(android.os.Process.myUid()).coerceAtLeast(0)
            synchronized(this) {
                check(s); connectedAt = SystemClock.elapsedRealtime(); setState("connected", "")
                notify("Connected to ${s.label}")
            }
            monitorHa(s, runtime)
        } catch (t: Throwable) {
            val shouldReport = current(s)
            s.close()
            if (active === s) active = null
            EngineManager.release("ha")
            synchronized(this) {
                if (shouldReport && generation.get() == s.id && !destroyed) {
                    val text = if (t is IllegalArgumentException || t is IllegalStateException) t.message?.take(180) ?: "Invalid HA profile" else
                        "HA startup failed (${t.javaClass.simpleName}). Check SSH credentials, host-key pin and transport settings."
                    connectedAt = 0L; setState("error", text)
                    stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
                }
            }
        }
    }
    private fun monitorHa(s: Session, runtime: HaSshRuntime) {
        Thread({
            while (current(s) && state == "connected" && runtime.isAlive()) {
                try { Thread.sleep(2_000) } catch (_: InterruptedException) { return@Thread }
            }
            if (!current(s) || state != "connected") return@Thread
            runCatching { serial.execute {
                if (!current(s) || state != "connected") return@execute
                s.close(); if (active === s) active = null
                EngineManager.release("ha")
                connectedAt = 0L; setState("error", "HA SSH transport disconnected. Check the server or network and reconnect.")
                stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
            } }
        }, "monarch-ha-watch-${s.id}").also { it.isDaemon = true; it.start() }
    }
    private fun waitForPort(s: Session, port: Int, name: String, timeout: Long) {
        val end = SystemClock.elapsedRealtime() + timeout
        while (SystemClock.elapsedRealtime() < end) {
            check(s)
            try { Socket().use { sock -> s.socket = sock; sock.connect(InetSocketAddress(LOOPBACK, port), 300) }; s.socket = null; return }
            catch (_: java.io.IOException) { s.socket = null; Thread.sleep(100) }
        }
        throw IllegalStateException("$name did not open within ${timeout / 1000}s. Check core compatibility and config.")
    }
    private fun verifyUpstream(s: Session, socksPort: Int = SOCKS_PORT) {
        try {
            Socket().use { sock ->
                s.socket = sock; check(s)
                sock.connect(InetSocketAddress(LOOPBACK, socksPort), 1000); sock.soTimeout = 7000
                val out = sock.getOutputStream(); val input = sock.getInputStream()
                out.write(byteArrayOf(5, 1, 0)); out.flush()
                val auth = ByteArray(2); readFully(s, input, auth)
                require(auth[0].toInt() == 5 && auth[1].toInt() == 0) { "Local SOCKS negotiation failed." }
                // Literal destination avoids a DNS bootstrap lookup for this test.
                out.write(byteArrayOf(5, 1, 0, 1, 1, 1, 1, 1, 0, 80)); out.flush()
                val h = ByteArray(4); readFully(s, input, h)
                require(h[0].toInt() == 5 && h[1].toInt() == 0) { "Proxy refused test traffic. Check credentials and transport." }
                val rest = when (h[3].toInt() and 255) { 1 -> 6; 4 -> 18; 3 -> { val n = input.read(); require(n >= 0); n + 2 }; else -> throw IllegalStateException("Invalid SOCKS reply.") }
                readFully(s, input, ByteArray(rest))
                out.write("GET / HTTP/1.1\r\nHost: one.one.one.one\r\nConnection: close\r\n\r\n".toByteArray()); out.flush()
                val first = ByteArray(5); readFully(s, input, first)
                require(String(first, Charsets.US_ASCII) == "HTTP/") { "Proxy did not return HTTP traffic from the test endpoint." }
            }
        } catch (e: java.net.SocketTimeoutException) { throw IllegalStateException("Proxy traffic test timed out after 7s. Endpoint 1.1.1.1:80 may be blocked; check transport and credentials.") }
        finally { s.socket = null }
    }
    private fun readFully(s: Session, input: java.io.InputStream, bytes: ByteArray) {
        var off = 0
        while (off < bytes.size) { check(s); val n = input.read(bytes, off, bytes.size - off); if (n < 0) throw java.io.IOException("Proxy closed test connection"); off += n }
    }
    private fun startPdnsd(s: Session, upstreamPort: Int = XrayConfigFactory.DNS_FORWARD_PORT) {
        val dir = File(filesDir, "xray")
        val cache = File(dir, "pdnsd_cache").apply { mkdirs() }
        val conf = File(dir, "pdnsd.conf")
        conf.writeText("""global {
    perm_cache = 0;
    cache_dir = "${cache.absolutePath}";
    server_ip = 127.0.0.1;
    server_port = $DNS_PORT;
    status_ctl = off;
    query_method = tcp_only;
    min_ttl = 0;
    max_ttl = 1h;
    timeout = 7;
    daemon = off;
    tcp_server = on;
    run_ipv4 = on;
}
server {
    ip = 127.0.0.1;
    port = $upstreamPort;
    timeout = 6;
    uptest = none;
    purge_cache = on;
}
""")
        val proc = ProcessBuilder(BinaryInstaller.ensureExecutableFromNativeLib(this, "pdnsd").absolutePath, "--nodaemon", "--config-file", conf.absolutePath)
            .directory(dir).redirectErrorStream(true).start()
        s.pdnsd = ProcHandle(proc, "pdnsd").also { it.startLogPump { logLine("dns: $it") } }
        monitor(s, proc, "DNS bridge")
        waitForPort(s, DNS_PORT, "DNS bridge", 3_000)
    }
    private fun verifyDns(s: Session) {
        // A real query through pdnsd and the selected proxy; no direct fallback is allowed.
        val query = byteArrayOf(0x4d, 0x56, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 7, 101, 120, 97, 109, 112, 108, 101, 3, 99, 111, 109, 0, 0, 1, 0, 1)
        DatagramSocket().use { sock ->
            s.dnsSocket = sock; check(s); sock.soTimeout = 8000
            sock.connect(InetSocketAddress(LOOPBACK, DNS_PORT)); sock.send(DatagramPacket(query, query.size))
            val buf = ByteArray(4096); val response = DatagramPacket(buf, buf.size)
            try { sock.receive(response) } catch (e: java.net.SocketTimeoutException) { throw IllegalStateException("Tunneled DNS timed out after 8s. Proxy must permit TCP to 1.1.1.1:53.") }
            require(response.length >= 12 && buf[0] == query[0] && buf[1] == query[1] && (buf[2].toInt() and 128) != 0 && (buf[3].toInt() and 15) == 0 && ((buf[6].toInt() and 255) * 256 + (buf[7].toInt() and 255)) > 0) { "Tunneled DNS returned an invalid or unsuccessful answer. Check resolver reachability through proxy." }
        }
        s.dnsSocket = null; check(s)
    }
    private fun buildTun(): ParcelFileDescriptor? {
        val b = Builder().setSession("Monarch").addDisallowedApplication(packageName)
            .addAddress("10.18.0.2", 30).addRoute("0.0.0.0", 0).addDnsServer("10.18.0.1").setMtu(TUN_MTU)
        // Android blocks a family with no address/route/DNS of that family. Do NOT call allowFamily(AF_INET6)
        // or add ::/0: vtun's configured bridge is IPv4-only. App UID is excluded to prevent engine loops.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) { b.setBlocking(false); b.setMetered(false) }
        return b.establish()
    }
    private fun startTun2Socks(s: Session, socksPort: Int = SOCKS_PORT, enableUdpRelay: Boolean = true) {
        val dir = File(filesDir, "xray"); val path = File(dir, "vtun.sock").apply { delete() }
        val bin = BinaryInstaller.ensureExecutableFromNativeLib(this, "vtun2socks")
        val args = mutableListOf(bin.absolutePath, "--logger", "stdout", "--loglevel", "notice", "--sock-path", path.absolutePath,
            "--tunmtu", TUN_MTU.toString(), "--netif-ipaddr", "10.18.0.1", "--netif-netmask", "255.255.255.252",
            "--socks-server-addr", "$LOOPBACK:$socksPort", "--dnsgw", "$LOOPBACK:$DNS_PORT")
        if (enableUdpRelay) args += "--enable-udprelay"
        val proc = ProcessBuilder(args).directory(dir).redirectErrorStream(true).start()
        s.vtun = ProcHandle(proc, "vtun2socks").also { it.startLogPump { logLine("tun: $it") } }
        monitor(s, proc, "Tunnel bridge")
        val end = SystemClock.elapsedRealtime() + 4000
        while (!path.exists() && SystemClock.elapsedRealtime() < end) { check(s); require(s.vtun?.isAlive() == true) { "Tunnel bridge exited before creating its socket." }; Thread.sleep(80) }
        require(path.exists()) { "Tunnel bridge did not create its socket within 4s." }
        var sent = false
        val fdEnd = SystemClock.elapsedRealtime() + 3000
        while (!sent && SystemClock.elapsedRealtime() < fdEnd) {
            check(s)
            try {
                LocalSocket().use { sock ->
                    sock.connect(LocalSocketAddress(path.absolutePath, LocalSocketAddress.Namespace.FILESYSTEM))
                    sock.setFileDescriptorsForSend(arrayOf(s.tun!!.fileDescriptor)); sock.outputStream.write(byteArrayOf(42)); sock.outputStream.flush()
                    sock.setFileDescriptorsForSend(null)
                }
                sent = true
            } catch (_: java.io.IOException) { Thread.sleep(100) }
        }
        require(sent) { "Could not hand Android TUN descriptor to bridge within 3s." }
    }
    private fun monitor(s: Session, process: Process, name: String) {
        Thread({
            val exit = try { process.waitFor() } catch (_: InterruptedException) { return@Thread }
            if (destroyed || !current(s)) return@Thread
            runCatching { serial.execute {
                if (!current(s)) return@execute
                s.close(); if (active === s) active = null
                EngineManager.release(s.engine.wireName)
                synchronized(this) {
                    if (generation.get() != s.id || destroyed) return@execute
                    connectedAt = 0L; setState("error", "$name stopped (exit $exit). Reconnect or inspect Diagnostics.")
                    stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
                }
            } }
        }, "monarch-watch-${s.id}").also { it.isDaemon = true; it.start() }
    }
    private fun setState(s: String, m: String) { state = s; message = m; logLine("state: $s $m".trim()) }
    private fun goForeground(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Monarch connection", NotificationManager.IMPORTANCE_LOW))
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIF_ID, buildNotification(text), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(NOTIF_ID, buildNotification(text))
    }
    private fun notify(text: String) { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIF_ID, buildNotification(text)) }
    private fun buildNotification(text: String): Notification {
        val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
        val off = PendingIntent.getService(this, 1, Intent(this, MonarchVpnService::class.java).setAction(ACTION_DISCONNECT), PendingIntent.FLAG_IMMUTABLE)
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
        return b.setContentTitle("Monarch").setContentText(text).setSmallIcon(android.R.drawable.ic_lock_lock).setOngoing(true)
            .setContentIntent(open).addAction(android.R.drawable.ic_menu_close_clear_cancel, "Disconnect", off).build()
    }
}
