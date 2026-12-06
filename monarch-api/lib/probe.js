/* End-to-end health check: signs in to the VPN service and fetches a page THROUGH it.
   A server is "online" only if an HTTP reply comes back through the tunnel. An open port or a
   working website is never enough. Supports VLESS and Trojan over TCP or WebSocket, with or
   without TLS. Anything else is reported as "unknown" (not checked). */
const net = require('net'), tls = require('tls'), crypto = require('crypto');

function parseTarget(config) {
  const raw = String(config || '').trim();
  if (!/^(vless|trojan):\/\//i.test(raw)) return null;
  let u; try { u = new URL(raw); } catch { return null; }
  const kind = u.protocol.slice(0, -1).toLowerCase(), p = u.searchParams;
  const network = (p.get('type') || 'tcp').toLowerCase();
  const security = (p.get('security') || (kind === 'trojan' ? 'tls' : 'none')).toLowerCase();
  if (!['tcp', 'ws'].includes(network) || !['none', 'tls'].includes(security) || p.get('flow')) return null;
  const host = u.hostname.replace(/^\[|\]$/g, ''), user = decodeURIComponent(u.username);
  if (!host || !user) return null;
  if (kind === 'vless' && !/^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i.test(user)) return null;
  return {
    kind, user, host, port: Number(u.port || 443), network, tls: security === 'tls',
    sni: p.get('sni') || host, wsHost: p.get('host') || p.get('sni') || host, path: p.get('path') || '/',
    insecure: ['1', 'true'].includes(p.get('allowInsecure') || p.get('insecure') || ''),
  };
}

/* First bytes sent to the proxy: who we are and where we want to go. */
function proxyHeader(t, host, port) {
  const h = Buffer.from(host, 'ascii'), pb = Buffer.from([port >> 8, port & 255]);
  if (t.kind === 'vless') {
    return Buffer.concat([Buffer.from([0]), Buffer.from(t.user.replace(/-/g, ''), 'hex'), Buffer.from([0, 1]), pb, Buffer.from([2, h.length]), h]);
  }
  const hash = crypto.createHash('sha224').update(t.user).digest('hex');
  return Buffer.concat([Buffer.from(hash + '\r\n'), Buffer.from([1, 3, h.length]), h, pb, Buffer.from('\r\n')]);
}

function wsFrame(payload, opcode = 2) {
  const mask = crypto.randomBytes(4), n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, 0x80 | n]) : Buffer.from([0x80 | opcode, 0x80 | 126, n >> 8, n & 255]);
  const body = Buffer.from(payload);
  for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

/* Returns the payload of complete server frames and the bytes left over. */
function wsDecode(buf) {
  const out = []; let closed = false;
  while (buf.length >= 2) {
    const op = buf[0] & 15; let n = buf[1] & 127, o = 2;
    if (n === 126) { if (buf.length < 4) break; n = buf.readUInt16BE(2); o = 4; }
    else if (n === 127) { if (buf.length < 10) break; n = Number(buf.readBigUInt64BE(2)); o = 10; }
    if (n > 1 << 20) { closed = true; break; }
    if (buf.length < o + n) break;
    if (op === 8) closed = true; else if (op <= 2) out.push(buf.subarray(o, o + n));
    buf = buf.subarray(o + n);
  }
  return { data: Buffer.concat(out), rest: buf, closed };
}

function probe(config, { target = { host: 'www.cloudflare.com', port: 80, path: '/cdn-cgi/trace' }, timeoutMs = 10000 } = {}) {
  const t = parseTarget(config);
  if (!t) return Promise.resolve({ status: 'unknown', reason: 'This protocol or transport cannot be checked yet' });
  return new Promise(resolve => {
    const started = Date.now();
    let done = false, sock, timer, raw = Buffer.alloc(0), reply = Buffer.alloc(0), upgraded = t.network !== 'ws', skip = null;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); if (sock) sock.destroy(); resolve(r); };
    const offline = reason => finish({ status: 'offline', reason });
    const judge = final => {
      const s = reply.toString('latin1');
      if (s.length >= 12 && !s.startsWith('HTTP/')) return offline('The reply through the server was not valid');
      const end = s.indexOf('\r\n\r\n');
      if (end < 0) return final && offline('The server closed the connection without passing traffic');
      const loc = s.match(/(?:^|\n)loc=([A-Z]{2})\r?(?:\n|$)/);
      /* wait briefly for the body, which carries the exit country */
      if (!loc && !final) { clearTimeout(timer); timer = setTimeout(() => judge(true), 700); return; }
      finish({ status: 'online', latencyMs: Date.now() - started, exitCountry: loc ? loc[1].toLowerCase() : '' });
    };
    const consume = data => {
      if (!data.length) return;
      reply = Buffer.concat([reply, data]);
      if (reply.length > 65536) return offline('The reply was too large');
      if (t.kind === 'vless') {
        if (skip === null) { if (reply.length < 2) return; if (reply[0] !== 0) return offline('This is not a VLESS service'); skip = 2 + reply[1]; }
        if (reply.length < skip) return;
        reply = reply.subarray(skip); skip = 0;
      }
      judge(false);
    };
    const hello = () => Buffer.concat([proxyHeader(t, target.host, target.port),
      Buffer.from(`GET ${target.path} HTTP/1.1\r\nHost: ${target.host}\r\nUser-Agent: monarch-health\r\nConnection: close\r\n\r\n`)]);
    const onConnect = () => {
      if (t.network === 'ws') {
        if (/[\r\n]/.test(t.path + t.wsHost)) return offline('Invalid path or host');
        sock.write(`GET ${t.path.startsWith('/') ? t.path : '/' + t.path} HTTP/1.1\r\nHost: ${t.wsHost}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      } else sock.write(hello());
    };
    timer = setTimeout(() => offline('Timed out'), timeoutMs);
    try {
      sock = t.tls
        ? tls.connect({ host: t.host, port: t.port, servername: net.isIP(t.sni) ? undefined : t.sni, rejectUnauthorized: !t.insecure, ALPNProtocols: ['http/1.1'] }, onConnect)
        : net.connect({ host: t.host, port: t.port }, onConnect);
    } catch (e) { return offline(e.code || e.message); }
    sock.on('error', e => offline(e.code || e.message));
    sock.on('close', () => { if (!done) judge(true); if (!done) offline('Connection closed'); });
    sock.on('data', chunk => {
      if (t.network !== 'ws') return consume(chunk);
      raw = Buffer.concat([raw, chunk]);
      if (!upgraded) {
        const end = raw.indexOf('\r\n\r\n');
        if (end < 0) { if (raw.length > 16384) offline('Invalid reply'); return; }
        const line = raw.subarray(0, raw.indexOf('\r\n')).toString();
        if (!/^HTTP\/1\.[01] 101/.test(line)) return offline('WebSocket was refused (' + line.slice(9, 40) + ')');
        upgraded = true; raw = raw.subarray(end + 4);
        sock.write(wsFrame(hello()));
      }
      const f = wsDecode(raw); raw = f.rest;
      consume(f.data);
      if (f.closed && !done) { judge(true); if (!done) offline('The server closed the connection'); }
    });
  });
}
module.exports = { probe, parseTarget, proxyHeader, wsFrame, wsDecode };
