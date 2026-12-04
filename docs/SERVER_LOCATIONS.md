# Monarch server locations and authorized provisioning

## Current state

Monarch includes eight **location placeholders**, not public VPN services: South Africa (Johannesburg and Cape Town), United Kingdom (London), Germany (Frankfurt), Netherlands (Amsterdam), United States (New York), Canada (Toronto), and Singapore. The source of truth is `monarch-api/lib/tunnel-catalog.js`; the checked-in app metadata is `monarch-app/servers.js`.

Each built-in location has `configured: false`, `supported: false`, `enabled: false`, `status: "unprovisioned"`, and null health measurements. It has no endpoint, credentials, encrypted blob or connection configuration. A location appearing in Monarch does **not** mean a server exists there. No server was deployed, paid for, or provisioned as part of this change. No public VPN endpoints or usable authentication keys were supplied. SlipNet was a reference only; no SlipNet code was used.

## Provision only infrastructure you are authorized to operate

1. Obtain an authorized VPS in the intended city/region. Confirm its actual hosting region with the provider; the location labels in this repository are not evidence of deployment or verified exit geography.
2. Set up and secure a maintained Xray-compatible service using its upstream documentation. Apply OS updates, a restrictive firewall, strong administrator access controls, and appropriate logging/privacy policies. Open only the ports you intentionally serve. Do not expose an unauthenticated public HTTP/SOCKS proxy.
3. Generate actual, unique client credentials on that service. For TLS, obtain and maintain a certificate for a hostname you control. Do not reuse demo UUIDs/passwords, publish secrets, or disable certificate verification merely to make a check pass.
4. Independently test a real client connection and traffic through the service. A successful Monarch TCP probe means only that a port accepted a TCP connection; it does not validate the user credentials, TLS certificate, proxy handshake, routing, exit country, DNS behavior, throughput or full tunnel.
5. Sign into the existing Monarch admin panel. Add a unique server ID and descriptive name, actual country/city, membership tier, priority, and **the real authorized configuration**. The country/city are administrator-supplied labels. No new API keys or provisioning provider integration is required by this catalog feature.
6. Save a normal VLESS, VMess, Trojan or Shadowsocks link; SOCKS5/HTTP proxy links; or a full Xray JSON configuration with supported remote outbounds. A generic proxy link must include an explicit port. Store credentials in the admin configuration, never in `servers.js`, `catalog.js`, HTML, build logs or this guide. Ensure the native importer and packaged engine support the chosen format.
7. Confirm the public catalog contains only metadata, while an authenticated member with the required tier receives an encrypted `blob`. A locked tier, maintenance row, disabled/deleted row, invalid configuration or unsupported protocol must not receive a blob or probe target. Test with both an allowed account and a lower-tier account.
8. Refresh the app or rebuild using `node monarch-app/scripts/bundle-servers.js`. A real configured server with matching country/city replaces that location placeholder. Removing or disabling it removes its real record; a harmless unprovisioned city placeholder may remain. A failed build-time fetch bundles only the eight unprovisioned locations rather than resurrecting an old server list.

### Supported configuration contract

The backend derives the protocol, host and port from the configuration, not a display label or SNI/Host override. SNI is **not** the TCP probe destination.

- VLESS and Trojan share links: nonempty user/password, host, valid port (443 if omitted), `tcp`, `ws` or `grpc` transport, and `none`/`tls` security. The native importer additionally requires canonical UUIDs for VLESS/VMess URI credentials. VLESS also supports REALITY on TCP/gRPC with a 32-byte base64url public key, valid even-length hexadecimal short ID, and slash-prefixed spider path. Vision flow is restricted to VLESS over TCP TLS/REALITY.
- VMess share links: base64 or base64url JSON, real `add`, valid `port`, nonempty `id`, supported transport and TLS flags. SNI/Host overrides update the decoded VMess object and re-encode it; VMess is never parsed as a host-based URL.
- Shadowsocks: SIP002 base64 credentials or legacy fully encoded credentials plus a host and explicit port. External Shadowsocks plugin parameters are rejected.
- SOCKS/SOCKS5 and HTTP: host, explicit valid port, and optional complete username/password pair. No arbitrary URL path or unsupported query parameters. Use authenticated services under your control.
- Full Xray JSON: one or more remote VLESS, VMess, Trojan, Shadowsocks, SOCKS or HTTP outbounds with valid server endpoints and required credentials. Direct (`freedom`), block (`blackhole`) and DNS helper outbounds are allowed but do not count as remote proxy endpoints. TCP, WebSocket and gRPC streams are supported; full JSON can also express supported TLS/REALITY settings.

SSH, DNSTT, WireGuard share links and unknown outbound protocols are rejected, not relabeled as working tunnels. Validation is structural/capability validation, not proof that the configuration will successfully authenticate or carry traffic. For complex multi-outbound routing the single advertised TCP target is the first supported remote endpoint; this does not verify the complete routing graph.

## API response contracts

### `GET /api/v1/vpn/catalog` — unauthenticated metadata only

Top-level fields:

```json
{
  "revision": 1,
  "issued_at": "ISO-8601 timestamp",
  "health_check": "tcp",
  "health_stale_after_ms": 300000,
  "tunnel_verified": false,
  "servers": []
}
```

Each real server contains `id`, `name`, `country`, `country_code`, `city`, derived `protocol`, `priority`, `package_id`, `network_id`, `enabled`, `configured`, `supported`, `maintenance`, `status`, `online`, `latency_ms`, `checked_at`, `health_check` and `tunnel_verified`. Built-in locations additionally have `location_id` and `locked: false`; `maintenance` is not needed on placeholders. Location IDs are stable strings such as `location-za-johannesburg`.

Public responses never include `config`, `config_json`, `blob`, endpoints, authentication credentials, raw provider metadata or project IDs. `configured` is a boolean metadata field, not a configuration payload. Unknown/unsupported legacy rows have `configured: false`, `supported: false`, `status: "unsupported"` and no usable tunnel material.

### `GET /api/v1/vpn/servers[?all=1]` — authenticated member catalog

Includes the public response fields plus existing `update_mode`, `force_update`, `note`, and `networks` fields. Each real server has `locked` based on the authenticated member's effective rank. Unknown tiers and invalid ranks fail closed. By default locked records are omitted; `?all=1` includes their metadata **without** credentials or endpoints. Placeholders remain unprovisioned regardless of tier.

Only an enabled, published, supported, configured, non-maintenance server allowed by the member's rank receives:

- `blob`: base64 of the existing AES-256-GCM `.monarch` payload. Decrypted fields remain `{v:1,name,country,city,protocol,tier,exp:null,note:"",config}`.
- `endpoint_host`: actual parsed TCP destination hostname/IP, never SNI or an HTTP Host override.
- `endpoint_port`: integer TCP destination port. These two metadata fields support authenticated native device TCP probes and contain no credentials.

An `offline` TCP result does not remove the authorized encrypted configuration; automatic selection can avoid it while the user/admin diagnoses connectivity. Cached or bundled metadata is never an independent source of new connection credentials.

### Health semantics and persistence

The active backend health loop probes enabled supported servers every 120 seconds with bounded concurrency (five probes), a four-second TCP timeout, and measured elapsed time. `status` is `online`, `offline`, `unknown`, `maintenance`, `unsupported` or `unprovisioned`. `online` is boolean only for a fresh real TCP result and null otherwise. `latency_ms` is a measured nonnegative number only for a fresh successful probe, otherwise null. `checked_at` is an ISO timestamp for the last measurement when parseable. Missing, invalid, future, or older-than-five-minute results are not shown as current online/offline health. Both backend TCP and device TCP results are reachability checks only.

The existing `online` and `checked_at` database columns are retained. Measured latency is held in backend memory; after restart it is null until rechecked. No new schema migration is required. Probe updates include the original `config` in the SQL condition, preventing an in-flight check from overwriting the database health of an edited endpoint. Admin saves clear persisted old health. Timer handles are unreferenced so importing/registering routes does not keep test processes alive.

## Verification

Run `node --test test/catalog-backend.test.js test/app.test.js` for catalog redaction, tier locking, unprovisioned locations, deleted/disabled merge behavior, malformed/unsupported inputs, decoded VMess/SS/full JSON destinations, admin encrypted exports, actual loopback TCP measurement, and timestamp freshness. These tests run locally and do not deploy or connect to third-party VPS infrastructure.
