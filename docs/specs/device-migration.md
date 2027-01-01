# Device migration (deprecated integrations → replacement integrations)

> **Living specification — source of truth.** This document specifies the behavior of the device migration feature. **Rule: a PR that changes the design of the migration or one of its contracts modifies this file in the same diff — spec first, code second; a bug fix or a small adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`).

## Context

Several native integrations are deprecated (Netatmo, MELCloud, Tuya, Philips Hue, TP-Link, Zwave JS UI, Sonos, Tasmota, Google Cast, eWeLink, Broadlink, Xiaomi and Nuki) in favor of external integrations (see `external-integrations/README.md`) or other native paths (MQTT, Zigbee2MQTT, Matter…). Users who recreate their devices in the new integration lose three things tied to the old device: the state history (DuckDB), the scene references, and the dashboard references. This feature lets a user migrate a device to another device **in one click**: Gladys moves the DuckDB history, rewrites scenes and dashboards, then deletes the old device.

Scoping decisions validated with the maintainer:
- **The source device is deleted automatically** after a successful migration. That is the point of the migration: one device remains, no duplicate in rooms or in the UI.
- **History overlap is cut at the destination's first state.** When both integrations ran in parallel, only source states **strictly older than the destination feature's oldest state** are moved; the source states of the overlap period are deleted with the device. No double counting in charts or energy computations. If the destination feature has no state at all, the whole source history is moved.
- **The deprecated integrations are flagged `deprecated`** in the front catalog (`front/src/config/integrations/*.json`), show a deprecation banner on their pages and carry the Migrate button on their created devices (B.5). The catalog entry names the replacement (`replacedBy`); Xiaomi has none (its native integration drives the legacy Aqara gateways, its sensors move to Zigbee2MQTT or Matter). **AirPlay stays a supported native integration**: its external counterpart does not cover everything the native one does yet.
- **Device-level references are rewritten unconditionally, so the destination must cover them.** A `play_notification` scene action stores the **device** selector (not a feature selector): `device.migrate` rewrites it whatever the feature mapping says, and the action then looks up `MUSIC.PLAY_NOTIFICATION` on the destination at run time. The mapping table cannot express this, so the modal shows a dedicated warning when the source exposes `MUSIC.PLAY_NOTIFICATION` and the destination does not (B.5), and a replacement integration must implement that feature before its Migrate button ships. A `music.play-media` scene action (`external-integrations/capabilities/music.md`, section 7) is the second such reference: it stores the device selector and a media id owned by the source player's integration, so the re-pointed action only works when the destination's service uses the same music provider — the modal says so whenever the migrated device is a music player.
- **Any device of any other service can be a destination** — not only external-integration devices. The only exclusions: the source device itself and devices of the **same service** as the source.
- **Feature mapping is explicit.** The frontend proposes an automatic matching (B.1) that the user can adjust feature by feature; the API receives the final explicit mapping and applies it. A source feature can be left unmapped: its history is not moved and disappears with the device (references to it in scenes / dashboards are left dangling, exactly like a device deletion — the UI warns before confirming).

## A. What migrates, what does not

| Data | Behavior |
|---|---|
| DuckDB state history (`t_device_feature_state`, keyed by feature UUID) | **Moved** for every mapped feature pair, re-keyed with `UPDATE … SET device_feature_id`, cut at the destination's oldest state. Remaining source rows deleted. Done in `created_at` slices, all pairs re-keyed by the same statement (B.4). |
| SQLite leftover states + aggregates (pre-DuckDB-migration installs) | **Deleted** (not moved): they are legacy leftovers pending purge; the DuckDB migration at boot has already imported them. Deleting them inline also guarantees the final `destroy` never hits the 5000-states refusal. |
| Scenes (`t_scene.actions` / `t_scene.triggers`, selector strings) | **Rewritten**: every mapped source feature selector and the source device selector are replaced by their destination counterparts (exhaustive field list in B.3). RAM scene cache resynchronized via `addScene`. |
| Dashboards (`t_dashboard.boxes`, selector strings) | **Rewritten** with the same replacement maps (field list in B.3). Selector replacement never changes array positions, so the positional companions (`device_feature_names`, `units`, `colors`) stay aligned by construction. |
| Room | **Inherited only if the destination has none**: if `destination.room_id` is null and the source has a room, the destination moves into the source's room (keeps `devices-in-room` boxes and room-scoped features working). If the destination already has a room, it keeps it. |
| `energy_parent_id` links (other features pointing at a source feature) | **Re-pointed** to the mapped destination feature. Links to unmapped source features are nulled by the existing FK `ON DELETE SET NULL`. |
| Energy price contracts (`t_energy_price.electric_meter_device_id`, device FK, `ON DELETE SET NULL`) | **Re-pointed** to the destination device, unconditionally: without it, deleting the source meter would silently detach the contracts and cost charts would lose their meter. |
| Energy contracts (`t_energy_contract.electric_meter_device_id`, device FK, `ON DELETE CASCADE`) | **Re-pointed** to the destination device: without it, deleting the source meter would delete the user's contracts with it. A meter has one contract per date and direction (`energy-contracts.md` §4), so the migration is **refused** (`409`, before any write) when a source contract overlaps a destination contract of the same direction: the user reconciles the validity dates first. |
| `last_value` / `last_value_string` / `last_value_changed` | **Copied only if fresher**: for each mapped pair, if the destination's `last_value_changed` is null or older than the source's, the source's three fields are copied so dashboards show a current value until the new integration publishes one. Otherwise untouched. |
| Params of **other** devices naming a mapped feature (`THERMOSTAT_*_FEATURE`, list in B.3) | **Rewritten** to the destination feature selector. A thermostat keeps its configuration as device params (`thermostat.md` A.1), including the sensors it reads and the switch or pilot wire it drives: left on the source selector, the regulation loop finds none of them once the source is deleted. The devices carrying them are refreshed in the caches and notified (`EVENTS.DEVICE.UPDATE`). |
| Device params, `external_id`, selectors, names **of the source and the destination** | **Never touched.** The destination device keeps its identity entirely; the migration moves data *about* the device, not the device definition. |
| Source device | **Deleted** at the end via the standard `device.destroy` path (service `postDelete` hooks, cache eviction, poll deregistration, `EVENTS.DEVICE.DELETE` all fire normally). |

## B. Detailed design

### B.1 Automatic feature matching (frontend)

Matching is computed client-side in the migration modal (both devices' features are already loaded; no dedicated endpoint):
- A source feature is **auto-matched** to a destination feature when exactly **one unused** destination feature has the same `(category, type, unit)` triple (null units compare equal). Unit equality is required for the *automatic* match only — values are moved without conversion, so a sole °F candidate must never be silently pre-selected for a °C source; the user can still map it manually and gets the unit warning. A destination feature already picked for another source feature is not proposed twice.
- **Tie-break on name for multi-endpoint devices.** When the triple matches **several** unused destination features (e.g. a 2-gang switch), the candidates are narrowed to those whose `name` is exactly equal to the source feature's; if that narrows to exactly one, it is auto-matched. It never overrides a unique triple match.
- When zero or several candidates remain, the source feature starts **unmapped** and the user picks manually among **all** the remaining destination features; picking a feature with a different `type` shows a non-blocking warning.
- The server does **not** re-derive the matching; it validates and applies the explicit mapping it receives (B.2).

### B.2 API contract

`post /api/v1/device/:device_selector/migrate` — authenticated **and admin-only**: a migration deletes a device with its history and rewrites the dashboards of every user, which makes it an instance-wide operation.

**Concurrency**: two migrations touching the same device must never run at the same time — same source (a client-timeout retry could otherwise start a second run while the first is still deleting history) or same destination (each run works from a snapshot of the destination features). The device manager keeps an in-memory set of in-flight selectors covering **both endpoints** of every running migration; a call touching a locked selector is rejected with a `409 Conflict`. The same goes the other way with the background deletion of a device with too many states (`device.destroyAfterStatesPurge`): a migration whose source or destination is being deleted that way is rejected with a `409`, and deleting a locked device that would need such a background purge is rejected with the same `409` — except the final delete of the migration itself (step 8), which holds the lock. In-memory is sufficient: Gladys is single-process.

Request body:

```json
{
  "destination_device_selector": "my-new-device",
  "features_mapping": {
    "<source_feature_selector>": "<destination_feature_selector>"
  }
}
```

Validation (all violations → `BadParameters` 400; unknown selectors → `NotFoundError` 404):
- source and destination devices exist and are **different**;
- destination belongs to a **different service** than the source;
- every mapping key is a feature of the source device, every value a feature of the destination device;
- no destination feature is used twice;
- `features_mapping` may be empty (`{}`): the migration then only rewrites device-level references (scene `devices` arrays, `camera` / `device` / `music` boxes…), inherits the room, and deletes the source device.

Response 200 (the request is awaited end-to-end; the run is also wrapped as a job — B.4):

```json
{
  "success": true,
  "duck_db_states_migrated": 12345,
  "scenes_updated": ["scene-selector-1"],
  "dashboards_updated": ["dashboard-selector-1"]
}
```

### B.3 Selector rewriting (scenes, dashboards, device params)

Two replacement maps are built once: `featureReplacements` (mapped source feature selector → destination feature selector) and `deviceReplacements` (source device selector → destination device selector).

Fields rewritten — this list is **exhaustive and must stay in sync with the Joi schemas** of `server/models/scene.js` and `server/models/dashboard.js` (both reject unknown keys, so any new device-referencing field lands here in the same diff):
- **Scene actions** (`t_scene.actions`, array of arrays, recursing into `condition.if-then-else`'s `if` / `then` / `else`, and into the `conditions[]` of a `condition.only-continue-if` — at the root or in the `if` list of a block —, each condition naming a feature in `device_feature` when it compares the current state of a device instead of a scene variable): `device_feature` (feature), `device_features[]` (features), `device` (device), `devices[]` (devices), `camera` (device), `electric_meter` (device — the meter of the `energy-contract.current-price` condition, `energy-contracts.md` §8.2).
- **Scene triggers** (`t_scene.triggers`, flat array): `device_feature` (feature), `device_features[]` (features), `device` (device — schema-declared legacy field, rewritten for safety), `electric_meter` (device — the meter of the `energy-contract.price-changed` trigger).
- **Dashboard boxes** (`t_dashboard.boxes`, array of *sections* `{ columns: [[box]] }` since the flexible layout — legacy arrays of arrays are still walked): `device_feature` (feature), `device_features[]` (features), `device` (device), `camera` (device), `electric_meter` (device — the meter of the `energy-price` box); plus the nested selector holders of the wall-panel widgets — `chips[].device_feature` (feature), `pins[].device_feature` (feature), `actions[].device_feature` (feature, quick-actions box), `thermostat_feature` (feature, thermostat box — the only device-referencing key that box carries, every regulation setting living on the device instead), and the **values** of `scene_status_features` (scene selector → feature selector map; keys are scene selectors and are not rewritten). Values are replaced **in place**; array length and order never change, keeping `device_feature_names` / `units` / `colors` index-aligned. The legacy `energy_contract` field of the `energy-price` box, the price trigger and the price condition (a **contract** selector, read as the meter of that contract) is not rewritten: the migration re-points the contract itself to the destination meter (section A).
- **Device params** (`t_device_param`, any device), by name — `FEATURE_PARAM_NAMES` in `device.migrate.js`: `THERMOSTAT_TEMPERATURE_FEATURE`, `THERMOSTAT_HUMIDITY_FEATURE`, `THERMOSTAT_SWITCH_FEATURE`, `THERMOSTAT_PILOT_WIRE_FEATURE`, `THERMOSTAT_WINDOW_FEATURE`, `THERMOSTAT_TARGET_FEATURE`, `THERMOSTAT_STATE_FEATURE`, `THERMOSTAT_MODE_FEATURE`, `THERMOSTAT_POWER_FEATURE` (feature, each). Only the value of a listed param equal to a mapped source feature selector is replaced; a param of another name is never read, whatever its value. `THERMOSTAT_TEMPERATURE_FEATURE`, `THERMOSTAT_WINDOW_FEATURE`, `THERMOSTAT_SWITCH_FEATURE` and `THERMOSTAT_PILOT_WIRE_FEATURE` may instead hold a JSON array of selectors (`thermostat.md` A.1.1): each mapped entry is replaced in place, the order and the other entries are kept, and the value is written back in the A.1.1 format (a duplicate the rewrite creates is dropped). `THERMOSTAT_OTHER_DEVICES` holds a JSON array of objects whose `target`, `mode`, `power` and `state` each name a feature (`thermostat.md` A.0.5): the mapped ones are replaced in place, and a device migrated onto another one of the same thermostat, the main one included, is merged with it: the destination keeps its own `mode`, `power` and `state`, and takes those it had none for. A value that is neither a mapped selector nor an array containing one is left untouched. A new param naming a feature by selector lands in this list in the same diff.

Only scenes / dashboards that actually changed are saved. Rewritten scenes go through `SceneManager.addScene` so the RAM copy and its scheduled triggers are replaced atomically with the DB copy — the same path as `scene.update`. Dashboards have no RAM cache. References to **unmapped** source features are intentionally left dangling (existing deletion semantics; the UI warned). The two replacement maps have no prototype: a selector is free text, and one named like a member of `Object` (`constructor`, `toString`) must find nothing in them, not that member.

### B.4 Orchestration (`server/lib/device/device.migrate.js`)

`DeviceManager.migrate(sourceSelector, { destination_device_selector, features_mapping })`, wrapped as a job (`JOB_TYPES.DEVICE_MIGRATE = 'device-migrate'`) for progress and visibility in the jobs page, **and** awaited by the controller (the HTTP response carries the final report). Dashboards are rewritten straight through `db.Dashboard`, deliberately bypassing the per-user scoping of `dashboard.update`: a migration is a whole-instance operation.

The job's structured progress (`device_name`, `destination_device_name`, `step`, `states_migrated`) is rendered by the jobs page, every step key being translated (`jobsSettings.jobData.steps.*`): the error / timeout copy sends users there, so the page must show more than a bare percentage.

**The history move is sliced.** A single `UPDATE` over the whole history of a large database (10 GB, forum thread 10444) ran for more than an hour, exhausted the memory and left the jobs page without progress. The rules that came out of it:

- every mapped feature is re-keyed by the **same statement** (one `CASE`), one `UPDATE` + one `DELETE` per `created_at` slice; the cutoffs of all pairs and the source range / volume are read in two statements, whatever the number of features (`device_feature_id` is not indexed: each per-feature query would be a full scan);
- the number of slices is derived from the volume to move, but the bound on the rows of a statement comes from a **hard cardinality cap**, `DUCKDB_STATES_MIGRATE_STATES_PER_SLICE`: every statement is limited to that many rows and repeated until the slice is drained, so a burst of states in one window, or a history sharing one timestamp, never puts the whole history back into a single statement;
- the write connection is released between two slices, with a pause, so the rest of Gladys keeps writing states;
- the progress is updated at every slice, with a live counter of the moved states.

Ordered steps (order is a contract — history first, then references, deletion last, so a failure leaves a re-runnable state):
1. Load + validate (B.2), including the energy contract overlap check of section A (`ConflictError`, nothing written yet).
2. **History move + source cleanup, in `created_at` slices**: for each slice, the `UPDATE` re-keys the states of the mapped source features older than the cutoff of their destination, then a `DELETE` on all the source features drops the overlap period and the history of the unmapped features. The number of moved rows comes from the `UPDATE` result count. The **first slice has no lower bound and the last one no upper bound**, so the slices cover the whole timeline. The source device keeps publishing during the run: the step ends with a **replay of the move on the last slice's bounds**, then an **unbounded sweep** deleting whatever still carries a source feature id, so no source state is ever left behind — a leftover would make the final destroy hit the "too much states" refusal. Residual asymmetry, accepted: a state **back-dated into an already-processed slice** is deleted rather than moved; closing that would mean blocking the source device's writes for the whole migration.
3. One `CHECKPOINT` after all DuckDB writes (flushes the WAL, releases delete-tracking memory — same rationale as the purge).
4. **SQLite leftovers**: `DELETE` per source feature on `t_device_feature_state` and `t_device_feature_state_aggregate` (this also guarantees step 8 passes the destroy count check).
5. **`last_value` copy** (freshness rule of section A) + **`energy_parent_id` re-point** for mapped pairs; refresh the affected feature rows in the state manager caches.
6. **`t_energy_price.electric_meter_device_id` re-point** and **`t_energy_contract.electric_meter_device_id` re-point** (section A; the overlap was refused in step 1), then the **device params naming a mapped feature** (B.3), then **room inheritance** (rule of section A); refresh the touched devices in caches, and `notify(EVENTS.DEVICE.UPDATE)` the destination on room change and every device whose params were rewritten.
7. **Rewrite scenes then dashboards** (B.3).
8. **Destroy the source device** via `this.destroy(source.selector, { migration: true })` — standard semantics (hooks, caches, poll, notify). The migration holds the lock of the source, so this call is let through the lock check of B.2. If the source saved enough states again while scenes and dashboards were rewritten to go back over the 5000-states limit, it is handed over to the background deletion (`device.destroyAfterStatesPurge`) like any other device, and the migration still succeeds: its history was moved, and the source is deleted on its own once its leftovers are purged.

Failure modes: any throw before step 8 leaves both devices in place; the migration is re-runnable (already-moved rows simply stay on the destination; the cutoff rule makes re-running convergent). The job records the failure (`JOB_STATUS.FAILED` + error string) like every wrapped job. If the HTTP client times out mid-run, the server-side run continues; the result is visible in the jobs page and the device list reflects the outcome (the in-flight guard of B.2 rejects a retry started while the first run is still going).

**Atomicity — a deliberate non-goal.** DuckDB cannot join a SQLite transaction, so a migration can never be fully atomic; wrapping only the SQLite writes in a transaction would buy little (the irreversible part is the DuckDB history move) while forcing the scene rewrites out of the scene manager path that keeps the RAM cache in sync. Instead the design leans on ordering and convergence: the only data irreversibly gone before the final destroy is history the user explicitly chose to drop (unmapped features) or overlap duplicates; every SQLite rewrite (scenes, dashboards, FKs, room) is idempotent; re-running after a mid-run failure converges to the same final state. The failure copy in the frontend says so (some history may already have been moved; re-running only moves what remains).

### B.5 Frontend

- **The Migrate button and its modal** (`front/src/components/device/migrate/`) are mounted on the device boxes of the deprecated device integrations, **only** on already-created devices.
- **Modal flow**: (1) pick the destination device — every device except the source and those of its service, grouped by integration and labelled with its room, so same-named devices stay distinguishable; (2) feature mapping table pre-filled by the auto-matching (B.1), one row per source feature, each row offering the remaining destination features plus "do not migrate"; unmapped rows, `type` mismatches and `unit` mismatches (values are moved without conversion) show a warning, as do the two device-level cases of the Context (`MUSIC.PLAY_NOTIFICATION` missing on the destination, source being a music player); (3) recap ("history, scenes and dashboards will be migrated; the old device will be deleted") → confirm → report counts, then the integration's device list refreshes. No double submit while a migration is in flight; a network failure says the migration may still be running and points to the jobs page (B.4).
- **Catalog** (`front/src/config/integrations/*.json`): a deprecated entry carries `deprecated: true`; `replacedBy` is the store slug (`owner/repo`) of the external replacement; `migrateDevices: true` marks an integration whose devices can be migrated (every deprecated device integration except Node-RED, which has no devices). Every deprecated entry carries a `replacedBy` except `xiaomi`. Native integrations without devices to migrate (Node-RED, CalDAV, CallMeBot, OpenWeather) only carry the catalog flag and the banner.
- **Deprecation banner** (`front/src/components/integration/DeprecationWarning.jsx`, mounted by each page with its catalog key): the integration is deprecated, no longer evolves and will be removed from Gladys in early 2027. With a `replacedBy`, it offers to install the replacement (`/dashboard/integration/device/external-install/<owner>/<repo>`) and to read its documentation; with `migrateDevices`, it points to the Migrate button. Xiaomi keeps its own alert, pointing to Zigbee2MQTT and Matter.
- **Adding new devices is closed** on the 13 deprecated device integrations (Tuya, eWeLink, Netatmo, MELCloud, Sonos, Google Cast, Z-Wave JS UI, Tasmota, Nuki, Philips Hue, TP-Link, Broadlink, Xiaomi): every device added there would have to be migrated before the removal. Front-only — the discovery API routes stay — and nothing an existing user relies on changes: the device list, device edition, the setup / credentials tabs and the Migrate button keep working. Every screen that added devices (discovery tabs, "found devices" lists, the Broadlink "Peripherals" tab and the creation of a new Broadlink remote) shows a card saying why it is closed and linking to the replacement (`front/src/components/integration/DeviceAdditionClosed.jsx`), and no longer scans on load. No escape hatch: a device the replacement does not support surfaces now, while the native integration still runs, and can be reported to its author.
- **i18n**: keys under `device.migrate.*`.
