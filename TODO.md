# Monarch tunneling upgrade

- [x] Preserve the existing screen layout, five-tab navigation, branding, and Capacitor/Android architecture. Enhance the existing glassy aesthetic with refined transparency, highlights, borders, and accessible contrast without rearranging screens.
- [x] Improve startup, scrolling, interaction, and connection-state updates by reducing unnecessary rendering and background work. Avoid overlapping polling and requests, preserve setup form input, and respect reduced motion.
- [x] Provide native device-wide tunneling through the existing Android VPN engine, with accurate connecting, connected, disconnected, and error states. Expose only protocols/transports backed by implemented native engines; never simulate connectivity.
- [x] Provide a built-in server catalog organized by country and city, with clear availability and provisioning status. Allow server-location selection and automatic selection among eligible configured endpoints using measured health and latency. Unprovisioned locations must not be presented as live servers.
- [x] Manage saved tunnel profiles and configuration imports for built-in and user-provided servers. Correct broken profile generation, preserve fields during mode changes, and support native-safe secure profile storage.
- [x] Show real connection duration, traffic measurements and actionable diagnostics without simulated connectivity or performance data; make counter scope explicit.
- [x] Package the updated hybrid app source, build instructions, and deployment requirements. Validate the implementation through automated source/runtime tests and a read-only integration review. Physical Android tunneling and live server validation remain unverified unless a real device and authorized endpoints are available.

## Combined build status and release prerequisites

- [x] Keep Xray and the HA SSH runtime behind one VPN service with one active engine owner.
- [x] Add direct SSH, TLS/SNI-wrapped SSH and HTTP-payload SSH client source with SSH host-key pinning and a TCP-only local SOCKS adapter.
- [x] Fail closed for DNSTT and for HA catalogue provisioning until a real compatible server worker is present.
- [ ] Implement/package the separate DNSTT Android client and deploy its authoritative DNS tunnel service.
- [ ] Deploy and verify compatible SSH, TLS-wrapper and HTTP-payload server endpoints on PXXL; current PXXL worker advertises Xray/VLESS/WS/TLS only.
- [ ] Complete the Android Gradle build with `FILE_KEY`, then test actual SSH modes on a physical Android device.
- [ ] Build/sign the APK using the stable signing identity, provision authorized endpoints and run traffic/DNS/IPv6/cancellation/network-handover tests on a physical device.

The JavaScript/API test suite and the local Kotlin HA profile/host-key/engine regression checks pass. The Kotlin transport source has only been type-checked against lightweight JSch/Android API stubs here; this is not an Android SDK/Gradle build, a live SSH handshake or a physical-device test. The PostgreSQL integration test remains skipped without `TEST_DATABASE_URL`.
