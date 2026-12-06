import com.kanairy.monarch.vpn.HaTunnelConfig
import com.kanairy.monarch.vpn.EngineManager
import com.kanairy.monarch.vpn.SshHostKeyPin
import java.security.MessageDigest

fun main() {
    val pin = "SHA256:" + "A".repeat(43)
    val ssh = """{"mode":"ssh","host":"ssh.example.com","port":22,"username":"u","password":"p","host_key_sha256":"$pin"}"""
    check(HaTunnelConfig.parse(ssh).optString("mode") == "ssh")
    val tls = """{"mode":"ssl_tls","host":"tls.example.com","port":443,"sni":"edge.example.com","username":"u","password":"p","host_key_sha256":"$pin"}"""
    check(HaTunnelConfig.parse(tls).optString("mode") == "ssl_tls")
    val http = """{"mode":"http_payload","host":"proxy.example.com","port":80,"username":"u","password":"p","host_key_sha256":"$pin","payload":"CONNECT [host_port] HTTP/1.1[crlf]Host: [host][crlf][crlf]"}"""
    check(HaTunnelConfig.parse(http).optString("mode") == "http_payload")
    check(HaTunnelConfig.runtimeAvailable("ssh"))
    check(HaTunnelConfig.runtimeAvailable("ssl_tls"))
    check(HaTunnelConfig.runtimeAvailable("http_payload"))
    check(!HaTunnelConfig.runtimeAvailable("dns_tunnel"))
    check(runCatching { HaTunnelConfig.parse(ssh.replace(",\"host_key_sha256\":\"$pin\"", "")) }.isFailure)
    check(runCatching { HaTunnelConfig.parse(ssh.replace("ssh.example.com", "ssh.example.com\ninvalid")) }.isFailure)
    val keyBlob = byteArrayOf(1, 2, 3, 4, 5, 6)
    val digest = MessageDigest.getInstance("SHA-256").digest(keyBlob)
    val keyPin = "SHA256:" + android.util.Base64.encodeToString(digest, android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)
    check(SshHostKeyPin.matches(keyPin, keyBlob))
    check(SshHostKeyPin.matches(digest.joinToString("") { "%02x".format(it) }, keyBlob))
    val incorrectPin = keyPin.dropLast(1) + if (keyPin.last() == 'A') "B" else "A"
    check(!SshHostKeyPin.matches(incorrectPin, keyBlob))
    check(SshHostKeyPin.hostMatches("[ssh.example.com]:2222", "ssh.example.com"))
    EngineManager.release(); EngineManager.select("xray"); EngineManager.acquire("xray")
    check(runCatching { EngineManager.select("ha") }.isFailure)
    EngineManager.release(); EngineManager.select("ha"); EngineManager.acquire("ha")
    EngineManager.release(); EngineManager.select("xray")
    println("HA config and engine regression: 14 checks passed")
}
