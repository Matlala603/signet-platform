const test = require('node:test'), assert = require('node:assert'), net = require('net'), http = require('http'), crypto = require('crypto');
const { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
process.env.FILE_KEY = 'ab'.repeat(32);
const A = '../monarch-api/';
const { seal, open } = require(A + 'crypto'), device = require(A + 'lib/device'), payfast = require(A + 'lib/payfast');
const { probe, parseTarget, wsDecode } = require(A + 'lib/probe'), health = require(A + 'lib/health'), vpn = require(A + 'vpn');
const { provisionNode, nodeSource } = require(A + 'lib/pxxl'), node = require(A + 'pxxl-node/server');

test('monarch file: round trip, tampering, wrong key, version', () => {
  const f = seal({ v: 1, name: 'x', config: 'c' });
  assert.equal(open(f).config, 'c');
  assert.equal(f.subarray(0, 5).toString(), 'MNRC1');
  const bad = Buffer.from(f); bad[20] ^= 1;
  assert.throws(() => open(bad), /damaged/);
  assert.throws(() => open(Buffer.from('nope')), /not a Monarch file/);
  assert.throws(() => open(seal({ v: 2 })), /newer version/);
  process.env.FILE_KEY = 'cd'.repeat(32); assert.throws(() => open(f), /damaged/); process.env.FILE_KEY = 'ab'.repeat(32);
});

test('device hash migration keeps the existing member', async () => {
  const d = { id: 'android-id-1', manufacturer: 'Acme', model: 'One' }, rows = [{ id: 7, h: device.legacyDeviceHash('salt', d) }];
  const q = async (s, [next, old]) => { if (!rows.some(r => r.h === next)) rows.filter(r => r.h === old).forEach(r => r.h = next); return []; };
  const h = await device.migrateDevice(q, 'salt', d);
  assert.equal(rows[0].h, h);
  assert.equal(await device.migrateDevice(q, 'salt', { ...d, model: 'renamed' }), h);
});

test('PayFast notifications are verified', async () => {
  const env = { PAYFAST_SANDBOX: '0', PAYFAST_PASSPHRASE: 'secret', PAYFAST_MERCHANT_ID: '100' };
  const body = { m_payment_id: '5', payment_status: 'COMPLETE', merchant_id: '100', amount_gross: '49.00', custom_str1: '' };
  body.signature = payfast.sign(Object.entries(body), 'secret');
  const reply = t => async () => ({ ok: true, text: async () => t });
  assert.equal((await payfast.verifyItn(body, env, reply('VALID'))).ok, true);
  assert.equal((await payfast.verifyItn(body, env, reply('INVALID'))).ok, false);
  assert.equal((await payfast.verifyItn({ ...body, amount_gross: '1.00' }, env, reply('VALID'))).reason, 'bad signature');
  assert.equal((await payfast.verifyItn(body, { ...env, PAYFAST_PASSPHRASE: '' }, reply('VALID'))).reason, 'passphrase not configured');
  assert.equal((await payfast.verifyItn(body, { ...env, PAYFAST_MERCHANT_ID: '9' }, reply('VALID'))).reason, 'wrong merchant');
  await assert.rejects(payfast.verifyItn(body, env, async () => { throw new Error('network') }));
});

test('server config validation and overrides', () => {
  assert.equal(vpn.validateServerConfig('socks5://u:p@host.example:1080'), '');
  assert.notEqual(vpn.validateServerConfig('socks5://host.example'), '');
  assert.notEqual(vpn.validateServerConfig('http://x'), '');
  const link = 'vmess://' + Buffer.from(JSON.stringify({ add: 'h', port: '443', id: 'i', net: 'ws' })).toString('base64');
  const out = vpn.applyOverrides(link, 's.example', 'w.example');
  assert.equal(vpn.validateServerConfig(out), '');
  assert.equal(JSON.parse(Buffer.from(out.slice(8), 'base64')).sni, 's.example');
});

/* A stand-in VLESS-over-WebSocket service that really parses the request. */
function fakeVless(uuid, { pass = true } = {}) {
  const srv = http.createServer((q, r) => r.end('website'));
  srv.on('upgrade', (req, s) => {
    s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    s.on('error', () => {}); s.on('end', () => s.end());
    s.once('data', b => {
      s.resume(); s.on('end', () => s.end());
      const n = b[1] & 127, o = n === 126 ? 4 : 2, mask = b.subarray(o, o + 4), p = Buffer.from(b.subarray(o + 4));
      p.forEach((x, i) => p[i] = x ^ mask[i & 3]);
      if (p.subarray(1, 17).toString('hex') !== uuid.replace(/-/g, '') || !pass) return s.end();
      const body = Buffer.concat([Buffer.from([0, 0]), Buffer.from('HTTP/1.1 200 OK\r\n\r\nfl=1\nloc=DE\n')]);
      s.write(Buffer.concat([Buffer.from([0x82, body.length]), body]));
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const UUID = '11111111-2222-3333-4444-555555555555';
const link = (port, id = UUID) => `vless://${id}@127.0.0.1:${port}?type=ws&security=none&path=%2Fsecret`;

test('health: online only when traffic passes through the service', async () => {
  const s = await fakeVless(UUID), port = s.address().port;
  const ok = await probe(link(port), { timeoutMs: 3000 });
  assert.equal(ok.status, 'online'); assert.equal(ok.exitCountry, 'de');
  assert.equal((await probe(link(port, UUID.replace(/1/g, '9')), { timeoutMs: 3000 })).status, 'offline');
  s.close();
  assert.equal((await probe(link(port), { timeoutMs: 3000 })).status, 'offline');
  const web = http.createServer((q, r) => r.end('just a website')), wp = await listen(web);
  assert.equal((await probe(link(wp), { timeoutMs: 3000 })).status, 'offline'); web.close();
  const mute = net.createServer(c => c.on('error', () => {}).resume()), mp = await listen(mute);
  assert.equal((await probe(`vless://${UUID}@127.0.0.1:${mp}?security=none`, { timeoutMs: 500 })).status, 'offline'); mute.close();
  assert.equal((await probe('ss://abc@h:1')).status, 'unknown');
  assert.equal(parseTarget(`vless://${UUID}@h:443?type=grpc`), null);
  assert.equal(wsDecode(Buffer.from([0x82, 5, 1])).data.length, 0);
});

test('Pxxl node front: health page, secret path only, works with the health check', async () => {
  const xray = await fakeVless(UUID);
  const f = node.front({ path: '/secret', upstreamPort: xray.address().port, isAlive: () => true }), port = await listen(f);
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/health`)).text(), 'ok');
  assert.equal((await probe(link(port), { timeoutMs: 3000 })).status, 'online');
  assert.equal((await probe(link(port).replace('%2Fsecret', '%2Fwrong'), { timeoutMs: 3000 })).status, 'offline');
  const down = node.front({ path: '/s', upstreamPort: 1, isAlive: () => false }), dp = await listen(down);
  assert.equal((await fetch(`http://127.0.0.1:${dp}/health`)).status, 503);
  assert.equal(node.xrayConfig(UUID, '/p', 1).routing.rules[0].outboundTag, 'block');
  for (const s of [f, down, xray]) { s.closeAllConnections(); s.close(); }
});

test('old health results are not shown as current', () => {
  const now = Date.now();
  assert.equal(health.publicStatus({ health_status: 'online', health_checked_at: new Date(now) }, now), 'online');
  assert.equal(health.publicStatus({ health_status: 'online', health_checked_at: new Date(now - 6e5) }, now), 'unknown');
  assert.equal(health.publicStatus({ health_status: 'online', health_checked_at: null }, now), 'unknown');
  assert.equal(health.publicStatus({ maintenance: true }, now), 'maintenance');
});

test('catalogue: no secrets, locked and unpublished servers handled', async () => {
  const routes = {}, app = {}; for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = (p, ...h) => routes[m + p] = h.at(-1);
  const base = { country: 'Germany', city: '', protocol: 'vless', priority: 1, tier: 'standard', enabled: true, health_status: 'online', health_checked_at: new Date(), config: 'vless://SECRET@private.example:443', source: 'manual', pxxl_project_id: 'proj', exit_country: '' };
  const rows = [{ ...base, id: 'a', name: 'A' }, { ...base, id: 'b', name: 'B', tier: 'diamond', exit_country: 'fr' }, { ...base, id: 'c', name: 'C', source: 'pxxl', first_online_at: null }, { ...base, id: 'd', name: 'D', maintenance: true }];
  const q = async s => /from servers/.test(s) ? rows : [];
  vpn({ app, q, auth: 0, admin: 0, rank: () => 1, RANK: { standard: 1, premium: 2, diamond: 3 } });
  const run = async k => { let out; await routes[k]({ query: { all: '1' }, user: {} }, { set() {}, json: v => out = v }); return out; };
  const pub = await run('get/api/v1/vpn/catalog'), mine = await run('get/api/v1/vpn/servers');
  assert.ok(!/SECRET|private\.example/.test(JSON.stringify(pub)));
  for (const s of pub.servers) for (const field of ['blob', 'config', 'config_json', 'credentials', 'password', 'username', 'source', 'project_id', 'pxxl_project_id', 'endpoint_host', 'endpoint_port']) assert.ok(!Object.hasOwn(s, field));
  assert.deepEqual(pub.servers.filter(s => s.configured).map(s => s.id), ['a', 'b', 'd']);
  assert.ok(pub.servers.some(s => s.configured === false && s.status === 'unprovisioned'));
  assert.equal(pub.servers[1].country_code, 'fr');
  const by = Object.fromEntries(mine.servers.map(s => [s.id, s]));
  assert.equal(open(Buffer.from(by.a.blob, 'base64')).config, base.config);
  assert.ok(!by.b.blob && by.b.locked && !by.d.blob && !by.c);
});

test('Pxxl provisioning follows the documented calls', async () => {
  const calls = []; let saved;
  const fetchFn = async (url, init) => { calls.push([url, init]); return { ok: true, status: 200, json: async () => ({ success: true, projectId: 'p1', projectUrl: 'https://monarch-de.pxxl.pro' }) }; };
  const out = await provisionNode({ PXXL_API_KEY: 'k' }, { id: 'de', name: 'DE' }, { fetchFn, onProject: async o => saved = o });
  assert.deepEqual(calls.map(c => c[0].replace('https://server.pxxl.app/api/v3', '')), ['/projects/spacedrop', '/cli/projects/p1/envs/bulk', '/projects/spacedrop']);
  assert.equal(calls[2][1].body.get('projectId'), 'p1'); assert.equal(saved.projectId, 'p1');
  assert.equal(vpn.validateServerConfig(out.config), ''); assert.ok(parseTarget(out.config));
  await assert.rejects(provisionNode({}, { id: 'x', name: 'x' }), /PXXL_API_KEY/);
  await assert.rejects(provisionNode({ PXXL_API_KEY: 'k' }, { id: 'x', name: 'x' }, { fetchFn: async () => ({ ok: false, status: 401, json: async () => ({}) }) }), /401/);
  const tmp = path.join(os.tmpdir(), 'node-' + crypto.randomUUID() + '.zip'); fs.writeFileSync(tmp, nodeSource());
  execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;assert sorted(z.namelist())==["Dockerfile","package.json","server.js"]', tmp]); fs.unlinkSync(tmp);
});
