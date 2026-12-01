/* Country names and aliases to ISO 3166-1 alpha-2 codes, for the flags bundled with the app. */
const NAMES = {
  za: ['south africa', 'rsa'], us: ['united states', 'united states of america', 'usa'], de: ['germany', 'deutschland'],
  gb: ['united kingdom', 'uk', 'great britain', 'england'], nl: ['netherlands', 'the netherlands', 'holland'], fr: ['france'],
  ca: ['canada'], sg: ['singapore'], fi: ['finland'], dk: ['denmark'], ng: ['nigeria'],
};
function countryCode(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  for (const [code, names] of Object.entries(NAMES)) if (s === code || names.includes(s)) return code;
  return /^[a-z]{2}$/.test(s) ? s : '';
}
module.exports = { countryCode, NAMES };
