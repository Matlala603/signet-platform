/* PayFast signing and notification (ITN) verification. */
const crypto = require('crypto');

const enc = s => encodeURIComponent(String(s).trim()).replace(/%20/g, '+')
  .replace(/[!'()*~]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

const paramString = pairs => pairs.map(([k, v]) => `${k}=${enc(v)}`).join('&');

function sign(pairs, passphrase) {
  let s = paramString(pairs);
  if (passphrase) s += '&passphrase=' + enc(passphrase);
  return crypto.createHash('md5').update(s).digest('hex');
}

const host = sandbox => sandbox ? 'sandbox.payfast.co.za' : 'www.payfast.co.za';

/* Asks PayFast whether it really sent this notification. Throws if PayFast cannot be reached. */
async function confirmWithPayfast(pairs, sandbox, fetchFn = fetch) {
  const r = await fetchFn(`https://${host(sandbox)}/eng/query/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: paramString(pairs),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error('PayFast validation returned ' + r.status);
  return (await r.text()).trim().startsWith('VALID');
}

/* Checks that need no database: signature, merchant, status and the server-to-server confirmation. */
async function verifyItn(body, env, fetchFn) {
  const sandbox = env.PAYFAST_SANDBOX === '1';
  if (!sandbox && !env.PAYFAST_PASSPHRASE) return { ok: false, reason: 'passphrase not configured' };
  const pairs = Object.entries(body || {}).filter(([k]) => k !== 'signature');
  if (pairs.some(([, v]) => typeof v !== 'string')) return { ok: false, reason: 'malformed fields' };
  const given = Buffer.from(String(body.signature || ''));
  const want = Buffer.from(sign(pairs, env.PAYFAST_PASSPHRASE));
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return { ok: false, reason: 'bad signature' };
  if (!env.PAYFAST_MERCHANT_ID || body.merchant_id !== env.PAYFAST_MERCHANT_ID) return { ok: false, reason: 'wrong merchant' };
  if (body.payment_status !== 'COMPLETE') return { ok: false, reason: 'not complete' };
  if (!/^\d{1,9}$/.test(body.m_payment_id || '')) return { ok: false, reason: 'bad payment id' };
  if (!(await confirmWithPayfast(pairs, sandbox, fetchFn))) return { ok: false, reason: 'PayFast did not confirm' };
  return { ok: true };
}
module.exports = { enc, sign, paramString, host, confirmWithPayfast, verifyItn };
