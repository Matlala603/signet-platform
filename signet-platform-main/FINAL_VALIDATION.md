# Monarch 1.4.1 source validation report

## Checks that passed in this environment

- `node --check` passed for the mobile app and all backend JavaScript files.
- Python compilation passed for the Android project injection script.
- GitHub Actions workflow YAML parsed successfully.
- Server configuration validation tests passed for Xray JSON, malformed JSON, VLESS, Trojan, VMess, Shadowsocks, and an unsupported URI scheme.
- A clean Capacitor-like fixture verified the Android injection script sets the app version, arm64 ABI, Internet/network/foreground-service permissions, and the Monarch VPN service declaration.
- The source ZIP passes the archive integrity check.

## Checks that could not be run

- Android APK compilation: this environment has no installed Android SDK or Gradle executable. The `npm install` attempt timed out because package-registry/network access was unavailable.
- Live API/database test: the configured API host could not be resolved from this environment.
- Real-phone tests: uninstall/reinstall device recognition, VPN permission flow, server connection, DNS routing, and admin publish-to-phone synchronization require an Android device and reachable backend.

## Deliberate feature limitations

- DNSTT fields can be configured and saved, but the native DNSTT client is not integrated; selecting DNSTT must report that it is not supported rather than claiming a connection.
- Custom HTTP payload/injection mode is not implemented.
- HTTPS mode is Xray HTTPUpgrade over TLS and requires a matching server-side Xray inbound. It is not a generic HTTPS proxy.
- The catalogue contains only servers published in the admin backend; no fictional country endpoints are included. The app polls every two minutes while foregrounded (plus login, resume, and manual refresh); this is polling, not push notification delivery.
- The project currently packages arm64-v8a native libraries only.

## Release gate

Do not distribute this as a production-ready APK until the GitHub Actions build succeeds and the device/backend tests above pass. Required API and GitHub secrets are described in `DEVICE_AND_SERVER_SYNC.md`. Keep `DEVICE_SALT`, `FILE_KEY`, and `DEBUG_KEYSTORE_B64` stable across updates; the API and Android build must use the same `FILE_KEY`.
