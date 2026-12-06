/* Self-registering PXXL worker pool.
 * Worker claims are capability-gated: a catalogue server is provisioned only
 * when both the deployed worker and the configured client runtime support it.
 */
const crypto = require('crypto');
const { URL } = require('url');
const { normalizeCapabilities, hasCapability } = require('./lib/worker-capabilities');
const { parseHaConfig } = require('./vpn');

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
function clientRuntimeModes() {
  return new Set(String(process.env.HA_CLIENT_RUNTIME_MODES || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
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
    let caps;
    try { caps = normalizeCapabilities(b); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    const host = text(b.host, 253), wsPath = text(b.ws_path || b.path, 160), uuid = text(b.client_uuid || b.uuid, 80);
    const hasXray = caps.engine_types.includes('xray');
    const port = Number(b.port) || 443;
    if (!host || /[\s/@?#]/.test(host) || host.length > 253 || !Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ error: 'A valid worker host and port are required' });
    }
    if (hasXray && (!wsPath.startsWith('/') || !uuid || !/^[0-9a-f-]{32,}$/i.test(uuid))) {
      return res.status(400).json({ error: 'Xray workers require ws_path and client_uuid' });
    }
    const metadata = { ...(b.metadata && typeof b.metadata === 'object' ? b.metadata : {}), ...caps, worker_version: text(b.worker_version, 40) || 'unknown' };
    await q(`insert into tunnel_workers(id,name,host,port,ws_path,client_uuid,location_id,state,enabled,last_seen,metadata,engine_types,protocols,transport_modes)
      values($1,$2,$3,$4,$5,$6,$7,'available',true,now(),$8,$9::jsonb,$10::jsonb,$11::jsonb)
      on conflict(id) do update set name=$2,host=$3,port=$4,ws_path=$5,client_uuid=$6,location_id=$7,state='available',enabled=true,last_seen=now(),metadata=$8,engine_types=$9::jsonb,protocols=$10::jsonb,transport_modes=$11::jsonb`,
      [id, text(b.name || id), host, port, hasXray ? wsPath : '', hasXray ? uuid : '', text(b.location_id, 120) || null,
        metadata, JSON.stringify(caps.engine_types), JSON.stringify(caps.protocols), JSON.stringify(caps.transport_modes)]);
    res.json({ ok: true, worker_id: id, capabilities: caps, heartbeat_seconds: 30 });
  });

  app.post('/internal/workers/:id/heartbeat', workerAuth, async (req, res) => {
    if (req.params.id !== req.workerId) return res.status(403).json({ error: 'Worker identity mismatch' });
    const b = req.body || {};
    let caps = null;
    if (['engine_types', 'protocols', 'transport_modes'].some(k => b[k] !== undefined)) {
      try { caps = normalizeCapabilities(b, { legacyDefault: false }); }
      catch (e) { return res.status(400).json({ error: e.message }); }
    }
    const metadata = b.metadata && typeof b.metadata === 'object' ? b.metadata : null;
    const [row] = await q(`update tunnel_workers set last_seen=now(),
      metadata=case when $2::jsonb is null then metadata else metadata || $2::jsonb end,
      engine_types=coalesce($3::jsonb,engine_types),protocols=coalesce($4::jsonb,protocols),transport_modes=coalesce($5::jsonb,transport_modes)
      where id=$1 and enabled returning id,state`, [req.workerId, metadata ? JSON.stringify(metadata) : null,
      caps ? JSON.stringify(caps.engine_types) : null, caps ? JSON.stringify(caps.protocols) : null, caps ? JSON.stringify(caps.transport_modes) : null]);
    if (!row) return res.status(404).json({ error: 'Worker is not registered or is disabled' });
    res.json({ ok: true, state: row.state });
  });

  app.get('/admin/workers', adminOnly, async (req, res) => {
    const rows = await q(`select id,name,host,port,ws_path,location_id,state,enabled,last_seen,created_at,metadata,engine_types,protocols,transport_modes,
      (last_seen is not null and last_seen > now()-interval '2 minutes') as alive
      from tunnel_workers order by name,id`);
    res.json(rows);
  });

  app.post('/admin/workers/:id/provision', adminOnly, async (req, res) => {
    const b = req.body || {};
    const [w] = await q('select * from tunnel_workers where id=$1 and enabled=true', [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found or disabled' });
    if (!w.last_seen || Date.now() - new Date(w.last_seen).getTime() > 2 * 60 * 1000) return res.status(409).json({ error: 'Worker is not online' });
    const engineType = text(b.engine_type || 'xray', 20).toLowerCase();
    const transportMode = text(b.transport_mode || 'ws_tls', 40).toLowerCase();
    let caps;
    try { caps = normalizeCapabilities({ engine_types: w.engine_types, protocols: w.protocols, transport_modes: w.transport_modes }, { legacyDefault: true }); }
    catch { return res.status(409).json({ error: 'Worker capability record is invalid; re-register the worker' }); }
    if (!hasCapability(caps, engineType, transportMode)) {
      return res.status(409).json({ error: `Worker does not advertise ${engineType}/${transportMode}` });
    }
    if (!w.last_seen || Date.now() - new Date(w.last_seen).getTime() > 2 * 60 * 1000) return res.status(409).json({ error: 'Worker is not online' });
    const id = slug(b.server_id || b.id || `${b.city || w.location_id || w.id}-${w.id}`);
    const name = text(b.name || w.name || id, 120), city = text(b.city, 80), country = text(b.country, 80);
    if (!id || !city || !country) return res.status(400).json({ error: 'server_id, city and country are required' });
    const tier = RANK[b.tier] ? b.tier : 'standard';
    if (engineType === 'xray') {
      if (!caps.protocols.includes('vless') || !w.client_uuid || !w.ws_path) return res.status(409).json({ error: 'This worker has no VLESS/WebSocket profile' });
      const cfg = vlessWsUri({ uuid: w.client_uuid, host: w.host, port: w.port, path: w.ws_path, name });
      await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config)
        values($1,$2,$3,$4,'vless',$5,$6,$7,true,$8)
        on conflict(id) do update set name=$2,country=$3,city=$4,protocol='vless',tier=$5,priority=$6,network_id=$7,enabled=true,config=$8,online=null,checked_at=null`,
        [id, name, country, city, tier, Number(b.priority) || 100, b.network_id ? slug(b.network_id) : null, cfg]);
      await q("update servers set engine_type='xray',transport_mode='ws_tls',worker_id=$2 where id=$1", [id, w.id]);
      await q('update tunnel_workers set state=$2,location_id=$3 where id=$1', [w.id, 'claimed', id]);
      return res.json({ ok: true, server_id: id, worker_id: w.id, engine_type: 'xray', transport_mode: 'ws_tls', protocol: 'vless-ws-tls', host: w.host, port: w.port });
    }

    if (engineType !== 'ha') return res.status(400).json({ error: 'Unsupported engine type' });
    if (!clientRuntimeModes().has(transportMode)) {
      return res.status(409).json({ error: `The Monarch Android build has no enabled ${transportMode} client runtime` });
    }
    const ha = parseHaConfig(typeof b.config === 'string' ? b.config : JSON.stringify(b.config || {}));
    if (!ha || ha.mode !== transportMode) return res.status(400).json({ error: 'A valid HA profile matching the selected transport mode is required' });
    const advertisedPorts = w.metadata && w.metadata.service_ports && w.metadata.service_ports[transportMode];
    if (!Number.isInteger(Number(advertisedPorts)) || Number(advertisedPorts) !== ha.port || ha.host.toLowerCase() !== String(w.host).toLowerCase()) {
      return res.status(409).json({ error: 'HA profile endpoint must match the worker host and its advertised service port' });
    }
    await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config,engine_type,transport_mode,worker_id)
      values($1,$2,$3,$4,$5,$6,$7,$8,true,$9,'ha',$10,$11)
      on conflict(id) do update set name=$2,country=$3,city=$4,protocol=$5,tier=$6,priority=$7,network_id=$8,enabled=true,config=$9,engine_type='ha',transport_mode=$10,worker_id=$11,online=null,checked_at=null`,
      [id, name, country, city, transportMode, tier, Number(b.priority) || 100, b.network_id ? slug(b.network_id) : null, JSON.stringify(ha), transportMode, w.id]);
    await q('update tunnel_workers set state=$2,location_id=$3 where id=$1', [w.id, 'claimed', id]);
    res.json({ ok: true, server_id: id, worker_id: w.id, engine_type: 'ha', transport_mode: transportMode, protocol: transportMode, host: ha.host, port: ha.port });
  });

  app.post('/admin/workers/:id/start', adminOnly, async (req, res) => {
    const [w] = await q("update tunnel_workers set enabled=true,state=case when state='stopped' then 'available' else state end where id=$1 returning id,state,enabled", [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found' });
    res.json({ ok: true, ...w, note: 'The worker process is controlled by pxxl.app; this flag enables it in Monarch.' });
  });
  app.post('/admin/workers/:id/stop', adminOnly, async (req, res) => {
    const [w] = await q("update tunnel_workers set state='stopped',enabled=false where id=$1 returning id,state,enabled", [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Worker not found' });
    res.json({ ok: true, ...w, note: 'The worker process is controlled by pxxl.app; remove or stop the pxxl service for a hard stop.' });
  });

  app.get('/api/v1/vpn/worker-profile/:id', auth, async (req, res) => {
    const [w] = await q("select * from tunnel_workers where id=$1 and enabled=true and state='claimed' and last_seen>now()-interval '2 minutes'", [req.params.id]);
    if (!w) return res.status(404).json({ error: 'Tunnel worker is unavailable' });
    if (!hasCapability({ engine_types: w.engine_types, protocols: w.protocols, transport_modes: w.transport_modes }, 'xray', 'ws_tls') || !w.client_uuid || !w.ws_path) {
      return res.status(409).json({ error: 'This worker does not have an Xray/VLESS profile' });
    }
    res.json({ protocol: 'vless', transport: 'ws', security: 'tls', uri: vlessWsUri({ uuid: w.client_uuid, host: w.host, port: w.port, path: w.ws_path, name: w.name }) });
  });
};
module.exports.vlessWsUri = vlessWsUri;
module.exports.signature = signature;
module.exports.verifyWorker = verifyWorker;
