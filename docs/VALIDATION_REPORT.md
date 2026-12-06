# Monarch 1.4.5 validation report

**No APK was built. No real server, Pxxl account, database or phone was used.**

## Fixed in 1.4.5 (written and checked here, not yet run on a phone)
- DNS leak: lookups now enter a local Xray inbound and leave through the proxy. pdnsd is no longer started. A DNS test must pass before Connected is shown.
- Reconnect with back-off after a dropped server or a network change. The tunnel stays open meanwhile, so traffic is paused instead of leaving unprotected. Controlled by Settings > Auto reconnect.
- Connect, disconnect and reconnect run on one engine thread, removing the service race.
- Notification permission is requested on Android 13+.
- Coupon limits: the coupon row is locked, recent unpaid orders reserve a use, and free orders re-check the limit. An order paid more than 30 minutes after checkout is still honoured, so a limit can be exceeded in that case.
- Pushing to main builds the APK but no longer publishes a release. Publish by running the workflow with "publish" ticked.

## Added in 1.4.5
Server address, ALPN and tunnel DNS settings; TRIAL_DAYS and NEW_DEVICES_PER_IP_PER_DAY; checksum verification of bundled engine files.

## Added in the second 1.4.5 update
- Email sign-in with one-time codes (Resend): keeps a membership across phones. Needs RESEND_API_KEY and MAIL_FROM on a verified domain. TRIAL_REQUIRES_EMAIL=1 gives a new phone its trial only after a new email is verified (off by default).
- DNS over HTTPS inside the tunnel.
- TLS certificate setting (require, or skip).
- Add your own server in the app and export it as .monarch. The admin panel could already export .monarch files.
- Security correction: server address and "skip certificate check" now work only on servers added on that phone. The first 1.4.5 zip let a member redirect a paid server's address.

## Also fixed (from 1.4.4)
- The newer code now sits at the root, where deployment and the APK build read it. Duplicate folder and stray file removed.
- Device hash change no longer creates new accounts: old records are migrated at next sign-in.
- Account recovery: admin can move a new phone onto an old membership.
- PayFast: passphrase required when live, merchant check, confirmation with PayFast, all-or-nothing fulfilment, retries on server errors.
- Admin rate limit no longer locks out successful admin work.
- SNI/Host override no longer corrupts VMess links.
- "Use server profile" no longer applies leftover override values.
- Optional database certificate verification (`DATABASE_CA`).
- Release APK (not debuggable), signed with the existing keystore.

## Added
SOCKS5 links, server maintenance mode, bundled public server list, flags, Online/Offline health checks, Pxxl node creation, reset in VPN Setup, file version check.

## Tests that ran and passed
- All JavaScript tests: 19, including schema, coupons, phone transfer and email sign-in on a temporary PostgreSQL 16 (through a psql-based stand-in for the `pg` library). The database test is skipped unless TEST_DATABASE_URL is set. The original schema also upgraded cleanly.
- `sh test/kotlin/run.sh`: 23 checks on the real XrayConfigFactory.kt and MonarchCrypto.kt, plus the backend opening a phone-made .monarch file.
- `sh test/kotlin/compile.sh`: Kotlin type-checks against hand-written Android and Capacitor stand-ins.
- Headless browser with a mocked engine: earlier checks, email code flow, own server add/export, DoH and certificate settings.
- Final test failures: none.

## Not tested
Gradle/APK build; anything on a phone (VPN, DNS, DoH on the bundled Xray 25.9.11 core, file saving, permission prompt); real npm libraries and the new HTTP routes in server.js; Resend delivery; Dockerfile build; live Pxxl; live PayFast; any real VPN connection.

Phone checks before release: connect; run a DNS leak test, with and without DoH; switch Wi-Fi to mobile data; stop the server and watch it reconnect; disconnect during "Reconnecting"; verify an email; add and export a server.

## Known problems still open
1. FILE_KEY can be extracted from the APK. The phone must be able to decrypt a config to use it, so this cannot be fully prevented. The practical protection is separate, revocable credentials per member on the VPN servers, which is not built.
2. Trial abuse: without TRIAL_REQUIRES_EMAIL the device ID is enough. With it, someone with many email addresses can still get extra trials.
3. Google login is not built.
4. DoT is not built into the app; Android's Private DNS setting can be used instead. A DNS address reachable only on the local network will not work.
5. DNSTT engine and custom payload injection are not built.
6. Bundled binaries are checksum-pinned but of unverified origin.

## Deploy in this order
1. Back up the database. Keep DEVICE_SALT, FILE_KEY and the keystore unchanged.
2. API variables: DATABASE_URL, PUBLIC_URL, JWT_SECRET (32+), DEVICE_SALT (32+), ADMIN_KEY (20+), FILE_KEY, PAYFAST_PASSPHRASE. For email sign-in: RESEND_API_KEY, MAIL_FROM. The server will not start if a required one is too short. If DEVICE_SALT is shorter than 32 characters, do not change it: lower that check instead, or members lose their accounts.
3. Deploy the API, then run the GitHub workflow (secrets FILE_KEY, DEBUG_KEYSTORE_B64).

## Build commands
The APK is built by the "Build Monarch APK" workflow (push to main, or Run workflow). Its build step in `monarch-app/android` is `./gradlew --no-daemon assembleRelease`.
