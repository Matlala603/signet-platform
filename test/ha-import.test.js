const test = require('node:test');
const assert = require('node:assert/strict');
require('../monarch-app/ha-import.js');
const parse = globalThis.MonarchHaImport.parse;

test('imports HA JSON without changing server credentials or transport fields', () => {
  const input = { mode: 'ssl_tls', host: 'edge.example.net', port: 443, sni: 'front.example.net', username: 'alice', password: 'secret', host_key_sha256: 'SHA256:abc' };
  const result = parse(JSON.stringify(input), 'existing-server.json');
  assert.equal(result.mode, 'ssl_tls');
  assert.equal(result.config.host, input.host);
  assert.equal(result.config.username, input.username);
  assert.equal(result.config.password, input.password);
  assert.equal(result.config.sni, input.sni);
});

test('imports SSH URI credentials and transport metadata', () => {
  const result = parse('ssh://alice:p%40ss@ssh.example.net:2222?mode=ssl_tls&sni=front.example.net&host_key_sha256=SHA256%3Aabc#Office', 'profile.txt');
  assert.equal(result.mode, 'ssl_tls');
  assert.equal(result.name, 'Office');
  assert.equal(result.config.host, 'ssh.example.net');
  assert.equal(result.config.port, 2222);
  assert.equal(result.config.password, 'p@ss');
  assert.equal(result.config.sni, 'front.example.net');
});

test('imports plain-text key-value settings', () => {
  const result = parse('mode=http_payload\nhost=proxy.example.net\nport=80\nusername=tester\npassword=pw\npayload=CONNECT [host_port] HTTP/1.1[crlf]Host: [host][crlf][crlf]', 'profile.conf');
  assert.equal(result.mode, 'http_payload');
  assert.equal(result.config.host, 'proxy.example.net');
  assert.equal(result.config.payload, 'CONNECT [host_port] HTTP/1.1[crlf]Host: [host][crlf][crlf]');
});

test('does not pretend to decrypt protected .hat binary containers', () => {
  assert.throws(() => parse('\u0000\u0001\u0002protected-data', 'backup.hat'), /will not reverse-engineer/);
});

test('rejects unknown HA modes', () => {
  assert.throws(() => parse(JSON.stringify({ mode: 'unknown', host: 'x.example', port: 22 }), 'bad.json'), /Unsupported HA mode/);
});

test('multiline HTTP payload headers are preserved and do not overwrite SSH host', () => {
  const result = parse('mode=http_payload\nhost=proxy.example.net\nport=80\nusername=tester\npassword=pw\npayload=CONNECT [host_port] HTTP/1.1\nHost: [host]\nX-Online-Host: [host]\n\n', 'payload.conf');
  assert.equal(result.config.host, 'proxy.example.net');
  assert.match(result.config.payload, /Host: \[host\]/);
  assert.match(result.config.payload, /X-Online-Host/);
});
