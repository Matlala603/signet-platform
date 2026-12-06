const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
async function fixture() {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div><div id="toast"></div></body></html>');
  const memory = new Map();
  const storage = { getItem: k => memory.get(k) || null, setItem: (k, v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) };
  const timers = new Map(); let timerId = 0;
  window.scrollTo = () => {};
  window.scrollY = 0;
  window.localStorage = storage;
  const context = vm.createContext({
    window, document: window.document, localStorage: storage, console,
    URL, URLSearchParams, Blob, TextEncoder, Uint8Array, crypto: require('node:crypto').webcrypto,
    atob, btoa, performance, AbortController,
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: id => timers.delete(id),
    setInterval: () => 0,
    fetch: () => { throw new Error('Browser preview must not call account APIs'); }
  });
  for (const name of ['config.js', 'servers.js', 'catalog.js', 'tunnel.js', 'app.js']) {
    let source = fs.readFileSync(path.join(__dirname, '../monarch-app', name), 'utf8');
    if (name === 'app.js') source = source.replace('pollVpn();\n})();', 'window.__test={S,P,connectVpn};\npollVpn();\n})();');
    vm.runInContext(source, context, { filename: name });
    if (name === 'catalog.js' && context.MonarchCatalog) window.MonarchCatalog = context.MonarchCatalog;
  }
  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  await settle();
  const click = async selector => {
    const el = window.document.querySelector(selector);
    assert.ok(el, 'Missing control: ' + selector);
    el.dispatchEvent(new window.Event('click', { bubbles: true }));
    await settle();
  };
  return { window, document: window.document, memory, click, settle, timers };
}
test('browser preview preserves all five tabs and never reports a tunnel connected', async () => {
  const f = await fixture();
  assert.deepEqual([...f.document.querySelectorAll('.tabs button span')].map(x => x.textContent), ['Home', 'Library', 'Market', 'Servers', 'Account']);
  assert.match(f.document.querySelector('.vpn-line').textContent, /Not connected/);
  assert.match(f.document.body.textContent, /Browser preview/);
  await f.click('.pwr');
  assert.match(f.document.getElementById('toast').textContent, /Android app/);
  assert.match(f.document.querySelector('.vpn-line').textContent, /Not connected/);
});
test('location page exposes unprovisioned locations without connect actions', async () => {
  const f = await fixture();
  await f.click('[data-a="tab"][data-t="servers"]');
  const rows = f.document.querySelectorAll('#server-results .srv');
  assert.ok(rows.length >= 7, 'Bundled location presets must be available offline');
  assert.equal(f.document.querySelectorAll('#server-results [data-a="vpnto"]').length, 0);
  assert.match(f.document.getElementById('server-results').textContent, /Setup required/);
  const country = f.document.querySelector('[data-a="country"][data-id="South Africa"]');
  assert.ok(country);
  await f.click('[data-a="country"][data-id="South Africa"]');
  assert.ok([...f.document.querySelectorAll('#server-results .srv')].every(x => x.textContent.includes('South Africa')));
});
test('setup form draft survives a mode change and VMess saves a connectable URI format', async () => {
  const f = await fixture();
  await f.click('[data-a="sub"][data-s="vpnsetup"]');
  f.document.getElementById('su_addr').value = 'vpn.example.com';
  f.document.getElementById('su_id').value = '11111111-2222-4333-8444-555555555555';
  f.document.getElementById('su_label').value = 'My private location';
  // linkedom select.value is read-only, whereas real HTMLSelectElement.value is writable.
  const select = f.document.getElementById('su_mode');
  Object.defineProperty(select, 'value', { configurable: true, value: 'wss' });
  select.dispatchEvent(new f.window.Event('change', { bubbles: true }));
  await f.settle();
  assert.equal(f.document.getElementById('su_addr').value, 'vpn.example.com');
  assert.equal(f.document.getElementById('su_id').value, '11111111-2222-4333-8444-555555555555');
  assert.equal(f.document.getElementById('su_label').value, 'My private location');
  const proto = f.document.getElementById('su_proto');
  Object.defineProperty(proto, 'value', { configurable: true, value: 'vmess' });
  proto.dispatchEvent(new f.window.Event('change', { bubbles: true }));
  await f.settle();
  await f.click('[data-a="su_save"]');
  const profiles = JSON.parse(f.memory.get('mc2'));
  assert.equal(profiles.length, 1);
  assert.ok(profiles[0].config.startsWith('vmess://'));
  assert.equal(JSON.parse(Buffer.from(profiles[0].config.slice(8), 'base64')).net, 'ws');
});

test('explicit encrypted import overrides selected custom profile and enforces expiry', async () => {
  const f = await fixture(), calls = [];
  f.window.Capacitor = { Plugins: { MonarchVpn: { connect: async args => calls.push(args) } } };
  const { S, P, connectVpn } = f.window.__test;
  S.preview = false;
  S.me = { id: 1, tier: 'diamond', expires_at: new Date(Date.now() + 86400000).toISOString() };
  S.custom = [{ id: 'custom', name: 'Old selection', config: 'wrong-config' }];
  P.server = 'custom';
  const imported = { id: 'import', name: 'Explicit import', tier: 'standard', blob: 'correct-blob' };
  await connectVpn(null, imported);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].blob, 'correct-blob');
  assert.equal(calls[0].config, undefined);
  assert.equal(P.server, 'import');
  P.server = 'custom';
  await assert.rejects(connectVpn(null, { ...imported, exp: '2020-01-01T00:00:00Z' }), /expired/);
  assert.equal(calls.length, 1);
});
