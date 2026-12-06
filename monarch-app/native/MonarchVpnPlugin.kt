package com.kanairy.monarch.vpn

import android.app.Activity
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.MessageDigest

@CapacitorPlugin(name = "MonarchVpn")
class MonarchVpnPlugin : Plugin() {
    private var stagedConfig: String? = null
    private var stagedLabel: String = ""
    private var stagedEngine: String = "xray"
    private var permissionPending = false

    /** Build capabilities, not a promise that a particular server or device has been verified. */
    @PluginMethod
    fun capabilities(call: PluginCall) {
        val o = JSObject()
        o.put("protocols", JSArray(XrayConfigFactory.protocols))
        o.put("transports", JSArray(XrayConfigFactory.transports))
        o.put("security", JSArray(listOf("none", "tls", "reality")))
        o.put("engine", "Monarch Engine Manager")
        o.put("selectedEngine", EngineManager.selected().wireName)
        o.put("activeEngine", EngineManager.active() ?: "")
        o.put("engines", JSArray(listOf("xray", "ha")))
        o.put("haModes", JSArray(HaTunnelConfig.modes))
        o.put("haRuntimeAvailable", EngineManager.runtimeAvailable(EngineManager.Engine.HA))
        o.put("haSupportedModes", JSArray(HaTunnelConfig.clientRuntimeModes))
        o.put("haDnsRuntimeAvailable", false)
        o.put("engineVersion", "1.250911.0")
        o.put("platform", "android")
        o.put("abis", JSArray(listOf("arm64-v8a")))
        val dir = java.io.File(context.applicationInfo.nativeLibraryDir)
        o.put("runtimeAvailable", FriendLibv2rayBridge.isPotentiallyAvailable(context) &&
            java.io.File(dir, "libpdnsd.so").exists() && java.io.File(dir, "libvtun2socks.so").exists())
        o.put("reality", true)
        o.put("dnsMode", "tcp_via_selected_proxy")
        o.put("ipv6Mode", "blocked_by_android")
        o.put("statsScope", "app_uid_transport_bytes")
        o.put("probeType", "tcp_connect_only")
        o.put("maxProbeServers", 30)
        o.put("caveats", JSArray(listOf(
            "ARM64 Android 7+ build; engine assets and VPN permission required. No physical-device verification is implied.",
            "IPv4 tunnel; IPv6 is blocked for covered apps, not forwarded. Monarch's UID is excluded to prevent engine loops.",
            "DNS uses TCP to 1.1.1.1:53 through the proxy with no resolver fallback; server-hostname bootstrap may use system DNS.",
            "No persistent kill switch: traffic can resume outside the VPN after stop, startup failure, or revocation. Use Android always-on/block-without-VPN where applicable.",
            "Raw JSON inbounds/routing are replaced with app-owned full-tunnel routing. Advanced outbound settings remain core-dependent.",
            "HTTP proxy carries TCP only. UDP support depends on the proxy protocol and server; no UDP capability is inferred by the startup test.",
            "Plain SOCKS5/HTTP proxies and VLESS security=none do not themselves encrypt traffic; use TLS/Reality or an encrypted proxy protocol when confidentiality is needed.",
            "Reality importer is based on bundled Xray v1.250911.0 metadata/symbols; actual handshake requires a matching server.",
            "TCP probes target supplied public endpoints only and do not verify TLS, credentials or tunnel connectivity."
        )))
        call.resolve(o)
    }

    @PluginMethod
    fun selectEngine(call: PluginCall) {
        try {
            val engine = EngineManager.select(call.getString("engine") ?: "xray")
            val o = JSObject(); o.put("selectedEngine", engine.wireName)
            o.put("adapterAvailable", EngineManager.runtimeAvailable(engine))
            if (engine == EngineManager.Engine.HA) o.put("message", "SSH, TLS-wrapped SSH and HTTP-payload SSH are available; DNSTT requires its separate runtime")
            call.resolve(o)
        } catch (t: Throwable) { call.reject(t.message ?: "Could not select engine") }
    }

    @PluginMethod
    fun validateHaConfig(call: PluginCall) {
        try {
            val parsed = HaTunnelConfig.parse(call.getString("config") ?: "")
            val o = JSObject(); o.put("config", parsed.toString())
            o.put("engine", "ha"); o.put("mode", parsed.optString("mode"))
            o.put("validated", if (HaTunnelConfig.runtimeAvailable(parsed.optString("mode"))) "profile_schema_and_runtime_support" else "profile_schema_only")
            o.put("runtimeAvailable", HaTunnelConfig.runtimeAvailable(parsed.optString("mode"))); o.put("connected", false)
            call.resolve(o)
        } catch (t: Throwable) { call.reject(t.message?.take(180) ?: "Invalid HA profile") }
    }

    @PluginMethod
    fun validateConfig(call: PluginCall) {
        try {
            val parsed = XrayConfigFactory.parse(call.getString("config") ?: "", call.getString("label") ?: "")
            val o = JSObject(); o.put("config", parsed.configJson); o.put("label", parsed.label)
            o.put("validated", "syntax_and_import_only"); o.put("connected", false)
            call.resolve(o)
        } catch (t: Throwable) { call.reject(t.message?.take(180) ?: "Invalid server config") }
    }

    @PluginMethod
    fun probeServers(call: PluginCall) {
        try {
            val servers = call.getArray("servers") ?: throw IllegalArgumentException("servers array is required")
            val targets = ServerProber.validate(servers)
            val timeout = call.getInt("timeoutMs", 2500) ?: 2500
            ServerProber.probe(targets, timeout, { results ->
                val o = JSObject(); o.put("results", results); o.put("probeType", "tcp_connect_only")
                o.put("tunnelVerified", false); call.resolve(o)
            }, { call.reject(it) })
        } catch (t: Throwable) { call.reject(t.message?.take(180) ?: "Invalid TCP probe request") }
    }

    /** Everything the app needs to refuse clones, second spaces and emulators. */
    @PluginMethod
    fun env(call: PluginCall) {
        val o = JSObject()
        o.put("userId", android.os.Process.myUid() / 100000)
        o.put("cert", certHash())
        o.put("emulator", isEmulator())
        // Settings.Secure.ANDROID_ID survives uninstall/reinstall of this one app on this one device,
        // unlike a plugin-generated UUID stored in app-private storage (wiped on uninstall). It changes
        // on a factory reset, on a ROM reflash, and can differ across users on a multi-user device --
        // documented limitations, not bugs. It is still combined with DEVICE_SALT server-side, same as
        // before, so this alone never bypasses authentication or membership checks.
        o.put("androidId", androidId())
        call.resolve(o)
    }

    private fun androidId(): String = try {
        android.provider.Settings.Secure.getString(context.contentResolver, android.provider.Settings.Secure.ANDROID_ID) ?: ""
    } catch (t: Throwable) { "" }

    /** Opens an encrypted .monarch file. Only the details the UI needs come back, never the server config. */
    @PluginMethod
    fun importConfig(call: PluginCall) {
        val b64 = call.getString("data")
        if (b64.isNullOrBlank()) { call.reject("No file was chosen"); return }
        try {
            val o = MonarchCrypto.open(Base64.decode(b64, Base64.DEFAULT))
            if (o.optString("config").isBlank()) throw IllegalArgumentException("This file is empty")
            val r = JSObject()
            for (k in listOf("name", "country", "city", "protocol", "tier", "exp", "note", "engine_type", "transport_mode")) r.put(k, o.optString(k, ""))
            call.resolve(r)
        } catch (t: Throwable) {
            call.reject(t.message ?: "This file could not be opened")
        }
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        if (android.os.Process.myUid() / 100000 != 0) { call.reject("Monarch cannot connect from a cloned app or a second space"); return }
        if (permissionPending) { call.reject("A VPN permission request is already pending"); return }
        val requestedEngine = (call.getString("engine") ?: EngineManager.selected().wireName).lowercase()
        val blob = call.getString("blob")
        try {
            if (requestedEngine == "ha") {
                var raw = call.getString("config")
                if (!blob.isNullOrBlank()) raw = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT)).getString("config")
                if (raw.isNullOrBlank()) throw IllegalArgumentException("No HA profile supplied")
                val parsed = HaTunnelConfig.parse(raw)
                val mode = parsed.optString("mode")
                if (!HaTunnelConfig.runtimeAvailable(mode)) {
                    throw IllegalArgumentException("DNS tunnel profile is valid, but this build does not yet include the separate DNSTT runtime")
                }
                EngineManager.select("ha")
                stagedConfig = parsed.toString()
                stagedEngine = "ha"
                stagedLabel = call.getString("label") ?: "HA ${mode.replace('_', ' ')}"
            } else if (requestedEngine == "xray") {
                var raw = call.getString("config")
                if (!blob.isNullOrBlank()) raw = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT)).getString("config")
                if (raw.isNullOrBlank()) { call.reject("No server config"); return }
                val parsed = XrayConfigFactory.parse(raw, call.getString("label") ?: "")
                EngineManager.select("xray")
                stagedConfig = parsed.configJson
                stagedEngine = "xray"
                stagedLabel = call.getString("label") ?: parsed.label
            } else {
                call.reject("Unknown tunnel engine"); return
            }
        } catch (t: Throwable) {
            stagedConfig = null
            stagedEngine = "xray"
            call.reject(t.message?.take(180) ?: "This server config is not valid")
            return
        }
        val ask = VpnService.prepare(context)
        if (ask != null) { permissionPending = true; startActivityForResult(call, ask, "permissionResult") } else begin(call)
    }

    @ActivityCallback
    private fun permissionResult(call: PluginCall?, result: ActivityResult) {
        permissionPending = false
        if (call == null) return
        if (result.resultCode == Activity.RESULT_OK) begin(call) else {
            stagedConfig = null; stagedEngine = "xray"
            runCatching { EngineManager.select("xray") }
            call.reject("VPN permission was declined")
        }
    }

    private fun begin(call: PluginCall) {
        val cfg = stagedConfig
        if (cfg.isNullOrBlank()) { call.reject("Nothing to connect"); return }
        try {
            MonarchVpnService.start(context, cfg, stagedLabel, stagedEngine)
            stagedConfig = null; stagedEngine = "xray"
            call.resolve()
        } catch (t: Throwable) {
            call.reject(t.message ?: "Could not start the VPN")
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        stagedConfig = null; stagedEngine = "xray"
        MonarchVpnService.stop(context)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val o = JSObject()
        o.put("state", MonarchVpnService.state)
        o.put("selectedEngine", EngineManager.selected().wireName)
        o.put("activeEngine", EngineManager.active() ?: "")
        o.put("message", MonarchVpnService.message)
        o.put("uptimeMs", MonarchVpnService.uptimeMs())
        o.put("label", MonarchVpnService.label)
        o.put("rx", MonarchVpnService.rxBytes())
        o.put("tx", MonarchVpnService.txBytes())
        o.put("statsScope", "app_uid_transport_bytes")
        o.put("statsApproximate", true)
        o.put("dnsMode", "tcp_via_selected_proxy")
        o.put("ipv6Mode", "blocked_by_android")
        o.put("killSwitch", false)
        call.resolve(o)
    }

    @PluginMethod
    fun logs(call: PluginCall) {
        val arr = JSArray()
        MonarchVpnService.logs().forEach { arr.put(it) }
        val o = JSObject()
        o.put("lines", arr)
        call.resolve(o)
    }

    // Android Keystore-backed storage (EncryptedSharedPreferences): the AES key itself lives in
    // the Keystore's hardware-backed store and never leaves it, so the stored value is unreadable
    // without this exact app on this exact device, unlike a plain string in WebView localStorage.
    private val securePrefs by lazy {
        val masterKey = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            context, "monarch_secure", masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    @PluginMethod
    fun secureSet(call: PluginCall) {
        val k = call.getString("key"); val v = call.getString("value")
        if (k.isNullOrBlank()) { call.reject("No key given"); return }
        try {
            securePrefs.edit().putString(k, v ?: "").apply()
            call.resolve()
        } catch (t: Throwable) { call.reject(t.message ?: "Could not save securely") }
    }

    @PluginMethod
    fun secureGet(call: PluginCall) {
        val k = call.getString("key")
        if (k.isNullOrBlank()) { call.reject("No key given"); return }
        try {
            val o = JSObject(); o.put("value", securePrefs.getString(k, null))
            call.resolve(o)
        } catch (t: Throwable) { call.reject(t.message ?: "Could not read securely") }
    }

    @PluginMethod
    fun secureClear(call: PluginCall) {
        val k = call.getString("key")
        try {
            if (k.isNullOrBlank()) securePrefs.edit().clear().apply() else securePrefs.edit().remove(k).apply()
            call.resolve()
        } catch (t: Throwable) { call.reject(t.message ?: "Could not clear") }
    }

    private fun certHash(): String = try {
        val pm = context.packageManager
        val sigs = if (Build.VERSION.SDK_INT >= 28) {
            pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures
        }
        val d = MessageDigest.getInstance("SHA-256").digest(sigs!![0].toByteArray())
        d.joinToString("") { "%02x".format(it) }
    } catch (t: Throwable) { "" }

    private fun isEmulator(): Boolean =
        Build.FINGERPRINT.startsWith("generic") || Build.FINGERPRINT.contains("emulator") ||
            Build.MODEL.contains("Emulator") || Build.MODEL.contains("Android SDK built for") ||
            Build.HARDWARE.contains("goldfish") || Build.HARDWARE.contains("ranchu") ||
            Build.PRODUCT.contains("sdk") || Build.MANUFACTURER.contains("Genymotion")
}
