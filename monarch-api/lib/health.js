/* Checks every published server on a schedule and stores the result. */
const { probe } = require('./probe');
const STALE_MS = 5 * 60 * 1000;

/* What clients are told. Old results are never presented as current. */
function publicStatus(row, now = Date.now()) {
  if (row.maintenance) return 'maintenance';
  if (!row.health_checked_at || now - new Date(row.health_checked_at).getTime() > STALE_MS) return 'unknown';
  return ['online', 'offline'].includes(row.health_status) ? row.health_status : 'unknown';
}

async function checkServer(q, row, probeFn = probe) {
  const r = await probeFn(row.config);
  /* "where config=$6" drops the result if the server was edited while it was being checked */
  await q(`update servers set health_status=$1,health_checked_at=now(),health_latency=$2,health_reason=$3,
      exit_country=coalesce(nullif($4,''),exit_country),
      first_online_at=case when $1='online' then coalesce(first_online_at,now()) else first_online_at end
    where id=$5 and config=$6`,
    [r.status, r.latencyMs || null, String(r.reason || '').slice(0, 200), r.exitCountry || '', row.id, row.config]);
  return r;
}

async function checkAll(q, probeFn = probe, parallel = 5) {
  const rows = await q('select id,config from servers where enabled and not maintenance');
  for (let i = 0; i < rows.length; i += parallel) {
    await Promise.all(rows.slice(i, i + parallel).map(r => checkServer(q, r, probeFn).catch(e => console.warn('Health check failed for', r.id, e.message))));
  }
  return rows.length;
}

function startMonitor(q, intervalMs = 60000) {
  let busy = false;
  const run = async () => { if (busy) return; busy = true; try { await checkAll(q); } catch (e) { console.warn('Health monitor:', e.message); } finally { busy = false; } };
  const t = setInterval(run, Math.max(15000, intervalMs)); t.unref(); run();
  return t;
}
module.exports = { publicStatus, checkServer, checkAll, startMonitor, STALE_MS };
