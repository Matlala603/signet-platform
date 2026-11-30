# Monarch v1.4.2 connection UI fix

- Added a visible Connection setup shortcut to the Home screen.
- Added a Connection setup shortcut to the Servers screen.
- Existing Settings > Connection setup route remains available.
- No app icon, logo, theme, or existing screen layout was intentionally redesigned.
- Existing native Xray transport behavior is retained.

Limitations requiring device/server verification:
- DNSTT is still profile-only in this source; no native DNSTT tunnel process is launched.
- A successful connection depends on the configured endpoint supporting the selected transport and credentials.
- APK compilation and live device tests were not run in this environment.
