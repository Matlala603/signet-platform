# Combined Monarch build: implementation status

## Included in this source revision

- One Android application and one `VpnService` remain the packaging/session boundary. `EngineManager` serializes engine ownership and releases the previous owner before a new engine is selected.
- The Capacitor plugin exposes engine selection, selected/active engine state, HA profile validation, and the four requested HA mode identifiers.
- Xray/V2Ray remains the existing engine and keeps its existing core, SOCKS, DNS bridge, and `vtun2socks` path.
- A native HA SSH runtime is now included for three SSH-based transport profiles: direct SSH, SSH wrapped in verified TLS/SNI, and SSH reached through an HTTP payload/proxy handshake. The SSH host key must match a configured SHA-256 fingerprint. A local SOCKS5 CONNECT adapter feeds TCP streams into SSH `direct-tcpip` channels; DNS queries are forwarded as DNS-over-TCP through the SSH session.
- The HA SSH SOCKS adapter is TCP-only. It does not implement SOCKS5 UDP ASSOCIATE, and startup does not claim UDP support.
- The `dns_tunnel` profile is still schema validation only. It is not DNSTT: the separate DNSTT Android client and its server-side DNS tunnel service are not bundled. DNS-over-TCP carried inside SSH is a DNS resolver path, not a DNS tunnel protocol.
- `HaTunnelConfig` validates required fields for all four profile types. SSH-based profiles require credentials and an explicit server host-key fingerprint; TLS mode also requires SNI; HTTP-payload mode requires a valid request and header terminator; DNS tunnel profiles require a domain and public key.
- Server catalogue rows have `engine_type`, `transport_mode`, and `worker_id` metadata. Admin server cards show engine, transport, health status, and worker assignment. HA entries remain unavailable until a compatible worker is actually registered and verified.
- PXXL worker registration and heartbeat use an allow-listed capability contract. The bundled worker advertises only its implemented capability: Xray/VLESS over WebSocket/TLS. The current worker does not claim SSH, HTTP-payload, TLS-wrapped SSH, or DNSTT server services.
- The existing automated Android workflow packages every `native/*.kt` source and the JSch dependency into the same APK.

## Remaining integration / release work

- A compatible SSH service must be deployed on PXXL workers before HA profiles can be published in the server catalogue. Worker capability claims must reflect a real reachable SSH service, not only the presence of the Android client runtime. The configured `host_key_sha256` must be the actual server host-key fingerprint (for example, the SHA256 value from `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256`), not a sample value.
- The standalone `dns_tunnel` mode still needs a DNSTT-compatible Android client, server, domain delegation/NS records, and worker health checks. Do not advertise it as implemented.
- The native SSH runtime has passed local source compilation against interface stubs and profile regression checks, but it has not yet been compiled by the Android Gradle toolchain or tested against a live SSH/TLS/HTTP-payload server on a physical device. Treat it as an integration candidate, not a production-certified transport.
- The current PXXL Node image remains an Xray/VLESS WebSocket/TLS worker. The admin/backend capability checks deliberately fail closed while no compatible HA worker reports a verified service endpoint.
- No protected HA Tunnel Plus code was copied or extracted.

## Validation

- `node --check` passes for the modified application and API JavaScript.
- `node monarch-api/tests/ha-config.test.js` covers SSH, SSL/TLS, HTTP-payload, DNS profile validation and incomplete-profile rejection. The root Node test suite also covers worker capability validation and fail-closed HA provisioning.
- `sh test/kotlin/run-ha-runtime-regression.sh` exercises HA profile parsing, engine ownership, host-key pin matching and compiles the native SSH transport source against lightweight API stubs. Stub compilation is not a substitute for Android Gradle compilation or live SSH transport tests.
- Full Android/Gradle APK build, physical VPN session tests, and live server verification remain unverified.

## Build requirements

The GitHub workflow requires `FILE_KEY` (64 hexadecimal characters). A stable Android signing identity also requires `DEBUG_KEYSTORE_B64`. A debug APK can be assembled by CI once the required secret is supplied. Physical device testing and live server verification remain separate release gates.


## Existing HA profile import (current source update)

The Android app's Servers > Import configuration flow now accepts portable HA profiles in JSON, `ssh://` URI, or plain-text `key=value` form. Imported HA profiles are saved with `engine: "ha"` and dispatched to the HA engine rather than being incorrectly treated as Xray profiles. The picker also accepts `.hat` files only as a file selection hint: readable JSON/text content can be imported, but encrypted/protected HA Tunnel Plus `.hat` containers are not decrypted or reverse-engineered. The supplied HA Tunnel Plus APK is an installer, not an exported server profile. To establish exact `.hat` compatibility, obtain a sample configuration exported by the user's own HA Tunnel Plus app and use a documented/exported plaintext representation or the app vendor's supported interchange mechanism.

Import does not invent missing server credentials or trust metadata. For SSH-based profiles, Monarch still requires the server's SHA-256 SSH host-key fingerprint and validates it before connecting. Ask the server operator for that fingerprint if the exported profile does not include it. DNS-tunnel profiles remain metadata-only until the compatible DNS tunnel runtime is bundled.
