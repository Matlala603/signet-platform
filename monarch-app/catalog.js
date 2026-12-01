/* Server list helpers shared by the app and its tests: flags, status and bundled/synced merging. */
(function (root) {
  const NAMES = { za: ['south africa', 'rsa'], us: ['united states', 'united states of america', 'usa'], de: ['germany', 'deutschland'], gb: ['united kingdom', 'uk', 'great britain', 'england'], nl: ['netherlands', 'the netherlands', 'holland'], fr: ['france'], ca: ['canada'], sg: ['singapore'], fi: ['finland'], dk: ['denmark'], ng: ['nigeria'] };
  const FLAGS = Object.keys(NAMES);
  const flagCode = s => {
    const given = String((s && s.country_code) || '').toLowerCase();
    if (FLAGS.includes(given)) return given;
    if (given) return 'unknown'; /* a verified country we have no flag for must not borrow another one */
    const n = String((s && s.country) || '').trim().toLowerCase();
    return FLAGS.find(c => c === n || NAMES[c].includes(n)) || 'unknown';
  };
  /* Until the first sync the bundled list is shown. After it, the backend is the only authority,
     so removed or disabled servers disappear. Ids are never listed twice. */
  const merge = (bundled, synced, hasSynced) => {
    const list = hasSynced ? (synced || []) : [...(synced || []), ...(bundled || []).map(b => ({ ...b, bundled: true }))];
    const seen = new Set();
    return list.filter(s => s && typeof s.id === 'string' && !seen.has(s.id) && seen.add(s.id));
  };
  const status = (s, cached) => {
    const k = s.maintenance || s.status === 'maintenance' ? 'maintenance' : ['online', 'offline'].includes(s.status) ? s.status : 'unknown';
    const label = { online: 'Online', offline: 'Offline', maintenance: 'Maintenance', unknown: 'Not checked' }[k];
    return { key: k, label: label + (cached ? ' (cached)' : ''), cached: !!cached };
  };
  const api = { flagCode, merge, status };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MonarchCatalog = api;
})(this);
