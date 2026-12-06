'use strict';
/* Original Monarch metadata and parser. These locations are NOT deployed VPN servers. */
const net = require('net');
const { countryCode } = require('./country');
const LOCATIONS = Object.freeze([
  ['za-johannesburg', 'South Africa', 'Johannesburg'], ['za-cape-town', 'South Africa', 'Cape Town'],
  ['gb-london', 'United Kingdom', 'London'], ['de-frankfurt', 'Germany', 'Frankfurt'],
  ['nl-amsterdam', 'Netherlands', 'Amsterdam'], ['us-new-york', 'United States', 'New York'],
  ['ca-toronto', 'Canada', 'Toronto'], ['sg-singapore', 'Singapore', 'Singapore'],
].map(([id, country, city], i) => Object.freeze({ id: 'location-' + id, location_id: 'location-' + id,
  name: country + ' · ' + city, country, country_code: countryCode(country), city,
  protocol: '', priority: 1000 + i, package_id: 'standard', network_id: null,
  configured: false, supported: false, enabled: false, locked: false, status: 'unprovisioned',
  online: null, latency_ms: null, checked_at: null, health_check: 'tcp', tunnel_verified: false })));
const PROTOCOLS = new Set(['vless', 'vmess', 'trojan', 'shadowsocks', 'socks', 'http']);
const TRANSPORTS = new Set(['tcp', 'ws', 'grpc']);
const SS_CIPHERS = new Set(['aes-128-gcm', 'aes-256-gcm', 'chacha20-poly1305', 'chacha20-ietf-poly1305', 'xchacha20-poly1305', 'xchacha20-ietf-poly1305', '2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-poly1305']);
function fail(message) { throw new Error(message); }
function object(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function text(v) { return typeof v === 'string' && v.trim().length > 0; }
function endpoint(host, port) {
  host = String(host || '').trim().replace(/^\[|\]$/g, '');
  port = Number(port);
  if (!host || /[\s/@?#\\]/.test(host) || (!net.isIP(host) && !/^(?=.{1,253}$)[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?\.?$/i.test(host))) fail('The config has an invalid server host');
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('The config needs a valid server port (1–65535)');
  return { host, port };
}
function decodeBase64(s) {
  if (!text(s) || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(s) || s.replace(/=/g, '').length % 4 === 1) fail('Invalid base64 share link');
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}
function stream(network = 'tcp', security = 'none', fullJson = false) {
  if (!TRANSPORTS.has(String(network).toLowerCase())) fail('Unsupported transport; use tcp, ws or grpc');
  const allowed = fullJson ? ['none', 'tls', 'reality'] : ['none', 'tls'];
  if (!allowed.includes(String(security).toLowerCase())) fail('Unsupported share-link security; use full Xray JSON for REALITY');
}
function parseConfig(config) {
  const raw = String(config || '').trim();
  if (!raw) fail('Add a server config');
  if (Buffer.byteLength(raw, 'utf8') > 262144) fail('Config exceeds 256 KiB');
  if (raw.startsWith('{')) {
    let root; try { root = JSON.parse(raw); } catch { fail('The config is not valid JSON'); }
    if (!object(root) || !Array.isArray(root.outbounds) || !root.outbounds.length) fail('The JSON config has no outbounds');
    const endpoints = [];
    for (const ob of root.outbounds) {
      if (!object(ob)) fail('Invalid Xray outbound');
      const protocol = String(ob.protocol || '').toLowerCase();
      if (['freedom', 'blackhole', 'dns'].includes(protocol)) continue;
      if (!PROTOCOLS.has(protocol)) fail('Unsupported outbound protocol: ' + (protocol || '(missing)'));
      if (ob.streamSettings !== undefined && !object(ob.streamSettings)) fail('Invalid stream settings');
      const ss = ob.streamSettings || {};
      stream(ss.network || 'tcp', ss.security || 'none', true);
      const settings = ob.settings || {};
      const servers = ['vless', 'vmess'].includes(protocol) ? settings.vnext : settings.servers;
      if (!Array.isArray(servers) || !servers.length) fail('The outbound has no server endpoint');
      for (const server of servers) {
        if (!object(server)) fail('Invalid outbound server');
        const ep = endpoint(server.address, server.port);
        if (['vless', 'vmess'].includes(protocol) && (!Array.isArray(server.users) || !server.users.length || server.users.some(u => !object(u) || !text(u.id)))) fail('The outbound needs a user ID');
        if (protocol === 'trojan' && !text(server.password)) fail('The Trojan server needs a password');
        if (protocol === 'shadowsocks' && (!text(server.method) || !text(server.password))) fail('The Shadowsocks server needs a method and password');
        if (server.users !== undefined && (!Array.isArray(server.users) || server.users.some(u => !object(u)))) fail('Invalid server users');
        endpoints.push({ ...ep, protocol });
      }
    }
    if (!endpoints.length) fail('The JSON config needs a supported remote proxy outbound');
    return { ...endpoints[0], endpoints, format: 'xray-json' };
  }
  const scheme = (raw.match(/^([a-z0-9]+):\/\//i) || [])[1]?.toLowerCase();
  if (scheme === 'vmess') {
    let v; try { v = JSON.parse(decodeBase64(raw.slice(8).split('#')[0])); } catch { fail('Invalid VMess base64 JSON'); }
    if (!object(v) || !text(v.id)) fail('The VMess config needs a user ID');
    const ep = endpoint(v.add, v.port);
    const tls = String(v.tls || '').toLowerCase();
    if (!['', 'none', 'tls', '1', 'true', '0', 'false'].includes(tls)) fail('Unsupported VMess security');
    if (v.aid !== undefined && (!Number.isInteger(Number(v.aid)) || Number(v.aid) < 0)) fail('Invalid VMess alterId');
    stream(v.net || 'tcp', ['', 'none', '0', 'false'].includes(tls) ? 'none' : 'tls');
    return { ...ep, protocol: 'vmess', format: 'vmess', vmess: v };
  }
  if (scheme === 'ss') {
    let body = raw.slice(5).split('#')[0];
    if (body.includes('?')) fail('Shadowsocks plugins are not supported by the engine');
    if (!body.includes('@')) body = decodeBase64(body);
    const at = body.lastIndexOf('@');
    if (at < 1) fail('Invalid Shadowsocks link');
    const credentials = body.slice(0, at);
    const decoded = credentials.includes(':') ? decodeURIComponent(credentials) : decodeBase64(credentials);
    const colon = decoded.indexOf(':');
    if (colon < 1 || !decoded.slice(colon + 1)) fail('The Shadowsocks link needs a method and password');
    if (!SS_CIPHERS.has(decoded.slice(0, colon))) fail('Unsupported Shadowsocks cipher');
    let u; try { u = new URL('http://' + body.slice(at + 1)); } catch { fail('Invalid Shadowsocks endpoint'); }
    if (u.pathname !== '/' || u.search || u.username) fail('Invalid Shadowsocks endpoint');
    const explicitPort = (body.slice(at + 1).replace(/\/$/, '').match(/:(\d+)$/) || [])[1];
    return { ...endpoint(u.hostname, explicitPort || u.port), protocol: 'shadowsocks', format: 'ss' };
  }
  if (!['vless', 'trojan', 'socks', 'socks5', 'http'].includes(scheme)) fail('Unsupported protocol; use VLESS, VMess, Trojan, Shadowsocks, SOCKS5, HTTP or full Xray JSON');
  let u; try { u = new URL(raw); } catch { fail('Invalid VPN share link'); }
  // VLESS/Trojan importers default to 443; generic proxy links must specify a port.
  // WHATWG URL removes explicit :80 from HTTP URLs; retain the authority's actual port.
  const authority = raw.slice(raw.indexOf('://') + 3).split(/[/?#]/)[0];
  const explicitPort = (authority.slice(authority.lastIndexOf('@') + 1).match(/:(\d+)$/) || [])[1];
  const ep = endpoint(u.hostname, explicitPort || u.port || (['vless', 'trojan'].includes(scheme) ? 443 : 0));
  if (['vless', 'trojan'].includes(scheme)) {
    if (!u.username || (scheme === 'vless' && u.password)) fail('The share link needs valid credentials');
    try { decodeURIComponent(u.username); } catch { fail('Invalid encoded credentials'); }
    const network = u.searchParams.get('type') || 'tcp', security = u.searchParams.get('security') || (scheme === 'trojan' ? 'tls' : 'none');
    stream(network, security, scheme === 'vless' && security === 'reality');
    if (security === 'reality') {
      if (!['tcp', 'grpc'].includes(network)) fail('REALITY requires TCP or gRPC');
      const key = u.searchParams.get('pbk') || '', sid = u.searchParams.get('sid') || '', spider = u.searchParams.get('spx') || '/';
      if (!/^[A-Za-z0-9_-]{43}$/.test(key) || Buffer.from(key, 'base64url').length !== 32) fail('REALITY requires a 32-byte base64url public key');
      if (!/^[0-9a-f]{0,16}$/i.test(sid) || sid.length % 2) fail('Invalid REALITY short ID');
      if (!spider.startsWith('/')) fail('REALITY spider path must begin with /');
    }
    if (scheme === 'vless' && !['', 'none'].includes(u.searchParams.get('encryption') || '')) fail('VLESS encryption must be none');
    const flow = u.searchParams.get('flow');
    if (flow && !(scheme === 'vless' && flow === 'xtls-rprx-vision' && network === 'tcp' && ['tls', 'reality'].includes(security))) fail('Unsupported flow for this transport');
    const header = u.searchParams.get('headerType') || u.searchParams.get('camouflage') || '';
    if (network === 'tcp' && !['', 'none', 'http'].includes(header.toLowerCase())) fail('Unsupported TCP header type');
  } else {
    if (u.pathname && u.pathname !== '/') fail('Proxy links cannot contain a path');
    if (u.search) fail('Unsupported proxy query parameters');
    if (!!u.username !== !!u.password) fail('Proxy authentication needs both username and password');
  }
  return { ...ep, protocol: scheme === 'socks5' ? 'socks' : scheme, format: scheme };
}
function validateServerConfig(config) { try { parseConfig(config); return ''; } catch (e) { return e.message; } }
function applyOverrides(config, sni, host) {
  sni = String(sni || '').trim(); host = String(host || '').trim();
  if (!sni && !host) return config;
  const raw = String(config).trim();
  if (/^vmess:\/\//i.test(raw)) {
    const parsed = parseConfig(raw), v = parsed.vmess;
    if (sni) v.sni = sni;
    if (host) v.host = host;
    return 'vmess://' + Buffer.from(JSON.stringify(v)).toString('base64');
  }
  if (raw.startsWith('{')) {
    const root = JSON.parse(raw);
    for (const ob of root.outbounds || []) {
      const ss = ob.streamSettings; if (!ss) continue;
      if (sni && ss.tlsSettings) ss.tlsSettings.serverName = sni;
      if (sni && ss.realitySettings) ss.realitySettings.serverName = sni;
      if (host && ss.network === 'ws') { ss.wsSettings = ss.wsSettings || {}; ss.wsSettings.headers = ss.wsSettings.headers || {}; ss.wsSettings.headers.Host = host; }
    }
    return JSON.stringify(root);
  }
  if (/^(vless|trojan):\/\//i.test(raw)) {
    const u = new URL(raw);
    if (sni) u.searchParams.set('sni', sni);
    if (host) u.searchParams.set('host', host);
    return u.toString();
  }
  return config;
}
function mergeLocations(rows) {
  const ids = new Set(rows.map(r => r.id));
  const locations = new Set(rows.filter(r => r.configured).map(r => countryCode(r.country) + ':' + String(r.city || '').trim().toLowerCase()));
  return [...rows, ...LOCATIONS.filter(l => !ids.has(l.id) && !locations.has(l.country_code + ':' + l.city.toLowerCase())).map(l => ({ ...l }))];
}
module.exports = { LOCATIONS, PROTOCOLS, parseConfig, validateServerConfig, applyOverrides, mergeLocations };
