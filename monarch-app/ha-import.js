/* Portable HA-compatible profile importer. Does not decrypt or emulate proprietary .hat containers. */
(function (root) {
  'use strict';
  const MODES = new Set(['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel']);
  const clean = (v) => String(v == null ? '' : v).trim();
  const decode = (v) => { try { return decodeURIComponent(v); } catch { throw new Error('The imported SSH link contains invalid URL encoding'); } };
  function normalizeObject(input) {
    let o = input;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch { throw new Error('HA JSON profile is invalid'); } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('HA profile must be a JSON object');
    if (o.config && typeof o.config === 'object' && !o.host) o = { ...o.config, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'config')) };
    const mode = clean(o.mode || o.connection_mode || o.type || 'ssh').toLowerCase().replace(/[\s/-]+/g, '_');
    if (!MODES.has(mode)) throw new Error('Unsupported HA mode in imported profile: ' + mode);
    const host = clean(o.host || o.server || o.address);
    const port = Number(o.port || (mode === 'ssh' ? 22 : mode === 'http_payload' ? 80 : 443));
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Imported HA profile needs a valid server host and port');
    const config = { ...o, mode, host, port };
    delete config.name; delete config.label; delete config.title;
    if (o.username == null && o.user != null) config.username = o.user;
    if (o.password == null && o.pass != null) config.password = o.pass;
    if (o.sni == null && o.ssl_host != null) config.sni = o.ssl_host;
    if (o.payload == null && o.http_payload != null) config.payload = o.http_payload;
    if (o.host_key_sha256 == null && o.fingerprint != null) config.host_key_sha256 = o.fingerprint;
    return { mode, config, name: clean(o.name || o.label || o.title) || 'Imported HA profile' };
  }
  function parseKeyValue(text) {
    const o = {};
    let inPayload = false;
    for (const raw of text.split(/\r?\n/)) {
      if (inPayload) { o.payload += (o.payload ? '\r\n' : '') + raw; continue; }
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const at = line.search(/[:=]/);
      if (at <= 0) continue;
      const key = line.slice(0, at).trim().toLowerCase().replace(/[\s-]+/g, '_');
      const value = line.slice(at + 1).trim();
      const map = { server: 'host', address: 'host', host: 'host', port: 'port', user: 'username', username: 'username', pass: 'password', password: 'password', mode: 'mode', type: 'mode', connection_mode: 'mode', sni: 'sni', ssl_host: 'sni', payload: 'payload', http_payload: 'payload', host_key_sha256: 'host_key_sha256', fingerprint: 'host_key_sha256', domain: 'domain', public_key: 'public_key', dns_resolver: 'dns_resolver' };
      if (map[key]) { o[map[key]] = value; if (map[key] === 'payload') inPayload = true; }
    }
    return Object.keys(o).length ? o : null;
  }
  function parse(text, filename) {
    const raw = clean(text);
    if (!raw) throw new Error('The selected file is empty');
    if (raw.startsWith('{')) return normalizeObject(raw);
    if (/^ssh:\/\//i.test(raw)) {
      let u; try { u = new URL(raw); } catch { throw new Error('Invalid SSH profile link'); }
      if (!u.hostname) throw new Error('SSH link has no server hostname');
      const mode = clean(u.searchParams.get('mode') || 'ssh').toLowerCase();
      const config = { mode, host: u.hostname, port: Number(u.port || (mode === 'ssh' ? 22 : mode === 'http_payload' ? 80 : 443)), username: decode(u.username), password: decode(u.password), sni: u.searchParams.get('sni') || '', payload: u.searchParams.get('payload') || '', host_key_sha256: u.searchParams.get('host_key_sha256') || '' };
      return normalizeObject({ ...config, name: u.hash ? decode(u.hash.slice(1)) : '' });
    }
    if (/\.hat$/i.test(filename || '') && /[\u0000-\u0008\u000e-\u001f]/.test(raw)) {
      throw new Error('This .hat file is not a readable text/JSON profile. Monarch will not reverse-engineer HA Tunnel Plus protected files. Please export/share a text or JSON profile, or provide the server settings separately.');
    }
    const kv = parseKeyValue(raw);
    if (kv) return normalizeObject({ ...kv, name: filename || 'Imported HA profile' });
    if (/\.hat$/i.test(filename || '') || /[\u0000-\u0008\u000e-\u001f]/.test(raw)) {
      throw new Error('This .hat file is not a readable text/JSON profile. Monarch will not reverse-engineer HA Tunnel Plus protected files. Please export/share a text or JSON profile, or provide the server settings separately.');
    }
    throw new Error('Unsupported HA profile. Import an HA JSON profile, ssh:// link, or plain-text key=value configuration.');
  }
  root.MonarchHaImport = { parse };
})(typeof window !== 'undefined' ? window : globalThis);
