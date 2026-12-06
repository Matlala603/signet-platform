const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const app = path.join(__dirname, '..', 'monarch-app'), C = require(app + '/catalog'), B = require(app + '/scripts/bundle-servers');
const { countryCode, NAMES } = require('../monarch-api/lib/country');

test('every supported country has a bundled flag image', () => {
  for (const c of [...Object.keys(NAMES), 'unknown']) assert.match(fs.readFileSync(`${app}/flags/${c}.svg`, 'utf8'), /^<svg[^>]+viewBox/);
  for (const [c, names] of Object.entries(NAMES)) for (const n of names) { assert.equal(C.flagCode({ country: n }), c); assert.equal(countryCode(n), c); }
  assert.equal(C.flagCode({ country: 'Germany', country_code: 'fr' }), 'fr');
  assert.equal(C.flagCode({ country: 'Germany', country_code: 'jp' }), 'unknown');
});
test('bundled and synced servers merge by id; removals apply after sync', () => {
  const bundled = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(C.merge(bundled, [], false).map(s => [s.id, s.bundled]), [['a', true], ['b', true]]);
  assert.deepEqual(C.merge(bundled, [{ id: 'a', name: 'admin' }], false).map(s => s.name || s.id), ['admin', 'b']);
  assert.deepEqual(C.merge(bundled, [{ id: 'b' }, { id: 'b' }], true).map(s => s.id), ['b']);
  assert.deepEqual(C.merge(bundled, [], true), []);
});
test('status labels', () => {
  assert.equal(C.status({ status: 'online' }).label, 'Online');
  assert.equal(C.status({ status: 'offline' }, true).label, 'Offline (cached)');
  assert.equal(C.status({}).label, 'Not checked');
});
test('bundled file keeps public fields only and runs offline', () => {
  const src = B.render([{ id: 'a', name: '</script>', blob: 'X', config: 'Y', status: 'online' }]);
  const w = {}; vm.runInNewContext(src, { window: w });
  assert.deepEqual(Object.keys(w.MONARCH_SERVERS[0]), ['id', 'name', 'status']);
  assert.ok(!src.includes('</script>'));
});
