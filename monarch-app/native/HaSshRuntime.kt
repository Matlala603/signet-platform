package com.kanairy.monarch.vpn

import com.jcraft.jsch.ChannelDirectTCPIP
import com.jcraft.jsch.HostKey
import com.jcraft.jsch.HostKeyRepository
import com.jcraft.jsch.JSch
import com.jcraft.jsch.Session
import com.jcraft.jsch.SocketFactory
import com.jcraft.jsch.UserInfo
import java.io.Closeable
import java.io.DataInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ExecutorService
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadFactory
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory


/** SHA-256 pin matcher for an SSH host-key blob (OpenSSH fingerprint format or 64-char hex). */
internal object SshHostKeyPin {
    fun matches(expectedFingerprint: String, keyBlob: ByteArray): Boolean {
        val digest = MessageDigest.getInstance("SHA-256").digest(keyBlob)
        val base64 = android.util.Base64.encodeToString(digest, android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)
        val expected = expectedFingerprint.trim()
        val value = if (expected.startsWith("SHA256:", ignoreCase = true)) expected.substring(7) else expected
        val hex = digest.joinToString("") { "%02x".format(it) }
        return value.removeSuffix("=") == base64 || value.equals(hex, ignoreCase = true)
    }

    fun hostMatches(receivedHost: String, expectedHost: String): Boolean {
        val normalizedHost = receivedHost.substringBefore("]:").removePrefix("[").substringBefore(':')
        return normalizedHost.equals(expectedHost, ignoreCase = true)
    }
}

/** SSH data plane used by Monarch's HA-compatible SSH, TLS-wrapped SSH and HTTP-payload SSH modes. */
class HaSshRuntime(
    private val profile: org.json.JSONObject,
    private val protectSocket: (Socket) -> Boolean,
    private val log: (String) -> Unit = {},
) : Closeable {
    data class Endpoints(val socksPort: Int, val dnsTcpPort: Int)

    private val stopped = AtomicBoolean(false)
    private val workers: ExecutorService = ThreadPoolExecutor(
        4, 32, 30, TimeUnit.SECONDS, ArrayBlockingQueue(64),
        ThreadFactory { r -> Thread(r, "monarch-ha-io").apply { isDaemon = true } },
        ThreadPoolExecutor.AbortPolicy(),
    )
    @Volatile private var ssh: Session? = null
    @Volatile private var socks: ServerSocket? = null
    @Volatile private var socksPortValue = 0
    @Volatile private var dnsPortValue = 0

    fun start(): Endpoints {
        check(!stopped.get()) { "HA engine has already been stopped" }
        val mode = profile.optString("mode")
        require(mode in listOf("ssh", "ssl_tls", "http_payload")) {
            "This build includes SSH, SSL/TLS-wrapped SSH and HTTP-payload SSH. DNS tunnel requires its separate DNSTT runtime and server."
        }
        val host = profile.getString("host")
        val port = profile.getInt("port")
        val username = profile.getString("username")
        val fingerprint = profile.getString("host_key_sha256")
        val jsch = JSch()
        jsch.setHostKeyRepository(PinnedHostKeyRepository(host, fingerprint))
        val session = jsch.getSession(username, host, port)
        ssh = session
        val password = profile.optString("password")
        if (password.isNotEmpty()) session.setPassword(password.toByteArray(Charsets.UTF_8))
        val privateKey = profile.optString("private_key")
        if (privateKey.isNotBlank()) {
            val passphrase = profile.optString("private_key_passphrase").takeIf { it.isNotEmpty() }?.toByteArray(Charsets.UTF_8)
            jsch.addIdentity("monarch-ha-key", privateKey.toByteArray(Charsets.UTF_8), null, passphrase)
        }
        session.setConfig("StrictHostKeyChecking", "yes")
        session.setConfig("PreferredAuthentications", "publickey,password")
        session.setServerAliveInterval(15_000)
        session.setServerAliveCountMax(3)
        session.setSocketFactory(transportSocketFactory(mode, host, port))
        log("HA: opening pinned SSH session ($mode)")
        session.connect(15_000)
        check(!stopped.get()) { "Connection cancelled" }

        // DNS carried through SSH as TCP to a resolver. This is not the separate DNSTT DNS tunnel mode.
        dnsPortValue = session.setPortForwardingL("127.0.0.1", 0, profile.optString("dns_resolver", "1.1.1.1"), 53)
        val listener = ServerSocket()
        listener.reuseAddress = true
        listener.bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 64)
        socks = listener
        socksPortValue = listener.localPort
        workers.execute { acceptSocks(listener) }
        log("HA: SSH session established; local SOCKS and tunneled DNS-over-TCP are ready")
        return Endpoints(socksPortValue, dnsPortValue)
    }

    fun isAlive(): Boolean = !stopped.get() && ssh?.isConnected == true && socks?.isClosed == false && socksPortValue > 0 && dnsPortValue > 0

    private fun transportSocketFactory(mode: String, host: String, port: Int): SocketFactory = object : SocketFactory {
        override fun createSocket(remoteHost: String, remotePort: Int): Socket {
            val raw = Socket()
            try {
                if (!protectSocket(raw)) throw IOException("Could not protect HA transport socket from VPN routing loop")
                raw.connect(InetSocketAddress(remoteHost, remotePort), 12_000)
                raw.soTimeout = 15_000
                return when (mode) {
                    "ssl_tls" -> tlsSocket(raw, host, port)
                    "http_payload" -> httpPayloadSocket(raw, host, port)
                    else -> raw
                }
            } catch (t: Throwable) {
                runCatching { raw.close() }
                throw t
            }
        }
        override fun getInputStream(socket: Socket) = socket.getInputStream()
        override fun getOutputStream(socket: Socket) = socket.getOutputStream()
    }

    private fun tlsSocket(raw: Socket, host: String, port: Int): Socket {
        val sni = profile.optString("sni").ifBlank { host }
        val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
        val ssl = factory.createSocket(raw, sni, port, true) as SSLSocket
        try {
            val params = ssl.sslParameters
            params.serverNames = listOf(SNIHostName(sni))
            params.endpointIdentificationAlgorithm = "HTTPS"
            ssl.sslParameters = params
            ssl.startHandshake()
            require(HttpsURLConnection.getDefaultHostnameVerifier().verify(sni, ssl.session)) {
                "TLS certificate hostname does not match the configured SNI"
            }
            return ssl
        } catch (t: Throwable) {
            runCatching { ssl.close() }
            throw t
        }
    }

    private fun httpPayloadSocket(raw: Socket, host: String, port: Int): Socket {
        var payload = profile.getString("payload")
        payload = payload
            .replace("[host_port]", "$host:$port", ignoreCase = true)
            .replace("[host]", host, ignoreCase = true)
            .replace("[port]", port.toString(), ignoreCase = true)
            .replace("[protocol]", "HTTP/1.1", ignoreCase = true)
            .replace("[crlf]", "\r\n", ignoreCase = true)
            .replace("[lf]", "\n", ignoreCase = true)
            .replace("\\r\\n", "\r\n")
            .replace("\\n", "\n")
        require(payload.toByteArray(Charsets.ISO_8859_1).size <= 8192) { "HTTP payload exceeds 8 KB" }
        val requestLine = payload.substringBefore("\r\n").substringBefore("\n")
        require(requestLine.matches(Regex("(?i)^(CONNECT|GET|POST|HEAD|OPTIONS|PUT)\\s+\\S+\\s+HTTP/1\\.[01]$"))) {
            "HTTP payload must start with a valid HTTP request line"
        }
        require(payload.contains("\r\n\r\n") || payload.contains("\n\n")) { "HTTP payload must terminate its headers with a blank line" }
        raw.getOutputStream().apply { write(payload.toByteArray(Charsets.ISO_8859_1)); flush() }
        val input = raw.getInputStream()
        val status = readHttpLine(input, 2048)
        val code = Regex("^HTTP/1\\.[01]\\s+(\\d{3})(?:\\s|$)", RegexOption.IGNORE_CASE).find(status)?.groupValues?.get(1)?.toIntOrNull()
        require(code == 200 || code == 101) { "HTTP payload endpoint did not establish a tunnel (status ${code ?: "invalid"})" }
        var total = status.length
        while (true) {
            val line = readHttpLine(input, 4096)
            total += line.length
            require(total <= 16_384) { "HTTP proxy response headers are too large" }
            if (line.isEmpty()) break
        }
        return raw
    }

    private fun readHttpLine(input: java.io.InputStream, max: Int): String {
        val bytes = java.io.ByteArrayOutputStream()
        while (bytes.size() < max) {
            val b = input.read()
            if (b < 0) throw IOException("HTTP proxy closed during payload negotiation")
            if (b == 10) {
                val value = bytes.toByteArray()
                return String(if (value.isNotEmpty() && value.last() == 13.toByte()) value.copyOf(value.size - 1) else value, Charsets.ISO_8859_1)
            }
            bytes.write(b)
        }
        throw IOException("HTTP proxy response line is too long")
    }

    private fun acceptSocks(server: ServerSocket) {
        while (!stopped.get() && !server.isClosed) {
            try {
                val client = server.accept()
                try {
                    workers.execute { serveSocks(client) }
                } catch (_: RejectedExecutionException) {
                    runCatching { client.close() }
                    log("HA: connection limit reached; rejected one local SOCKS client")
                }
            } catch (e: IOException) {
                if (!stopped.get()) log("HA: local SOCKS listener stopped")
                return
            }
        }
    }

    private fun serveSocks(client: Socket) {
        var channel: ChannelDirectTCPIP? = null
        var socksReplySent = false
        try {
            client.soTimeout = 15_000
            val input = DataInputStream(client.getInputStream())
            val output = client.getOutputStream()
            val version = input.readUnsignedByte()
            val methodCount = input.readUnsignedByte()
            require(version == 5 && methodCount in 1..32) { "Invalid SOCKS5 greeting" }
            val methods = ByteArray(methodCount)
            input.readFully(methods)
            if (!methods.any { (it.toInt() and 255) == 0 }) {
                output.write(byteArrayOf(5, 0xff.toByte())); output.flush(); return
            }
            output.write(byteArrayOf(5, 0)); output.flush()
            val head = ByteArray(4); input.readFully(head)
            require(head[0].toInt() == 5 && head[1].toInt() == 1 && head[2].toInt() == 0) { "Only SOCKS5 CONNECT is supported" }
            val target = when (head[3].toInt() and 255) {
                1 -> ByteArray(4).also { input.readFully(it) }.joinToString(".") { (it.toInt() and 255).toString() }
                3 -> {
                    val n = input.readUnsignedByte()
                    require(n in 1..253) { "Invalid SOCKS domain length" }
                    String(ByteArray(n).also { input.readFully(it) }, Charsets.US_ASCII)
                }
                4 -> InetAddress.getByAddress(ByteArray(16).also { input.readFully(it) }).hostAddress
                else -> throw IllegalArgumentException("Unsupported SOCKS address type")
            }
            val targetPort = input.readUnsignedShort()
            require(targetPort in 1..65535 && target.isNotBlank()) { "Invalid SOCKS destination" }
            val session = ssh ?: throw IOException("SSH session is not available")
            channel = session.openChannel("direct-tcpip") as ChannelDirectTCPIP
            channel.setHost(target); channel.setPort(targetPort)
            channel.setOrgIPAddress(client.inetAddress.hostAddress ?: "127.0.0.1")
            channel.setOrgPort(client.port)
            channel.setInputStream(input)
            val outputGate = OutputGate(output)
            channel.setOutputStream(outputGate)
            channel.connect(15_000)
            client.soTimeout = 0
            // Do not let a fast remote SSH banner race ahead of the SOCKS success reply.
            output.write(byteArrayOf(5, 0, 0, 1, 0, 0, 0, 0, 0, 0)); output.flush()
            socksReplySent = true
            outputGate.release()
            while (!stopped.get() && !client.isClosed && channel.isConnected && !channel.isClosed) Thread.sleep(250)
        } catch (t: Throwable) {
            if (!socksReplySent) runCatching { client.getOutputStream().write(byteArrayOf(5, 1, 0, 1, 0, 0, 0, 0, 0, 0)); client.getOutputStream().flush() }
        } finally {
            runCatching { channel?.disconnect() }
            runCatching { client.close() }
        }
    }


    /** Buffers remote bytes until the SOCKS5 CONNECT success frame has been written. */
    private class OutputGate(private val target: java.io.OutputStream) : java.io.OutputStream() {
        private val pending = java.io.ByteArrayOutputStream()
        private var released = false
        @Synchronized override fun write(value: Int) {
            if (released) target.write(value) else {
                if (pending.size() >= 65_536) throw IOException("Remote data arrived before SOCKS negotiation completed")
                pending.write(value)
            }
        }
        @Synchronized override fun write(bytes: ByteArray, offset: Int, length: Int) {
            if (released) target.write(bytes, offset, length) else {
                if (pending.size() + length > 65_536) throw IOException("Remote data arrived before SOCKS negotiation completed")
                pending.write(bytes, offset, length)
            }
        }
        @Synchronized override fun flush() { if (released) target.flush() }
        @Synchronized fun release() {
            if (released) return
            pending.writeTo(target); target.flush(); pending.reset(); released = true
        }
        @Synchronized override fun close() { if (released) target.close() }
    }

    override fun close() {
        if (!stopped.compareAndSet(false, true)) return
        runCatching { socks?.close() }
        runCatching { ssh?.disconnect() }
        workers.shutdownNow()
        socks = null; ssh = null
    }

    private class PinnedHostKeyRepository(private val expectedHost: String, private val expectedFingerprint: String) : HostKeyRepository {
        override fun check(host: String, key: ByteArray): Int {
            if (!SshHostKeyPin.hostMatches(host, expectedHost)) return HostKeyRepository.NOT_INCLUDED
            return if (SshHostKeyPin.matches(expectedFingerprint, key)) HostKeyRepository.OK else HostKeyRepository.CHANGED
        }
        override fun add(hostkey: HostKey, ui: UserInfo?) = Unit
        override fun remove(host: String, type: String?) = Unit
        override fun remove(host: String, type: String?, key: ByteArray?) = Unit
        override fun getHostKey(): Array<HostKey> = emptyArray()
        override fun getHostKey(host: String?, type: String?): Array<HostKey> = emptyArray()
        override fun getKnownHostsRepositoryID(): String = "Monarch pinned SSH host key"
    }
}
