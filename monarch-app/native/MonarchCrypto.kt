package com.kanairy.monarch.vpn

import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Opens Monarch config files. FILE_KEY is compiled into the APK for compatibility and is extractable by reverse engineering; do not treat it as a hardware-protected secret. */
object MonarchCrypto {
    private val MAGIC = "MNRC1".toByteArray(Charsets.US_ASCII)

    private fun key(): ByteArray {
        val h = MonarchKeys.FILE_KEY_HEX
        require(h.length == 64) { "This build has no file key" }
        return ByteArray(32) { h.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    /** Writes the same format the backend writes: magic, 12 byte IV, ciphertext and tag. */
    fun seal(content: JSONObject): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        val iv = ByteArray(12).also { java.security.SecureRandom().nextBytes(it) }
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key(), "AES"), GCMParameterSpec(128, iv))
        c.updateAAD(MAGIC)
        return MAGIC + iv + c.doFinal(content.toString().toByteArray(Charsets.UTF_8))
    }

    fun open(data: ByteArray): JSONObject {
        if (data.size < 5 + 12 + 16 + 2) throw IllegalArgumentException("This is not a Monarch file")
        for (i in MAGIC.indices) if (data[i] != MAGIC[i]) throw IllegalArgumentException("This is not a Monarch file")
        val iv = data.copyOfRange(5, 17)
        val body = data.copyOfRange(17, data.size)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(key(), "AES"), GCMParameterSpec(128, iv))
        c.updateAAD(MAGIC)
        val plain = try { c.doFinal(body) } catch (e: Exception) {
            throw IllegalArgumentException("This file is damaged or was not made for this app")
        }
        val o = JSONObject(String(plain, Charsets.UTF_8))
        if (o.optInt("v", 0) != 1) throw IllegalArgumentException("This file needs a newer version of Monarch")
        val exp = o.optString("exp", "")
        if (exp.isNotEmpty()) {
            val t = try {
                val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
                f.timeZone = TimeZone.getTimeZone("UTC")
                f.parse(exp)?.time
            } catch (e: Exception) { null }
            if (t != null && t < System.currentTimeMillis()) throw IllegalArgumentException("This configuration has expired")
        }
        return o
    }
}
