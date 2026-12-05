# Camera PTZ control (pan / tilt / zoom / presets)

> **Living specification — source of truth.** This document specifies how motorized cameras (pan/tilt/zoom, "PTZ") are modeled and controlled in Gladys Assistant. It covers the data model, the server contracts (including MQTT and external integrations), and the frontend. **Rule: a PR that changes the PTZ design or one of its contracts modifies this file in the same diff — spec first, code second; a bug fix or a small adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> Status: **phase 1 implemented** (see Phases).

## Context

Community request ([forum topic 8739](https://community.gladysassistant.com/t/camera-pouvoir-piloter-les-cameras-compatible-onvif/8739)): the `camera` category was read-only (a single `image` type). Motorized cameras — TP-Link Tapo, Reolink, Foscam, most ONVIF-compliant cameras — expose movement commands (pan/tilt/zoom, stop, position presets) that Gladys could not represent.

**Design goals, validated with the maintainer:**

1. **Generic, not ONVIF-specific.** The model must be usable by any integration: MQTT bridges, external integrations, internal services. Nothing in the data model references ONVIF concepts — integrations map their protocol (ONVIF `ContinuousMove`/`RelativeMove`/`GotoPreset`, proprietary HTTP APIs…) onto Gladys feature types.
2. **No new control plumbing.** Commands flow through the existing scalar `setValue(device, deviceFeature, value)` path.
3. **Capabilities are data, not feature proliferation.** Movement is **one feature** (`camera.move`) whose canonical values are defined in the core, with the camera's actual capabilities declared through `supported_options` — the `air-conditioning.mode` / `AC_MODE` precedent. Presets reuse the same mechanism with free, per-device labels.
4. **Everything that exists keeps working**: scenes, the MQTT generic device builder, the external-integration WebSocket protocol and the HTTP API all speak "one feature, one scalar value" and therefore support PTZ with no transport change.

## A. Data model

### A.1 New feature types

The `camera` category (`DEVICE_FEATURE_CATEGORIES.CAMERA`) gains new types in `DEVICE_FEATURE_TYPES.CAMERA` (`server/utils/constants.js`):

| Type | Constant | Role | `read_only` | `min`/`max` | `keep_history` | `has_feedback` |
|---|---|---|---|---|---|---|
| `move` | `MOVE` | movement command (pan/tilt/zoom/stop) | `false` | 0 / 6 | `false` | `false` |
| `preset` | `PRESET` | recall a saved position | `false` | 0 / N | `false` | `false` |
| `pan-position` | `PAN_POSITION` | absolute position _(optional)_ | `false` | integration-defined | integration choice | integration choice |
| `tilt-position` | `TILT_POSITION` | absolute position _(optional)_ | `false` | integration-defined | integration choice | integration choice |
| `zoom-position` | `ZOOM_POSITION` | absolute position _(optional)_ | `false` | integration-defined | integration choice | integration choice |

A camera device declares **only the features it supports**, and within `move`, only the movements it supports (A.2). A fixed camera keeps only `image`. The frontend derives all its UI from the features and their `supported_options` — there is no separate "PTZ capability" flag.

**No schema migration**: adding the constants is enough. `t_device_feature` and `t_device_feature_supported_option` are unchanged.

### A.2 The `move` feature

A single feature carries all movement commands. The **canonical values** are defined in the core:

```js
const CAMERA_MOVE = {
  STOP: 0,
  PAN_LEFT: 1,
  PAN_RIGHT: 2,
  TILT_UP: 3,
  TILT_DOWN: 4,
  ZOOM_IN: 5,
  ZOOM_OUT: 6,
};
```

**Command semantics:**

- **`setValue(feature, V)` with `V` in 1–6 — start moving** in direction `V`. The integration either:
  - performs a **bounded continuous move**: start the movement (e.g. ONVIF `ContinuousMove`) and **auto-stop after a watchdog duration** (default **5 seconds**, integration-configurable per device) if no stop arrives first; or
  - performs a **single relative step** (e.g. ONVIF `RelativeMove`) if the camera does not support continuous movement, then ignores the subsequent stop.
- **`setValue(feature, 0)` — stop all ongoing movement** (pan, tilt and zoom). Sending a new direction while moving switches direction (the integration stops the previous move first).

**Safety rule (MUST):** an integration implementing continuous movement MUST bound every move with the watchdog. A lost stop (network drop, browser tab killed mid-press) must never leave a camera rotating against its mechanical stop. Because a direction value alone is always safe, "send `V` once" is a valid client behavior everywhere (scenes, voice, device rows…), producing a bounded move or one step.

A lone `V` without a `0` means up to the full watchdog duration of motion with a continuous move. Integrations SHOULD therefore prefer a relative step when the camera supports it, or expose a shorter watchdog / step size as a device param.

**Capability declaration:** the feature's `supported_options` list the movement values (1–6) the camera actually supports — a pan/tilt camera without motorized zoom declares options 1–4. `STOP` (0) is always supported and is **not** listed as an option. Labels default to the canonical i18n labels (D.5). A `move` feature without any `supported_options` row is treated as supporting all six movements.

Movement speed is **not** part of the v1 contract: integrations pick a default and MAY expose speed as a device param (`t_device_param`). Diagonal / simultaneous movement is out of v1: one movement at a time; new canonical values (e.g. `UP_LEFT: 7`) can extend the enum without breaking the contract.

### A.3 Presets

The `preset` feature models the camera's saved positions ("Entrance", "Garden"…):

- `setValue(feature, n)` = **recall** preset `n`. Creating / renaming / deleting presets stays in the camera's own app or the integration's settings screen (v1 non-goal, see Phases).
- The preset list lives in the feature's **`supported_options`**: `value` = integer slot sent as the command value, `label` = human name (free text, per device — unlike `move`, there are no canonical values), `sort_order` = display order. Integration side, `value` maps to the protocol token (ONVIF preset token, Tapo preset id…). Values MUST be unique per feature; contiguity is not required.
- `min` = 0, `max` = highest option value (kept consistent by the integration when it syncs options).
- The list is synced through the existing device payload path: `POST /api/v1/device` with `features[].supported_options`. An integration that can read presets from the camera republishes the device with the fresh list; for external integrations the supervisor silently upserts the options of already-created devices on re-publish, like the `params` (see `external-integrations/contracts/host-api-endpoints.md`, C.3).
- A `preset` feature with zero options is valid but renders nothing in dashboards.

### A.4 Absolute position (optional tier)

`pan-position`, `tilt-position`, `zoom-position` are ordinary numeric read/write features for cameras that report their position. The integration declares real units and bounds via `min`/`max` (ONVIF normalized space is −1…1; degrees are fine too — the value is opaque to the core). Writing the value performs an absolute move; state updates flow through the normal state path, making positions usable in scene conditions and history. **No dashboard UI is built for them in v1** (generic numeric components).

## B. Server

### B.1 Core — what changes

- `server/utils/constants.js`: the new `DEVICE_FEATURE_TYPES.CAMERA` entries and the `CAMERA_MOVE` enum. **That is the only core data-model change.**
- `device.setValue` is **unchanged**. Since `has_feedback` is `false`, the `move` feature gets `last_value` = last command written (harmless, like `BUTTON.PUSH`); `keep_history: false` keeps commands out of history and aggregates.
- No new API route: commands use `POST /api/v1/device_feature/:device_feature_selector/value`, and the camera dashboard box reads the features (with `features[].supported_options`) from `GET /api/v1/device/:device_selector`.

### B.2 Scenes

Nothing to build: the `device.set-value` scene action works on the new types. Recalling a preset from a scene ("when I leave, point the camera at the door") is the expected main automation; movement commands send a `CAMERA_MOVE` value (bounded by A.2). A labeled select for features with `supported_options` in the scene editor is a phase-2 item. Position features (A.4) are usable in triggers / conditions like any numeric feature.

### B.3 Chat / intents

Out of scope for v1 (no "turn the camera left" intent). The existing `camera.get-image` intent is untouched.

## C. Integration contracts

### C.1 MQTT (generic device builder)

The existing generic topics carry PTZ with **no broker / handler change**:

- **Gladys → device** (command): `gladys/device/{device_external_id}/feature/{device_feature_external_id}/state` — the payload is the value as a string.

  | User action | Topic (example `external_id`s) | Payload |
  |---|---|---|
  | Hold "left" | `gladys/device/mqtt:cam-salon/feature/mqtt:cam-salon:move/state` | `1` |
  | Release (stop) | same topic | `0` |
  | Hold "zoom in" | same topic | `5` |
  | Recall preset "Jardin" (value 2) | `gladys/device/mqtt:cam-salon/feature/mqtt:cam-salon:preset/state` | `2` |

- **Device → Gladys** (state feedback, optional — position features only): `gladys/master/device/{device_external_id}/feature/{device_feature_external_id}/state`.

A bridge subscribes to the command topics and translates `CAMERA_MOVE` values to its protocol; the watchdog of A.2 is implemented **in the bridge**.

**MQTT setup UI** (`front/src/routes/integration/all/mqtt/device-page/setup/`): the new types appear in the feature catalog, all unit-less.

- `move`: `min`/`max` prefilled 0/6, `keep_history` off; the form shows one checkbox per canonical movement (all checked by default), and the checked movements become the `supported_options` rows with their canonical labels.
- `preset`: an options editor (rows of `label` + integer `value`), submitted as `supported_options` in the device payload. Unique integer values ≥ 0; an empty list is allowed.
- Position features: the standard numeric feature form.

### C.2 External integrations (store / WS protocol)

The scalar command already flows: `external-integration.device.set-value` carries `{ device, device_feature: { external_id, category, type }, value }` — a PTZ command is `category: "camera", type: "move", value: 1`. Camera image and states are untouched.

**One contract addition:** the _discovered device_ payload (`POST /discovered_device`, C.3 of `external-integrations/contracts/host-api-endpoints.md`) and the device payload accepted at creation carry `features[].supported_options`, so an integration can publish its supported movements and the preset list it read from the camera, and republish when presets change. It is documented in the external-integrations spec, the SDK typings (`publishDiscoveredDevices`) and the store validator.

### C.3 Internal services

- `rtsp-camera` is untouched (RTSP has no control channel). All the features of a device belong to one service, so a camera is either fully handled by one PTZ-capable integration (image + PTZ) or split into two devices (RTSP image device + PTZ device). Both work; the camera widget overlay binds to the features of **the widget's camera device** (D.1), so the one-device setup gives the best experience.
- A future internal ONVIF service (discovery, image, PTZ, preset sync) builds on these types with nothing else needed in the core — out of scope here.

## D. Frontend

### D.1 Camera dashboard widget — the main PTZ surface

`front/src/components/boxs/camera/Camera.jsx` gains a PTZ overlay on the **live view** (in snapshot mode a movement is not visible until the next image; cameras without live streaming keep PTZ through the device rows, D.2, and scenes):

- **Data**: the widget reads the camera device, finds its `move` / `preset` features and their `supported_options`. No PTZ feature → no overlay.
- **Controls**: a D-pad whose arrows are shown only for the supported `CAMERA_MOVE` values (fallback: all, A.2), a stop button whenever any movement is supported, zoom buttons if `ZOOM_IN` / `ZOOM_OUT` are supported, and a preset select (ordered by `sort_order`) when the `preset` feature has options.
- **Interaction — press-and-hold**: pressing a control sends its `CAMERA_MOVE` value, releasing it sends `0`, with the pointer or the keyboard. A quick tap produces `V` then `0` (short bounded move or one step). One movement at a time. The stop is always sent **after** its move request settled and on the feature the move was sent to (a camera change mid-press never stops another camera), and also when the widget unmounts, the tab is hidden or the release fails; the integration watchdog remains the last line of defense.
- Commands go through `POST /api/v1/device_feature/:selector/value`. There is no optimistic state: the `move` feature has no meaningful state.
- A camera change clears the overlay at once, so the controls never target the previous camera. The feature list (and the preset list) is loaded when the widget mounts and when the camera changes: there is no live push of device-structure changes, so a resynced preset list appears on the next dashboard load.
- `EditCamera.jsx` offers "Show camera controls (PTZ)" (`box.camera_ptz_controls`, default `true`).

### D.2 Devices-in-room widget

`DeviceRow.jsx` mappings, category-scoped (`ROW_TYPE_BY_CATEGORY_AND_TYPE`):

- `camera.move` → `CameraMoveDeviceFeature`: one compact row of buttons derived from `supported_options`, with the press-and-hold semantics of D.1 (value on press, `0` on release, the stop only sent once the move request settled).
- `camera.preset` → `CameraPresetDeviceFeature`: a labeled select fed by `supported_options`, sending the option value on change. Stateless: recalling a preset is an action, not a state.
- Both types join the devices-in-room allowlist (`SUPPORTED_FEATURE_TYPES_BY_CATEGORY` in `SupportedFeatureTypes.jsx`) — a control type absent from it never renders (see `docs/specs/device-feature-categories.md`, rule 8).
- Position features → existing numeric components.

### D.3 MQTT setup screens

Covered in C.1.

### D.4 Device settings pages

Generic device / feature views work as-is; `DeviceFeatureCategoriesIcon` (`front/src/utils/consts.js`) gets one icon per new type.

### D.5 Translations

In every locale file under `front/src/config/i18n/`:

- `deviceFeatureCategory.camera.{move,preset,pan-position,tilt-position,zoom-position}` — drives the MQTT catalog, device views and the scene feature picker;
- canonical `CAMERA_MOVE` value labels: `deviceFeatureAction.category.camera.move.{stop,pan-left,pan-right,tilt-up,tilt-down,zoom-in,zoom-out}` — default `supported_options` labels, MQTT checkboxes, button labels;
- the strings of the camera widget overlay and of the MQTT catalog notice.

## F. Phases

| Phase | Content |
|---|---|
| **1** (implemented) | Constants (`CAMERA_MOVE` + types), translations, camera widget overlay, devices-in-room rows, MQTT catalog (movement checkboxes, preset options editor), `supported_options` in the external-integration discovered device payload (C.2) |
| **2** _(not committed)_ | Labeled select for `supported_options` features in the scene editor (B.2), saving / renaming presets from the Gladys UI, position sliders, speed control, diagonal moves (new `CAMERA_MOVE` values), a device-structure WebSocket event so open widgets pick up resynced preset lists live (D.1), internal ONVIF service, voice intents |

## Alternatives considered (rejected)

- **One feature type per direction** (`pan-left`, `pan-right`, … `ptz-stop` — the `TELEVISION` pattern, which predates `supported_options`). It re-encodes capabilities as feature existence: up to seven features, external ids and topics per camera, and a dedicated stop feature that the single-feature model gets for free (`STOP = 0`). Trade-offs accepted: movement values in scenes are numbers until the scene editor learns `supported_options`, and simultaneous pan + zoom cannot be expressed.
- **Extending `setValue` with a structured `options` payload** (direction, speed, distance, duration, preset token in one call). Every consumer of the device-control path — scene actions, the HTTP API, the MQTT publisher, the external-integration WebSocket message — speaks scalar values keyed by feature; a structured payload would have to be threaded through all of them. Speed fits later as a device param.
- **String command feature** (free-text commands). Strings bypass state validation, history and every existing UI control.
- **One `button.push` feature per preset.** N features per camera, labels and ordering in feature names instead of data, and no atomic sync of the list; `supported_options` exists for labeled enumerations.
