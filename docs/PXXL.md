# Pxxl VPN nodes (checked against docs.pxxl.app on 1 December 2026)

## What is documented
- Web services: long-running HTTP processes listening on `$PORT`; Docker sources are web services.
- WebSockets, once **WebSocket Support** is enabled in the domain's settings.
- API base `https://server.pxxl.app/api/v3`: upload and deploy (`/projects/spacedrop`), environment variables.
- Regions: eu-central (Nuremberg), eu-west (Paris), eu-north (Helsinki/Copenhagen).

## Limits
- Raw TCP and UDP ports are not documented. Nodes therefore use VLESS over WebSocket, TLS ended at Pxxl, port 443. No REALITY, no raw TCP nodes.
- No documented regions for the US, UK, Netherlands, Canada, Singapore or South Africa. (The Pxxl home page also mentions Lagos; the regions page does not list it.)
- The documented upload call has no region field, so new nodes use the default (Germany) unless changed in the dashboard.
- No documented API to enable WebSocket Support or delete a project.
- Pxxl's terms forbid illegal use and apply fair-use throttling for heavy resource use. A VPN node uses a lot of bandwidth and the terms found do not mention VPNs either way. **Ask Pxxl for written permission before launching.**
- Not verified: that spacedrop builds the Dockerfile, the exact response and variable-list shapes, and that WebSocket tunnels stay open under load. Test one node first.

## Create a node
1. API host variables: `PXXL_API_KEY` (read_write), optional `PXXL_DOMAIN`.
2. Admin panel, Servers, "Create a server on Pxxl".
3. In Pxxl, enable WebSocket Support for the new domain.
4. The server is hidden from members until a health check passes. "Check now" runs one immediately.
5. Removing it: delete it in Monarch AND delete the project in Pxxl. Until the project is deleted, anyone who saved its credentials can still use it. Disabling has the same limit.

## Health and flags
Every 60 seconds the API signs in to each server and fetches a page through it. Online means that worked. Covered: VLESS and Trojan over TCP or WebSocket, with or without TLS. VMess, Shadowsocks, SOCKS5, gRPC, REALITY and JSON configs show "Not checked". Results older than 5 minutes also show "Not checked". Checks run from the API host, so a member's network may differ.
The flag uses the exit country seen through the server (Cloudflare trace), falling back to the country typed by the admin. The country filter and text label still use the typed country.
