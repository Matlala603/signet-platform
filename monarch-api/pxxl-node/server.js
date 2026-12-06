/* Monarch VPN node for a Pxxl web service. Pxxl terminates TLS; this listens on $PORT,
   answers the health check and passes WebSocket upgrades on the secret path to Xray (VLESS). */
const http = require('http'), net = require('net'), fs = require('fs'), crypto = require('crypto'), { spawn } = require('child_process');

function xrayConfig(uuid, path, port) {
  return { log: { loglevel: 'warning', access: 'none' },
    inbounds: [{ listen: '127.0.0.1', port, protocol: 'vless', settings: { clients: [{ id: uuid }], decryption: 'none' }, streamSettings: { network: 'ws', wsSettings: { path } } }],
    outbounds: [{ tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }],
    /* members must not reach the host's private network */
    routing: { domainStrategy: 'IPIfNonMatch', rules: [{ type: 'field', ip: ['geoip:private'], outboundTag: 'block' }] } };
}

function front({ path, upstreamPort, isAlive }) {
  const server = http.createServer((req, res) => {
    const ok = isAlive();
    if (req.url === '/' || req.url === '/health') { res.writeHead(ok ? 200 : 503, { 'Content-Type': 'text/plain' }); return res.end(ok ? 'ok' : 'starting'); }
    res.writeHead(404); res.end();
  });
  server.on('upgrade', (req, client, head) => {
    if (req.url.split('?')[0] !== path) return client.destroy();
    const up = net.connect(upstreamPort, '127.0.0.1', () => {
      let h = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (let i = 0; i < req.rawHeaders.length; i += 2) h += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
      up.write(h + '\r\n'); if (head.length) up.write(head);
      client.pipe(up).pipe(client);
      client.on('end', () => client.end()); up.on('end', () => up.end());
    });
    up.on('error', () => client.destroy()); client.on('error', () => up.destroy());
    up.on('close', () => client.destroy()); client.on('close', () => up.destroy());
  });
  return server;
}

function workerSignature(secret, timestamp, body) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}\n${JSON.stringify(body || {})}`).digest('hex');
}
async function notify(base, id, secret, kind, body) {
  if (!base || !id || !secret) return false;
  const timestamp = Date.now();
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}/internal/workers/${kind === 'register' ? 'register' : `${encodeURIComponent(id)}/heartbeat`}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-worker-id': id, 'x-worker-timestamp': String(timestamp), 'x-worker-signature': workerSignature(secret, timestamp, body) },
      body: JSON.stringify(body || {})
    });
    if (!response.ok) console.error(`backend ${kind} failed:`, response.status, await response.text().catch(() => ''));
    return response.ok;
  } catch (e) { console.error('backend notify failed:', e.message); return false; }
}

if (require.main === module) {
  const { VLESS_UUID: uuid, WS_PATH: path = '/_monarch_ws', PORT = '8080', XRAY_BIN = '/usr/local/bin/xray', ADMIN_BASE_URL, WORKER_SHARED_SECRET, WORKER_ID = crypto.randomUUID(), PUBLIC_HOST, PUBLIC_PORT = '443', WORKER_NAME, LOCATION_ID } = process.env;
  let alive = false;
  /* Before the variables are set (the first deploy) only the health page runs. */
  if (uuid && path) {
    fs.writeFileSync('/tmp/xray.json', JSON.stringify(xrayConfig(uuid, path, 10000)), { mode: 0o600 });
    const x = spawn(XRAY_BIN, ['run', '-c', '/tmp/xray.json'], { stdio: 'inherit' });
    x.on('error', e => { console.error('Xray could not start:', e.message); process.exit(1); });
    x.on('exit', c => { console.error('Xray stopped', c); process.exit(1); });
    const check = setInterval(() => { const s = net.connect(10000, '127.0.0.1', () => { alive = true; s.destroy(); clearInterval(check); }); s.on('error', () => {}); }, 300);
  } else { alive = true; console.warn('VLESS_UUID and WS_PATH are not set: VPN service is not running'); }
  front({ path: path || '/disabled', upstreamPort: 10000, isAlive: () => alive }).listen(+PORT, '0.0.0.0', async () => {
    console.log('Node listening on ' + PORT);
    if (ADMIN_BASE_URL && PUBLIC_HOST && uuid && WORKER_SHARED_SECRET) {
      const capabilities = { engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'], worker_version: '1.1.0' };
      const identity = { name: WORKER_NAME || WORKER_ID, host: PUBLIC_HOST, port: +PUBLIC_PORT, ws_path: path, client_uuid: uuid, location_id: LOCATION_ID || null };
      await notify(ADMIN_BASE_URL, WORKER_ID, WORKER_SHARED_SECRET, 'register', { ...identity, ...capabilities, metadata: { alive, services: { xray_vless_ws_tls: alive } } });
      setInterval(async () => {
        const body = { ...capabilities, metadata: { alive, services: { xray_vless_ws_tls: alive } } };
        const ok = await notify(ADMIN_BASE_URL, WORKER_ID, WORKER_SHARED_SECRET, 'heartbeat', body);
        if (!ok) await notify(ADMIN_BASE_URL, WORKER_ID, WORKER_SHARED_SECRET, 'register', { ...identity, ...capabilities, metadata: body.metadata });
      }, 30000).unref();
    } else console.warn('Worker registration disabled: set ADMIN_BASE_URL, PUBLIC_HOST and WORKER_SHARED_SECRET');
  });
}
module.exports = { front, xrayConfig, workerSignature };
