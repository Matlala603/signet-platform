package com.kanairy.monarch.vpn

import org.json.JSONObject
import java.net.IDN

/** Validates Monarch's HA-compatible profile contract. Runtime support is reported separately. */
object HaTunnelConfig {
    val modes = listOf("ssh", "ssl_tls", "http_payload", "dns_tunnel")
    val clientRuntimeModes = listOf("ssh", "ssl_tls", "http_payload")

    fun runtimeAvailable(mode: String): Boolean = mode.lowercase() in clientRuntimeModes

    fun parse(raw: String): JSONObject {
        require(raw.length in 2..65536) { "HA profile must be between 2 and 65536 characters" }
        val o = JSONObject(raw)
        val mode = o.optString("mode").lowercase()
        require(mode in modes) { "Choose SSH, SSL/TLS, HTTP payload or DNS tunnel" }
        val host = o.optString("host").trim()
        require(host.isNotEmpty() && host.length <= 253 && !host.contains(Regex("[\\s/@?#]"))) { "Enter a valid server hostname" }
        val asciiHost = try { IDN.toASCII(host) } catch (_: Throwable) { throw IllegalArgumentException("Invalid server hostname") }
        val port = o.optInt("port", -1)
        require(port in 1..65535) { "Enter a valid server port" }
        when (mode) {
            "ssh", "ssl_tls", "http_payload" -> {
                require(o.optString("username").isNotBlank()) { "SSH username is required" }
                require(o.optString("password").isNotEmpty() || o.optString("private_key").isNotBlank()) { "SSH password or private key is required" }
                val pin = o.optString("host_key_sha256").trim()
                require(pin.matches(Regex("(?i)(?:[0-9a-f]{64}|SHA256:[A-Za-z0-9+/]{43}=?|[A-Za-z0-9+/]{43}=?)"))) {
                    "SSH host-key fingerprint is required (SHA256:base64 or 64-character hex)"
                }
                if (mode == "ssl_tls") {
                    val sni = o.optString("sni").trim()
                    require(sni.isNotBlank() && sni.length <= 253 && !sni.contains(Regex("[\\s/@?#]"))) { "TLS server name (SNI) is required" }
                    try { IDN.toASCII(sni) } catch (_: Throwable) { throw IllegalArgumentException("Invalid TLS server name") }
                }
                if (mode == "http_payload") {
                    val payload = o.optString("payload")
                    require(payload.isNotBlank() && payload.length <= 8192 && !payload.contains(Regex("[\\u0000]"))) { "HTTP payload must be 1–8192 characters without NUL bytes" }
                    val firstLine = payload.substringBefore("[crlf]", payload.substringBefore("\\r\\n", payload.substringBefore("\n")))
                    require(firstLine.matches(Regex("(?i)^(CONNECT|GET|POST|HEAD|OPTIONS|PUT)\\s+\\S+\\s+HTTP/1\\.[01]$"))) { "HTTP payload must start with an HTTP request line" }
                    require(payload.contains("[crlf][crlf]", true) || payload.contains("\\r\\n\\r\\n") || payload.contains("\r\n\r\n") || payload.contains("\n\n")) {
                        "HTTP payload must include a blank line after its headers"
                    }
                }
                o.put("host_key_sha256", pin)
            }
            "dns_tunnel" -> {
                val domain = o.optString("domain").trim()
                require(domain.isNotBlank() && domain.contains('.')) { "DNS tunnel domain is required" }
                require(o.optString("public_key").isNotBlank()) { "DNS tunnel public key is required" }
            }
        }
        val dnsResolver = o.optString("dns_resolver", "1.1.1.1").trim().ifBlank { "1.1.1.1" }
        require(dnsResolver.length <= 253 && !dnsResolver.contains(Regex("[\\s/@?#]"))) { "Enter a valid DNS-over-TCP resolver hostname" }
        val asciiResolver = try { IDN.toASCII(dnsResolver) } catch (_: Throwable) { throw IllegalArgumentException("Invalid DNS-over-TCP resolver hostname") }
        return JSONObject(o.toString()).put("mode", mode).put("host", asciiHost).put("port", port).put("dns_resolver", asciiResolver)
    }
}
