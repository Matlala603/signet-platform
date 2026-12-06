# Combined Monarch build

See [combined build implementation status](docs/COMBINED_MONARCH_BUILD.md) for engine selection, HA profile validation, worker capabilities, and remaining data-plane work.

This is the uploaded Monarch Capacitor/Android application, enhanced without replacing its existing screen layout or five-tab navigation. It includes refined glass styling, lower background UI work, health-aware location selection, offline location presets, saved/imported tunnel profiles, a hardened native Xray pipeline, and an independent SSH-based HA client runtime for direct SSH, TLS/SNI-wrapped SSH and HTTP-payload SSH. The HA runtime is still pending Android/real-server verification; the independent DNSTT DNS-tunnel runtime is not included yet.

The browser Preview is UI-only. Real device-wide tunnels require the native Android APK, VPN permission, a compatible authorized server endpoint and the existing membership/API configuration. The eight built-in city presets are visibly unprovisioned until you add real endpoints. No live VPN hosting or production deployment is included.

## Start here

Read [the upgrade and Android build guide](docs/UPGRADE_HANDOFF.md), [server location provisioning](docs/SERVER_LOCATIONS.md), [current validation evidence](docs/VALIDATION_CURRENT.md), and [native capabilities and limitations](monarch-app/native/NATIVE_API.md). The uploaded historical validation report is retained but superseded by the current report for this upgrade.

```sh
npm ci
npm test
npm run build:web
npm run preview
```

The preview runs on port 3000. `npm start` runs the original PostgreSQL-backed production API, not the UI preview. Build instructions and required encryption/signing keys are in the upgrade guide. No `.apk` is included because this environment has no Android SDK/Gradle installation and the required `FILE_KEY` build secret is not available. A physical device is still required for release verification, not for compilation itself.

The Xray engine supports VLESS, VMess, Trojan, Shadowsocks, SOCKS5/HTTP(S) proxy configurations and compatible full Xray JSON. The separate HA client source provides SSH, TLS/SNI-wrapped SSH and HTTP-payload SSH over TCP with SSH host-key pinning. DNS queries for those profiles use DNS-over-TCP forwarded inside the SSH session; this is not DNSTT. The independent DNSTT client/server mode is not included. No proprietary HA Tunnel Plus or SlipNet source was copied.
