const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../monarch-app/tunnel');
const uuid = '11111111-2222-4333-8444-555555555555';
const form = { mode: 'https', proto: 'vless', address: 'vpn.example.com', port: '443', id: uuid };
test('VMess builder includes the required scheme and Unicode profile name', () => {
  const link = T.buildConfig({ ...form, proto: 'vmess', label: 'Monarch São Paulo', mode: 'grpc', serviceName: 'secure' });
  assert.ok(link.startsWith('vmess://'));
  const decoded = JSON.parse(Buffer.from(link.slice(8), 'base64').toString());
  assert.equal(decoded.ps, 'Monarch São Paulo');
  assert.equal(decoded.net, 'grpc');
  assert.equal(decoded.serviceName, 'secure');
});
test('TLS and WebSocket fields map to real native importer parameters', () => {
  const u = new URL(T.buildConfig({ ...form, mode: 'wss', host: 'edge.example.com', path: '/tunnel' }));
  assert.equal(u.searchParams.get('security'), 'tls');
  assert.equal(u.searchParams.get('type'), 'ws');
  assert.equal(u.searchParams.get('host'), 'edge.example.com');
  assert.equal(u.searchParams.get('path'), '/tunnel');
  assert.equal(u.searchParams.get('allowInsecure'), null);
});
test('profile validation rejects unsupported modes, credentials and ports', () => {
  assert.throws(() => T.buildConfig({ ...form, id: 'invalid' }), /UUID/);
  assert.throws(() => T.buildConfig({ ...form, port: '65536' }), /port/);
  assert.throws(() => T.buildConfig({ ...form, proto: 'dnstt' }), /not supported/);
  assert.throws(() => T.buildConfig({ ...form, proto: 'ss', password: 'test' }), /direct mode/);
  assert.throws(() => T.buildConfig({ ...form, host: 'a\r\nInjected: yes' }), /line breaks/);
});
test('IPv6 profile authority uses brackets', () => {
  assert.ok(T.buildConfig({ ...form, address: '2001:db8::1' }).includes('@[2001:db8::1]:443'));
});
test('smart selection ignores unprovisioned, locked and currently unreachable servers', () => {
  const fresh = new Date().toISOString();
  const rows = [
    { id: 'placeholder', name: 'ZA', configured: false, blob: 'bad' },
    { id: 'locked', name: 'Locked', locked: true, blob: 'bad' },
    { id: 'down', name: 'Down', online: false, checked_at: fresh, blob: 'bad' },
    { id: 'unknown', name: 'Unknown', blob: 'real', priority: 1 },
    { id: 'slow', name: 'Slow', blob: 'real', online: true, checked_at: fresh, latency_ms: 180 },
    { id: 'fast', name: 'Fast', blob: 'real', online: true, checked_at: fresh, latency_ms: 30 }
  ];
  assert.deepEqual(T.rank(rows).map(x => x.id), ['fast', 'slow', 'unknown']);
});
test('stale or future reachability results are not presented as current', () => {
  const now = Date.now();
  assert.equal(T.health({ online: true, checked_at: new Date(now - 600000).toISOString() }, now), 'unknown');
  assert.equal(T.health({ online: true, checked_at: new Date(now + 600000).toISOString() }, now), 'unknown');
  assert.equal(T.health({ configured: false }, now), 'unprovisioned');
});

test('native epoch millisecond probe timestamps drive live latency ranking', () => {
  const now = Date.now();
  assert.equal(T.health({ online: true, checked_at: now }, now), 'online');
  assert.equal(T.health({ online: false, checked_at: now }, now), 'offline');
  assert.equal(T.health({ online: true, checked_at: now - 600000 }, now), 'unknown');
  const ranked = T.rank([
    { id: 'a', name: 'A', blob: 'x', online: true, latency_ms: 80, checked_at: now },
    { id: 'b', name: 'B', blob: 'y', online: true, latency_ms: 12, checked_at: now },
    { id: 'c', name: 'C', blob: 'z', online: false, checked_at: now }
  ]);
  assert.deepEqual(ranked.map(x => x.id), ['b', 'a']);
});
