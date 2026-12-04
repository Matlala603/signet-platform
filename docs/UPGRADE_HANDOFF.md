# Monarch tunneling upgrade

The original Capacitor/Android architecture, black-and-silver branding, power-button home screen and five-tab layout are retained. Glass surfaces now use static highlights and subtle gradients, while expensive blur is limited to fixed overlays. Reduced-motion and reduced-transparency preferences are respected. Responsiveness improvements reduce unnecessary hidden-screen work, prevent overlapping native status polls, debounce server search, preserve setup fields across mode changes and put time limits on API requests. These are implementation improvements, not a measured guarantee of zero lag on all phones.

## Tunnel profiles and locations

The profile builder supports VLESS, VMess, Trojan and Shadowsocks using the bundled Xray engine. TCP, TLS, WebSocket, WebSocket over TLS and gRPC over TLS map to actual native configuration fields. VMess output now includes the missing `vmess://` scheme. Save your profile before connecting if you want foreground automatic reconnect. Unsupported DNS-tunneling engines are not presented as working features.

You can paste a supported share link or full Xray JSON, import a text/JSON file, or open an encrypted `.monarch` file in the Android app. On Android, saved profiles use the existing Keystore-backed storage bridge rather than WebView local storage. Browser-only profiles remain in that browser, and native validation is required before device-wide use.

The location catalog includes country/city presets, but a preset is not a hosted VPN server. Unprovisioned locations are labelled **Setup required** and cannot be selected for connection. Configure your own compatible server in the admin console to make it eligible. No paid servers were purchased, and no third-party public proxies or invented credentials were embedded. See `SERVER_LOCATIONS.md` for provisioning details.

Auto select considers recent reachability and measured latency before configured priority, while respecting network, country, protocol and membership eligibility. TCP reachability is not proof of an authenticated working VPN session. The native connect path performs a separate upstream traffic check before reporting connected. Stale health measurements become unknown rather than staying green indefinitely.

## Browser preview versus installed app

The managed Preview is the real existing frontend, using an explicit browser-preview account placeholder solely to expose the screens. It does not create a membership, emulate a VPN, invent traffic, or send payment/account requests. Device-wide tunnels require Android VPN permission and the installed native build. Production account APIs still use the uploaded application's PostgreSQL-backed API; the preview server is not a replacement for that backend.

## Build the Android app

Use Node 20, Java 17 and an Android SDK compatible with Capacitor 6. Preserve your existing `FILE_KEY` secret and signing key. The same 64-character hex `FILE_KEY` must be used by the API and native build so existing encrypted profiles remain readable. Do not replace the key to work around a failed build. The uploaded prebuilt engine is arm64-v8a only.

The GitHub Actions workflow packages all frontend modules and offline flags and produces the debug APK. Locally:

```sh
cd monarch-app
npm ci
npm run prepare:web
npx cap add android
FILE_KEY="YOUR_EXISTING_64_HEX_CHARACTER_KEY" python3 native/setup_android.py
npx capacitor-assets generate --android
npx cap sync android
cd android
chmod +x gradlew
./gradlew assembleDebug
```

`cap add android` and `setup_android.py` are initial project-generation steps, not commands to repeat over an already-patched Android tree. For subsequent web-only updates use `npm run build:android` from `monarch-app`. Native source changes require copying the changed native sources into the generated Android tree or regenerating it safely. Never upload your signing key, backend JWT secret or production `.env` into source control.

## Run checks and UI preview

From the project root:

```sh
npm ci
npm test
npm run build:web
npm run preview
```

The UI preview listens on port 3000 and reports its UI-only mode at `/health`. The production API still starts using `npm start` and requires its original database and secrets. Its original API URL is preserved in `monarch-app/config.js`; deploy the updated API there or set it to your own HTTPS API before building.

## Validation boundaries

No physical Android phone was attached, no authorized live tunnel endpoint credentials were supplied, and no production services were changed. A real APK build and device tests are required before release, including VPN permission, reconnect/cancel races, tunnel traffic, DNS routing, IPv6 behavior, notification permissions and network handover. Browser Preview and automated DOM tests cannot establish VPN security or throughput.

The native build toolchain inherited development-only dependency advisories. The installed production Capacitor dependencies reported no production advisories during this task. Audit and update the build toolchain deliberately before a public release; do not blindly force-upgrade Capacitor across major versions.

SlipNet was used as a feature reference, not copied into this project. Its DNS tunnel, SSH, NaiveProxy and Tor engines are separate implementations and were not silently relabelled as Xray features. Reference: https://github.com/anonvector/SlipNet
