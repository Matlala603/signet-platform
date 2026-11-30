MONARCH 1.4.1 — SOURCE PACKAGE

monarch-api/  -> deploy to the backend host.
monarch-app/  -> Android Capacitor app and native VPN engine.
.github/workflows/build-apk.yml -> GitHub Actions APK build workflow.

Required backend secrets and app-repository build secrets are documented in
monarch-api/.env.example and DEVICE_AND_SERVER_SYNC.md.

Build output: an arm64 debug-signed APK named Monarch-v1.4.1-build<run-number>.apk.
Use the same DEBUG_KEYSTORE_B64 value for every update build and the same
FILE_KEY on the backend and Android build. Never use the example key in .env.example.

Transport support is limited to what the bundled Xray core and server actually
support. DNSTT and custom HTTP payload injection are not implemented. HTTPS is
Xray HTTPUpgrade + TLS, not generic arbitrary HTTPS proxying.

The source has not been APK-compiled or live-device tested in this environment.
Run the GitHub Actions workflow and perform the device/server checks in
DEVICE_AND_SERVER_SYNC.md before public release.
