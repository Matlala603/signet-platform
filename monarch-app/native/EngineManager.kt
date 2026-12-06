package com.kanairy.monarch.vpn

/** Single-owner engine registry for Monarch's one Android VPN service. */
object EngineManager {
    enum class Engine(val wireName: String) { XRAY("xray"), HA("ha") }

    @Volatile private var selected: Engine = Engine.XRAY
    @Volatile private var owner: Engine? = null

    @Synchronized fun select(value: String): Engine {
        val next = Engine.values().firstOrNull { it.wireName == value.trim().lowercase() }
            ?: throw IllegalArgumentException("Unknown tunnel engine. Choose xray or ha")
        if (owner != null && owner != next) {
            throw IllegalStateException("Disconnect the active ${owner!!.wireName} session before switching engines")
        }
        selected = next
        return next
    }

    @Synchronized fun acquire(value: String): Engine {
        val engine = select(value)
        if (owner != null && owner != engine) throw IllegalStateException("Another tunnel engine already owns the VPN session")
        owner = engine
        return engine
    }

    @Synchronized fun release(value: String? = null) {
        if (value == null || owner?.wireName == value) owner = null
    }

    fun selected(): Engine = selected
    fun active(): String? = owner?.wireName
    fun runtimeAvailable(engine: Engine): Boolean = when (engine) {
        Engine.XRAY -> true // Runtime assets are checked separately by capabilities().
        Engine.HA -> true // SSH-based HA runtime is bundled; DNSTT remains a separate runtime.
    }
}
