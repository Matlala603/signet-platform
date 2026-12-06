const assert = require('node:assert/strict');
const { parseHaConfig } = require('../vpn');
const pin = 'SHA256:' + 'A'.repeat(43);
const valid = [
  { mode: 'ssh', host: 'ssh.example.com', port: 22, username: 'monarch', password: 'secret', host_key_sha256: pin },
  { mode: 'ssl_tls', host: 'tls.example.com', port: 443, sni: 'edge.example.com', username: 'monarch', password: 'secret', host_key_sha256: pin },
  { mode: 'http_payload', host: 'proxy.example.com', port: 80, username: 'monarch', password: 'secret', host_key_sha256: pin, payload: 'CONNECT [host_port] HTTP/1.1[crlf]Host: [host][crlf][crlf]' },
  { mode: 'dns_tunnel', host: 'dns.example.com', port: 53, domain: 't.example.com', public_key: 'dns-public-key' },
];
for (const profile of valid) {
  assert.equal(parseHaConfig(JSON.stringify(profile)).mode, profile.mode);
  console.log(`PASS ${profile.mode} HA profile`);
}
for (const profile of [
  { mode: 'ssh', host: 'ssh.example.com', port: 22, username: 'u', password: 'p' },
  { mode: 'ssh', host: 'ssh.example.com', port: 22, username: 'u', password: 'p', host_key_sha256: 'bad-pin' },
  { mode: 'ssl_tls', host: 'tls.example.com', port: 443, username: 'u', password: 'p', host_key_sha256: pin },
  { mode: 'http_payload', host: 'proxy.example.com', port: 80, username: 'u', password: 'p', host_key_sha256: pin, payload: 'bad payload' },
  { mode: 'dns_tunnel', host: 'dns.example.com', port: 53, domain: 't.example.com' },
  { mode: 'ssh', host: 'bad host', port: 22, username: 'u', password: 'p' },
]) assert.equal(parseHaConfig(JSON.stringify(profile)), null);
console.log('PASS invalid and incomplete HA profiles rejected');
