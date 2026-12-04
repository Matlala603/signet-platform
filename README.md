# Monarch tunneling upgrade

This is the uploaded Monarch Capacitor/Android application, enhanced without replacing its existing screen layout or five-tab navigation. It includes refined glass styling, lower background UI work, health-aware location selection, offline location presets, saved/imported tunnel profiles, and a hardened native Xray connection pipeline.

The browser Preview is UI-only. Real device-wide tunnels require the native Android APK, VPN permission, a compatible authorized server endpoint and the existing membership/API configuration. The eight built-in city presets are visibly unprovisioned until you add real endpoints. No live VPN hosting or production deployment is included.

## Start here

Read [the upgrade and Android build guide](docs/UPGRADE_HANDOFF.md), [server location provisioning](docs/SERVER_LOCATIONS.md), [current validation evidence](docs/VALIDATION_CURRENT.md), and [native capabilities and limitations](monarch-app/native/NATIVE_API.md). The uploaded historical validation report is retained but superseded by the current report for this upgrade.

```sh
npm ci
npm test
npm run build:web
npm run preview
```

The preview runs on port 3000. `npm start` runs the original PostgreSQL-backed production API, not the UI preview. Build instructions and required encryption/signing keys are in the upgrade guide. No `.apk` is included because this task did not have the existing build/signing secrets or a physical Android device.

Native protocol import supports VLESS, VMess, Trojan, Shadowsocks, SOCKS5/HTTP(S) proxy configurations and compatible full Xray JSON. Xray TLS, WebSocket, gRPC and validated VLESS Reality settings are distinct from SlipNet's separate DNSTT/Slipstream/SSH/Tor engines; those engines have not been included or relabelled. SlipNet was a feature reference only, and no SlipNet source was copied.
