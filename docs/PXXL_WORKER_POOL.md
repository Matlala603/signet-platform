# Pxxl worker pool

This deployment uses pxxl.app as the control-plane host and as the TLS reverse proxy for one or more pre-deployed worker services.

```text
Monarch Android -> Node API on pxxl.app -> encrypted server catalog
                         ^
                         | HMAC registration + heartbeat
              pxxl Xray worker service(s)
                         |
                    VLESS/WS/TLS
```

The backend does not create pxxl services dynamically. `/admin/workers/:id/provision` claims an already-running worker and creates the corresponding VLESS server record. A future pxxl deploy API can replace this claim operation without changing the app contract.

## Backend environment

Set these on the main Node API service:

```text
WORKER_SHARED_SECRET=<long random secret>
ADMIN_KEY=<existing admin key>
DATABASE_URL=<PostgreSQL URL>
JWT_SECRET=<existing JWT secret>
PUBLIC_URL=https://<your-backend-host>
```

Generate a secret with `openssl rand -hex 32`. Use the same value on every worker and the backend. Never commit it or place it in frontend JavaScript.

## Worker environment

Deploy `monarch-api/pxxl-node` as a separate pxxl service for each location. The pxxl service should terminate TLS and forward WebSocket upgrades to the worker's exposed `$PORT`.

```text
VLESS_UUID=<fresh UUID for this worker>
WS_PATH=/_monarch_ws_<random-value>
PORT=8080
ADMIN_BASE_URL=https://<your-backend-host>
WORKER_SHARED_SECRET=<same backend secret>
WORKER_ID=johannesburg-01
WORKER_NAME=Johannesburg 01
PUBLIC_HOST=<public hostname assigned by pxxl>
PUBLIC_PORT=443
LOCATION_ID=location-za-johannesburg
```

`PUBLIC_HOST` must be the hostname users actually connect to. It must resolve to the pxxl service and be covered by the TLS certificate. The backend never invents this value. The current Node worker is Xray-only; it must not be configured to claim HA capabilities until those server-side processes and their client adapters have actually been deployed and tested.

The worker runs Xray locally on `127.0.0.1:10000`, exposes only the health page and the secret WebSocket path through Node, and sends an HMAC-signed registration followed by heartbeats every 30 seconds. Its registration explicitly advertises `engine_types: ["xray"]`, `protocols: ["vless"]`, and `transport_modes: ["ws_tls"]`. The backend does not infer SSH, TLS-wrapped SSH, HTTP-payload SSH, or DNSTT support from the presence of an Xray worker.

## Provision a location

After the worker is deployed and its heartbeat is visible:

1. Open the admin panel.
2. Call `GET /admin/workers` with `x-admin-key` and confirm `alive: true`.
3. Claim it with `POST /admin/workers/:id/provision`:

```json
{
  "server_id": "johannesburg-01",
  "name": "Johannesburg 01",
  "country": "South Africa",
  "city": "Johannesburg",
  "tier": "standard",
  "priority": 10
}
```

The route generates a real VLESS + WebSocket + TLS URI, stores it in the existing encrypted server catalog, and replaces the matching unprovisioned city placeholder. The Android app receives the encrypted profile only through its existing authenticated server route.

`POST /admin/workers/:id/start` and `/stop` control the backend usability flag. They do not start or stop the pxxl container; hard lifecycle control must be performed in pxxl.app unless its deploy API is integrated later.

## Security and verification

Use unique UUIDs and WebSocket paths for each worker. Keep Xray and the base image updated. Do not expose an unauthenticated SOCKS or HTTP proxy. A healthy worker HTTP response proves only that the service is alive; test an actual VLESS client connection and traffic before advertising the location as production-ready.


## Capability contract for future HA workers

Worker registration and heartbeat accept three explicit, allow-listed capability arrays:

```json
{
  "engine_types": ["ha"],
  "protocols": ["ssh", "ssl_tls", "http_payload", "dns_tunnel"],
  "transport_modes": ["ssh", "ssl_tls", "http_payload", "dns_tunnel"]
}
```

Those values are examples of a future HA worker declaration, not capabilities of the current PXXL Node image. An HA worker must also publish `metadata.service_ports` for every claimed transport. Admin provisioning checks the selected worker, the advertised service port, the matching HA profile, and the Monarch client runtime allow-list (`HA_CLIENT_RUNTIME_MODES`) before it creates a server row. The Android source now includes an SSH-based client runtime for SSH, TLS-wrapped SSH and HTTP-payload SSH, but that client source has not yet passed an Android Gradle build or live device test. Keep `HA_CLIENT_RUNTIME_MODES` empty until a compatible SSH worker is deployed and the client/server pair is verified. DNSTT still needs a separate client and server implementation. The current worker image continues to advertise Xray/VLESS/WS-TLS only.

A heartbeat can update the worker capability arrays. If the worker loses registration, the current worker process re-registers on the next heartbeat cycle. Legacy workers that omit capability arrays are treated as Xray/VLESS/WS-TLS only.
