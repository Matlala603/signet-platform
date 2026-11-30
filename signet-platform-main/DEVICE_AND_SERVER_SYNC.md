# Monarch 1.4.1 — device continuity and server catalogue delivery

## Device recognition after reinstall

- Android registration uses `Settings.Secure.ANDROID_ID` through the native `MonarchVpn.stableDeviceId` plugin.
- On Android 8+ the app-scoped identifier normally persists across an ordinary uninstall/reinstall for the same Android user, package name, and signing certificate.
- The API hashes the identifier with `DEVICE_SALT` before storing it. Manufacturer/model are included for compatibility with the existing v1.4 registration format.
- Session tokens are stored encrypted using Android Keystore-backed AES-GCM. Android removes app preferences and the Keystore key on uninstall; after reinstall, Monarch re-registers using the stable ID and resolves to the existing server-side user record.
- It is not a hardware attestation or absolute device identity guarantee. Factory reset, Android user/profile changes, package changes, and signing-key changes can change the identifier. Device IDs can also be spoofed on compromised devices.

## Admin-to-mobile server catalogue

- Admin create/update, enable/disable, and delete routes increment the catalogue revision.
- The mobile app fetches `/api/v1/vpn/servers?all=1` after registration/login, when returning to the foreground, on manual refresh, and every two minutes while the app is foregrounded and automatic updates are enabled.
- The API marks the response `Cache-Control: no-store`.
- The app validates the response shape and, on Android, asks the native plugin to decrypt and parse every unlocked server blob using the same `FILE_KEY` and parser used by the connection path.
- Malformed entries are skipped with a diagnostic log. The last-known-good catalogue is retained if the response is malformed or all rows fail validation. A valid empty catalogue is accepted so admin deletion of all servers is reflected.
- The admin/backend and Android build must use the exact same 64-character hexadecimal `FILE_KEY`. Changing it invalidates already-published blobs and imported `.monarch` files encrypted with the previous key.

## API deployment secrets

Set these secrets/environment variables on the API host:

- `DATABASE_URL`
- `PUBLIC_URL` (HTTPS URL)
- `JWT_SECRET` (at least 32 characters)
- `DEVICE_SALT` (at least 32 characters; keep stable across deployments)
- `ADMIN_KEY` (at least 20 characters)
- `FILE_KEY` (exactly 64 hexadecimal characters; must match the Android build secret)
- `APP_CERT_SHA256` (optional signing-certificate SHA-256 pin; set it to the official APK signing certificate hash to enable server-side signature matching)

The API now fails at startup if a required secret is missing or malformed. The placeholder values in `.env.example` are examples only; generate real secrets and never deploy those literal placeholders.

## Android build

The GitHub Actions workflow builds a debug-signed arm64 APK. Configure `FILE_KEY` and `DEBUG_KEYSTORE_B64` in the app repository's GitHub Actions secrets. `DEBUG_KEYSTORE_B64` must remain the same keystore for every update. The generated Android `versionCode` increases with the workflow run number; the displayed app version is 1.4.1.

This source archive has passed static JavaScript/Python syntax checks and ZIP integrity checks. It has **not** been compiled into an APK or tested against a live API/device in this environment because Android SDK/Gradle and package-registry network access were unavailable. A successful GitHub Actions run and a real-device reinstall/server-publish test are still required before calling it production-ready.

## Security boundary

The shared `FILE_KEY` is compiled into the Android APK to preserve the existing encrypted `.monarch` file and server-catalogue format. It can be extracted from a repackaged/reversed APK, so it is not a hardware-backed secret and should not be the only protection for premium configurations. Membership authorization must remain enforced by the API. A stronger future design would use per-device public-key encryption with private keys held in Android Keystore. The Android ID is also an app-scoped identifier, not hardware attestation.
