'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const installPool = require('../monarch-api/pxxl-pool');
const caps = require('../monarch-api/lib/worker-capabilities');

const SECRET = 'worker-test-secret';
function createHarness(worker = null) {
  const routes = {}, calls = [];
  const app = { post(path, ...h) { routes['post ' + path] = h; }, get(path, ...h) { routes['get ' + path] = h; } };
  const q = async (sql, params = []) => {
    calls.push({ sql, params });
    if (/^select \* from tunnel_workers where id=/.test(sql)) return worker ? [worker] : [];
    if (/^update tunnel_workers .* returning/.test(sql)) return worker ? [{ id: worker.id, state: worker.state || 'available' }] : [];
    if (/^select id,name,host,port/.test(sql)) return worker ? [worker] : [];
    return [];
  };
  const admin = (req, res, next) => next();
  const auth = admin;
  const RANK = { standard: 1, premium: 2, diamond: 3 };
  process.env.WORKER_SHARED_SECRET = SECRET;
  installPool({ app, q, admin, auth, rank: () => 1, RANK });
  const sign = (id, body) => {
    const timestamp = Date.now();
    const signature = crypto.createHmac('sha256', SECRET).update(`${timestamp}\n${JSON.stringify(body || {})}`).digest('hex');
    return { 'x-worker-id': id, 'x-worker-timestamp': String(timestamp), 'x-worker-signature': signature };
  };
  async function run(method, path, req = {}) {
    let code = 200, body;
    const res = { status(n) { code = n; return this; }, json(v) { body = v; return this; } };
    const handlers = routes[`${method} ${path}`];
    assert.ok(handlers, `route ${method} ${path} exists`);
    const request = { headers: {}, params: {}, query: {}, body: {}, ...req };
    for (const fn of handlers) {
      let nextCalled = false;
      await fn(request, res, () => { nextCalled = true; });
      if (!nextCalled) break;
    }
    return { code, body };
  }
  return { run, routes, calls, sign };
}

test('capability normalization defaults legacy workers to Xray only', () => {
  assert.deepEqual(caps.normalizeCapabilities({}), { engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'] });
  assert.equal(caps.hasCapability({}, 'xray', 'ws_tls'), true);
  assert.equal(caps.hasCapability({}, 'ha', 'ssh'), false);
});

test('capability normalization rejects unknown and inconsistent modes', () => {
  assert.throws(() => caps.normalizeCapabilities({ engine_types: ['ha'], protocols: ['bogus'], transport_modes: ['ssh'] }), /Unsupported worker protocol/);
  assert.throws(() => caps.normalizeCapabilities({ engine_types: ['xray'], protocols: ['vless'], transport_modes: ['dns_tunnel'] }), /dns_tunnel requires/);
  assert.deepEqual(caps.normalizeCapabilities({ engine_types: ['ha'], protocols: ['ssh'], transport_modes: ['ssh'] }).transport_modes, ['ssh']);
  const all = caps.normalizeCapabilities({ engine_types: ['ha'], protocols: ['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel'], transport_modes: ['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel'] });
  assert.equal(all.transport_modes.length, 4);
});

test('worker registration stores the actual advertised capability set', async () => {
  const h = createHarness();
  const body = { host: 'za-worker.example', port: 443, ws_path: '/_monarch', client_uuid: '11111111-2222-3333-4444-555555555555', engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'], name: 'ZA worker' };
  const result = await h.run('post', '/internal/workers/register', { headers: h.sign('za-1', body), workerId: 'za-1', body });
  assert.equal(result.code, 200);
  assert.deepEqual(result.body.capabilities, { engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'] });
  const insert = h.calls.find(c => /insert into tunnel_workers/.test(c.sql));
  assert.ok(insert);
  assert.equal(insert.params[8], '["xray"]');
  assert.equal(insert.params[10], '["ws_tls"]');
});

test('worker registration rejects claiming unsupported transports', async () => {
  const h = createHarness();
  const body = { host: 'za-worker.example', port: 443, ws_path: '/x', client_uuid: '11111111-2222-3333-4444-555555555555', engine_types: ['xray'], protocols: ['vless'], transport_modes: ['dns_tunnel'] };
  const result = await h.run('post', '/internal/workers/register', { headers: h.sign('za-1', body), workerId: 'za-1', body });
  assert.equal(result.code, 400);
  assert.match(result.body.error, /dns_tunnel requires/);
});

test('Xray provisioning remains limited to a live worker advertising VLESS WebSocket TLS', async () => {
  const worker = { id: 'za-1', name: 'ZA worker', host: 'za-worker.example', port: 443, ws_path: '/secret', client_uuid: '11111111-2222-3333-4444-555555555555', last_seen: new Date(), enabled: true, engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'] };
  const h = createHarness(worker);
  const result = await h.run('post', '/admin/workers/:id/provision', { params: { id: 'za-1' }, body: { server_id: 'za-1-jhb', name: 'Johannesburg', city: 'Johannesburg', country: 'South Africa' } });
  assert.equal(result.code, 200);
  assert.equal(result.body.transport_mode, 'ws_tls');
  assert.ok(h.calls.some(c => /update servers set engine_type='xray'/.test(c.sql)));
});

test('HA provisioning fails closed until both the Android runtime and worker endpoint are advertised', async () => {
  const worker = { id: 'ha-1', name: 'HA worker', host: 'ha.example', port: 443, ws_path: '', client_uuid: '', last_seen: new Date(), enabled: true, engine_types: ['ha'], protocols: ['ssh'], transport_modes: ['ssh'], metadata: { service_ports: { ssh: 2222 } } };
  const h = createHarness(worker);
  const config = { mode: 'ssh', host: 'ha.example', port: 2222, username: 'u', password: 'p', host_key_sha256: 'SHA256:' + 'A'.repeat(43) };
  const result = await h.run('post', '/admin/workers/:id/provision', { params: { id: 'ha-1' }, body: { engine_type: 'ha', transport_mode: 'ssh', config, server_id: 'ha-jhb', name: 'HA Johannesburg', city: 'Johannesburg', country: 'South Africa' } });
  assert.equal(result.code, 409);
  assert.match(result.body.error, /no enabled ssh client runtime/);
  assert.equal(h.calls.some(c => /insert into servers/.test(c.sql)), false);
});
