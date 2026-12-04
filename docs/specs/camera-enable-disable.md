# Camera enable / disable ("private mode")

> **Living specification — source of truth.** This document specifies how a camera is turned off
> in Gladys Assistant without being deleted. **Rule: a PR that changes the design or a contract
> described here modifies this file in the same diff; a bug fix or a small adjustment that changes
> neither leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> Status: **implemented**.

## A. Context

Community request ([forum topic 10645](https://community.gladysassistant.com/t/desactiver-une-camera-mode-prive/10645),
accepted by the maintainer). A camera could only be deleted, which loses its configuration, its
dashboard box and its history. Three use cases:

1. **Seasonal cameras.** An unplugged camera is still polled every minute and floods the logs
   with errors. Disabling a camera must **stop the polling** — the primary pain point.
2. **Private mode.** When the family is home, the cameras should stop capturing and displaying.
3. **Discretion.** Keep some visitors off the living-room dashboard.

The switch must be reachable **from the UI and from a scene**.

## B. Data model

The state is one device feature on the camera itself:

| Category | Type | Constant | `read_only` | `min`/`max` | `keep_history` | `has_feedback` |
|---|---|---|---|---|---|---|
| `camera` | `enabled` | `DEVICE_FEATURE_TYPES.CAMERA.ENABLED` | `false` | 0 / 1 | `false` | integration choice (`false` for `rtsp-camera`) |

- **`1` = enabled** (the default), **`0` = disabled**.
- **A camera without the feature is enabled.** `isCameraEnabled(device)`
  (`server/utils/device.js`) returns `true` when the feature is absent or its `last_value` is not
  `0` (including `null`, never set). Existing installs are unaffected, and a non-camera device is
  never gated.
- **No schema migration.**

Modeling the gate as a feature makes it work everywhere: it renders as a toggle in the device
rows, and the existing `device.set-value` scene action turns it on and off with no new plumbing.

**Boundary with neighboring categories.** `camera`/`enabled` is a _Gladys-side_ gate: whether
Gladys polls, streams and displays this camera. It is **not** the camera's power supply — cutting
power stays a `switch` feature on the plug that feeds it. An integration able to mute the sensor
itself (Matter's soft privacy mode, vendor "privacy mode" APIs) maps its control onto this
feature; an integration with no such capability lets the core enforce the gate.

## C. Server behavior when a camera is disabled

Polling, serving and RTSP live are gated in the **core**, so the behavior is identical for every
camera integration (`rtsp-camera`, MQTT-published cameras, external integrations):

| Path | Behavior |
|---|---|
| `device.poll` | The device is skipped before the service is looked up — no image fetch, no error log. |
| `camera.getImage` (dashboard snapshot, `GET /api/v1/camera/:selector/image`) | Throws `NotFoundError('Camera is disabled')`. The **last known image is never served**. |
| `camera.getLiveImage` (live snapshot, chat intent, scene "send camera image") | Throws `NotFoundError('Camera is disabled')` before reaching the service. |
| `camera.getImagesInRoom` (chat "show me the cameras in the living room") | Devices carrying a `camera`/`enabled` feature at `0` are excluded. |
| `camera.getLiveImagesInRoom` (AI chat tool `camera_get_image`) | A disabled camera is skipped: no live image request, no fallback to its stored image. The state is read again when its live image arrives and once more when all the cameras of the room are done: a camera disabled meanwhile has no picture returned. |
| `rtsp-camera` `startStreaming` | Throws `NotFoundError('CAMERA_IS_DISABLED')`. |
| `rtsp-camera` `setValue` | The only writable feature is `enabled`; any other feature is rejected. Setting it to `0` **stops the running live stream immediately**. |
| `camera.setImage` (`POST /api/v1/camera/image`, external integrations through `saveCameraImage`, `rtsp-camera` polling) | Throws `NotFoundError('Camera is disabled')`: no new image is stored while the camera is off. |
| `device.newStateEvent` (`camera`/`image` states reported through `DEVICE.NEW_STATE` — MQTT and every other event-driven integration) | The image is dropped before being saved and the previous one is left untouched. |

**Ingest is gated on both paths** (`camera.setImage` and `DEVICE.NEW_STATE`): no integration can
keep filling the image state during the private mode, so turning the camera back on never
reveals what was captured meanwhile. The gate in `device.newStateEvent` matches `camera`/`image`
only: every other feature keeps its generic state path — including the camera's own `enabled`
feature, which must stay writable to turn it back on.

**Starting a stream is cancellable.** A camera disabled while `rtsp-camera` is starting its
stream never leaves a process running: the start refuses to spawn (`CAMERA_STREAM_STOPPED`) once
the stream was stopped.

The state itself is stored by the standard path: `device.setValue` calls the owning service's
`setValue` and, since `has_feedback` is `false`, saves the new state.

## D. Feature creation and backward compatibility

- **New RTSP cameras** are created with both features (`image` + `enabled`, the latter starting
  at `1`) by the integration setup page.
- **Existing RTSP cameras** get the feature from migration
  `20260818090000-add-camera-enabled-feature`: each device of the `rtsp-camera` service that
  does not have it gets an `enabled` feature with `last_value = 1` (external id
  `<device external_id>:enabled`). Idempotent, and a no-op when the service is not installed.
- **Other integrations** declare the feature themselves — an MQTT camera through the MQTT device
  page, an external integration in its `discovered_device` payload. Nothing is auto-created for
  them: a feature the integration does not know about would have no owner.

## E. Frontend

- **Camera dashboard widget** (`front/src/components/boxs/camera/Camera.jsx`): the widget derives
  the disabled state from the `enabled` feature of its camera. Disabled, it shows a placeholder
  instead of the image, requests no image and offers no live stream. It follows the state live
  (`device.new-state` on the feature): turning the camera off from anywhere clears the displayed
  image and stops an ongoing or starting live view without a page reload; turning it back on
  refreshes the image. After a WebSocket reconnection the device is read again before the image,
  since a change of state may have been missed. The frames pushed live
  (`device.new-string-state`) are displayed only when they come from the camera's
  `camera`/`image` feature.
- **Device rows** (`device-in-room`): `camera`/`enabled` joins the supported-types allowlist and
  renders as a plain on/off toggle (`BinaryDeviceFeature`).
- **MQTT device page**: the type appears in the feature catalog with `min`/`max` 0/1, `read_only`
  false, no history and no unit.
- **Icon**: an entry in `DeviceFeatureCategoriesIcon`.
- **Scenes**: no change — the `device.set-value` action targets the feature directly, which is
  how "private mode when we get home" is built.
- **Translations**: `deviceFeatureCategory.camera.enabled` and
  `dashboard.boxes.camera.cameraDisabled` in every locale file.

## F. Out of scope

- **Per-camera scheduling**: a scene with a time trigger already does it.
- **A global "disable all cameras" switch**: a scene acting on several `enabled` features covers
  it.
- **Deleting the images already recorded** when a camera is disabled: the stored last image is
  never served anymore, but the purge of the state history stays the generic mechanism.
- **Hard privacy feedback** (a camera reporting a physical shutter): would be a separate
  read-only feature, and no integration exposes one today.

## G. Answers to `device-feature-categories.md`'s checklist

- **No brand in the name/semantics**: `enabled` describes the capability "this camera may be
  used"; every camera protocol can map onto it.
- **Could not be mapped onto an existing category + type**: no camera type carries an on/off
  state, and `switch`/`binary` on the camera device would be ambiguous (it is the category of
  the _plug_; the core could not tell a camera gate from a real switch).
- **Same quantity not split across categories**: a single on/off state per camera.
- **Types intrinsic to the capability**: the feature holds one atomic boolean.
- **Standards checked**: Matter 1.4's Camera AV Stream Management cluster models privacy with
  three attributes (`SoftRecordingPrivacyModeEnabled`, `SoftLivestreamPrivacyModeEnabled`,
  `HardPrivacyModeOn`). Gladys deliberately diverges with **one inverted boolean**: (a) the need
  is a single "Gladys must leave this camera alone" gate that also stops polling, which no
  Matter attribute expresses; (b) splitting recording and livestream would expose two toggles
  that every non-Matter integration would have to keep in sync; (c) `enabled` follows the
  positive logic of the rest of the taxonomy (`charge-on`, `climate-on`), where `1` means
  "active". An integration that really distinguishes the two Matter modes can add types later —
  additive, non-breaking.
- **Enum-like values**: not applicable, the feature is binary.
- **Naming conventions**: a single English word, no protocol name, no `-sensor` suffix (it is a
  control, not a measurement).
- **Stress-tested against future device classes**: ONVIF/Tapo/Reolink cameras, doorbell cameras
  and external-integration cameras all have the same "should Gladys use it right now" question.
- **Inline scope comment** on the constant: yes (boundary with the plug's `switch` feature and
  value convention).
- **Translations** in all locale files: yes.
- **Units**: not applicable (not a measurement).
- **MQTT defaults and history grouping**: MQTT defaults added; the camera category is not part
  of the activity history groups.
- **Tests and spec in the same diff**: yes.
