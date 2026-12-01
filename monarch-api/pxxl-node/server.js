/* Monarch VPN node for a Pxxl web service. Pxxl terminates TLS; this listens on $PORT,
   answers the health check and passes WebSocket upgrades on the secret path to Xray (VLESS). */
const http = require('http'), net = require('net'), fs = require('fs'), { spawn } = require('child_process');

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

if (require.main === module) {
  const { VLESS_UUID: uuid, WS_PATH: path, PORT = '8080', XRAY_BIN = '/usr/local/bin/xray' } = process.env;
  let alive = false;
  /* Before the variables are set (the first deploy) only the health page runs. */
  if (uuid && path) {
    fs.writeFileSync('/tmp/xray.json', JSON.stringify(xrayConfig(uuid, path, 10000)), { mode: 0o600 });
    const x = spawn(XRAY_BIN, ['run', '-c', '/tmp/xray.json'], { stdio: 'inherit' });
    x.on('error', e => { console.error('Xray could not start:', e.message); process.exit(1); });
    x.on('exit', c => { console.error('Xray stopped', c); process.exit(1); });
    const check = setInterval(() => { const s = net.connect(10000, '127.0.0.1', () => { alive = true; s.destroy(); clearInterval(check); }); s.on('error', () => {}); }, 300);
  } else { alive = true; console.warn('VLESS_UUID and WS_PATH are not set: VPN service is not running'); }
  front({ path: path || '/disabled', upstreamPort: 10000, isAlive: () => alive }).listen(+PORT, '0.0.0.0', () => console.log('Node listening on ' + PORT));
}
module.exports = { front, xrayConfig };
