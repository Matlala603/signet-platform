/* Monarch metadata helpers. Bundled locations never contain credentials or eligible endpoints. */
(function (root) {
  const NAMES = { za: ['south africa', 'rsa'], us: ['united states', 'united states of america', 'usa'], de: ['germany', 'deutschland'], gb: ['united kingdom', 'uk', 'great britain', 'england'], nl: ['netherlands', 'the netherlands', 'holland'], fr: ['france'], ca: ['canada'], sg: ['singapore'], fi: ['finland'], dk: ['denmark'], ng: ['nigeria'] };
  const FLAGS = Object.keys(NAMES), STALE_MS = 5 * 60 * 1000;
  const flagCode = s => {
    const given = String((s && s.country_code) || '').toLowerCase();
    if (FLAGS.includes(given)) return given;
    if (given) return 'unknown';
    const n = String((s && s.country) || '').trim().toLowerCase();
    return FLAGS.find(c => c === n || NAMES[c].includes(n)) || 'unknown';
  };
  const isPlaceholder = s => s && s.configured === false && s.status === 'unprovisioned';
  const locationKey = s => flagCode(s) + ':' + String(s.city || '').trim().toLowerCase();
  const publicBundle = s => {
    const safe = { ...s, bundled: true };
    for (const field of ['blob', 'config', 'config_json', 'host', 'port', 'endpoint', 'endpoint_host', 'endpoint_port', 'password', 'username', 'auth', 'key']) delete safe[field];
    if (isPlaceholder(s)) Object.assign(safe, { configured: false, supported: false, enabled: false, locked: false, online: null, latency_ms: null, checked_at: null });
    return safe;
  };
  /* A successful sync is authoritative for real servers. Only harmless location placeholders
     survive removal; a stale bundled provisioned server can never return as connectable. */
  const merge = (bundled, synced, hasSynced) => {
    const actual = (synced || []).filter(s => s && typeof s.id === 'string');
    const locations = new Set(actual.filter(s => !isPlaceholder(s) && s.configured !== false).map(locationKey));
    const extras = (bundled || []).filter(s => s && typeof s.id === 'string' && (!hasSynced || isPlaceholder(s)))
      .filter(s => !isPlaceholder(s) || !locations.has(locationKey(s))).map(publicBundle);
    const seen = new Set();
    return [...actual, ...extras].filter(s => !seen.has(s.id) && seen.add(s.id));
  };
  const status = (s, cached, now = Date.now()) => {
    s = s || {};
    let key = s.maintenance || s.status === 'maintenance' ? 'maintenance'
      : s.status === 'unprovisioned' || (s.configured === false && s.status !== 'unsupported') ? 'unprovisioned'
      : s.status === 'unsupported' ? 'unsupported'
      : ['online', 'offline'].includes(s.status) ? s.status : typeof s.online === 'boolean' ? s.online ? 'online' : 'offline' : 'unknown';
    // Legacy records without checked_at retain their old label; explicit timestamps must be fresh.
    if (['online', 'offline'].includes(key) && Object.prototype.hasOwnProperty.call(s, 'checked_at')) {
      const time = s.checked_at ? new Date(s.checked_at).getTime() : NaN;
      if (!Number.isFinite(time) || time > now || now - time > STALE_MS) key = 'unknown';
    }
    const labels = { online: 'Online', offline: 'Offline', maintenance: 'Maintenance', unknown: 'Not checked', unprovisioned: 'Not provisioned', unsupported: 'Unsupported config' };
    return { key, label: labels[key] + (cached ? ' (cached)' : ''), cached: !!cached };
  };
  const connectable = s => !!(s && !s.locked && s.blob && s.configured !== false && !s.maintenance && !['unprovisioned', 'unsupported', 'maintenance'].includes(s.status));
  const api = { flagCode, merge, status, connectable, isPlaceholder, STALE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MonarchCatalog = api;
})(this);
