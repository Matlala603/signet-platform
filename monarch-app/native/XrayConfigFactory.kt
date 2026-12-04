package com.kanairy.monarch.vpn

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.util.UUID

/** Import only documented Xray features. Parsing is not a live connectivity or core validation test. */
object XrayConfigFactory {
    const val LOCAL_SOCKS_PORT = 10808
    const val DNS_FORWARD_PORT = 15054
    private const val SOCKS_TAG = "monarch-socks"
    private const val DNS_TAG = "monarch-dns"
    val protocols = listOf("vless", "vmess", "trojan", "shadowsocks", "socks", "http")
    val transports = listOf("tcp", "ws", "grpc")
    data class Parsed(val label: String, val configJson: String)

    fun parse(input: String, requestedLabel: String = ""): Parsed {
        require(input.length <= 262144) { "Config exceeds 256 KiB." }
        val value = input.trim()
        require(value.isNotEmpty()) { "No server config." }
        if (value.startsWith("{")) {
            val root = JSONObject(value)
            proxy(root)
            normalize(root)
            return Parsed(requestedLabel.trim().ifBlank { root.optString("remarks", "Imported Xray") }, root.toString())
        }
        val scheme = value.substringBefore("://").lowercase()
        if (scheme == "vmess") return vmess(value, requestedLabel)
        if (scheme == "ss") return shadowsocks(value, requestedLabel)
        require(scheme in setOf("vless", "trojan", "socks", "socks5", "http", "https")) {
            "Supported links: vless://, vmess://, trojan://, ss://, socks5://, http:// and https://."
        }
        val uri = URI(value)
        val host = checkedHost(uri.host.orEmpty().removeSurrounding("[", "]"))
        val port = if (uri.port == -1) when (scheme) {
            "vless", "trojan", "https" -> 443
            "http" -> 80
            else -> throw IllegalArgumentException("SOCKS5 requires an explicit port.")
        } else uri.port
        require(port in 1..65535) { "Invalid server port." }
        val q = parameters(uri)
        val label = requestedLabel.trim().ifBlank { decode(uri.rawFragment.orEmpty()).ifBlank { "Imported ${scheme.uppercase()}" } }
        val outbound = JSONObject().put("tag", "proxy")
        when (scheme) {
            "vless", "trojan" -> {
                val credential = decode(uri.rawUserInfo.orEmpty())
                require(credential.isNotBlank()) { "Missing server credential." }
                val network = q["type"].orEmpty().ifBlank { "tcp" }.lowercase()
                val security = q["security"].orEmpty().ifBlank { if (scheme == "trojan") "tls" else "none" }.lowercase()
                require(security in if (scheme == "vless") setOf("none", "tls", "reality") else setOf("none", "tls")) { "Unsupported transport security." }
                val server = JSONObject().put("address", host).put("port", port)
                if (scheme == "vless") {
                    uuid(credential)
                    require(q["encryption"].orEmpty().ifBlank { "none" } == "none") { "VLESS encryption must be none." }
                    val user = JSONObject().put("id", credential).put("encryption", "none")
                    val flow = q["flow"].orEmpty()
                    require(flow.isEmpty() || (flow == "xtls-rprx-vision" && network == "tcp" && security in setOf("tls", "reality"))) { "Only xtls-rprx-vision over TCP TLS/Reality is supported." }
                    if (flow.isNotEmpty()) user.put("flow", flow)
                    server.put("users", JSONArray().put(user))
                    outbound.put("settings", JSONObject().put("vnext", JSONArray().put(server)))
                } else {
                    server.put("password", credential)
                    outbound.put("settings", JSONObject().put("servers", JSONArray().put(server)))
                }
                outbound.put("protocol", scheme).put("streamSettings", stream(network, security, host, q))
            }
            else -> {
                val socks = scheme == "socks" || scheme == "socks5"
                val server = JSONObject().put("address", host).put("port", port)
                if (!uri.rawUserInfo.isNullOrEmpty()) {
                    val raw = uri.rawUserInfo
                    require(raw.contains(':')) { "Proxy sign-in must be username:password." }
                    val username = decode(raw.substringBefore(':'))
                    val password = decode(raw.substringAfter(':'))
                    require(username.isNotEmpty() && username.toByteArray().size <= 255 && password.toByteArray().size <= 255) { "Invalid proxy credentials (maximum 255 bytes)." }
                    server.put("users", JSONArray().put(JSONObject().put("user", username).put("pass", password)))
                }
                require(uri.rawQuery.isNullOrEmpty()) { "Proxy links do not support query options." }
                require(uri.path.isNullOrEmpty() || uri.path == "/") { "Proxy links cannot contain a path." }
                outbound.put("protocol", if (socks) "socks" else "http")
                    .put("settings", JSONObject().put("servers", JSONArray().put(server)))
                if (scheme == "https") outbound.put("streamSettings", stream("tcp", "tls", host, emptyMap()))
            }
        }
        return result(label, outbound)
    }

    private fun vmess(value: String, requestedLabel: String): Parsed {
        val j = JSONObject(base64(value.substringAfter("://").substringBefore('#')))
        val host = checkedHost(j.optString("add"))
        val port = j.optString("port").ifBlank { "443" }.toIntOrNull() ?: throw IllegalArgumentException("Invalid VMess port.")
        require(port in 1..65535) { "Invalid VMess port." }
        val id = j.optString("id"); uuid(id)
        val network = j.optString("net").ifBlank { "tcp" }.lowercase()
        val tls = j.optString("tls").lowercase()
        require(tls in setOf("", "none", "tls", "1", "true", "0", "false")) { "Unsupported VMess security." }
        val params = mutableMapOf<String, String>()
        for (key in listOf("sni", "fp", "host", "path", "alpn", "serviceName", "allowInsecure")) params[key] = j.optString(key)
        params["headerType"] = j.optString("type")
        if (network == "grpc" && params["serviceName"].isNullOrBlank()) params["serviceName"] = j.optString("path").trimStart('/')
        val aid = j.optString("aid").ifBlank { "0" }.toIntOrNull()
        require(aid != null && aid >= 0) { "Invalid VMess alterId." }
        val server = JSONObject().put("address", host).put("port", port).put("users", JSONArray().put(
            JSONObject().put("id", id).put("alterId", aid).put("security", j.optString("scy").ifBlank { "auto" })))
        val out = JSONObject().put("tag", "proxy").put("protocol", "vmess")
            .put("settings", JSONObject().put("vnext", JSONArray().put(server)))
            .put("streamSettings", stream(network, if (tls in setOf("tls", "1", "true")) "tls" else "none", host, params))
        return result(requestedLabel.trim().ifBlank { j.optString("ps").ifBlank { "Imported VMess" } }, out)
    }

    private fun shadowsocks(value: String, requestedLabel: String): Parsed {
        var body = value.substringAfter("://").substringBefore('#')
        require(!body.contains('?')) { "Shadowsocks plugins are not supported by this build." }
        if (!body.contains('@')) body = base64(body)
        val split = body.lastIndexOf('@')
        require(split > 0) { "Invalid Shadowsocks link." }
        val raw = body.substring(0, split)
        val credentials = if (raw.contains(':')) decode(raw) else base64(raw)
        require(credentials.contains(':')) { "Invalid Shadowsocks credentials." }
        val method = credentials.substringBefore(':')
        require(method in setOf("aes-128-gcm", "aes-256-gcm", "chacha20-poly1305", "chacha20-ietf-poly1305", "xchacha20-poly1305", "xchacha20-ietf-poly1305", "2022-blake3-aes-128-gcm", "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305")) { "Unsupported Shadowsocks cipher." }
        val password = credentials.substringAfter(':')
        require(password.isNotEmpty()) { "Missing Shadowsocks password." }
        val uri = URI("ss://" + body.substring(split + 1).trimEnd('/'))
        val host = checkedHost(uri.host.orEmpty().removeSurrounding("[", "]"))
        require(uri.port in 1..65535) { "Invalid Shadowsocks port." }
        val server = JSONObject().put("address", host).put("port", uri.port).put("method", method).put("password", password)
        val out = JSONObject().put("tag", "proxy").put("protocol", "shadowsocks").put("settings", JSONObject().put("servers", JSONArray().put(server)))
        val label = requestedLabel.trim().ifBlank { decode(value.substringAfter('#', "")).ifBlank { "Imported Shadowsocks" } }
        return result(label, out)
    }

    private fun stream(network: String, security: String, host: String, q: Map<String, String>): JSONObject {
        require(network in transports) { "Supported transports: tcp, ws, grpc; '$network' is not supported by the importer." }
        val sni = q["sni"].orEmpty().ifBlank { host }
        val stream = JSONObject().put("network", network).put("security", security)
        val fp = q["fp"].orEmpty().ifBlank { "chrome" }
        if (security == "tls") {
            val tls = JSONObject().put("serverName", sni).put("fingerprint", fp)
                .put("allowInsecure", q["allowInsecure"].orEmpty().lowercase() in setOf("1", "true", "yes") || q["insecure"].orEmpty().lowercase() in setOf("1", "true", "yes"))
            if (!q["alpn"].isNullOrBlank()) tls.put("alpn", JSONArray(q["alpn"]!!.split(',').map { it.trim() }.filter { it.isNotEmpty() }))
            stream.put("tlsSettings", tls)
        }
        if (security == "reality") {
            require(network == "tcp" || network == "grpc") { "Reality supports TCP or gRPC, not WebSocket." }
            val key = q["pbk"].orEmpty()
            require(key.matches(Regex("[A-Za-z0-9_-]{43}")) && Base64.decode(key + "=", Base64.URL_SAFE or Base64.NO_WRAP).size == 32) { "Reality requires a 32-byte base64url pbk public key." }
            val sid = q["sid"].orEmpty()
            require(sid.length <= 16 && sid.length % 2 == 0 && sid.all { it in "0123456789abcdefABCDEF" }) { "Reality sid must be even-length hexadecimal, at most 16 characters." }
            val spider = q["spx"].orEmpty().ifBlank { "/" }
            require(spider.startsWith('/')) { "Reality spx must begin with /." }
            stream.put("realitySettings", JSONObject().put("serverName", sni).put("fingerprint", fp).put("publicKey", key).put("shortId", sid).put("spiderX", spider))
        }
        when (network) {
            "ws" -> stream.put("wsSettings", JSONObject().put("path", q["path"].orEmpty().ifBlank { "/" }).put("headers", JSONObject().also { if (!q["host"].isNullOrBlank()) it.put("Host", q["host"]) }))
            "grpc" -> stream.put("grpcSettings", JSONObject().put("serviceName", q["serviceName"].orEmpty().ifBlank { q["service_name"].orEmpty() }))
            "tcp" -> {
                val header = q["headerType"].orEmpty().ifBlank { q["camouflage"].orEmpty() }.lowercase()
                require(header in setOf("", "none", "http")) { "Unsupported TCP header type." }
                if (header == "http") stream.put("tcpSettings", JSONObject().put("header", JSONObject().put("type", "http").put("request", JSONObject()
                    .put("path", JSONArray().put(q["path"].orEmpty().ifBlank { "/" }))
                    .put("headers", JSONObject().put("Host", JSONArray().put(q["host"].orEmpty().ifBlank { sni }))))))
            }
        }
        return stream
    }

    private fun result(label: String, outbound: JSONObject): Parsed {
        val root = JSONObject().put("outbounds", JSONArray().put(outbound)).put("remarks", label)
        normalize(root)
        return Parsed(label, root.toString())
    }

    /** Runtime DNS path: pdnsd TCP -> loopback dokodemo -> selected proxy -> resolver:53.
     * No system resolver/freedom fallback. Does not hide bootstrap resolution of the proxy hostname. */
    fun withTunnelDns(config: String, port: Int = DNS_FORWARD_PORT, resolver: String = "1.1.1.1"): String {
        require(port in 1..65535 && port != LOCAL_SOCKS_PORT) { "Invalid local DNS port." }
        val ip = resolver.ifBlank { "1.1.1.1" }
        require(ip.matches(Regex("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) && ip.split('.').all { it.toInt() in 0..255 }) { "DNS resolver must be an IPv4 literal." }
        val root = JSONObject(config)
        normalize(root)
        root.optJSONArray("inbounds")!!.put(JSONObject().put("tag", DNS_TAG).put("listen", "127.0.0.1").put("port", port)
            .put("protocol", "dokodemo-door").put("settings", JSONObject().put("address", ip).put("port", 53).put("network", "tcp")))
        return root.toString()
    }

    private fun normalize(root: JSONObject) {
        val selected = proxy(root)
        if (selected.optString("tag").isBlank()) selected.put("tag", "monarch-proxy")
        val tag = selected.optString("tag")
        require(tag !in setOf(SOCKS_TAG, DNS_TAG)) { "Reserved outbound tag." }
        // Imported inbounds could expose a listener to LAN; only the app-owned listener is used.
        root.put("inbounds", JSONArray().put(JSONObject().put("tag", SOCKS_TAG).put("listen", "127.0.0.1")
            .put("port", LOCAL_SOCKS_PORT).put("protocol", "socks").put("settings", JSONObject().put("auth", "noauth").put("udp", true))))
        // Full-tunnel mode deliberately overrides direct/bypass routing in supplied raw JSON.
        root.put("routing", JSONObject().put("domainStrategy", "AsIs").put("rules", JSONArray().put(JSONObject()
            .put("type", "field").put("inboundTag", JSONArray().put(SOCKS_TAG).put(DNS_TAG)).put("outboundTag", tag))))
        root.put("log", JSONObject().put("loglevel", "warning"))
    }

    private fun proxy(root: JSONObject): JSONObject {
        val arr = root.optJSONArray("outbounds") ?: throw IllegalArgumentException("JSON has no outbounds.")
        for (i in 0 until arr.length()) {
            val out = arr.optJSONObject(i) ?: continue
            if (out.optString("protocol") in protocols) return out
        }
        throw IllegalArgumentException("Config needs a supported proxy outbound; direct-only configs cannot form a tunnel.")
    }

    private fun checkedHost(host: String): String {
        require(host.isNotBlank() && host.length <= 253 && host.none { it.isWhitespace() || it in "/\\?#@%" }) { "Invalid or missing server host." }
        return host
    }
    private fun uuid(value: String) { require(value.matches(Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"))) { "A canonical UUID is required." }; UUID.fromString(value) }
    private fun decode(s: String) = URLDecoder.decode(s.replace("+", "%2B"), "UTF-8")
    private fun parameters(uri: URI): Map<String, String> = uri.rawQuery.orEmpty().split('&').filter { it.isNotEmpty() }.associate {
        decode(it.substringBefore('=')) to decode(it.substringAfter('=', ""))
    }
    private fun base64(s: String): String {
        val padded = s + "=".repeat((4 - s.length % 4) % 4)
        return runCatching { Base64.decode(padded, Base64.URL_SAFE or Base64.NO_WRAP) }
            .getOrElse { Base64.decode(padded, Base64.DEFAULT) }.toString(Charsets.UTF_8)
    }
}
