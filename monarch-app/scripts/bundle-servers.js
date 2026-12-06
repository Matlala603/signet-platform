/* Bundle PUBLIC metadata, never auth blobs, addresses, credentials or share links.
   Built-in locations are unprovisioned placeholders, not public VPN infrastructure. */
const fs = require('fs'), path = require('path');
const { LOCATIONS, mergeLocations } = require('../../monarch-api/lib/tunnel-catalog');
const FIELDS = ['id', 'name', 'country', 'country_code', 'city', 'protocol', 'priority', 'package_id', 'network_id', 'status', 'checked_at', 'configured', 'supported', 'enabled', 'online', 'latency_ms', 'location_id', 'maintenance', 'health_check', 'tunnel_verified'];
const clean = rows => rows.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string')
  .map(s => Object.fromEntries(FIELDS.filter(k => s[k] === null || ['string', 'number', 'boolean'].includes(typeof s[k])).map(k => [k, s[k]])));
const render = rows => '/* Public location/server metadata only. No provisioned endpoint credentials are bundled. */\nwindow.MONARCH_SERVERS=' + JSON.stringify(clean(rows)).replace(/</g, '\\u003c') + ';\n';
async function main(dir = path.join(__dirname, '..')) {
  let rows = LOCATIONS.map(s => ({ ...s }));
  try {
    const api = (fs.readFileSync(path.join(dir, 'config.js'), 'utf8').match(/MONARCH_API\s*=\s*['"]([^'"]+)['"]/) || [])[1];
    if (!api) throw new Error('MONARCH_API is not configured');
    const r = await fetch(api.replace(/\/$/, '') + '/api/v1/vpn/catalog', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j.servers)) throw new Error('unexpected reply');
    rows = mergeLocations(clean(j.servers));
    console.log('Bundled ' + rows.length + ' public server/location records');
  } catch (e) {
    // Do not retain previously published real servers after a failed fetch: only safe locations.
    console.log('::warning::Catalog unavailable (' + e.message + '); bundling unprovisioned locations only.');
  }
  fs.writeFileSync(path.join(dir, 'servers.js'), render(rows));
}
module.exports = { render, clean, main };
if (require.main === module) main();
