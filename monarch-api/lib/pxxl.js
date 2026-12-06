/* Creates a VPN node on Pxxl using only the documented v3 API:
   https://docs.pxxl.app/integrations/api/projects-deployments.md and .../environments.md
   Not offered by the documented API (do these in the Pxxl dashboard): enabling WebSocket Support,
   choosing a region, and deleting a project. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { zip } = require('./zip');
const BASE = 'https://server.pxxl.app/api/v3', PORT = 8080;

function nodeSource(dir = path.join(__dirname, '..', 'pxxl-node')) {
  return zip(Object.fromEntries(['Dockerfile', 'package.json', 'server.js'].map(f => [f, fs.readFileSync(path.join(dir, f))])));
}

async function call(env, fetchFn, url, init) {
  const r = await fetchFn(BASE + url, { ...init, headers: { Authorization: 'Bearer ' + env.PXXL_API_KEY, ...(init.headers || {}) }, signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || j.success === false) throw new Error(`Pxxl request failed (${r.status})${j && (j.message || j.error) ? ': ' + String(j.message || j.error).slice(0, 200) : ''}`);
  return j.data && typeof j.data === 'object' ? { ...j, ...j.data } : j;
}

function upload(env, fetchFn, fields) {
  const form = new FormData();
  form.set('file', new Blob([nodeSource()], { type: 'application/zip' }), 'monarch-node.zip');
  for (const [k, v] of Object.entries(fields)) form.set(k, String(v));
  return call(env, fetchFn, '/projects/spacedrop', { method: 'POST', body: form });
}

const nodeLink = (n, host) => `vless://${n.uuid}@${host}:443?encryption=none&security=tls&type=ws&sni=${host}&host=${host}&path=${encodeURIComponent(n.path)}#${encodeURIComponent(n.name)}`;

/* onProject is called as soon as Pxxl has created the project, so it is never lost if a later step fails. */
async function provisionNode(env, { id, name }, { fetchFn = fetch, onProject } = {}) {
  if (!env.PXXL_API_KEY) throw new Error('Set PXXL_API_KEY on the API host to create Pxxl servers');
  const n = { name, uuid: crypto.randomUUID(), path: '/' + crypto.randomBytes(12).toString('hex') };
  const common = { port: PORT, domainChoice: env.PXXL_DOMAIN || 'pxxl.pro' };
  const created = await upload(env, fetchFn, { ...common, name: ('monarch-' + id).slice(0, 40) });
  if (!created.projectId || !created.projectUrl) throw new Error('Pxxl did not return a project id and address. Check the dashboard before retrying');
  const url = String(created.projectUrl), host = new URL(/^https?:\/\//.test(url) ? url : 'https://' + url).hostname;
  const out = { projectId: String(created.projectId), host, config: nodeLink(n, host) };
  if (onProject) await onProject(out);
  await call(env, fetchFn, `/cli/projects/${encodeURIComponent(out.projectId)}/envs/bulk`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vars: [{ key: 'VLESS_UUID', value: n.uuid, isSecret: true }, { key: 'WS_PATH', value: n.path, isSecret: true }, { key: 'PORT', value: String(PORT) }], replace: false }),
  });
  /* deploy again so the new variables take effect */
  await upload(env, fetchFn, { ...common, projectId: out.projectId });
  return out;
}
module.exports = { provisionNode, nodeSource, nodeLink, BASE };
