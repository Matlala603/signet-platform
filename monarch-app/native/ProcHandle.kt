package com.kanairy.monarch.vpn

import java.io.BufferedReader
import java.io.InputStreamReader

class ProcHandle(private val process: Process, private val name: String) {
    fun destroy() = runCatching { process.destroy() }.getOrNull()
    fun destroyForcibly() { runCatching { process.destroyForcibly() }.onFailure { runCatching { process.destroy() } } }
    fun isAlive(): Boolean = try { process.exitValue(); false } catch (_: IllegalThreadStateException) { true }
    fun terminate() {
        destroy()
        // Poll exitValue rather than Process.waitFor(timeout), which is unavailable on older Android.
        val deadline = System.nanoTime() + 1_500_000_000L
        while (isAlive() && System.nanoTime() < deadline) {
            destroyForcibly()
            Thread.sleep(30)
        }
        check(!isAlive()) { "$name did not stop; restart the app before reconnecting." }
    }
    fun startLogPump(onLine: ((String) -> Unit)? = null): Thread = Thread({
        try {
            BufferedReader(InputStreamReader(process.inputStream)).use { reader ->
                while (true) { val line = reader.readLine() ?: break; onLine?.invoke("[$name] $line") }
            }
        } catch (_: Throwable) { }
    }, "monarch-$name-log").also { it.isDaemon = true; it.start() }
}
