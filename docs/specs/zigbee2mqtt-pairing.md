# Zigbee2mqtt pairing window

> **Living specification — source of truth.** This document specifies how a user pairs Zigbee devices
> from Gladys: permit joining with its countdown (B), the pairing registry the server keeps from the
> events of Zigbee2mqtt (C), the `zigbee2mqtt.permit-join` and `zigbee2mqtt.pairing` WebSocket
> messages and the routes that go with them (B, C), the pairing window of the setup wizard and the
> dashboard (D) and the devices Zigbee2mqtt does not support (E). **Rule: a PR that changes the
> design or a contract described here modifies this file in the same diff; a bug fix or a small
> adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`). One
> exception: a route or a WebSocket message of the integration that only its own pages read. A PR
> that adds or changes one leaves this file alone and says what moved in its description (see "What
> belongs to an internal integration stays in its folder" in `AGENTS.md`).
>
> Status: B to D **implemented** (#3427); E **implemented** (#3451). The setup wizard and the
> dashboard themselves are specified in [zigbee2mqtt-installation.md](./zigbee2mqtt-installation.md)
> (M, N).

## A. Context

From the
[Zigbee2mqtt audit](https://community.gladysassistant.com/t/zigbee2mqtt-un-audit-pour-devenir-plus-simple-que-home-assistant/11498):
once joining was allowed, Gladys said nothing until the device showed up in the Discover tab — no
countdown, no sign that the device joined, that its interview ran or failed. A device Zigbee2mqtt
does not support joined and stayed invisible.

The design:

- Gladys follows `bridge/event` and tells, device by device, "joined → identification → ready /
  failed", with a countdown of the joining window;
- a device that is ready becomes a card to add to Gladys (photo, suggested name, room) without
  leaving the wizard or the dashboard;
- **no device is created without the user's click**;
- a device Zigbee2mqtt does not support is shown (E): added with the generic features Zigbee2mqtt
  deduces from its clusters after a confirmation, and the user is pointed to whoever can support
  it — Zigbee2mqtt for a model it does not know, the Gladys forum for a model Gladys cannot convert.

What Zigbee2mqtt 2 publishes, and Gladys relies on:

| Topic                         | Retained | Payload used                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge/info`                 | yes      | `permit_join` (boolean), `permit_join_end` (epoch in **milliseconds** of the Zigbee2mqtt host, absent when joining is closed); published again when joining opens or closes                                                                                                                                                                  |
| `bridge/event`                | no       | `{ type, data }`: `device_joined` `{ friendly_name, ieee_address }`; `device_interview` `{ friendly_name, ieee_address, status: started / successful / failed }`, with `supported` and `definition { model, vendor, description, … }` on `successful`; `device_leave` `{ ieee_address, friendly_name }`; `device_announce` (ignored, see C.2) |
| `bridge/devices`              | yes      | the device list, published again at each step of an interview                                                                                                                                                                                                                                                                                |
| `bridge/response/permit_join` | no       | `{ data: { time }, status }`                                                                                                                                                                                                                                                                                                                 |

## B. Permit joining

### B.1 State kept by the server

- Whether joining is permitted and when it ends (epoch ms, or unknown), from `bridge/info`
  (`permit_join`, `permit_join_end`) and from `bridge/response/permit_join` with `status: ok` (open
  when `data.time > 0`, or, without `time`, when `data.value` is true; closed when `time` is 0 or
  `value` false; a refused request changes nothing). The end of a response is an estimate, now +
  `time`; the exact end told by `bridge/info` wins. Nothing else changes them: the legacy API of
  Zigbee2mqtt 1 (`bridge/config`) is not read.
- An end is taken only when it is plausible by the clock of Gladys (between now − 2 s and now +
  256 s): the end of an external Zigbee2mqtt whose host clock differs is not, nor the missing one of
  Zigbee2mqtt 1. The open window then keeps the end it had, or none.
- Forgotten (closed, sent) when Gladys disconnects from the broker (Stop, `disconnect`, `reset`) and
  at each `init`: the Zigbee2mqtt it connects to tells joining again. `bridge/state` changes nothing.
- A window seen open stays the same window until Zigbee2mqtt tells joining closed (or Gladys
  disconnects): joining told open again meanwhile, after a reconnection or an init, is that window.
  Limit: a window closed then opened again while Gladys was not connected is taken for the same one.

### B.2 `zigbee2mqtt.permit-join` and `GET /permit_join`

Both carry the same object:

```json
{ "allowed": true, "remainingSeconds": 241 }
```

- `remainingSeconds`: the time left until the end, rounded to the second, bounded to 0–254; `null`
  when `allowed` is false or the end is unknown (Zigbee2mqtt 1, `permit_join_end` absent). The
  browser computes the end with its own clock from the moment it receives the value: the clocks of
  the browser and of the server never meet.
- Sent when `allowed` or the end changes (not on every `bridge/info`), and on each
  `bridge/response/permit_join` with `status: ok` even when it changes nothing: the window waits for
  the answer of its request (D.2).
- Every consumer of the front (wizard, dashboard, Discover tab) reads the object, not a boolean.

### B.3 `POST /permit_join`

As in the installation spec (E.1): `{ value: true }` asks for 254 s, `{ value: false }` closes,
400 `ZIGBEE2MQTT_NOT_ANSWERING` when Zigbee2mqtt does not answer. Asking again while joining is open
renews the current window for 254 s ("Extend", D): the same window (B.1), the registry kept.

## C. Pairing registry

### C.1 Entry

The server keeps, by IEEE address, the devices seen joining since joining last opened, and the ready
ones of earlier windows not added to Gladys yet:

| Field                            | Content                                                                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ieee_address`                   | key                                                                                                                                                                                                                    |
| `friendly_name`                  | last name told by Zigbee2mqtt (event or `bridge/devices`)                                                                                                                                                              |
| `status`                         | `joined`, `interviewing`, `ready`, `generic` (not supported, with a useful generic feature, E.1), `unsupported` (not supported, nothing useful), `failed`, `left` (gone before its interview ended)                    |
| `model`, `vendor`, `description` | from `definition` once the interview succeeded, else `null`                                                                                                                                                            |
| `device`                         | `ready`, `generic`, `unsupported`: the Gladys device as the Discover tab gets it (with `id` when it is already in Gladys, and `zigbee2mqtt_support` / `zigbee2mqtt_info`, E.2), else `null`; `null` too until the device is known |
| `updated_at`                     | ISO date of the last change                                                                                                                                                                                            |

### C.2 Transitions

| Event                                                                                      | No entry              | `joined` / `interviewing`                                                                                 | `ready` / `generic` / `unsupported` / `failed` / `left`                                             |
| ------------------------------------------------------------------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `device_joined`                                                                            | create `joined`       | `joined`                                                                                                  | `joined` (joined again)                                                                             |
| `device_interview` `started`                                                               | create `interviewing` | `interviewing`                                                                                            | `interviewing`                                                                                      |
| `device_interview` `successful`, `supported`                                               | create `ready`        | `ready`                                                                                                   | `ready`                                                                                             |
| `device_interview` `successful`, not supported, a `definition` with a useful feature (E.1) | create `generic`      | `generic`                                                                                                 | `generic`                                                                                           |
| `device_interview` `successful`, not supported, no `definition` or none useful             | create `unsupported`  | `unsupported`                                                                                             | `unsupported`                                                                                       |
| `device_interview` `failed`                                                                | create `failed`       | `failed`                                                                                                  | `failed` (Zigbee2mqtt says the last word, even after `ready`)                                       |
| `device_leave`                                                                             | —                     | `left`                                                                                                    | removed (`left`: unchanged)                                                                         |
| `bridge/devices`                                                                           | —                     | name updated; a device listed with its interview finished becomes `ready`, `generic` or `unsupported`     | name updated; `device` computed again; a `generic` / `unsupported` device now supported becomes `ready` |
| `bridge/devices` without the device (removed from Zigbee2mqtt)                             | —                     | removed                                                                                                   | removed, but `left`                                                                                 |
| a new window opens (`allowed` false → true, not the same window, B.1)                      | —                     | removed                                                                                                   | removed, but `ready` with a `device` not in Gladys (no `id`) or not known yet                       |
| Stop, `disconnect`, `reset`                                                                | emptied               | emptied                                                                                                   | emptied                                                                                             |

- `device_announce` is ignored: every known device announces itself when it powers up.
- `bridge/event` is not retained, `bridge/devices` is: after a reconnection to the broker, a device
  whose interview ended meanwhile is taken from the list. A failure told meanwhile is not in the
  list: the entry waits for the device to join again.
- Closing joining keeps the registry: an interview often ends after the window, and the user may add
  the ready devices later. A new window keeps the ready devices not in Gladys yet, not the `generic`
  ones: declining their confirmation is an answer, and they stay in the Discover tab (E.5).
- A device leaving before its interview ended stays `left`, until it joins again or a new window
  opens.
- An event arriving while joining is closed (a device joining through the Zigbee2mqtt interface) is
  applied all the same.
- `device` is read when the entry is sent, not stored: a device added to Gladys meanwhile gets its
  `id`.

### C.3 `zigbee2mqtt.pairing` and `GET /pairing`

- `zigbee2mqtt.pairing`: the whole registry, `[entry]` ordered by first appearance, sent each time an
  entry changes (the `device` of a `ready`, `generic` or `unsupported` entry included).
- `GET /api/v1/service/zigbee2mqtt/pairing` (authenticated): the same list, for a page opened or
  reloaded during pairing.

## D. Pairing window (front)

### D.1 Where

One component (`setup-page/pairing/`, desktop and phone), the only way to pair from Gladys: shown at
step ④ of the setup wizard, and on a screen of its own opened by **Pair a device** on the dashboard
and on the Discover tab, closed back to where it was opened. The window asks Zigbee2mqtt to permit
joining as it opens: the user came to pair. The Discover tab keeps what the window does not cover:
the devices of the network not in Gladys yet and those to update.

### D.2 Content

- **Header**: whether joining is permitted, with the countdown from `remainingSeconds` (none without
  a known end), **Extend** (`POST /permit_join` `{ value: true }`) and **Stop** (`{ value: false }`);
  once closed, **Permit joining** again. A request is done when Zigbee2mqtt tells its outcome through
  `zigbee2mqtt.permit-join`: not told within 10 s, or refused by the server, it failed and the
  window says so.
- **Tips** on how to put a device in pairing mode while the registry is empty.
- **One row per entry**, as a timeline "Joined → Identification → Ready", by `status`:
  - `joined`, `interviewing`: the step running;
  - `ready`, not in Gladys: a card with its photo (D.3), a suggested name (D.4, editable), an
    optional room and **Add**. Add is the request of the Discover tab (`POST /api/v1/device`, the
    states and the `zigbee2mqtt_*` fields stripped), with the device read again from `GET /pairing`
    first; a device that is no longer ready is not added, one added meanwhile elsewhere is not saved
    over;
  - `ready`, already in Gladys (`device.id`): told so, with a link to the device;
  - `generic`: the card of a ready device, marked as generic, its features listed, no photo;
    **Add** asks for the confirmation of E.3 first;
  - `unsupported`: told not supported by Zigbee2mqtt, with the explanation of E.4 and its two
    actions; no Add;
  - `failed`: told so, with the advice to bring the device closer to the dongle or to a
    mains-powered device and to put it in pairing mode again;
  - `left`: told so, with the advice to put it in pairing mode again.
- Each step also tells its state to screen readers.
- A device is never created without the click on **Add**. A name typed by the user is kept when the
  registry comes again.
- **Finish** (wizard) / **Close** (dashboard, Discover tab). Closing the window does not close
  joining (it closes by itself), and the registry stays on the server: ready devices not added yet
  stay in the window, and the window says so. On its own screen, the system "back" closes it.
- On a phone, a ready device is the row and the sheet of the Discover tab
  (`docs/specs/mobile-pages/integration-devices.md`).

### D.3 Photo

`https://www.zigbee2mqtt.io/images/devices/<model>.png`, the model with `:`, `/` and spaces replaced
by `-`, loaded by the browser; the icon of the device category when the image fails to load or the
model is unknown. The model of the device is thus sent to zigbee2mqtt.io by the browser, as the
Zigbee2mqtt interface does. A `generic` or `unsupported` entry has no photo, only the icon: the model
of a generated definition is a raw model ID shared by unrelated products.

### D.4 Suggested name

"<category> <vendor>" in the language of the user ("Lumière IKEA"), the category being the one of
the first feature that is not a secondary one (battery, battery low, signal strength, device
temperature); "<vendor> <model>" when there is none. Suffixed " 2", " 3"… when the name is taken.
Nothing is renamed in Zigbee2mqtt.

### D.5 Asynchronous state

- The window reads `GET /permit_join` and `GET /pairing` when it opens, and listens to both
  messages; a message is more recent than a request still running.
- Opened while Zigbee2mqtt does not answer, the window asks for joining once it answers again,
  unless the user asked something meanwhile.
- When Zigbee2mqtt is no longer online, the header says that it does not answer, or that Gladys is
  not connected to the MQTT broker when that is the cause; the rows stay.

## E. Devices Zigbee2mqtt does not support

What Zigbee2mqtt 2 does: once the interview of a device ended, a model it does not know gets a
**generated definition** (`description: "Automatically generated definition"`, `model` = the
`modelID` of the device, `vendor` = its manufacturer name, `definition.source: "generated"`), whose
exposes come from its standard clusters; proprietary clusters (Tuya `0xEF00`) give nothing. Such a
device is told `supported: false`. A device has no `definition` only until its interview ended.
`linkquality` is added to the exposes of every device.

### E.1 Useful feature

A feature is useful when its category is not a secondary one (D.4: battery, battery low, signal
strength, device temperature). Every device has a signal feature (`linkquality`): a device with only
secondary features gives the user nothing to control or read.

### E.2 Server: what the Discover tab gets

- The server keeps every device of `bridge/devices` but the coordinator, supported or not: a generic
  device added to Gladys is then controlled and its states read like any other.
- `GET /discovered` gives each device a `zigbee2mqtt_support` (not saved with the device):
  - `native`: supported by Zigbee2mqtt (`supported` true), whatever its interview;
  - `interview_failed`: not supported and its interview failed (`interview_state` `FAILED`; without
    `interview_state`, Zigbee2mqtt 1: neither `interview_completed` nor `interviewing`);
  - `generic`: not supported, a `definition` with at least one useful feature (E.1) once converted;
  - `unsupported`: not supported, nothing useful (or no `definition` after its interview).

  A device not supported whose interview is not over (`interviewing`, `PENDING` / `IN_PROGRESS`) is
  not listed: the pairing window follows it.
- The devices that are not `native`, and the `native` ones without a useful feature (E.4 b), carry
  `zigbee2mqtt_info`: `model_id`, `manufacturer`, `power_source`, `interview_state`, `definition`
  (`model`, `vendor`, `description`, `exposes`) and `endpoints` (their input and output clusters), as
  Zigbee2mqtt tells them, for the reports of E.4. Neither field is sent back with `POST /device` (the
  front strips them, as it strips the states).
- `filter_existing` applies to every device, whatever its `zigbee2mqtt_support`.
- The pairing registry classifies `generic` and `unsupported` with the same rules (C.2).

### E.3 Adding a generic device

- Discover tab and pairing window alike: **Add** on a `generic` device opens a confirmation saying
  that Zigbee2mqtt does not know this model and that the features it deduced may be missing or not
  work. Only its **Add** sends the request; Cancel leaves the card as it was.
- Once added, it is a Gladys device like another. When an update of Zigbee2mqtt supports its model,
  the device turns `native` and the Discover tab offers **Update**, as for any device whose features
  changed: the features with the same `external_id` keep their id and history, the others are gone.
- Its suggested name (D.4) is the category alone when the vendor is a raw Tuya manufacturer name
  (starting with `_`).

### E.4 Reporting

- **(a) Not known by Zigbee2mqtt** (`generic`, `unsupported`): a link to
  `https://www.zigbee2mqtt.io/advanced/support-new-devices/01_support_new_devices.html`, and **Copy
  the information**: a Markdown text — model ID, manufacturer, power source, endpoints with their
  input and output clusters, the generated exposes — to paste in an issue of Zigbee2mqtt. The copy
  also works on plain HTTP.
- **(b) Known by Zigbee2mqtt, nothing useful in Gladys** (`native`, only secondary features, E.1):
  still added as before (a router is added for its signal), and counted by the dashboard; its card
  says that Gladys only uses its battery or its signal, and offers **Suggest this device**: a new
  topic on the Gladys forum, prefilled
  (`https://community.gladysassistant.com/new-topic?title=…&body=…&category=feature-requests`) with
  the model, vendor, description, model ID and the exposes, cut for the whole URL to stay under
  6,000 characters. A `native` device without any feature but its battery cannot be added: it is
  told not supported by Gladys, with the same link.
- `interview_failed`: told so, with the advice of a `failed` row (D.2); no Add, no report.

### E.5 Discover tab

- The main list holds the `native` devices (case b included). Below it, a section "Not supported by
  Zigbee2MQTT" (desktop and phone) holds the `generic`, `unsupported` and `interview_failed`
  devices, each with what E.3 and E.4 say; absent when empty. It is collapsed by default, unless it
  holds a `generic` device not in Gladys: the device the user can add is not hidden.
- A `generic` device already in Gladys offers Update as in the main list; an `unsupported` or
  `interview_failed` one already in Gladys is told so, never Update (its features would be emptied).
- A card that cannot add its device has no name field: it shows what tells which physical device it
  is (name, model ID, manufacturer, IEEE address).
- The count of new devices of the dashboard counts the `native` devices only.

## G. Out of scope

- Re-interview button, joining through a given router, writing an external converter of Zigbee2mqtt
  from Gladys.
