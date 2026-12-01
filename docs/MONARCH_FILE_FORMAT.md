# .monarch file format (version 1)

| Bytes | Content |
|---|---|
| 0-4 | ASCII `MNRC1` (also used as additional authenticated data) |
| 5-16 | random 12-byte nonce |
| 17 to end-16 | ciphertext |
| last 16 | GCM authentication tag |

- AES-256-GCM. Key: 32 bytes, given as 64 hex characters (`FILE_KEY`), identical on the API host and in the GitHub secret.
- Plaintext: UTF-8 JSON `{v, name, country, city, protocol, tier, exp, note, config}`. `v` must be 1. `exp` is null or `yyyy-MM-ddTHH:mm:ss.SSSZ`.
- `config`: a vless, vmess, trojan, ss or socks5 link, or Xray JSON.
- Server catalogue blobs use the same format, Base64 encoded.
- The app imports files but has no export. Files are exported from the admin panel.
- The key is inside the APK and can be extracted. Encryption deters casual copying only. Expiry and tier on imported files are enforced by the app alone.
