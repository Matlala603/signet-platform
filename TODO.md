# Monarch tunneling upgrade

- [x] Preserve the existing screen layout, five-tab navigation, branding, and Capacitor/Android architecture. Enhance the existing glassy aesthetic with refined transparency, highlights, borders, and accessible contrast without rearranging screens.
- [x] Improve startup, scrolling, interaction, and connection-state updates by reducing unnecessary rendering and background work. Avoid overlapping polling and requests, preserve setup form input, and respect reduced motion.
- [x] Provide native device-wide tunneling through the existing Android VPN engine, with accurate connecting, connected, disconnected, and error states. Expose only protocols/transports backed by implemented native engines; never simulate connectivity.
- [x] Provide a built-in server catalog organized by country and city, with clear availability and provisioning status. Allow server-location selection and automatic selection among eligible configured endpoints using measured health and latency. Unprovisioned locations must not be presented as live servers.
- [x] Manage saved tunnel profiles and configuration imports for built-in and user-provided servers. Correct broken profile generation, preserve fields during mode changes, and support native-safe secure profile storage.
- [x] Show real connection duration, traffic measurements and actionable diagnostics without simulated connectivity or performance data; make counter scope explicit.
- [x] Package the updated hybrid app source, build instructions, and deployment requirements. Validate the implementation through automated source/runtime tests and a read-only integration review. Physical Android tunneling and live server validation remain unverified unless a real device and authorized endpoints are available.

## Release prerequisites not performed

- [ ] Build/sign the APK using the existing FILE_KEY and signing key; neither was supplied to this task.
- [ ] Provision actual authorized server endpoints and credentials for the desired locations; location presets are not hosted services.
- [ ] Validate live traffic, DNS/IPv6 behavior, cancellation, network handover and performance on a physical Android phone. No phone was attached.

Native sources type-checked with Android API classes and isolated Capacitor/security stand-ins, and configuration/probe regression tests pass. This is not an APK build or JNI/physical-device test. The ordinary PostgreSQL integration test remains skipped without TEST_DATABASE_URL.
