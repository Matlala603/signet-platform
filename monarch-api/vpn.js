/* Monarch server catalog and admin routes. Public metadata never contains tunnel credentials. */
const { seal } = require('./crypto');
const { countryCode } = require('./lib/country');
const { parseConfig, validateServerConfig, applyOverrides, mergeLocations } = require('./lib/tunnel-catalog');
const { publicHealth, startHealthLoop } = require('./healthcheck');
function parseHaConfig(raw) {
  let c; try { c = JSON.parse(raw); } catch { return null; }
  const mode = String(c.mode || '').toLowerCase(), host = String(c.host || '').trim(), port = Number(c.port);
  if (!['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel'].includes(mode) || !host || host.length > 253 || /[\s/@?#]/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (['ssh', 'ssl_tls', 'http_payload'].includes(mode)) {
    if (!String(c.username || '').trim() || (!String(c.password || '') && !String(c.private_key || ''))) return null;
    const pin = String(c.host_key_sha256 || '').trim();
    if (!/^(?:[a-f0-9]{64}|SHA256:[A-Za-z0-9+/]{43}=?|[A-Za-z0-9+/]{43}=?)$/i.test(pin)) return null;
  }
  if (mode === 'ssl_tls' && (!String(c.sni || '').trim() || /[\s/@?#]/.test(String(c.sni)))) return null;
  if (mode === 'http_payload') {
    const payload = String(c.payload || '');
    const first = payload.split(/\[crlf\]|\\r\\n|\r?\n/i, 1)[0];
    if (payload.length > 8192 || /\u0000/.test(payload) || !/^(CONNECT|GET|POST|HEAD|OPTIONS|PUT)\s+\S+\s+HTTP\/1\.[01]$/i.test(first)) return null;
    if (!/(?:\[crlf\]\s*\[crlf\]|\\r\\n\s*\\r\\n|\r?\n\s*\r?\n)/i.test(payload)) return null;
  }
  if (mode === 'dns_tunnel' && (!String(c.domain || '').includes('.') || !String(c.public_key || '').trim())) return null;
  return { ...c, mode, host, port };
}
function describe(row) {
  let parsed = null, ha = null;
  if ((row.engine_type || 'xray') === 'ha') ha = parseHaConfig(row.config);
  else { try { parsed = parseConfig(row.config); } catch { parsed = null; } }
  const configured = !!(parsed || ha);
  return { parsed, ha, metadata: {
    id: row.id, name: row.name, country: row.country || '', country_code: countryCode(row.exit_country || row.country),
    city: row.city || '', protocol: parsed ? parsed.protocol : (ha ? ha.mode : String(row.protocol || '')), priority: row.priority,
    engine_type: row.engine_type || 'xray', transport_mode: row.transport_mode || (ha ? ha.mode : 'xray'), worker_id: row.worker_id || null,
    package_id: row.tier, network_id: row.network_id || null, enabled: true,
    configured, supported: configured && (row.engine_type || 'xray') === 'xray', maintenance: !!row.maintenance,
    ...publicHealth(row), ...((row.engine_type || 'xray') === 'ha' ? { status: 'engine_unavailable', online: false, latency_ms: null } : (!configured ? { status: 'unsupported', online: null, latency_ms: null } : {})),
  } };
}
function published(row) { return row.enabled !== false && !(row.source === 'pxxl' && !row.first_online_at); }
module.exports = ({ app, q, auth, admin, rank, RANK, healthLoop = true }) => {
  if (healthLoop) startHealthLoop(q);
  const get = async () => Object.fromEntries((await q('select * from settings')).map(r => [r.key, r.value]));
  const bump = () => q("insert into settings values('revision','1') on conflict(key) do update set value=(settings.value::bigint+1)::text");
  const slug = s => String(s).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const readRows = async () => (await q('select * from servers where enabled order by priority,name')).filter(published);
  const responseBase = s => ({ revision: +(s.revision || 1), issued_at: new Date().toISOString(), health_check: 'tcp', health_stale_after_ms: 300000, tunnel_verified: false });
  const prepare = (body, res) => {
    let config = typeof body.config === 'string' ? body.config.trim() : '';
    const engineType = String(body.engine_type || 'xray').toLowerCase();
    if (engineType === 'ha') {
      const ha = parseHaConfig(config);
      if (!ha) { res.status(400).json({ error: 'Invalid HA profile: check mode, host, port and mode-specific credentials' }); return null; }
      return { config: JSON.stringify(ha), parsed: null, engineType: 'ha', transportMode: ha.mode };
    }
    if (engineType !== 'xray') { res.status(400).json({ error: 'Unsupported engine type' }); return null; }
    let error = validateServerConfig(config);
    if (!error) {
      try { config = applyOverrides(config, body.sni, body.host); error = validateServerConfig(config); } catch (e) { error = e.message; }
    }
    // Reject unsupported labels too; 'standard' is the legacy display label, not an engine protocol.
    const label = String(body.protocol || '').trim().toLowerCase();
    const allowed = ['standard', 'vless', 'vmess', 'trojan', 'ss', 'shadowsocks', 'socks', 'socks5', 'http', 'xray', 'xray-json'];
    if (!error && label && !allowed.includes(label)) error = 'Unsupported protocol label; DNSTT, SSH and other unimplemented tunnels are not available';
    if (error) { res.status(400).json({ error }); return null; }
    return { config, parsed: parseConfig(config), engineType: 'xray', transportMode: parseConfig(config).network || 'tcp' };
  };
  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date() }));
  app.get('/api/info', async (req, res) => { const s = await get(); res.json({ about: s.about || '', support_contact: s.support_contact || '', maintenance: s.maintenance || '' }); });
  app.get('/api/v1/vpn/catalog', async (req, res) => {
    const s = await get();
    const servers = mergeLocations((await readRows()).map(row => describe(row).metadata));
    res.json({ ...responseBase(s), servers });
  });
  app.get('/api/v1/vpn/servers', auth, async (req, res) => {
    const s = await get(), userRank = Number(rank(req.user)), all = req.query?.all === '1';
    const nets = await q('select * from networks where enabled order by priority,name');
    const rows = await readRows();
    const servers = rows.map(row => {
      const { metadata, parsed, ha } = describe(row);
      const neededRank = RANK[row.tier];
      // Fail closed for unknown tiers or invalid membership ranks.
      const locked = !Number.isFinite(neededRank) || !Number.isFinite(userRank) || neededRank > userRank;
      const eligible = !locked && (parsed || ha) && !row.maintenance;
      return { ...metadata, locked, ...(eligible ? {
        endpoint_host: parsed ? parsed.host : ha.host, endpoint_port: parsed ? parsed.port : ha.port,
        blob: seal({ v: 1, name: row.name, country: row.country, city: row.city, protocol: parsed ? parsed.protocol : ha.mode, engine_type: row.engine_type || 'xray', transport_mode: row.transport_mode || (ha ? ha.mode : 'xray'), tier: row.tier, exp: null, note: '', config: row.config }).toString('base64'),
      } : {}) };
    });
    // Merge BEFORE filtering tiers so a real locked location cannot reappear as a free placeholder.
    const merged = mergeLocations(servers).filter(server => all || !server.locked);
    res.json({ ...responseBase(s), update_mode: s.update_mode === 'force' ? 'force' : 'prompt', force_update: s.update_mode === 'force', note: s.note || '', servers: merged,
      networks: nets.map(n => ({ id: n.id, name: n.name, carrier: n.carrier, icon: n.icon, detail: n.detail, package_id: n.tier, priority: n.priority, enabled: true })) });
  });
  app.get('/api/v1/app/update', async (req, res) => { const s = await get(); res.json({ version_code: +s.version_code || 0, version_name: s.version_name || '', required: s.required === 'true', apk_url: s.apk_url || '', sha256: s.sha256 || '', release_notes: s.release_notes || '', size_bytes: +s.size_bytes || 0 }); });
  const KEYS = ['update_mode', 'note', 'about', 'support_contact', 'maintenance', 'version_code', 'version_name', 'required', 'apk_url', 'sha256', 'release_notes', 'size_bytes'];
  app.get('/admin/settings', admin, async (req, res) => res.json(await get()));
  app.put('/admin/settings', admin, async (req, res) => { for (const k of KEYS) if (req.body[k] !== undefined) await q('insert into settings values($1,$2) on conflict(key) do update set value=$2', [k, String(req.body[k])]); await bump(); res.json({ ok: true }); });
  app.post('/admin/servers', admin, async (req, res) => {
    const b = req.body;
    if (!b.id || !slug(b.id) || !b.name) return res.status(400).json({ error: 'Add an id, a name and the server config' });
    const ready = prepare(b, res); if (!ready) return;
    const serverProtocol = ready.parsed ? ready.parsed.protocol : ready.transportMode;
    await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config,engine_type,transport_mode) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      on conflict(id) do update set name=$2,country=$3,city=$4,protocol=$5,tier=$6,priority=$7,network_id=$8,enabled=$9,config=$10,engine_type=$11,transport_mode=$12`,
    [slug(b.id), b.name, b.country || '', b.city || '', serverProtocol, RANK[b.tier] ? b.tier : 'standard', +b.priority || 100, b.network_id ? slug(b.network_id) : null, b.enabled !== false && b.enabled !== 'false', ready.config, ready.engineType, ready.transportMode]);
    // Existing health observations belong to the previous credentials/endpoint, never the new config.
    await q('update servers set online=$1,checked_at=$2 where id=$3', [null, null, slug(b.id)]);
    await bump(); res.json({ ok: true });
  });
  app.post('/admin/servers/:id/toggle', admin, async (req, res) => { await q('update servers set enabled=not enabled where id=$1', [req.params.id]); await bump(); res.json({ ok: true }); });
  app.delete('/admin/servers/:id', admin, async (req, res) => { await q('delete from servers where id=$1', [req.params.id]); await bump(); res.json({ ok: true }); });
  app.post('/admin/networks', admin, async (req, res) => {
    const b = req.body; if (!b.id || !b.name) return res.status(400).json({ error: 'Add an id and a name' });
    await q(`insert into networks(id,name,carrier,icon,detail,tier,priority,enabled) values($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict(id) do update set name=$2,carrier=$3,icon=$4,detail=$5,tier=$6,priority=$7,enabled=$8`,
    [slug(b.id), b.name, b.carrier || '', b.icon || 'globe', b.detail || '', RANK[b.tier] ? b.tier : 'standard', +b.priority || 100, b.enabled !== false && b.enabled !== 'false']);
    await bump(); res.json({ ok: true });
  });
  app.delete('/admin/networks/:id', admin, async (req, res) => { await q('delete from networks where id=$1', [req.params.id]); await bump(); res.json({ ok: true }); });
  const file = (res, name, obj) => { res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Disposition', `attachment; filename="${slug(name) || 'config'}.monarch"`); res.send(seal(obj)); };
  app.get('/admin/servers/:id/export', admin, async (req, res) => {
    const [row] = await q('select * from servers where id=$1', [req.params.id]); if (!row) return res.status(404).json({ error: 'Server not found' });
    if ((row.engine_type || 'xray') === 'ha') {
      const ha = parseHaConfig(row.config); if (!ha) return res.status(400).json({ error: 'Saved HA profile is invalid' });
      file(res, row.name, { v: 1, name: row.name, country: row.country, city: row.city, protocol: ha.mode, engine_type: 'ha', transport_mode: ha.mode, tier: row.tier, exp: null, note: '', config: row.config });
      return;
    }
    const error = validateServerConfig(row.config); if (error) return res.status(400).json({ error });
    file(res, row.name, { v: 1, name: row.name, country: row.country, city: row.city, protocol: parseConfig(row.config).protocol, engine_type: 'xray', transport_mode: parseConfig(row.config).network || 'tcp', tier: row.tier, exp: null, note: '', config: row.config });
  });
  app.post('/admin/configfile', admin, async (req, res) => {
    const b = req.body;
    if (!b.name) return res.status(400).json({ error: 'Add a name and the server config' });
    const ready = prepare(b, res); if (!ready) return;
    const date = b.exp ? new Date(b.exp + 'T23:59:59.000Z') : null;
    if (date && !Number.isFinite(date.getTime())) return res.status(400).json({ error: 'Invalid expiry date' });
    file(res, b.name, { v: 1, name: String(b.name).slice(0, 60), country: String(b.country || '').slice(0, 40), city: String(b.city || '').slice(0, 40), protocol: ready.parsed ? ready.parsed.protocol : ready.transportMode, engine_type: ready.engineType, transport_mode: ready.transportMode, tier: RANK[b.tier] ? b.tier : 'standard', exp: date ? date.toISOString() : null, note: String(b.note || '').slice(0, 200), config: ready.config });
  });
};
module.exports.validateServerConfig = validateServerConfig;
module.exports.applyOverrides = applyOverrides;
module.exports.parseConfig = parseConfig;
module.exports.parseHaConfig = parseHaConfig;
