/* Monarch config files: AES-256-GCM. Layout: "MNRC1" | 12 byte IV | ciphertext | 16 byte tag. Only the Monarch app holds the key. */
const crypto = require('crypto');
const MAGIC = Buffer.from('MNRC1');
function key() {
  const k = process.env.FILE_KEY || '';
  if (!/^[0-9a-fA-F]{64}$/.test(k)) {
    const e = new Error('FILE_KEY missing'); e.userMessage = 'The server encryption key (FILE_KEY) is not set'; throw e;
  }
  return Buffer.from(k, 'hex');
}
function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  c.setAAD(MAGIC);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([MAGIC, iv, enc, c.getAuthTag()]);
}
function open(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 5 + 12 + 16 + 2 || !buf.subarray(0, 5).equals(MAGIC)) throw new Error('This is not a Monarch file');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), buf.subarray(5, 17), { authTagLength: 16 });
  d.setAAD(MAGIC);
  d.setAuthTag(buf.subarray(buf.length - 16));
  let obj;
  try { obj = JSON.parse(Buffer.concat([d.update(buf.subarray(17, buf.length - 16)), d.final()]).toString('utf8')); }
  catch { throw new Error('This file is damaged or was not made for this app'); }
  if (obj.v !== 1) throw new Error('This file was made by a newer version of Monarch');
  return obj;
}
module.exports = { seal, open };
