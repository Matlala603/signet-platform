/* Run from monarch-app before copying the web files: saves the published server list into the APK.
   Only public fields are kept. If the backend cannot be reached the existing file is left alone. */
const fs = require('fs'), path = require('path');
const FIELDS = ['id', 'name', 'country', 'country_code', 'city', 'protocol', 'priority', 'package_id', 'network_id', 'status', 'checked_at'];
const clean = rows => rows.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string')
  .map(s => Object.fromEntries(FIELDS.filter(k => s[k] !== undefined).map(k => [k, s[k]])));
const render = rows => '/* Bundled server list (public details only). Generated at build time. */\nwindow.MONARCH_SERVERS=' + JSON.stringify(clean(rows)).replace(/</g, '\\u003c') + ';\n';
async function main(dir = path.join(__dirname, '..')) {
  const api = (fs.readFileSync(path.join(dir, 'config.js'), 'utf8').match(/MONARCH_API\s*=\s*'([^']+)'/) || [])[1];
  try {
    const r = await fetch(api.replace(/\/$/, '') + '/api/v1/vpn/catalog', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j.servers)) throw new Error('unexpected reply');
    fs.writeFileSync(path.join(dir, 'servers.js'), render(j.servers));
    console.log('Bundled ' + j.servers.length + ' servers');
  } catch (e) { console.log('::warning::Server list was not bundled (' + e.message + '). Deploy the new backend, then build again.'); }
}
module.exports = { render, clean };
if (require.main === module) main();
