'use strict';
/* Backend TCP reachability only. An open socket is NOT tunnel/authentication verification. */
const net = require('net');
const { performance } = require('perf_hooks');
const { parseConfig } = require('./lib/tunnel-catalog');
const STALE_MS = 5 * 60 * 1000;
const measured = new Map();
function hostPortOf(config) {
  try { const { host, port } = parseConfig(config); return { host, port }; } catch { return null; }
}
function tcpProbe(host, port, timeoutMs = 4000) {
  return new Promise(resolve => {
    const started = performance.now();
    let socket, timer, finished = false;
    const done = online => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (socket) socket.destroy();
      resolve({ online, status: online ? 'online' : 'offline', latency_ms: online ? Math.max(0, Math.round(performance.now() - started)) : null,
        checked_at: new Date().toISOString(), health_check: 'tcp', tunnel_verified: false });
    };
    if (!host || !Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) return done(false);
    timer = setTimeout(() => done(false), timeoutMs);
    try {
      socket = net.createConnection({ host, port: Number(port) });
      socket.once('connect', () => done(true));
      socket.once('error', () => done(false));
      socket.once('close', () => done(false));
    } catch { done(false); }
  });
}
async function tcpCheck(host, port, timeoutMs) { return (await tcpProbe(host, port, timeoutMs)).online; }
function publicHealth(row, now = Date.now()) {
  const cached = measured.get(row.id);
  const result = cached && cached.config === row.config ? cached : row;
  const rawTime = result.checked_at || result.health_checked_at;
  const time = rawTime ? new Date(rawTime).getTime() : NaN;
  const fresh = Number.isFinite(time) && time <= now && now - time <= STALE_MS;
  const online = fresh ? (typeof result.online === 'boolean' ? result.online : result.health_status === 'online' ? true : result.health_status === 'offline' ? false : null) : null;
  const latency = Number(result.latency_ms);
  return { status: row.maintenance ? 'maintenance' : online === true ? 'online' : online === false ? 'offline' : 'unknown',
    online: row.maintenance ? null : online, latency_ms: !row.maintenance && online === true && result.latency_ms !== null && result.latency_ms !== undefined && Number.isFinite(latency) && latency >= 0 ? latency : null,
    checked_at: Number.isFinite(time) ? new Date(time).toISOString() : null,
    health_check: 'tcp', tunnel_verified: false };
}
async function checkServer(q, row, probe = tcpProbe) {
  const hp = hostPortOf(row.config);
  if (!hp) { measured.delete(row.id); return null; }
  const result = await probe(hp.host, hp.port);
  measured.set(row.id, { ...result, config: row.config });
  // No new schema is required. Latency stays in memory and is null after restart until rechecked.
  await q('update servers set online=$1,checked_at=now() where id=$2 and config=$3', [result.online, row.id, row.config]);
  return result;
}
function startHealthLoop(q, intervalMs = 120000) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {
      const rows = await q('select id,config from servers where enabled');
      const ids = new Set(rows.map(r => r.id));
      for (const id of measured.keys()) if (!ids.has(id)) measured.delete(id);
      for (let i = 0; i < rows.length; i += 5) {
        await Promise.all(rows.slice(i, i + 5).map(row => checkServer(q, row).catch(e => console.warn('healthcheck:', e.message))));
      }
    } catch (e) { console.warn('healthcheck:', e.message); } finally { running = false; }
  }
  const timer = setInterval(tick, Math.max(1000, intervalMs));
  timer.unref(); tick();
  return timer;
}
module.exports = { startHealthLoop, tcpCheck, tcpProbe, hostPortOf, publicHealth, checkServer, STALE_MS };
