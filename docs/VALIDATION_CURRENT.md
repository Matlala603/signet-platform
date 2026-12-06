# Current upgrade validation

This report supersedes the uploaded `VALIDATION_REPORT.md` for the changes in this handoff.

The final Node suite reports **40 tests: 39 passed, 0 failed, 1 skipped**. The skipped test requires a real `TEST_DATABASE_URL`. Tests cover profile generation, VMess scheme and Unicode handling, form-state preservation, the original five-tab navigation, browser-native boundaries, unprovisioned locations, catalog credential redaction, tier locking, real local TCP probe behavior, server selection, timestamp freshness, and explicit imported-profile priority including expiry checks.

The native configuration/probe runner reports **33 passed**. All top-level native Kotlin sources also type-checked using Kotlin 1.9.25, Android API classes, and isolated Capacitor/security stand-ins. Notification API deprecation warnings remain. This compile check does not prove the final Gradle dependency graph, manifest, APK, JNI runtime or physical device behavior. All 11 supplied engine checksums matched during implementation; matching the supplied checksums is not an independent security audit of those binaries.

`npm run build:web` succeeds. JavaScript syntax checks and the Android setup Python syntax check succeed. The UI preview health and route manifest return HTTP 200, as do the required frontend modules and offline country flags. Native source paths are not served by the preview. Validation used source inspection, automated Node DOM tests and HTTP requests, not browser rendering or a measured mobile performance benchmark.

The integration review identified and resolved explicit import precedence and numeric native probe timestamp handling. Native cancellation always queues its disconnect intent, even before a pending connect updates the service state. The service uses serialized session ownership and generation-guarded callbacks, but cancellation and handover still need physical-device testing.

No production API was deployed, no paid VPS or third-party proxy was provisioned, no usable credentials were invented, and no Android APK was built or installed. No live VPN, DNS-leak, Reality handshake or throughput result is claimed. The browser Preview never simulates a connected tunnel or generates fake traffic.

Before release, build with the existing encryption/signing keys, run the API against its PostgreSQL database, configure authorized endpoints, and test on an ARM64 Android device. Review the native limitations in `monarch-app/native/NATIVE_API.md`, particularly lack of a persistent kill switch, the app UID exclusion, hostname-bootstrap DNS and protocol-dependent UDP support.
