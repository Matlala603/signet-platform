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
            for (k in listOf("name", "country", "city", "protocol", "tier", "exp", "note")) r.put(k, o.optString(k, ""))
            call.resolve(r)
        } catch (t: Throwable) {
            call.reject(t.message ?: "This file could not be opened")
        }
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        if (android.os.Process.myUid() / 100000 != 0) { call.reject("Monarch cannot connect from a cloned app or a second space"); return }
        var raw = call.getString("config")
        val blob = call.getString("blob")
        try {
            if (!blob.isNullOrBlank()) raw = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT)).getString("config")
            if (raw.isNullOrBlank()) { call.reject("No server config"); return }
            val parsed = XrayConfigFactory.parse(raw, call.getString("label") ?: "")
            stagedConfig = parsed.configJson
            stagedLabel = call.getString("label") ?: parsed.label
        } catch (t: Throwable) {
            call.reject(t.message ?: "This server config is not valid"); return
        }
        val ask = VpnService.prepare(context)
        if (ask != null) startActivityForResult(call, ask, "permissionResult") else begin(call)
    }

    @ActivityCallback
    private fun permissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode == Activity.RESULT_OK) begin(call) else call.reject("VPN permission was declined")
    }

    private fun begin(call: PluginCall) {
        val cfg = stagedConfig
        if (cfg.isNullOrBlank()) { call.reject("Nothing to connect"); return }
        try {
            MonarchVpnService.start(context, cfg, stagedLabel)
            stagedConfig = null
            call.resolve()
        } catch (t: Throwable) {
            call.reject(t.message ?: "Could not start the VPN")
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        MonarchVpnService.stop(context)
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val o = JSObject()
        o.put("state", MonarchVpnService.state)
        o.put("message", MonarchVpnService.message)
        o.put("uptimeMs", MonarchVpnService.uptimeMs())
        o.put("label", MonarchVpnService.label)
        o.put("rx", MonarchVpnService.rxBytes())
        o.put("tx", MonarchVpnService.txBytes())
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
