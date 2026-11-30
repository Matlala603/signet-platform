# Monarch connection engine update

This update adds a connection setup screen that applies transport overrides to the selected server's existing Xray configuration at native connection time.

## Supported settings
- HTTPS transport using Xray HTTPUpgrade + TLS, with user-configurable SNI, host, path, and port.
- Use server profile (preserves the server's original transport and security settings)
- Direct TCP transport
- WebSocket transport, including optional Host header and path overrides
- TLS with optional custom SNI/server name
- gRPC transport
- Optional custom remote port (1-65535)
- Country filtering for currently published server records (United States, Germany, United Kingdom, Netherlands, France, Canada, Singapore, South Africa)
- Android Keystore-backed AES-GCM session token storage; browser fallback remains in localStorage only when the native plugin is unavailable

## Important limitations
- The server must actually support the selected transport and port. A UI selection cannot make an incompatible server work.
- Custom HTTP payload/injection modes are not implemented.
- DNSTT is not implemented. The existing DNS resolver is ordinary VPN DNS resolution, not a DNS tunnel.
- No third-party HA Tunnel Plus APK code or proprietary connection engine was copied or scraped. Monarch uses its existing bundled Xray/V2Ray engine.
- Country filters only show servers that the backend has actually published. This archive contains no real country endpoint catalogue or credentials, so it does not invent fake USA/Germany/etc. servers.
- Users can continue adding their own valid server profiles through the existing import feature. The existing imported-config feature was retained, not duplicated.

## Build
Run the existing GitHub Actions workflow after committing these changes. It provisions the Android project, injects the engine, and builds `Monarch.apk`. The local environment did not complete `npm install` within the available build window, so no APK is claimed as built or tested here.

## User-configurable HTTPS and DNSTT profile fields
- Added an HTTPS (HTTPUpgrade + TLS) mode. Users can enter a custom port, TLS SNI, HTTPUpgrade host, and path. The selected server must support Xray's `httpupgrade` transport and TLS.
- Added a DNSTT profile editor with resolver transport (DoH/DoT/UDP), resolver endpoint, tunnel domain, 64-character hex server public key, and remote service port. The UI validates the public-key format and port values and stores the profile locally.
- Important: DNSTT is not yet an active connection engine in this build. The app does not launch `dnstt-client`, establish its local TCP forward, or route the Android VPN through it. Selecting DNSTT therefore produces an explicit unsupported-engine message instead of reporting a false connection. A production implementation needs an Android-integrated DNSTT client with VpnService-protected underlying-network sockets and a remote endpoint that serves the expected proxy/protocol.
