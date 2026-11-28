package com.kanairy.monarch.vpn

import java.io.BufferedReader
import java.io.InputStreamReader

class ProcHandle(private val process: Process, private val name: String) {
    fun destroy() = runCatching { process.destroy() }.getOrNull()
    fun destroyForcibly() = runCatching { process.destroyForcibly() }.getOrNull()

    fun startLogPump(onLine: ((String) -> Unit)? = null): Thread {
        return Thread({
            try {
                BufferedReader(InputStreamReader(process.inputStream)).use { reader ->
                    while (true) {
                        val line = reader.readLine() ?: break
                        onLine?.invoke("[$name] $line")
                    }
                }
            } catch (_: Throwable) {
            }
        }, "safekeep-$name-log").also {
            it.isDaemon = true
            it.start()
        }
    }
}
