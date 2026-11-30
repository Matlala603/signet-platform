# Monarch v1.4.3 — VPN setup visibility and device identity

## UI
- Added a clearly labelled **VPN Setup** action directly inside the Home VPN panel, immediately below Analytics.
- The action opens the existing Connection setup screen.
- Existing Connection setup shortcuts on Home/Servers and the existing layout/branding remain otherwise unchanged.

## Device identity
- Backend device hash now uses only `DEVICE_SALT` and the stable app-scoped Android ID.
- Manufacturer/model are retained as metadata but no longer affect the account identity hash.
- Android ID continuity across reinstall still requires the same Android signing certificate, Android user/profile, and device; a factory reset or different signing identity may change it.
- Session tokens are app data and are removed on uninstall. On reinstall, the app re-registers the same stable device identity and the backend should return the existing user record.

## Release verification
- Source-level changes only. Build and test the APK with the same release signing keystore used for prior installs.
- Do not rotate `DEVICE_SALT` without migrating existing `users.device_hash` values, or existing device registrations will no longer match.
- No DNSTT native tunnel was added by this patch; its profile remains configuration-only.
