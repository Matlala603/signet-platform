package com.kanairy.monarch.vpn

import org.json.JSONArray
import org.json.JSONObject
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** TCP connect timing only: no credentials, TLS handshake, proxy request or VPN verification. */
object ServerProber {
    data class Target(val id: String, val host: String, val port: Int)
    private val busy = AtomicBoolean(false)
    private val pool = ThreadPoolExecutor(4, 4, 30, TimeUnit.SECONDS, ArrayBlockingQueue<Runnable>(30),
        { task -> Thread(task, "monarch-tcp-probe").also { it.isDaemon = true } }, ThreadPoolExecutor.AbortPolicy())
    private val coordinator = Executors.newSingleThreadExecutor { task -> Thread(task, "monarch-probe-results").also { it.isDaemon = true } }

    fun validate(servers: JSONArray): List<Target> {
        require(servers.length() in 1..30) { "Provide between 1 and 30 server endpoints." }
        val ids = HashSet<String>()
        return (0 until servers.length()).map { i ->
            val item = servers.optJSONObject(i) ?: throw IllegalArgumentException("Each server must be an object.")
            val id = item.optString("id").trim()
            val host = item.optString("host").trim().removeSurrounding("[", "]")
            val rawPort = item.optString("port")
            val port = rawPort.toIntOrNull() ?: 0
            require(id.isNotBlank() && id.length <= 128 && ids.add(id)) { "Server IDs must be unique nonempty strings (max 128 characters)." }
            require(host.length in 1..253 && host.matches(Regex("[A-Za-z0-9.:-]+")) && !host.contains("..") && !host.startsWith('-') && !host.endsWith('-')) { "Use a single hostname or IP literal, not a URL, CIDR, wildcard or range." }
            require(port in 1..65535) { "Each server needs one port from 1 to 65535." }
            Target(id, host, port)
        }
    }

    fun probe(targets: List<Target>, timeoutMs: Int, done: (JSONArray) -> Unit, failed: (String) -> Unit) {
        require(timeoutMs in 250..5000) { "timeoutMs must be between 250 and 5000." }
        require(busy.compareAndSet(false, true)) { "A TCP probe batch is already running." }
        coordinator.execute {
            try {
                // invokeAll has a hard batch deadline even if platform DNS resolution ignores interruption.
                val tasks = targets.map { target -> Callable { measure(target, timeoutMs) } }
                val budget = (targets.size + 3) / 4 * timeoutMs.toLong() + 1000L
                val futures = pool.invokeAll(tasks, budget, TimeUnit.MILLISECONDS)
                val results = JSONArray()
                targets.forEachIndexed { index, target ->
                    val result = runCatching { if (futures[index].isCancelled) null else futures[index].get() }.getOrNull()
                    results.put(result ?: result(target.id, null))
                }
                done(results)
            } catch (_: Throwable) { failed("TCP probes could not finish. Try again after network DNS has recovered.") }
            finally { pool.purge(); busy.set(false) }
        }
    }
    private fun measure(target: Target, timeoutMs: Int): JSONObject {
        var latency: Long? = null
        try {
            val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs.toLong())
            val addresses = InetAddress.getAllByName(target.host)
            // Do not probe private/LAN/link-local/multicast endpoints or allow DNS rebinding into them.
            require(addresses.isNotEmpty() && addresses.all { publicAddress(it) })
            for (address in addresses.take(4)) {
                if (Thread.currentThread().isInterrupted) break
                val remaining = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()).toInt()
                if (remaining <= 0) break
                try {
                    val start = System.nanoTime()
                    Socket().use { it.connect(InetSocketAddress(address, target.port), remaining) }
                    latency = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start).coerceAtLeast(1)
                    break
                } catch (_: java.io.IOException) { }
            }
        } catch (_: Exception) { }
        return result(target.id, latency)
    }
    private fun publicAddress(ip: InetAddress): Boolean {
        if (ip.isAnyLocalAddress || ip.isLoopbackAddress || ip.isLinkLocalAddress || ip.isSiteLocalAddress || ip.isMulticastAddress) return false
        val b = ip.address
        if (b.size == 4) {
            val a = b[0].toInt() and 255; val c = b[1].toInt() and 255
            if (a == 0 || a >= 224 || (a == 100 && c in 64..127) || (a == 198 && c in 18..19)) return false
        } else if (b.size == 16 && (b[0].toInt() and 254) == 252) return false // IPv6 ULA
        return true
    }
    private fun result(id: String, latency: Long?): JSONObject = JSONObject().put("id", id).put("online", latency != null)
        .put("latency_ms", latency ?: JSONObject.NULL).put("checked_at", System.currentTimeMillis())
}
