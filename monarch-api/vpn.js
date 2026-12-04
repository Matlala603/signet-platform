/* Monarch server catalog and admin routes. Public metadata never contains tunnel credentials. */
const { seal } = require('./crypto');
const { countryCode } = require('./lib/country');
const { parseConfig, validateServerConfig, applyOverrides, mergeLocations } = require('./lib/tunnel-catalog');
const { publicHealth, startHealthLoop } = require('./healthcheck');
function describe(row) {
  let parsed; try { parsed = parseConfig(row.config); } catch { parsed = null; }
  return { parsed, metadata: {
    id: row.id, name: row.name, country: row.country || '', country_code: countryCode(row.exit_country || row.country),
    city: row.city || '', protocol: parsed ? parsed.protocol : String(row.protocol || ''), priority: row.priority,
    package_id: row.tier, network_id: row.network_id || null, enabled: true,
    configured: !!parsed, supported: !!parsed, maintenance: !!row.maintenance,
    ...publicHealth(row), ...(!parsed ? { status: 'unsupported', online: null, latency_ms: null } : {}),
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
    let error = validateServerConfig(config);
    if (!error) {
      try { config = applyOverrides(config, body.sni, body.host); error = validateServerConfig(config); } catch (e) { error = e.message; }
    }
    // Reject unsupported labels too; 'standard' is the legacy display label, not an engine protocol.
    const label = String(body.protocol || '').trim().toLowerCase();
    const allowed = ['standard', 'vless', 'vmess', 'trojan', 'ss', 'shadowsocks', 'socks', 'socks5', 'http', 'xray', 'xray-json'];
    if (!error && label && !allowed.includes(label)) error = 'Unsupported protocol label; DNSTT, SSH and other unimplemented tunnels are not available';
    if (error) { res.status(400).json({ error }); return null; }
    return { config, parsed: parseConfig(config) };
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
      const { metadata, parsed } = describe(row);
      const neededRank = RANK[row.tier];
      // Fail closed for unknown tiers or invalid membership ranks.
      const locked = !Number.isFinite(neededRank) || !Number.isFinite(userRank) || neededRank > userRank;
      const eligible = !locked && parsed && !row.maintenance;
      return { ...metadata, locked, ...(eligible ? {
        endpoint_host: parsed.host, endpoint_port: parsed.port,
        blob: seal({ v: 1, name: row.name, country: row.country, city: row.city, protocol: parsed.protocol, tier: row.tier, exp: null, note: '', config: row.config }).toString('base64'),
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
    await q(`insert into servers(id,name,country,city,protocol,tier,priority,network_id,enabled,config) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      on conflict(id) do update set name=$2,country=$3,city=$4,protocol=$5,tier=$6,priority=$7,network_id=$8,enabled=$9,config=$10`,
    [slug(b.id), b.name, b.country || '', b.city || '', ready.parsed.protocol, RANK[b.tier] ? b.tier : 'standard', +b.priority || 100, b.network_id ? slug(b.network_id) : null, b.enabled !== false && b.enabled !== 'false', ready.config]);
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
    const error = validateServerConfig(row.config); if (error) return res.status(400).json({ error });
    file(res, row.name, { v: 1, name: row.name, country: row.country, city: row.city, protocol: parseConfig(row.config).protocol, tier: row.tier, exp: null, note: '', config: row.config });
  });
  app.post('/admin/configfile', admin, async (req, res) => {
    const b = req.body;
    if (!b.name) return res.status(400).json({ error: 'Add a name and the server config' });
    const ready = prepare(b, res); if (!ready) return;
    const date = b.exp ? new Date(b.exp + 'T23:59:59.000Z') : null;
    if (date && !Number.isFinite(date.getTime())) return res.status(400).json({ error: 'Invalid expiry date' });
    file(res, b.name, { v: 1, name: String(b.name).slice(0, 60), country: String(b.country || '').slice(0, 40), city: String(b.city || '').slice(0, 40), protocol: ready.parsed.protocol, tier: RANK[b.tier] ? b.tier : 'standard', exp: date ? date.toISOString() : null, note: String(b.note || '').slice(0, 200), config: ready.config });
  });
};
module.exports.validateServerConfig = validateServerConfig;
module.exports.applyOverrides = applyOverrides;
module.exports.parseConfig = parseConfig;
