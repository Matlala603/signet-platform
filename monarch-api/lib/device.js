/* Device identity hashing, with migration from the pre-1.4.3 format. */
const crypto = require('crypto');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

/* 1.4.3+: depends only on the app-scoped Android ID. */
const deviceHash = (salt, d) => sha(salt + '|' + String(d.id));
/* Up to 1.4.1: also mixed in manufacturer and model. */
const legacyDeviceHash = (salt, d) => sha(salt + [d.id, d.manufacturer, d.model].join('|'));

/* Moves an existing member to the new hash so they keep their trial state, membership and purchases.
   The update is a single statement and skips rows whose new hash is already taken. */
async function migrateDevice(q, salt, d) {
  const next = deviceHash(salt, d);
  await q(
    `update users set device_hash=$1 where device_hash=$2
       and not exists(select 1 from users where device_hash=$1)`,
    [next, legacyDeviceHash(salt, d)]
  );
  return next;
}
module.exports = { sha, deviceHash, legacyDeviceHash, migrateDevice };
