import com.kanairy.monarch.vpn.MonarchCrypto
import com.kanairy.monarch.vpn.XrayConfigFactory as F
import org.json.JSONObject

private var failed = 0
private var passed = 0
private fun check(name: String, block: () -> Boolean) {
    val ok = try { block() } catch (t: Throwable) { println("  ${t.javaClass.simpleName}: ${t.message}"); false }
    if (ok) passed++ else failed++
    println((if (ok) "PASS " else "FAIL ") + name)
}
private fun proxy(link: String) = JSONObject(F.parse(link).configJson).optJSONArray("outbounds")!!.optJSONObject(0)!!
private fun rejects(block: () -> Any) = try { block(); false } catch (e: IllegalArgumentException) { true }

fun main(args: Array<String>) {
    val file = java.io.File(args[0]).readBytes()
    val link = java.io.File(args[1]).readText().trim()
    check("opens a .monarch file sealed by the backend") { MonarchCrypto.open(file).getString("config") == link }
    check("rejects a tampered file") { val b = file.copyOf(); b[20] = (b[20].toInt() xor 1).toByte(); rejects { MonarchCrypto.open(b) } }
    check("rejects a non-Monarch file") { rejects { MonarchCrypto.open(ByteArray(64)) } }
    check("rejects a newer file version") { rejects { MonarchCrypto.open(java.io.File(args[2]).readBytes()) } }
    check("Pxxl node link becomes VLESS + WebSocket + TLS") {
        val o = proxy(link); val s = o.optJSONObject("streamSettings")!!
        o.optString("protocol") == "vless" && s.optString("network") == "ws" && s.optString("security") == "tls" &&
            s.optJSONObject("wsSettings")!!.optString("path") == "/abc" && s.optJSONObject("tlsSettings")!!.optString("serverName") == "n.pxxl.pro"
    }
    check("SOCKS5 link with sign-in") {
        val o = proxy("socks5://bob:p%40ss@example.com:1080#s")
        val u = o.optJSONObject("settings")!!.optJSONArray("servers")!!.optJSONObject(0)!!.optJSONArray("users")!!.optJSONObject(0)!!
        o.optString("protocol") == "socks" && u.optString("pass") == "p@ss"
    }
    check("SOCKS5 without a port is rejected") { rejects { F.parse("socks5://example.com") } }
    check("Trojan and Shadowsocks links") { proxy("trojan://pw@h.example:443").optString("protocol") == "trojan" && proxy("ss://YWVzLTI1Ni1nY206cHc=@h.example:8388").optString("protocol") == "shadowsocks" }
    check("profile mode ignores leftover overrides") {
        val c = F.parse(link).configJson
        F.applyOverrides(c, JSONObject().put("mode", "profile").put("sni", "x").put("port", "1")) == c
    }
    check("WebSocket mode applies Host override") {
        F.applyOverrides(F.parse(link).configJson, JSONObject().put("mode", "ws").put("host", "h.example")).contains("\"Host\":\"h.example\"")
    }
    check("DNSTT mode is refused") { rejects { F.applyOverrides(F.parse(link).configJson, JSONObject().put("mode", "dnstt")) } }
    check("tunnel DNS goes through the proxy outbound, ahead of other rules") {
        val c = JSONObject(F.withTunnelDns(F.parse(link).configJson, 15053, ""))
        val inbounds = c.optJSONArray("inbounds")!!
        val dns = inbounds.optJSONObject(inbounds.length() - 1)!!
        val rule = c.optJSONObject("routing")!!.optJSONArray("rules")!!.optJSONObject(0)!!
        dns.optString("protocol") == "dokodemo-door" && dns.optString("listen") == "127.0.0.1" && dns.optInt("port") == 15053 &&
            dns.optJSONObject("settings")!!.optString("address") == "1.1.1.1" && rule.optString("outboundTag") == "proxy" &&
            rule.optJSONArray("inboundTag")!!.optString(0) == "monarch-dns"
    }
    check("tunnel DNS tags an untagged proxy and never picks direct") {
        val c = JSONObject(F.withTunnelDns("""{"outbounds":[{"protocol":"freedom","tag":"direct"},{"protocol":"vless"}]}""", 15053, "9.9.9.9"))
        c.optJSONObject("routing")!!.optJSONArray("rules")!!.optJSONObject(0)!!.optString("outboundTag") == "monarch-proxy"
    }
    check("tunnel DNS is not duplicated") {
        val once = F.withTunnelDns(F.parse(link).configJson, 15053, "")
        Regex("dokodemo-door").findAll(F.withTunnelDns(once, 15054, "")).count() == 1
    }
    check("bad DNS settings are rejected") { listOf("dns.google", "1.1.1", "256.1.1.1", "1.1.1.1\nx").all { v -> rejects { F.withTunnelDns(F.parse(link).configJson, 15053, v) } } }
    check("config without a proxy cannot start") { rejects { F.withTunnelDns("""{"outbounds":[{"protocol":"freedom"}]}""", 15053, "") } }
    check("address and ALPN overrides") {
        val c = F.applyOverrides(F.parse(link).configJson, JSONObject().put("mode", "tls").put("address", "1.2.3.4").put("alpn", "h2,http/1.1"))
        c.contains("\"address\":\"1.2.3.4\"") && c.contains("\"alpn\":[\"h2\"")
    }
    check("bad address and ALPN are rejected") {
        val c = F.parse(link).configJson
        rejects { F.applyOverrides(c, JSONObject().put("mode", "tls").put("address", "a b/c")) } && rejects { F.applyOverrides(c, JSONObject().put("mode", "tls").put("alpn", "spdy")) }
    }
    check("a file sealed on the phone opens again and for the backend") {
        val sealed = MonarchCrypto.seal(JSONObject().put("v", 1).put("name", "Mine").put("own", true).put("config", link))
        java.io.File(args[3]).writeBytes(sealed)
        val o = MonarchCrypto.open(sealed)
        o.optString("own") == "true" && o.getString("config") == link && !sealed.contentEquals(MonarchCrypto.seal(o))
    }
    check("only own configs may change address or skip the certificate check") {
        fun options() = JSONObject().put("mode", "tls").put("address", "evil.example").put("verify", "off")
        val other = F.restrictOverrides(options(), false)
        val own = F.restrictOverrides(options(), true)
        other.optString("address") == "" && other.optString("verify") == "" && own.optString("address") == "evil.example" && own.optString("verify") == "off" &&
            F.restrictOverrides(JSONObject().put("verify", "on"), false).optString("verify") == "on"
    }
    check("certificate setting changes TLS only") {
        val c = F.parse(link).configJson
        F.applyTlsVerify(c, "off").contains("\"allowInsecure\":true") && F.applyTlsVerify(c, "on").contains("\"allowInsecure\":false") &&
            F.applyTlsVerify(c, "") == c && F.parse("socks5://h.example:1080").configJson.let { F.applyTlsVerify(it, "off") == it } && rejects { F.applyTlsVerify(c, "maybe") }
    }
    check("DoH sends DNS to the resolver and the resolver through the proxy") {
        val c = JSONObject(F.withTunnelDns(F.parse(link).configJson, 15053, "https://1.1.1.1/dns-query"))
        val rules = c.optJSONObject("routing")!!.optJSONArray("rules")!!
        val out = c.optJSONArray("outbounds")!!
        c.optJSONObject("dns")!!.optJSONArray("servers")!!.optString(0) == "https://1.1.1.1/dns-query" &&
            rules.optJSONObject(0)!!.optString("outboundTag") == "monarch-dns-out" && rules.optJSONObject(1)!!.optString("outboundTag") == "proxy" &&
            out.optJSONObject(out.length() - 1)!!.optString("protocol") == "dns" && out.optJSONObject(0)!!.optString("tag") == "proxy"
    }
    check("plain http and malformed DoH addresses are rejected") { listOf("http://1.1.1.1/dns-query", "https://", "https://a b/q").all { v -> rejects { F.withTunnelDns(F.parse(link).configJson, 15053, v) } } }
    println("kotlin: $passed passed, $failed failed")
    if (failed > 0) kotlin.system.exitProcess(1)
}
