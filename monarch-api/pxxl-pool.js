/* Self-registering pxxl worker pool.
 * Workers are pre-deployed services. Provision claims an available worker;
 * it does not create pxxl infrastructure unless a provider API is added later.
 */
const crypto = require('crypto');
const { URL } = require('url');

function text(v, max = 200) { return String(v == null ? '' : v).trim().slice(0, max); }
function slug(v) { return text(v, 80).toLowerCase().replace(/[^a-z0-9_-]+/g, '-'); }
function bodyForSignature(timestamp, body) { return `${timestamp}\n${JSON.stringify(body || {})}`; }
function signature(secret, timestamp, body) {
  return crypto.createHmac('sha256', secret).update(bodyForSignature(timestamp, body)).digest('hex');
}
function verifyWorker(req, secret) {
  if (!secret) return false;
  const id = text(req.headers['x-worker-id'], 100);
  const ts = Number(req.headers['x-worker-timestamp']);
  const sig = text(req.headers['x-worker-signature'], 128);
  if (!id || !Number.isFinite(ts) || Math.abs(Date.now() - ts) > 5 * 60 * 1000 || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  const expected = signature(secret, ts, req.body);
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
}
function vlessWsUri({ uuid, host, port = 443, path, name }) {
  const u = new URL(`vless://${uuid}@${host}:${port}`);
  u.searchParams.set('encryption', 'none');
  u.searchParams.set('security', 'tls');
  u.searchParams.set('type', 'ws');
  u.searchParams.set('path', path);
  u.searchParams.set('host', host);
  u.hash = name || 'Monarch';
  return u.toString();
}

module.exports = function installPool({ app, q, admin, auth, rank, RANK }) {
  const secret = process.env.WORKER_SHARED_SECRET || '';
  const adminOnly = (req, res, next) => admin(req, res, next);
  const workerAuth = (req, res, next) => {
    if (!verifyWorker(req, secret)) return res.status(401).json({ error: 'Invalid worker signature' });
    req.workerId = text(req.headers['x-worker-id'], 100);
    next();
  };

  app.post('/internal/workers/register', workerAuth, async (req, res) => {
    const b = req.body || {}, id = req.workerId;
    const host = text(b.host, 253), wsPath = text(b.ws_path || b.path, 160);
    const uuid = text(b.client_uuid || b.uuid, 80);
    if (!host || !wsPath || !uuid || !/^\//.test(wsPath) || !/^[0-9a-f-]{32,}$/i.test(uuid)) return res.status(400).json({ error: 'host, ws_path and client_uuid are required' });
    await q(`insert into tunnel_workers(id,name,host,port,ws_path,client_uuid,location_id,state,enabled,last_seen,metadata)
      values($1,$2,$3,$4,$5,$6,$7,'available',true,now(),$8)
      on conflict(id) do update set name=$2,host=$3,port=$4,ws_path=$5,client_uuid=$6,location_id=$7,state='available',enabled=true,last_seen=now(),metadata=$8`,
      [id, text(b.name || id), host, Math.max(1, Math.min(65535, Number(b.port) || 443)), wsPath, uuid, text(b.location_id, 120) || null, b.metadata || {}]);
    res.json({ ok: true, worker_id: id, heartbeat_seconds: 30 });
  });

  app.post('/internal/workers/:id/heartbeat', workerAuth, async (req, res) => {
    if (req.params.id !== req.workerId) return res.status(403).json({ error: 'Worker identity mismatch' });
    const [row] = await q('update tunnel_workers set last_seen=now(),metadata=coalesce($2,metadata) where id=$1 and enabled returning id,state', [req.workerId, req.body && req.body.metadata ? req.body.metadata : null]);
    if (!row) return res.status(404).json({ error: 'Worker is not registered' });
    res.json({ ok: true, state: row.state });
  });

  app.get('/admin/workers', adminOnly, async (req, res) => {
    const rows = await q(`select id,name,host,port,ws_path,location_id,state,enabled,last_seen,created_at,metadata,
      (last_seen is not null and last_seen > now()-interval '2 minutes') as alive
      from tunnel_workers order by name,id`);
    res.json(rows);
  });

  app.post('/admin/workers/:id/provision', adminOnly, async (req, res) => {
    const b = req.body || {};
    const [w] = await q('select * from tunnel_workers where id=$1 and enabled=true', [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found or disabled' });
    if (!w.last_seen || Date.now() - new Date(w.last_seen).getTime() > 2 * 60 * 1000) return res.status(409).json({ error: 'Worker is not online' });
    const id = slug(b.server_id || b.id || `${b.city || w.location_id || w.id}-${w.id}`);
    const name = text(b.name || w.name || id, 120), city = text(b.city, 80), country = text(b.country, 80);
    if (!id || !city || !country) return res.status(400).json({ error: 'server_id, city and country are required' });
    const cfg = vlessWsUri({ uuid: w.client_uuid, host: w.host, port: w.port, path: w.ws_path, name });
    const tier = RANK[b.tier] ? b.tier : 'standard';
    await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config)
      values($1,$2,$3,$4,'vless',$5,$6,$7,true,$8)
      on conflict(id) do update set name=$2,country=$3,city=$4,protocol='vless',tier=$5,priority=$6,network_id=$7,enabled=true,config=$8,online=null,checked_at=null`,
      [id, name, country, city, tier, Number(b.priority) || 100, b.network_id ? slug(b.network_id) : null, cfg]);
    await q('update tunnel_workers set state=$2,location_id=$3 where id=$1', [w.id, 'claimed', id]);
    res.json({ ok: true, server_id: id, worker_id: w.id, protocol: 'vless-ws-tls', host: w.host, port: w.port });
  });

  app.post('/admin/workers/:id/start', adminOnly, async (req, res) => {
    const [w] = await q('update tunnel_workers set enabled=true,state=case when state=\'stopped\' then \'available\' else state end where id=$1 returning id,state,enabled', [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found' });
    res.json({ ok: true, ...w, note: 'The worker process is controlled by pxxl.app; this flag enables it in Monarch.' });
  });
  app.post('/admin/workers/:id/stop', adminOnly, async (req, res) => {
    const [w] = await q('update tunnel_workers set state=\'stopped\',enabled=false where id=$1 returning id,state,enabled', [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found' });
    res.json({ ok: true, ...w, note: 'The worker process is controlled by pxxl.app; remove or stop the pxxl service for a hard stop.' });
  });

  app.get('/api/v1/vpn/worker-profile/:id', auth, async (req, res) => {
    const [w] = await q("select * from tunnel_workers where id=$1 and enabled=true and state='claimed' and last_seen>now()-interval '2 minutes'", [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Tunnel worker is unavailable' });
    res.json({ protocol: 'vless', transport: 'ws', security: 'tls', uri: vlessWsUri({ uuid: w.client_uuid, host: w.host, port: w.port, path: w.ws_path, name: w.name }) });
  });
};
module.exports.vlessWsUri = vlessWsUri;
module.exports.signature = signature;
