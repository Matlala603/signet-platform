package com.kanairy.monarch.vpn

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.security.MessageDigest
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@CapacitorPlugin(
    name = "MonarchVpn",
    permissions = [Permission(alias = "notifications", strings = ["android.permission.POST_NOTIFICATIONS"])],
)
class MonarchVpnPlugin : Plugin() {
    private var stagedConfig: String? = null
    private var stagedLabel: String = ""
    private var stagedReconnect = true
    private var stagedDns: String = ""

    private val vaultAlias = "monarch.session.v1"
    private fun vaultKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(vaultAlias, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance("AES", "AndroidKeyStore")
        val spec = android.security.keystore.KeyGenParameterSpec.Builder(
            vaultAlias,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build()
        gen.init(spec)
        return gen.generateKey()
    }

    @PluginMethod
    fun saveSessionToken(call: PluginCall) {
        val token = call.getString("token")
        if (token.isNullOrBlank()) { call.reject("Session token is empty"); return }
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, vaultKey())
            val encrypted = cipher.iv + cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            context.getSharedPreferences("monarch_secure_session", 0).edit()
                .putString("token", Base64.encodeToString(encrypted, Base64.NO_WRAP)).apply()
            call.resolve()
        } catch (t: Throwable) { call.reject("Could not securely save session") }
    }

    @PluginMethod
    fun getSessionToken(call: PluginCall) {
        try {
            val encoded = context.getSharedPreferences("monarch_secure_session", 0).getString("token", null)
            if (encoded.isNullOrBlank()) { call.resolve(JSObject().put("token", "")); return }
            val bytes = Base64.decode(encoded, Base64.NO_WRAP)
            require(bytes.size > 28) { "Stored session is invalid" }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, vaultKey(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            val token = String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
            call.resolve(JSObject().put("token", token))
        } catch (t: Throwable) { call.resolve(JSObject().put("token", "")) }
    }

    @PluginMethod
    fun clearSessionToken(call: PluginCall) {
        context.getSharedPreferences("monarch_secure_session", 0).edit().remove("token").apply()
        call.resolve()
    }

    /** Stable per-app Android ID: survives ordinary uninstall/reinstall for the same signing key
     * and Android user on Android 8+. Never use IMEI, serial number, MAC address, or contacts. */
    @PluginMethod
    fun stableDeviceId(call: PluginCall) {
        try {
            val id = android.provider.Settings.Secure.getString(
                context.contentResolver, android.provider.Settings.Secure.ANDROID_ID
            )
            if (id.isNullOrBlank()) { call.reject("Android device identifier unavailable"); return }
            call.resolve(JSObject().put("id", id))
        } catch (t: Throwable) { call.reject("Could not read Android device identifier") }
    }

    /** Everything the app needs to refuse clones, second spaces and emulators. */
    @PluginMethod
    fun env(call: PluginCall) {
        val o = JSObject()
        o.put("userId", android.os.Process.myUid() / 100000)
        o.put("cert", certHash())
        o.put("emulator", isEmulator())
        call.resolve(o)
    }

    /** Validates a server catalogue blob with the same key and parser used by connect(). */
    @PluginMethod
    fun validateServerBlob(call: PluginCall) {
        val blob = call.getString("blob")
        if (blob.isNullOrBlank()) { call.reject("Server configuration is missing"); return }
        try {
            val envelope = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT))
            val raw = envelope.optString("config", "")
            require(raw.isNotBlank()) { "Server configuration is empty" }
            XrayConfigFactory.parse(raw, envelope.optString("name", "Server"))
            call.resolve(JSObject().put("valid", true))
        } catch (t: Throwable) {
            call.reject(t.message ?: "Server configuration could not be validated")
        }
    }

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

    /** Seals a server the user typed in on this phone, so it can be saved, used and exported. */
    @PluginMethod
    fun createConfig(call: PluginCall) {
        val name = call.getString("name")?.trim().orEmpty().take(60)
        val config = call.getString("config")?.trim().orEmpty()
        if (name.isBlank() || config.isBlank() || config.length > 100_000) { call.reject("Add a name and a server link or Xray JSON"); return }
        try {
            XrayConfigFactory.parse(config, name)
            val envelope = org.json.JSONObject().put("v", 1).put("name", name).put("tier", "standard").put("own", true).put("config", config)
            call.resolve(JSObject().put("name", name).put("tier", "standard").put("own", true)
                .put("blob", Base64.encodeToString(MonarchCrypto.seal(envelope), Base64.NO_WRAP)))
        } catch (t: Throwable) {
            call.reject(t.message ?: "This server config is not valid")
        }
    }

    /** Saves one of the user's own servers as a .monarch file. Files and servers from Monarch cannot be re-exported. */
    @PluginMethod
    fun exportConfig(call: PluginCall) {
        val blob = call.getString("blob")
        if (blob.isNullOrBlank()) { call.reject("Nothing to export"); return }
        try {
            val envelope = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT))
            require(envelope.optString("own") == "true") { "Only servers you added yourself can be exported" }
            val safe = envelope.optString("name").replace(Regex("[^A-Za-z0-9_-]+"), "-").trim('-').ifBlank { "server" }
            val pick = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, "$safe.monarch")
            startActivityForResult(call, pick, "exportResult")
        } catch (t: Throwable) {
            call.reject(t.message ?: "This server could not be exported")
        }
    }

    @ActivityCallback
    private fun exportResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val target = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || target == null) { call.reject("Export cancelled"); return }
        try {
            val bytes = Base64.decode(call.getString("blob"), Base64.DEFAULT)
            val out = context.contentResolver.openOutputStream(target) ?: throw IllegalStateException("The file could not be created")
            out.use { it.write(bytes) }
            call.resolve()
        } catch (t: Throwable) {
            call.reject(t.message ?: "The file could not be saved")
        }
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        if (android.os.Process.myUid() / 100000 != 0) { call.reject("Monarch cannot connect from a cloned app or a second space"); return }
        var raw = call.getString("config")
        val blob = call.getString("blob")
        try {
            var own = false
            if (!blob.isNullOrBlank()) {
                val envelope = MonarchCrypto.open(Base64.decode(blob, Base64.DEFAULT))
                raw = envelope.getString("config")
                own = envelope.optString("own") == "true"
            }
            if (raw.isNullOrBlank()) { call.reject("No server config"); return }
            val parsed = XrayConfigFactory.parse(raw, call.getString("label") ?: "")
            val overrides = call.getObject("overrides") ?: JSObject()
            val options = XrayConfigFactory.restrictOverrides(org.json.JSONObject(overrides.toString()), own)
            stagedConfig = XrayConfigFactory.applyTlsVerify(XrayConfigFactory.applyOverrides(parsed.configJson, options), options.optString("verify"))
            stagedLabel = call.getString("label") ?: parsed.label
            stagedReconnect = call.getBoolean("autoReconnect", true) != false
            stagedDns = overrides.optString("dns", "").trim()
            XrayConfigFactory.withTunnelDns(stagedConfig!!, 15053, stagedDns) // reject a bad DNS setting before asking for permission
        } catch (t: Throwable) {
            call.reject(t.message ?: "This server config is not valid"); return
        }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationResult")
        } else askVpn(call)
    }

    /** The VPN works without notifications, so either answer carries on. */
    @PermissionCallback
    private fun notificationResult(call: PluginCall) = askVpn(call)

    private fun askVpn(call: PluginCall) {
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
            MonarchVpnService.start(context, cfg, stagedLabel, stagedReconnect, stagedDns)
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
