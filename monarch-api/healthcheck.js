/* Real TCP health checks for every server, run on a timer. No fake/simulated status --
   a server is "online" only if a real TCP connection to its host:port succeeds. */
const net = require('net');
const { URL } = require('url');

function hostPortOf(config) {
  const raw = String(config || '').trim();
  try {
    if (raw.startsWith('{')) {
      const obj = JSON.parse(raw);
      const ob = (obj.outbounds || [])[0];
      const v = ob && ob.settings && (ob.settings.vnext || ob.settings.servers || [])[0];
      if (v) return { host: v.address, port: v.port };
      return null;
    }
    if (/^(vless|vmess|trojan):\/\//i.test(raw)) {
      const u = new URL(raw);
      return { host: u.hostname, port: +u.port || 443 };
    }
    if (raw.startsWith('ss://')) {
      const body = raw.slice(5).split('#')[0];
      const hp = body.includes('@') ? body.split('@')[1] : null;
      if (hp) return { host: hp.split(':')[0], port: +hp.split(':')[1] || 443 };
      return null;
    }
  } catch { return null; }
  return null;
}

function tcpCheck(host, port, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!host || !port) return resolve(false);
    const sock = net.createConnection({ host, port, timeout: timeoutMs });
    const done = (ok) => { try { sock.destroy(); } catch {} resolve(ok); };
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
  });
}

/* status: {serverId: {online: bool, checkedAt: iso}} kept in memory + mirrored to DB */
function startHealthLoop(q, intervalMs = 120000) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const rows = await q('select id,config from servers where enabled');
      for (const r of rows) {
        const hp = hostPortOf(r.config);
        const online = hp ? await tcpCheck(hp.host, hp.port) : false;
        await q('update servers set online=$1,checked_at=now() where id=$2', [online, r.id]);
      }
    } catch (e) { console.error('healthcheck', e.message); }
    running = false;
  }
  tick();
  return setInterval(tick, intervalMs);
}

module.exports = { startHealthLoop, tcpCheck, hostPortOf };
