/* Pure profile and selection helpers; no fabricated connectivity or latency. */
(function (root) {
  'use strict';
  const MODES = {
    direct: { network: 'tcp', security: 'none' },
    'tcp-camo': { network: 'tcp', security: 'none', headerType: 'http' },
    host: { network: 'ws', security: 'none' },
    sni: { network: 'tcp', security: 'tls' },
    https: { network: 'tcp', security: 'tls' },
    wss: { network: 'ws', security: 'tls' },
    grpc: { network: 'grpc', security: 'tls' }
  };
  const encode64 = value => typeof Buffer !== 'undefined'
    ? Buffer.from(value, 'utf8').toString('base64')
    : btoa(Array.from(new TextEncoder().encode(value), b => String.fromCharCode(b)).join(''));
  function buildConfig(f) {
    const proto = String(f.proto || 'vless').toLowerCase();
    if (!['vless', 'vmess', 'trojan', 'ss'].includes(proto)) throw new Error('This protocol is not supported by this build');
    const d = MODES[f.mode];
    if (!d) throw new Error('Choose a supported connection mode');
    const address = String(f.address || '').trim().replace(/^\[|\]$/g, '');
    if (!address || /[\s/@?#]/.test(address)) throw new Error('Enter a hostname or IP address, without a URL');
    const port = String(f.port || '').trim();
    if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) throw new Error('Enter a valid port (1-65535)');
    if (proto === 'ss' && f.mode !== 'direct') throw new Error('Shadowsocks uses direct mode in this engine');
    const id = String(f.id || '').trim();
    if (['vless', 'vmess'].includes(proto) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Enter a valid UUID');
    const password = String(f.password || '');
    if (['ss', 'trojan'].includes(proto) && !password) throw new Error('Enter a password');
    const label = String(f.label || 'Monarch setup').trim();
    const host = String(f.host || '').trim(), sni = String(f.sni || '').trim();
    if (/[\r\n]/.test(host + sni)) throw new Error('Host and SNI cannot contain line breaks');
    if (f.mode === 'sni' && !sni) throw new Error('Enter the server TLS name (SNI)');
    if (proto === 'vmess') return 'vmess://' + encode64(JSON.stringify({
      v: '2', ps: label, add: address, port, id, aid: '0', net: d.network,
      type: d.headerType || 'none', host, path: f.path || '/',
      tls: d.security === 'tls' ? 'tls' : '', sni: sni || address, scy: 'auto',
      serviceName: f.serviceName || '', fp: 'chrome'
    }));
    const authority = address.includes(':') ? '[' + address + ']' : address;
    const fragment = encodeURIComponent(label);
    if (proto === 'ss') return `ss://${encode64((f.ssMethod || 'aes-256-gcm') + ':' + password).replace(/=+$/, '')}@${authority}:${port}#${fragment}`;
    const params = new URLSearchParams({ type: d.network, security: d.security });
    if (d.security === 'tls') {
      params.set('sni', sni || address);
      params.set('fp', 'chrome');
      if (f.allowInsecure) params.set('allowInsecure', '1');
    }
    if (host) params.set('host', host);
    if (d.network === 'ws' || d.headerType) params.set('path', f.path || '/');
    if (d.headerType) params.set('headerType', d.headerType);
    if (d.network === 'grpc') params.set('serviceName', f.serviceName || '');
    return `${proto}://${encodeURIComponent(proto === 'trojan' ? password : id)}@${authority}:${port}?${params}#${fragment}`;
  }
  function health(s, now = Date.now()) {
    if (s.configured === false || s.status === 'unprovisioned') return 'unprovisioned';
    if (s.maintenance || s.status === 'maintenance') return 'maintenance';
    const stamp = s.checked_at ?? s.health_checked_at;
    const at = typeof stamp === 'number' ? stamp : Date.parse(stamp || '');
    if (!Number.isFinite(at) || now - at > 300000 || at > now + 60000) return 'unknown';
    if (s.online === true || s.status === 'online') return 'online';
    if (s.online === false || s.status === 'offline') return 'offline';
    return 'unknown';
  }
  function eligible(s, filters = {}) {
    return !!s && !s.locked && !!s.blob && s.configured !== false && s.supported !== false && !s.maintenance &&
      !['maintenance', 'unprovisioned', 'engine_unavailable'].includes(s.status) &&
      (!filters.network || s.network_id === filters.network) &&
      (!filters.country || s.country === filters.country) &&
      (!filters.protocol || String(s.protocol || '').toLowerCase() === filters.protocol) && health(s) !== 'offline';
  }
  function rank(servers, filters = {}, optimized = true) {
    return servers.filter(s => eligible(s, filters)).sort((a, b) => {
      if (!optimized) return String(a.name).localeCompare(String(b.name));
      const ah = health(a), bh = health(b);
      if ((ah === 'online') !== (bh === 'online')) return ah === 'online' ? -1 : 1;
      const latency = s => health(s) === 'online' && Number.isFinite(s.latency_ms) && s.latency_ms >= 0 ? s.latency_ms : Infinity;
      const al = latency(a), bl = latency(b);
      if (al !== bl) return al - bl;
      return (Number(a.priority) || 100) - (Number(b.priority) || 100) || String(a.name).localeCompare(String(b.name));
    });
  }
  const api = { MODES, buildConfig, health, eligible, rank };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MonarchTunnel = api;
})(typeof window !== 'undefined' ? window : globalThis);
