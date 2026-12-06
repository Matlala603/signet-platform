'use strict';

const ENGINE_TYPES = new Set(['xray', 'ha']);
const PROTOCOLS = new Set(['vless', 'vmess', 'trojan', 'shadowsocks', 'ssh', 'ssl_tls', 'http_payload', 'dns_tunnel']);
const TRANSPORT_MODES = new Set(['ws_tls', 'tcp', 'grpc', 'ssh', 'ssl_tls', 'http_payload', 'dns_tunnel']);

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) return value.split(',');
  return [];
}
function normalizeList(value, allowed, label) {
  const result = [...new Set(asArray(value).map(v => String(v).trim().toLowerCase()).filter(Boolean))];
  if (result.some(v => !allowed.has(v))) throw new Error(`Unsupported worker ${label}`);
  return result;
}
function normalizeCapabilities(input = {}, { legacyDefault = true } = {}) {
  const hasDeclaration = ['engine_types', 'protocols', 'transport_modes'].some(k => input[k] !== undefined);
  if (!hasDeclaration && legacyDefault) {
    return { engine_types: ['xray'], protocols: ['vless'], transport_modes: ['ws_tls'] };
  }
  const engine_types = normalizeList(input.engine_types, ENGINE_TYPES, 'engine type');
  const protocols = normalizeList(input.protocols, PROTOCOLS, 'protocol');
  const transport_modes = normalizeList(input.transport_modes, TRANSPORT_MODES, 'transport mode');
  if (!engine_types.length || !protocols.length || !transport_modes.length) throw new Error('Workers must advertise at least one engine, protocol and transport mode');

  if (transport_modes.includes('ws_tls') && (!engine_types.includes('xray') || !protocols.some(p => ['vless', 'vmess', 'trojan', 'shadowsocks'].includes(p)))) {
    throw new Error('WebSocket/TLS requires Xray and a supported proxy protocol');
  }
  for (const mode of ['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel']) {
    if (transport_modes.includes(mode) && (!engine_types.includes('ha') || !protocols.includes(mode))) {
      throw new Error(`${mode} requires the HA engine and matching protocol capability`);
    }
  }
  if (engine_types.includes('ha') && !transport_modes.some(m => ['ssh', 'ssl_tls', 'http_payload', 'dns_tunnel'].includes(m))) {
    throw new Error('HA workers must advertise at least one HA transport mode');
  }
  if (engine_types.includes('xray') && !transport_modes.some(m => ['ws_tls', 'tcp', 'grpc'].includes(m))) {
    throw new Error('Xray workers must advertise an Xray transport mode');
  }
  return { engine_types, protocols, transport_modes };
}
function hasCapability(capabilities, engineType, transportMode) {
  const c = normalizeCapabilities(capabilities, { legacyDefault: true });
  return c.engine_types.includes(engineType) && c.transport_modes.includes(transportMode);
}

module.exports = { ENGINE_TYPES, PROTOCOLS, TRANSPORT_MODES, normalizeCapabilities, hasCapability };
