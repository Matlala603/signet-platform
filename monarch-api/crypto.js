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
function open(input) {
  const bytes = Buffer.from(input);
  if (bytes.length < 34 || !bytes.subarray(0, 5).equals(MAGIC)) throw new Error('This is not a Monarch file');
  let obj;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(5, 17));
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(bytes.subarray(-16));
    obj = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(17, -16)), decipher.final()]).toString('utf8'));
  } catch { throw new Error('This Monarch file is damaged or uses a different key'); }
  if (!obj || obj.v !== 1) throw new Error('This Monarch file needs a newer version');
  return obj;
}
module.exports = { seal, open };
