> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.4 REST host API — `/api/integration/v1/`

Prefix outside the user-facing `/api/v1/`, versioned by URL. **Detailed contracts (request/response bodies) in C.2–C.3.**

**The host API allows neither device creation nor deletion.** The integration publishes its discovered devices; creation/edition/deletion remains a user gesture in the UI (via the standard `POST /api/v1/device`, as for internal integrations).

| Endpoint | Mapping |
|---|---|
| `POST /discovered_device` (batch, replaces the list) | stored in memory by the supervisor (`external_id`s forced to the `ext:<selector>:` prefix); frontend push `DISCOVERED_DEVICES_UPDATED`; the supervisor flags those already created in DB (match on `external_id`) and **silently upserts their `params` and their features' `supported_options`** (see C.3) |
| `GET /device` | **read only**: the integration's devices actually created by the user (`service_id` forced) — lets the integration know what to drive/poll at startup |
| `POST /state` (batch) | `EVENTS.DEVICE.NEW_STATE` (the native services' path); rate limit 300 states/min (see C.3) |
| `POST /camera/image` | new image from one of the integration's cameras (≤ 150 KB, 12/min per device, see C.3) |
| `GET/POST /config` | the integration's variables, scoped by `service_id` (config + secrets in core DB) |
| `POST /heartbeat`, `GET /status` | HTTP fallback + status at SDK boot |

**No logs endpoint**: the integration does not push its logs, it writes to stdout/stderr and Gladys reads them via the Docker API (equivalent to `docker logs`). Simpler, and it works in every language without an SDK.

These routes are **not** exposed through the Gladys Plus gateway.
