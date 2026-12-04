'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const net = require('node:net'), crypto = require('node:crypto'), fs = require('node:fs'), vm = require('node:vm');
const vpn = require('../monarch-api/vpn');
const T = require('../monarch-api/lib/tunnel-catalog');
const H = require('../monarch-api/healthcheck');
const C = require('../monarch-app/catalog');
const B = require('../monarch-app/scripts/bundle-servers');
process.env.FILE_KEY = 'ab'.repeat(32);
const UUID = '11111111-2222-3333-4444-555555555555';
const link = `vless://${UUID}@authorized.example:8443?security=tls&type=ws`;
function harness(rows = [], userRank = 1) {
  const routes = {}, calls = [], app = {};
  for (const method of ['get', 'post', 'put', 'delete']) app[method] = (path, ...handlers) => { routes[method + path] = handlers; };
  const q = async (sql, params = []) => {
    calls.push([sql, params]);
    if (/^select \* from servers where id=/.test(sql)) return rows.filter(r => r.id === params[0]);
    if (/^select .*from servers/.test(sql)) return rows;
    if (/^select .*settings/.test(sql)) return [{ key: 'revision', value: '3' }];
    return [];
  };
  const auth = (req, res, next) => next(), admin = auth;
  vpn({ app, q, auth, admin, rank: () => userRank, RANK: { standard: 1, premium: 2, diamond: 3 }, healthLoop: false });
  const run = async (route, req = {}) => {
    let body, code = 200, sent;
    const res = { status(value) { code = value; return this; }, json(value) { body = value; return this; }, setHeader() {}, send(value) { sent = value; } };
    await routes[route].at(-1)({ query: {}, body: {}, params: {}, user: {}, ...req }, res);
    return { body, code, sent };
  };
  return { run, routes, calls, auth };
}
function row(extra = {}) { return { id: 'real-za', name: 'Authorized ZA', country: 'South Africa', city: 'Johannesburg', protocol: 'vless', priority: 1, tier: 'standard', enabled: true, config: link, online: true, checked_at: new Date().toISOString(), ...extra }; }
function decrypt(blob) {
  const b = Buffer.isBuffer(blob) ? blob : Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(process.env.FILE_KEY, 'hex'), b.subarray(5, 17));
  d.setAAD(b.subarray(0, 5)); d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(17, -16)), d.final()]).toString());
}
test('eight built-in city locations are unprovisioned and contain no endpoints or credentials', async () => {
  assert.equal(T.LOCATIONS.length, 8);
  const api = harness();
  const pub = (await api.run('get/api/v1/vpn/catalog')).body;
  const mine = (await api.run('get/api/v1/vpn/servers')).body;
  assert.equal(api.routes['get/api/v1/vpn/catalog'].length, 1);
  assert.equal(api.routes['get/api/v1/vpn/servers'][0], api.auth);
  for (const server of [...pub.servers, ...mine.servers]) {
    assert.equal(server.configured, false); assert.equal(server.status, 'unprovisioned');
    assert.equal(server.online, null); assert.equal(server.latency_ms, null); assert.equal(server.checked_at, null);
    assert.equal(server.enabled, false);
    for (const secret of ['blob', 'config', 'config_json', 'endpoint_host', 'endpoint_port', 'host', 'port', 'username', 'password']) assert.equal(Object.hasOwn(server, secret), false);
  }
});
test('public metadata redacts all credentials and endpoints; only authorized valid members get blobs/probe targets', async () => {
  const rows = [row(), row({ id: 'locked', tier: 'diamond', city: 'London', country: 'United Kingdom' }), row({ id: 'unknown-tier', tier: 'typo' }), row({ id: 'maintenance', maintenance: true }), row({ id: 'bad', config: 'ssh://secret@internal.example:22' }), row({ id: 'disabled', enabled: false }), row({ id: 'unpublished', source: 'pxxl', first_online_at: null })];
  const api = harness(rows);
  const pub = (await api.run('get/api/v1/vpn/catalog')).body;
  assert.ok(!JSON.stringify(pub).includes('authorized.example'));
  assert.ok(!JSON.stringify(pub).includes(UUID));
  for (const r of pub.servers) for (const key of ['blob', 'config', 'config_json', 'endpoint_host', 'endpoint_port', 'host', 'port', 'source']) assert.equal(Object.hasOwn(r, key), false);
  const mine = (await api.run('get/api/v1/vpn/servers', { query: { all: '1' } })).body;
  const by = Object.fromEntries(mine.servers.map(r => [r.id, r]));
  assert.equal(decrypt(by['real-za'].blob).config, link);
  assert.equal(by['real-za'].endpoint_host, 'authorized.example'); assert.equal(by['real-za'].endpoint_port, 8443);
  for (const id of ['locked', 'unknown-tier', 'maintenance', 'bad']) {
    assert.equal(Object.hasOwn(by[id], 'blob'), false); assert.equal(Object.hasOwn(by[id], 'endpoint_host'), false);
  }
  assert.equal(by.locked.locked, true); assert.equal(by['unknown-tier'].locked, true);
  assert.equal(by.bad.configured, false); assert.equal(by.bad.status, 'unsupported');
  assert.equal(by.disabled, undefined); assert.equal(by.unpublished, undefined);
  assert.equal(by['location-za-johannesburg'], undefined);
  const allowed = (await api.run('get/api/v1/vpn/servers')).body.servers;
  assert.equal(allowed.some(r => r.id === 'locked'), false);
  assert.equal(allowed.some(r => r.id === 'location-gb-london'), false, 'locked location must not turn into an unlocked placeholder');
});
test('removed/disabled real servers cannot be resurrected by bundled metadata', async () => {
  const bundled = [row({ blob: 'stale', configured: true }), T.LOCATIONS[0]];
  const merged = C.merge(bundled, [], true);
  assert.deepEqual(merged.map(r => r.id), [T.LOCATIONS[0].id]);
  assert.equal(merged[0].configured, false); assert.equal(merged[0].blob, undefined);
  const api = harness([row({ enabled: false })]);
  assert.equal((await api.run('get/api/v1/vpn/servers')).body.servers.some(r => r.id === 'real-za'), false);
});
test('common share links parse the real endpoint including VMess, SS legacy and IPv6', () => {
  const vmess = 'vmess://' + Buffer.from(JSON.stringify({ add: 'vmess.example', port: '2345', id: UUID, net: 'ws' })).toString('base64url');
  const ss = 'ss://' + Buffer.from('aes-256-gcm:secret').toString('base64url') + '@ss.example:8388';
  const legacy = 'ss://' + Buffer.from('aes-256-gcm:secret@legacy.example:8389').toString('base64url');
  const reality = `vless://${UUID}@reality.example:443?security=reality&type=tcp&pbk=${Buffer.alloc(32, 1).toString('base64url')}&sid=abcd&flow=xtls-rprx-vision`;
  assert.equal(vpn.validateServerConfig(reality), '');
  assert.deepEqual(H.hostPortOf(reality), { host: 'reality.example', port: 443 });
  assert.deepEqual(H.hostPortOf('http://proxy.example:80'), { host: 'proxy.example', port: 80 });
  for (const [config, host, port] of [[link, 'authorized.example', 8443], [vmess, 'vmess.example', 2345], [ss, 'ss.example', 8388], [legacy, 'legacy.example', 8389], ['trojan://password@[::1]:9443?security=tls', '::1', 9443], ['socks5://u:p@socks.example:1080', 'socks.example', 1080], ['http://u:p@proxy.example:8080', 'proxy.example', 8080]]) {
    assert.equal(vpn.validateServerConfig(config), '', config);
    assert.deepEqual(H.hostPortOf(config), { host, port });
  }
  const overridden = vpn.applyOverrides(vmess, 'tls.example', 'ws.example');
  const payload = JSON.parse(Buffer.from(overridden.slice(8), 'base64').toString());
  assert.equal(payload.sni, 'tls.example'); assert.equal(payload.host, 'ws.example');
  assert.deepEqual(H.hostPortOf(overridden), { host: 'vmess.example', port: 2345 });
});
test('full Xray JSON skips local direct/block outbounds and validates remote users/endpoints', () => {
  const config = JSON.stringify({ outbounds: [{ protocol: 'freedom' }, { protocol: 'blackhole' }, { protocol: 'vmess', settings: { vnext: [{ address: 'json.example', port: 443, users: [{ id: UUID }] }] }, streamSettings: { network: 'ws', security: 'tls', tlsSettings: {} } }] });
  assert.deepEqual(H.hostPortOf(config), { host: 'json.example', port: 443 });
  const overridden = JSON.parse(vpn.applyOverrides(config, 'tls.example', 'web.example'));
  assert.equal(overridden.outbounds[2].streamSettings.tlsSettings.serverName, 'tls.example');
  assert.equal(overridden.outbounds[2].streamSettings.wsSettings.headers.Host, 'web.example');
  assert.ok(vpn.validateServerConfig(JSON.stringify({ outbounds: [{ protocol: 'vless', settings: { vnext: [{ address: 'x', port: 1 }] } }] })));
});
test('malformed, unsupported protocols and unsupported quick-import transports are rejected', async () => {
  const invalid = ['', '{}', '{bad', 'dnstt://x:53', 'ssh://u:p@x:22', 'wireguard://x', 'vmess://garbage', 'vmess://' + Buffer.from('{}').toString('base64'), 'vless://@x:443', 'trojan://@x:443', 'socks5://x', 'http://x', 'vless://id@x:99999', 'vless://id@x:443?type=quic', 'vless://id@x:443?security=reality', 'ss://abc@x:8388?plugin=anything', JSON.stringify({ outbounds: [{ protocol: 'dnstt' }] })];
  for (const config of invalid) { assert.ok(vpn.validateServerConfig(config), config); assert.equal(H.hostPortOf(config), null); }
  const api = harness();
  for (const config of invalid) assert.equal((await api.run('post/admin/servers', { body: { id: 'test', name: 'Test', config } })).code, 400);
  assert.equal((await api.run('post/admin/configfile', { body: { name: 'Test', config: link, protocol: 'SSH' } })).code, 400);
  assert.equal(api.calls.some(([sql]) => /^insert into servers/.test(sql)), false);
});
test('admin server/config exports and legacy module helper exports remain usable', async () => {
  const api = harness([row()]);
  const result = await api.run('post/admin/servers', { body: { id: 'new', name: 'New', config: link, enabled: false } });
  assert.equal(result.code, 200); assert.equal(result.body.ok, true);
  assert.equal(api.calls.find(([sql]) => /^insert into servers/.test(sql))[1][8], false);
  const exported = await api.run('get/admin/servers/:id/export', { params: { id: 'real-za' } });
  assert.equal(decrypt(exported.sent).config, link);
  const file = await api.run('post/admin/configfile', { body: { name: 'Export', config: link } });
  assert.equal(decrypt(file.sent).config, link);
  assert.equal(typeof vpn, 'function'); assert.equal(typeof vpn.applyOverrides, 'function');
});
test('TCP health measures a local real socket and does not claim tunnel verification', async t => {
  const server = net.createServer(socket => socket.end());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const probe = await H.tcpProbe('127.0.0.1', port, 300);
  assert.equal(probe.online, true); assert.equal(probe.status, 'online');
  assert.ok(probe.latency_ms >= 0); assert.ok(Number.isFinite(Date.parse(probe.checked_at)));
  assert.equal(probe.health_check, 'tcp'); assert.equal(probe.tunnel_verified, false);
  const queries = [];
  const testedRow = row({ id: 'socket-probe', config: `trojan://p@127.0.0.1:${port}` });
  await H.checkServer(async (...q) => queries.push(q), testedRow);
  assert.equal(H.publicHealth(testedRow).status, 'online');
  assert.ok(H.publicHealth(testedRow).latency_ms >= 0);
  assert.match(queries[0][0], /where id=\$2 and config=\$3/);
  const hp = H.publicHealth({ ...testedRow, config: link, checked_at: null, online: null });
  assert.equal(hp.online, null, 'measurements must not survive endpoint edits');
});
test('stale, missing, invalid and future timestamps never claim current online status or latency', () => {
  const now = Date.now();
  for (const checked_at of [null, 'bad-date', new Date(now - H.STALE_MS - 1).toISOString(), new Date(now + 10000).toISOString()]) {
    const server = { id: 'time-test', online: true, status: 'online', latency_ms: 1, checked_at };
    assert.equal(H.publicHealth(server, now).status, 'unknown'); assert.equal(H.publicHealth(server, now).latency_ms, null);
    assert.equal(C.status(server, false, now).key, 'unknown');
  }
  assert.equal(H.publicHealth({ online: false, checked_at: new Date(now) }, now).status, 'offline');
  assert.equal(C.status(T.LOCATIONS[0]).key, 'unprovisioned');
});
test('checked-in offline bundle and build sanitization contain metadata only', () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../monarch-app/servers.js'), 'utf8'), context);
  assert.equal(context.window.MONARCH_SERVERS.length, 8);
  assert.ok(context.window.MONARCH_SERVERS.every(s => s.configured === false && !s.blob));
  const src = B.render([row({ blob: 'secret', endpoint_host: 'hidden', config_json: 'secret', name: '</script>', country: { password: 'secret' } })]);
  assert.ok(!src.includes('</script>')); assert.ok(!src.includes('hidden')); assert.ok(!src.includes('secret'));
  assert.equal(B.clean([{ id: 'a', name: 'A', country: { password: 'x' } }])[0].country, undefined);
});
