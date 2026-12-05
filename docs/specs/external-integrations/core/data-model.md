> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.1 Data model: everything in `t_service`

**No dedicated table.** An external integration is a `t_service` row — it is conceptually the same thing as an internal service, and it avoids the dual identity to keep in sync (status, version, name in two tables). Two properties of the existing code make it work: the service loader only touches the rows of the services shipped as files, so dynamically created rows are never overwritten at boot; and the start of all services goes through the stateManager, so a proxy service exposing `start()`/`stop()` (B.6) slots external integrations into the existing lifecycle, including the "`STOPPED` = skipped at startup" rule.

**Columns added to `t_service`** (all nullable or defaulted for the existing internal services):

| Column | Type | Role |
|---|---|---|
| `type` | ENUM `('internal','external')`, default `'internal'` | ENUM rather than boolean: a future type (`'remote'` off-instance…) fits without a migration |
| `docker_image` | STRING nullable | installed image:tag |
| `manifest` | JSON nullable | full manifest |
| `container_id` | STRING nullable | current Docker id |
| `failure_count` | INTEGER default 0 | backoff counter |
| `last_heartbeat` | DATE nullable | |
| `token_version` | INTEGER default 0 | integration JWT invalidation (see B.3) |
| `store_slug` | STRING nullable | link to the store index entry (`owner/repo`) for update detection; null for dev installs |
| `granted_devices` | JSON nullable | hardware access classes **granted by the user** (subset of the classes requested by the manifest, see B.2); null = none |

**Derivation of the `selector`** (and the `name`): `ext-` prefix to avoid any collision with a future native service, then — store or `repo_url` install: `ext-<owner>-<repo>` slugified, **unique by construction** (it is the `store_slug`); dev install by image: `ext-dev-<slugified manifest name>`, numeric suffix on collision.

- **Statuses**: the existing `SERVICE_STATUS`, plus **a single value: `DEGRADED`**. Projection of the RFC state machine: Installed→`ENABLED`, Starting→`LOADING`, Running→`RUNNING`, Degraded→`DEGRADED`, Broken→`ERROR`, Stopped→`STOPPED`.
- **Logs: no table, no push.** The integration writes to stdout/stderr; Gladys reads the logs on demand via the Docker API (equivalent to `docker logs`).
- **Constants** (`server/utils/constants.js`): `SERVICE_STATUS.DEGRADED`, `SERVICE_TYPES`, `EVENTS.EXTERNAL_INTEGRATION.*`, `WEBSOCKET_MESSAGE_TYPES.EXTERNAL_INTEGRATION.*` (frontend: `STATUS_CHANGED`, `DISCOVERED_DEVICES_UPDATED`, `CONNECTION_STATUS_UPDATED`, `DEVICE_TRANSPORT_UPDATED`; integration: `DEVICE_SET_VALUE`, `DEVICE_POLL`, `COMMAND_RESULT`, `SCAN_REQUEST`, `DEVICE_CREATED`, `DEVICE_UPDATED`, `DEVICE_DELETED`, `HEARTBEAT`, `CONFIG_UPDATED`, `HARDWARE_UPDATED`, `OAUTH_GET_AUTHORIZE_URL`, `OAUTH_CALLBACK`, `ACTION_RUN`, `CAMERA_GET_IMAGE`), `AUTHENTICATION.INTEGRATION_REQUEST`.
- **Discovered devices: no table.** The list of discovered devices published by each integration is held **in memory** in the supervisor (as internal service handlers do), lost on restart and republished by the integration on connection.
