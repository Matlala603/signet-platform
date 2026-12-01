package com.kanairy.monarch.vpn

import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject

/**
 * Monarch normal-Xray importer.
 *
 * It accepts full Xray JSON plus common normal VLESS, VMess and Trojan share links.
 * It intentionally does not add custom payload/injection behavior.
 */
object XrayConfigFactory {
    private const val LOCAL_SOCKS_PORT = 10808
    const val DEFAULT_DNS = "1.1.1.1"
    private const val DNS_TAG = "monarch-dns"
    private const val DOH_TAG = "monarch-doh"
    private const val DNS_OUT_TAG = "monarch-dns-out"

    data class Parsed(val label: String, val configJson: String)

    fun parse(input: String, requestedLabel: String = ""): Parsed {
        val value = input.trim()
        require(value.isNotBlank()) { "Paste an Xray JSON config or supported VPN share link." }
        return when {
            value.startsWith("{") -> {
                val normalized = normalizeRawJson(value)
                Parsed(requestedLabel.trim().ifBlank { "Local Xray Test" }, normalized)
            }
            value.startsWith("vless://", ignoreCase = true) -> fromVless(value, requestedLabel)
            value.startsWith("vmess://", ignoreCase = true) -> fromVmess(value, requestedLabel)
            value.startsWith("trojan://", ignoreCase = true) -> fromTrojan(value, requestedLabel)
            value.startsWith("ss://", ignoreCase = true) -> fromShadowsocks(value, requestedLabel)
            value.startsWith("socks://", ignoreCase = true) || value.startsWith("socks5://", ignoreCase = true) -> fromSocks(value, requestedLabel)
            else -> throw IllegalArgumentException(
                "Monarch accepts full Xray JSON or normal vless://, vmess://, trojan://, ss:// and socks5:// links."
            )
        }
    }

    /** Apply user-selected transport overrides to the first proxy outbound only. */
    fun applyOverrides(configJson: String, options: JSONObject): String {
        val mode = options.optString("mode", "profile").lowercase()
        // "Use server profile" must never be altered by values left over from another mode.
        if (mode == "profile") return configJson
        val portText = options.optString("port", "").trim()
        val port = if (portText.isBlank()) 0 else portText.toIntOrNull()
            ?: throw IllegalArgumentException("Custom port must be a number")
        require(port == 0 || port in 1..65535) { "Custom port must be between 1 and 65535" }
        require(mode in setOf("profile", "tcp", "ws", "tls", "grpc", "https")) { "Unsupported connection mode" }
        val root = JSONObject(configJson)
        val proxy = proxyOutbound(root)
        val settings = proxy.optJSONObject("settings") ?: JSONObject()
        val servers = settings.optJSONArray("vnext") ?: settings.optJSONArray("servers")
        if (port > 0 && servers != null && servers.length() > 0) servers.optJSONObject(0)?.put("port", port)
        val address = options.optString("address", "").trim()
        if (address.isNotBlank()) {
            require(address.length <= 253 && address.all { it.isLetterOrDigit() || it in ".-:" }) { "Server address must be a host name or IP address" }
            val first = if (servers != null && servers.length() > 0) servers.optJSONObject(0) else null
            requireNotNull(first) { "This config has no server address to replace" }.put("address", address)
        }
        val stream = proxy.optJSONObject("streamSettings") ?: JSONObject().also { proxy.put("streamSettings", it) }
        when (mode) {
            "tcp" -> stream.put("network", "tcp")
            "ws" -> stream.put("network", "ws")
            "grpc" -> stream.put("network", "grpc")
            "tls" -> stream.put("security", "tls")
            "https" -> { stream.put("network", "httpupgrade"); stream.put("security", "tls") }
        }
        val sni = options.optString("sni", "").trim()
        val host = options.optString("host", "").trim()
        val path = options.optString("path", "").trim()
        if (sni.isNotBlank()) {
            val tls = stream.optJSONObject("tlsSettings") ?: JSONObject().also { stream.put("tlsSettings", it) }
            tls.put("serverName", sni)
            if (stream.optString("security").isBlank() || stream.optString("security") == "none") stream.put("security", "tls")
        }
        val alpn = options.optString("alpn", "").split(',').map { it.trim() }.filter { it.isNotBlank() }
        if (alpn.isNotEmpty()) {
            require(alpn.all { it in setOf("h2", "http/1.1", "h3") }) { "ALPN can list h2, http/1.1 or h3" }
            require(stream.optString("security") == "tls") { "ALPN needs a TLS connection" }
            val tls = stream.optJSONObject("tlsSettings") ?: JSONObject().also { stream.put("tlsSettings", it) }
            tls.put("alpn", JSONArray(alpn))
        }
        if (host.isNotBlank() || path.isNotBlank()) {
            when (stream.optString("network")) {
                "ws" -> {
                    val ws = stream.optJSONObject("wsSettings") ?: JSONObject().also { stream.put("wsSettings", it) }
                    if (host.isNotBlank()) ws.put("headers", JSONObject().put("Host", host))
                    if (path.isNotBlank()) ws.put("path", if (path.startsWith("/")) path else "/$path")
                }
                "httpupgrade" -> {
                    val hu = stream.optJSONObject("httpupgradeSettings") ?: JSONObject().also { stream.put("httpupgradeSettings", it) }
                    if (host.isNotBlank()) hu.put("host", host)
                    if (path.isNotBlank()) hu.put("path", if (path.startsWith("/")) path else "/$path")
                }
                else -> throw IllegalArgumentException("Host header and path overrides require WebSocket or HTTPS mode")
            }
        }
        return root.toString()
    }

    /**
     * Adds a local DNS inbound whose queries are forced through the proxy outbound, so lookups
     * never leave the phone outside the tunnel. Applied to every config just before it starts.
     */
    fun withTunnelDns(configJson: String, port: Int, dnsServer: String): String {
        val server = dnsServer.trim().ifBlank { DEFAULT_DNS }
        val doh = isDoh(server)
        require(doh || isIpv4(server)) { "DNS must be an IPv4 address such as 1.1.1.1, or an https:// DoH address" }
        val root = JSONObject(configJson)
        val proxy = proxyOutbound(root)
        if (proxy.optString("tag").isBlank()) proxy.put("tag", "monarch-proxy")

        val inbounds = JSONArray()
        val old = root.optJSONArray("inbounds") ?: JSONArray()
        for (i in 0 until old.length()) {
            val inbound = old.optJSONObject(i) ?: continue
            if (inbound.optString("tag") != DNS_TAG) inbounds.put(inbound)
        }
        inbounds.put(JSONObject()
            .put("tag", DNS_TAG)
            .put("listen", "127.0.0.1")
            .put("port", port)
            .put("protocol", "dokodemo-door")
            .put("settings", JSONObject().put("address", if (doh) DEFAULT_DNS else server).put("port", 53).put("network", "tcp,udp")))
        root.put("inbounds", inbounds)

        val routing = root.optJSONObject("routing") ?: JSONObject().also { root.put("routing", it) }
        val proxyTag = proxy.optString("tag")
        fun rule(from: String, to: String) = JSONObject()
            .put("type", "field")
            .put("inboundTag", JSONArray().put(from))
            .put("outboundTag", to)
        val rules = JSONArray()
        if (doh) {
            // Lookups go to Xray's resolver, which asks the DoH server through the proxy.
            root.put("dns", JSONObject().put("tag", DOH_TAG).put("queryStrategy", "UseIPv4").put("servers", JSONArray().put(server)))
            root.optJSONArray("outbounds")!!.put(JSONObject().put("tag", DNS_OUT_TAG).put("protocol", "dns")
                .put("settings", JSONObject().put("nonIPQuery", "drop")))
            rules.put(rule(DNS_TAG, DNS_OUT_TAG)).put(rule(DOH_TAG, proxyTag))
        } else {
            rules.put(rule(DNS_TAG, proxyTag))
        }
        val existing = routing.optJSONArray("rules") ?: JSONArray()
        for (i in 0 until existing.length()) existing.optJSONObject(i)?.let { rules.put(it) }
        routing.put("rules", rules)
        return root.toString()
    }

    /**
     * Changing where a config connects, or turning certificate checks off, could send an account's
     * credentials to someone else. Only configs the user added on this phone may do that.
     */
    fun restrictOverrides(options: JSONObject, ownConfig: Boolean): JSONObject {
        if (ownConfig) return options
        if (options.optString("address").isNotBlank()) options.put("address", "")
        if (options.optString("verify") == "off") options.put("verify", "")
        return options
    }

    /** verify: "" keeps the profile, "on" requires a valid certificate, "off" skips the check. */
    fun applyTlsVerify(configJson: String, verify: String): String {
        if (verify.isBlank()) return configJson
        require(verify == "on" || verify == "off") { "Unknown certificate setting" }
        val root = JSONObject(configJson)
        val stream = proxyOutbound(root).optJSONObject("streamSettings")
        if (stream == null || stream.optString("security") != "tls") return configJson
        val tls = stream.optJSONObject("tlsSettings") ?: JSONObject().also { stream.put("tlsSettings", it) }
        tls.put("allowInsecure", verify == "off")
        return root.toString()
    }

    private val DOH_URL = Regex("https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?")
    fun isDoh(value: String): Boolean = DOH_URL.matches(value.trim())

    private fun proxyOutbound(root: JSONObject): JSONObject {
        val outbounds = root.optJSONArray("outbounds") ?: throw IllegalArgumentException("No outbound found")
        return (0 until outbounds.length()).map { outbounds.optJSONObject(it) }
            .firstOrNull { it != null && it.optString("tag") != "direct" && it.optString("protocol") !in setOf("freedom", "blackhole", "dns") }
            ?: throw IllegalArgumentException("No proxy outbound found")
    }

    private fun isIpv4(value: String): Boolean {
        val parts = value.split('.')
        return parts.size == 4 && parts.all { p -> p.length in 1..3 && p.all { it in '0'..'9' } && p.toInt() <= 255 }
    }

    private fun normalizeRawJson(raw: String): String {
        val root = JSONObject(raw)
        val outbounds = root.optJSONArray("outbounds")
        require(outbounds != null && outbounds.length() > 0) { "The JSON config has no outbounds." }
        ensureLocalSocks(root)
        if (!root.has("log")) root.put("log", JSONObject().put("loglevel", "warning"))
        return root.toString()
    }

    private fun fromVless(link: String, requestedLabel: String): Parsed {
        val uri = Uri.parse(link)
        val uuid = uri.userInfo?.trim().orEmpty()
        val host = uri.host?.trim().orEmpty()
        val port = uri.port.takeIf { it in 1..65535 } ?: 443
        require(uuid.isNotBlank()) { "VLESS link has no UUID/user ID." }
        require(host.isNotBlank()) { "VLESS link has no server host." }

        val network = query(uri, "type").ifBlank { "tcp" }.lowercase()
        val security = query(uri, "security").ifBlank { "none" }.lowercase()
        val encryption = query(uri, "encryption").ifBlank { "none" }
        val flow = query(uri, "flow")
        val sni = query(uri, "sni").ifBlank { host }
        val fingerprint = query(uri, "fp").ifBlank { "chrome" }
        val allowInsecure = boolQuery(uri, "allowInsecure") || boolQuery(uri, "insecure")
        val hostHeader = query(uri, "host")
        val path = query(uri, "path").ifBlank { "/" }
        val alpn = query(uri, "alpn")
        val serviceName = query(uri, "serviceName").ifBlank { query(uri, "service_name") }
        val labelFromLink = uri.fragment?.let(Uri::decode).orEmpty().trim()
        val label = requestedLabel.trim().ifBlank { labelFromLink.ifBlank { "Local VLESS Test" } }

        require(security == "none" || security == "tls") {
            "The Monarch quick VLESS importer supports security=none or security=tls. Paste full Xray JSON for other security modes."
        }

        val user = JSONObject()
            .put("id", uuid)
            .put("encryption", encryption)
            .put("level", 8)
        if (flow.isNotBlank()) user.put("flow", flow)

        val outbound = JSONObject()
            .put("tag", "proxy")
            .put("protocol", "vless")
            .put("settings", JSONObject().put("vnext", JSONArray().put(
                JSONObject()
                    .put("address", host)
                    .put("port", port)
                    .put("users", JSONArray().put(user))
            )))
            .put("streamSettings", streamSettings(
                network = network,
                security = security,
                sni = sni,
                fingerprint = fingerprint,
                allowInsecure = allowInsecure,
                hostHeader = hostHeader,
                path = path,
                alpn = alpn,
                serviceName = serviceName,
            ))

        return buildResult(label, outbound)
    }

    private fun fromVmess(link: String, requestedLabel: String): Parsed {
        val encoded = link.substringAfter("vmess://").substringBefore('#').trim()
        require(encoded.isNotBlank()) { "VMess link is empty." }
        val json = JSONObject(decodeBase64(encoded))

        val host = json.optString("add").trim()
        val port = json.optString("port").toIntOrNull() ?: json.optInt("port", 443)
        val id = json.optString("id").trim()
        require(host.isNotBlank()) { "VMess link has no server host." }
        require(port in 1..65535) { "VMess link has an invalid port." }
        require(id.isNotBlank()) { "VMess link has no user ID." }

        val network = json.optString("net", "tcp").ifBlank { "tcp" }.lowercase()
        val tlsRaw = json.optString("tls").lowercase()
        val security = if (tlsRaw in setOf("tls", "1", "true")) "tls" else "none"
        val sni = firstNonBlank(json.optString("sni"), json.optString("serverName"), host)
        val fingerprint = firstNonBlank(json.optString("fp"), "chrome")
        val hostHeader = json.optString("host")
        val path = json.optString("path").ifBlank { "/" }
        val alpn = json.optString("alpn")
        val serviceName = firstNonBlank(json.optString("serviceName"), json.optString("service_name"), if (network == "grpc") path.trimStart('/') else "")
        val label = requestedLabel.trim().ifBlank {
            firstNonBlank(json.optString("ps"), "Local VMess Test")
        }
        val alterId = json.optString("aid").toIntOrNull() ?: json.optInt("aid", 0)
        val cipher = firstNonBlank(json.optString("scy"), json.optString("security"), "auto")

        val user = JSONObject()
            .put("id", id)
            .put("alterId", alterId)
            .put("security", cipher)
            .put("level", 8)

        val outbound = JSONObject()
            .put("tag", "proxy")
            .put("protocol", "vmess")
            .put("settings", JSONObject().put("vnext", JSONArray().put(
                JSONObject()
                    .put("address", host)
                    .put("port", port)
                    .put("users", JSONArray().put(user))
            )))
            .put("streamSettings", streamSettings(
                network = network,
                security = security,
                sni = sni,
                fingerprint = fingerprint,
                allowInsecure = false,
                hostHeader = hostHeader,
                path = path,
                alpn = alpn,
                serviceName = serviceName,
            ))

        return buildResult(label, outbound)
    }

    private fun fromShadowsocks(link: String, requestedLabel: String): Parsed {
        // ss://base64(method:password)@host:port#label  (SIP002, most common)
        // ss://base64(method:password@host:port)#label  (legacy, fully encoded)
        val withoutScheme = link.substringAfter("ss://")
        val labelFromLink = Uri.parse(link).fragment?.let(Uri::decode).orEmpty().trim()
        val label = requestedLabel.trim().ifBlank { labelFromLink.ifBlank { "Local Shadowsocks Test" } }
        val body = withoutScheme.substringBefore('#')

        var method: String
        var password: String
        var host: String
        var port: Int

        if (body.contains('@')) {
            val userInfoRaw = body.substringBefore('@')
            val hostPort = body.substringAfter('@')
            val userInfo = runCatching { String(Base64.decode(pad(userInfoRaw), Base64.NO_WRAP or Base64.URL_SAFE)) }
                .getOrElse { runCatching { String(Base64.decode(pad(userInfoRaw), Base64.NO_WRAP)) }.getOrDefault("") }
            require(userInfo.contains(':')) { "This Shadowsocks link is not valid." }
            method = userInfo.substringBefore(':')
            password = userInfo.substringAfter(':')
            host = hostPort.substringBeforeLast(':').trim()
            port = hostPort.substringAfterLast(':').toIntOrNull() ?: 0
        } else {
            val decoded = runCatching { String(Base64.decode(pad(body), Base64.NO_WRAP or Base64.URL_SAFE)) }
                .getOrElse { runCatching { String(Base64.decode(pad(body), Base64.NO_WRAP)) }.getOrDefault("") }
            require(decoded.contains('@') && decoded.contains(':')) { "This Shadowsocks link is not valid." }
            val cred = decoded.substringBefore('@')
            val hp = decoded.substringAfter('@')
            method = cred.substringBefore(':')
            password = cred.substringAfter(':')
            host = hp.substringBeforeLast(':').trim()
            port = hp.substringAfterLast(':').toIntOrNull() ?: 0
        }

        require(host.isNotBlank()) { "Shadowsocks link has no server host." }
        require(port in 1..65535) { "Shadowsocks link has no valid port." }
        require(password.isNotBlank()) { "Shadowsocks link has no password." }

        val outbound = JSONObject()
            .put("tag", "proxy")
            .put("protocol", "shadowsocks")
            .put("settings", JSONObject().put("servers", JSONArray().put(
                JSONObject()
                    .put("address", host)
                    .put("port", port)
                    .put("method", method)
                    .put("password", password)
                    .put("level", 8)
            )))
            .put("streamSettings", JSONObject().put("network", "tcp").put("security", "none"))

        return buildResult(label, outbound)
    }

    /** socks5://user:password@host:port#label (sign-in optional). */
    private fun fromSocks(link: String, requestedLabel: String): Parsed {
        val uri = Uri.parse(link)
        val host = uri.host?.trim().orEmpty()
        val port = uri.port
        require(host.isNotBlank()) { "SOCKS5 link has no server host." }
        require(port in 1..65535) { "SOCKS5 link has no valid port." }
        val server = JSONObject().put("address", host).put("port", port)
        val auth = uri.encodedUserInfo.orEmpty()
        if (auth.isNotBlank()) {
            require(auth.contains(':')) { "SOCKS5 sign-in must be written as user:password." }
            server.put("users", JSONArray().put(JSONObject()
                .put("user", Uri.decode(auth.substringBefore(':')))
                .put("pass", Uri.decode(auth.substringAfter(':')))
                .put("level", 8)))
        }
        val label = requestedLabel.trim().ifBlank { uri.fragment?.let(Uri::decode).orEmpty().trim().ifBlank { "SOCKS5 server" } }
        val outbound = JSONObject()
            .put("tag", "proxy")
            .put("protocol", "socks")
            .put("settings", JSONObject().put("servers", JSONArray().put(server)))
            .put("streamSettings", JSONObject().put("network", "tcp").put("security", "none"))
        return buildResult(label, outbound)
    }

    /** Base64 variants in share links often drop their padding; this restores it. */
    private fun pad(s: String): String {
        val clean = s.trim()
        val rem = clean.length % 4
        return if (rem == 0) clean else clean + "=".repeat(4 - rem)
    }

    private fun fromTrojan(link: String, requestedLabel: String): Parsed {
        val uri = Uri.parse(link)
        val password = uri.userInfo?.let(Uri::decode)?.trim().orEmpty()
        val host = uri.host?.trim().orEmpty()
        val port = uri.port.takeIf { it in 1..65535 } ?: 443
        require(password.isNotBlank()) { "Trojan link has no password." }
        require(host.isNotBlank()) { "Trojan link has no server host." }

        val network = query(uri, "type").ifBlank { "tcp" }.lowercase()
        val security = query(uri, "security").ifBlank { "tls" }.lowercase()
        require(security == "none" || security == "tls") {
            "The Monarch quick Trojan importer supports security=none or security=tls. Paste full Xray JSON for other security modes."
        }
        val sni = query(uri, "sni").ifBlank { host }
        val fingerprint = query(uri, "fp").ifBlank { "chrome" }
        val allowInsecure = boolQuery(uri, "allowInsecure") || boolQuery(uri, "insecure")
        val hostHeader = query(uri, "host")
        val path = query(uri, "path").ifBlank { "/" }
        val alpn = query(uri, "alpn")
        val serviceName = query(uri, "serviceName").ifBlank { query(uri, "service_name") }
        val labelFromLink = uri.fragment?.let(Uri::decode).orEmpty().trim()
        val label = requestedLabel.trim().ifBlank { labelFromLink.ifBlank { "Local Trojan Test" } }

        val outbound = JSONObject()
            .put("tag", "proxy")
            .put("protocol", "trojan")
            .put("settings", JSONObject().put("servers", JSONArray().put(
                JSONObject()
                    .put("address", host)
                    .put("port", port)
                    .put("password", password)
                    .put("level", 8)
            )))
            .put("streamSettings", streamSettings(
                network = network,
                security = security,
                sni = sni,
                fingerprint = fingerprint,
                allowInsecure = allowInsecure,
                hostHeader = hostHeader,
                path = path,
                alpn = alpn,
                serviceName = serviceName,
            ))

        return buildResult(label, outbound)
    }

    private fun streamSettings(
        network: String,
        security: String,
        sni: String,
        fingerprint: String,
        allowInsecure: Boolean,
        hostHeader: String,
        path: String,
        alpn: String,
        serviceName: String,
    ): JSONObject {
        require(network in setOf("tcp", "ws", "grpc")) {
            "The Monarch quick importer supports tcp, ws and grpc. Paste full Xray JSON for '$network'."
        }
        val stream = JSONObject().put("network", network).put("security", security)
        if (security == "tls") {
            val tls = JSONObject()
                .put("serverName", sni)
                .put("allowInsecure", allowInsecure)
                .put("fingerprint", fingerprint)
            if (alpn.isNotBlank()) {
                tls.put("alpn", JSONArray(alpn.split(',').map { it.trim() }.filter { it.isNotBlank() }))
            }
            stream.put("tlsSettings", tls)
        }
        when (network) {
            "ws" -> {
                val headers = JSONObject()
                if (hostHeader.isNotBlank()) headers.put("Host", hostHeader)
                stream.put("wsSettings", JSONObject().put("path", path).put("headers", headers))
            }
            "grpc" -> stream.put("grpcSettings", JSONObject().put("serviceName", serviceName))
            "tcp" -> Unit
        }
        return stream
    }

    private fun buildResult(label: String, outbound: JSONObject): Parsed {
        val root = JSONObject()
            .put("log", JSONObject().put("loglevel", "warning"))
            .put("inbounds", JSONArray())
            .put("outbounds", JSONArray()
                .put(outbound)
                .put(JSONObject().put("tag", "direct").put("protocol", "freedom").put("settings", JSONObject()))
                .put(JSONObject().put("tag", "block").put("protocol", "blackhole").put("settings", JSONObject())))
            .put("routing", JSONObject()
                .put("domainStrategy", "AsIs")
                .put("rules", JSONArray()
                    .put(JSONObject().put("type", "field").put("ip", JSONArray().put("geoip:private")).put("outboundTag", "direct"))))
            .put("remarks", label)
        ensureLocalSocks(root)
        return Parsed(label, root.toString())
    }

    private fun ensureLocalSocks(root: JSONObject) {
        val inbounds = root.optJSONArray("inbounds") ?: JSONArray().also { root.put("inbounds", it) }
        var found = false
        for (i in 0 until inbounds.length()) {
            val inbound = inbounds.optJSONObject(i) ?: continue
            if (inbound.optInt("port", -1) == LOCAL_SOCKS_PORT) {
                require(inbound.optString("protocol", "").equals("socks", ignoreCase = true)) {
                    "Port 10808 is already occupied by a non-SOCKS inbound."
                }
                inbound.put("listen", "127.0.0.1")
                val settings = inbound.optJSONObject("settings") ?: JSONObject().also { inbound.put("settings", it) }
                settings.put("auth", "noauth")
                settings.put("udp", true)
                found = true
            }
        }
        if (!found) {
            inbounds.put(JSONObject()
                .put("listen", "127.0.0.1")
                .put("port", LOCAL_SOCKS_PORT)
                .put("protocol", "socks")
                .put("settings", JSONObject().put("auth", "noauth").put("udp", true))
                .put("tag", "safekeep-socks"))
        }
    }

    private fun decodeBase64(value: String): String {
        val padded = value + "=".repeat((4 - value.length % 4) % 4)
        val bytes = runCatching { Base64.decode(padded, Base64.DEFAULT) }.getOrElse {
            Base64.decode(padded, Base64.URL_SAFE or Base64.NO_WRAP)
        }
        return bytes.toString(Charsets.UTF_8)
    }

    private fun query(uri: Uri, key: String): String = runCatching {
        uri.getQueryParameter(key)?.trim().orEmpty()
    }.getOrDefault("")

    private fun boolQuery(uri: Uri, key: String): Boolean =
        query(uri, key).lowercase() in setOf("1", "true", "yes")

    private fun firstNonBlank(vararg values: String): String =
        values.firstOrNull { it.isNotBlank() }?.trim().orEmpty()
}
