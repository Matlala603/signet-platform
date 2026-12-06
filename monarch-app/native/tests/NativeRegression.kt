import com.kanairy.monarch.vpn.XrayConfigFactory as F
import com.kanairy.monarch.vpn.ServerProber
import com.kanairy.monarch.vpn.EngineManager
import com.kanairy.monarch.vpn.HaTunnelConfig
import org.json.JSONObject
import org.json.JSONArray
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private var count = 0
private fun test(name: String, block: () -> Boolean) { check(block()) { name }; count++; println("PASS $name") }
private fun rejects(block: () -> Any?): Boolean = try { block(); false } catch (_: Exception) { true }
private fun proxy(s: String) = JSONObject(F.parse(s).configJson).optJSONArray("outbounds")!!.optJSONObject(0)!!
fun main() {
    val id = "11111111-2222-3333-4444-555555555555"
    val link = "vless://$id@example.com:443?type=ws&security=tls&path=%2Fx%2520y&host=cdn.example#A%2520B"
    test("VLESS WebSocket path decoded exactly once") { proxy(link).optJSONObject("streamSettings")!!.optJSONObject("wsSettings")!!.optString("path") == "/x%20y" }
    test("fragment decoded exactly once") { F.parse(link).label == "A%20B" }
    test("scheme matching is case insensitive") { proxy("VLESS://$id@example.com:443").optString("protocol") == "vless" }
    test("invalid VLESS UUID rejected") { rejects { F.parse("vless://not-a-uuid@example.com") } }
    test("explicit invalid port not silently replaced") { rejects { F.parse("vless://$id@example.com:70000") } }
    test("unsupported transport rejected") { rejects { F.parse("vless://$id@example.com?type=kcp") } }
    test("SOCKS password decoded once with literal plus") {
        val u = proxy("socks5://bob:p%2540ss+word@example.com:1080").optJSONObject("settings")!!.optJSONArray("servers")!!.optJSONObject(0)!!.optJSONArray("users")!!.optJSONObject(0)!!
        u.optString("pass") == "p%40ss+word"
    }
    test("SOCKS missing port rejected") { rejects { F.parse("socks5://example.com") } }
    test("HTTP proxy supported") { proxy("http://bob:pw@example.com:8080").optString("protocol") == "http" }
    test("HTTPS proxy verifies TLS") { proxy("https://example.com:8443").optJSONObject("streamSettings")!!.optJSONObject("tlsSettings")!!.optString("allowInsecure") == "false" }
    test("HTTP proxy URL paths rejected") { rejects { F.parse("http://example.com/path") } }
    test("Trojan password whitespace preserved") { proxy("trojan://%20pw%20@example.com").optJSONObject("settings")!!.optJSONArray("servers")!!.optJSONObject(0)!!.optString("password") == " pw " }
    val encoded = java.util.Base64.getEncoder().withoutPadding().encodeToString("aes-256-gcm:p@ss:word".toByteArray())
    test("SS SIP002 credentials with @ and colon") { proxy("ss://$encoded@example.com:8388/#label").optJSONObject("settings")!!.optJSONArray("servers")!!.optJSONObject(0)!!.optString("password") == "p@ss:word" }
    test("SS IPv6 server parsed without brackets") { proxy("ss://$encoded@[2001:db8::1]:8388").optJSONObject("settings")!!.optJSONArray("servers")!!.optJSONObject(0)!!.optString("address") == "2001:db8::1" }
    test("SS plugin rejected instead of ignored") { rejects { F.parse("ss://$encoded@example.com:8388/?plugin=v2ray-plugin") } }
    test("legacy SS fully encoded credentials") { proxy("SS://" + java.util.Base64.getEncoder().encodeToString("aes-256-gcm:pw@example.com:8388".toByteArray())).optString("protocol") == "shadowsocks" }
    val key = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32) { (it + 1).toByte() })
    test("Reality supported with validated bundled-core fields") {
        val s = proxy("vless://$id@example.com:443?security=reality&type=tcp&pbk=$key&sid=abcd&flow=xtls-rprx-vision").optJSONObject("streamSettings")!!
        s.optString("security") == "reality" && s.optJSONObject("realitySettings")!!.optString("publicKey") == key
    }
    test("Reality malformed public key rejected") { rejects { F.parse("vless://$id@example.com?security=reality&pbk=bad") } }
    test("Reality odd short id rejected") { rejects { F.parse("vless://$id@example.com?security=reality&pbk=$key&sid=abc") } }
    test("Reality WebSocket rejected") { rejects { F.parse("vless://$id@example.com?security=reality&pbk=$key&type=ws") } }
    test("vision over ws rejected") { rejects { F.parse("vless://$id@example.com?security=tls&type=ws&flow=xtls-rprx-vision") } }
    test("raw config direct bypass replaced with selected proxy") {
        val root = JSONObject(F.parse("""{"inbounds":[{"listen":"0.0.0.0","port":9000}],"outbounds":[{"protocol":"freedom","tag":"direct"},{"protocol":"socks","tag":"p"}],"routing":{"rules":[{"outboundTag":"direct"}]}}""").configJson)
        root.optJSONArray("inbounds")!!.length() == 1 && root.optJSONArray("inbounds")!!.optJSONObject(0)!!.optString("listen") == "127.0.0.1" && root.optJSONObject("routing")!!.optJSONArray("rules")!!.optJSONObject(0)!!.optString("outboundTag") == "p"
    }
    test("direct-only config rejected") { rejects { F.parse("""{"outbounds":[{"protocol":"freedom"}]}""") } }
    test("DNS forwarding only through selected proxy") {
        val root = JSONObject(F.withTunnelDns(F.parse(link).configJson))
        val dns = root.optJSONArray("inbounds")!!.optJSONObject(1)!!
        val tags = root.optJSONObject("routing")!!.optJSONArray("rules")!!.optJSONObject(0)!!.optJSONArray("inboundTag")!!
        dns.optString("protocol") == "dokodemo-door" && dns.optInt("port") == 15054 && dns.optJSONObject("settings")!!.optString("network") == "tcp" && tags.optString(1) == "monarch-dns"
    }
    test("DNS forwarding normalization idempotent") { val a = F.withTunnelDns(F.parse(link).configJson); a == F.withTunnelDns(a) }
    test("DNS resolver injection rejected") { rejects { F.withTunnelDns(F.parse(link).configJson, 15054, "1.1.1.1\nfoo") } }
    test("oversize imports rejected") { rejects { F.parse("x".repeat(262145)) } }
    fun target(id: String, host: String = "example.com", port: Int = 443) = JSONObject().put("id", id).put("host", host).put("port", port)
    test("30 TCP endpoints accepted") { ServerProber.validate(JSONArray((1..30).map { target("s$it") })).size == 30 }
    test("31 TCP endpoints rejected") { rejects { ServerProber.validate(JSONArray((1..31).map { target("s$it") })) } }
    test("TCP CIDR scanning input rejected") { rejects { ServerProber.validate(JSONArray().put(target("one", "192.168.1.0/24"))) } }
    test("TCP duplicate IDs rejected") { rejects { ServerProber.validate(JSONArray().put(target("one")).put(target("one"))) } }
    test("TCP fractional port rejected") { rejects { ServerProber.validate(JSONArray().put(JSONObject().put("id", "x").put("host", "example.com").put("port", 443.5))) } }
    val latch = CountDownLatch(1); var result: JSONArray? = null
    ServerProber.probe(ServerProber.validate(JSONArray().put(target("loopback", "127.0.0.1"))), 250, { result = it; latch.countDown() }, { error(it) })
    test("private endpoint not scanned, null latency on failure") { latch.await(3, TimeUnit.SECONDS) && result!!.optJSONObject(0)!!.optString("online") == "false" && result!!.optJSONObject(0)!!.isNull("latency_ms") }
    test("engine manager selects Xray by default") { EngineManager.selected().wireName == "xray" }
    test("engine manager rejects unknown engine") { rejects { EngineManager.select("unknown") } }
    test("engine manager enforces single active owner") {
        EngineManager.acquire("xray")
        val blocked = rejects { EngineManager.select("ha") }
        EngineManager.release("xray")
        blocked && EngineManager.select("ha").wireName == "ha"
    }
    val hostPin = "SHA256:" + "A".repeat(43)
    test("HA SSH profile schema validates with pinned host key") { HaTunnelConfig.parse("""{"mode":"ssh","host":"ssh.example.com","port":22,"username":"u","password":"p","host_key_sha256":"$hostPin"}""").optString("mode") == "ssh" }
    test("HA runtime supports SSH wrappers but not DNSTT yet") { HaTunnelConfig.runtimeAvailable("ssh") && HaTunnelConfig.runtimeAvailable("ssl_tls") && HaTunnelConfig.runtimeAvailable("http_payload") && !HaTunnelConfig.runtimeAvailable("dns_tunnel") }
    test("HA SSH host key pin is mandatory") { rejects { HaTunnelConfig.parse("""{"mode":"ssh","host":"ssh.example.com","port":22,"username":"u","password":"p"}""") } }
    test("HA TLS requires SNI and SSH authentication") { rejects { HaTunnelConfig.parse("""{"mode":"ssl_tls","host":"tls.example.com","port":443,"username":"u","password":"p","host_key_sha256":"$hostPin"}""") } }
    test("HA HTTP payload requires a request and SSH authentication") { rejects { HaTunnelConfig.parse("""{"mode":"http_payload","host":"proxy.example.com","port":80,"username":"u","password":"p","host_key_sha256":"$hostPin","payload":"invalid"}""") } }
    test("HA DNS tunnel requires domain and public key") { rejects { HaTunnelConfig.parse("""{"mode":"dns_tunnel","host":"dns.example.com","port":53,"domain":"t.example.com"}""") } }
    println("native regressions: $count passed")
}
