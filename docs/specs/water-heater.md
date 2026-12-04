# Water heater (domestic hot water appliances)

> **Living specification — source of truth.** This document specifies the `water-heater` device feature category: its types, its value semantics, and the contracts integrations and the frontend rely on. **Rule: a PR that changes the water-heater design or one of its contracts modifies this file in the same diff — spec first, code second; a bug fix or a small adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> This category is designed under `docs/specs/device-feature-categories.md`, the taxonomy's design rules and review checklist. Section D audits this design against that checklist.

## Context

Without a category for domestic hot water, a connected water heater could only be published as a makeshift assembly: `switch`/`binary` for on/off and `heater`/`pilot-wire-mode` — a _room heating_ concept — bent into a mode selector. The user does not recognize their appliance (no hot-water level, no meaningful mode names), integrations have no stable mapping target (Matter's `WaterHeaterManagement` and `WaterHeaterMode` clusters had nothing to map onto), and scenes have to write a mode as a magic integer of an unrelated enum.

Scoping decisions:

- **A dedicated category, not an extension of `heater` or `thermostat`.** `heater` is room heating, `thermostat` is an ambient setpoint. Heating domestic hot water is a distinct capability, modelled as such by Matter.
- **The category covers the capability, not one product family.** It must fit an electric storage tank, a heat-pump water heater and a gas-fired one alike, from any brand and any protocol (reference profiles in A.5 and A.6).
- **Six types, all intrinsic to producing and storing hot water.** Everything else an appliance reports — consumption, measured temperature — belongs to other categories on the same device (A.4). Section C records what was deliberately left out.
- **v1 is core + UI + the external-integration contract.** Concrete Zigbee2MQTT/MQTT/Matter mappings, a dedicated dashboard box and sanitary-safety features are non-goals (section C).

## A. Device model

### A.1 Category and feature types

`DEVICE_FEATURE_CATEGORIES.WATER_HEATER = 'water-heater'`, with a matching `DEVICE_FEATURE_TYPES.WATER_HEATER` block. **The two keys must be spelled identically**: `front/cli/check_translations.js` looks up `DEVICE_FEATURE_TYPES[categoryKey]` by the category key, so a mismatch silently disables translation checking for the whole category.

| Type | Value | Direction | Units | min / max | Semantics |
|---|---|---|---|---|---|
| `BINARY` | `binary` | command | — | 0 / 1 | Appliance on/off. `0` = standby (frost protection may still run), `1` = running. |
| `MODE` | `mode` | command | — | 0 / 6 | Operating mode, `WATER_HEATER_MODE` (A.2). The enum is the **full generic set**; which modes a given appliance offers is declared per feature via `supported_options` (A.3). |
| `TARGET_TEMPERATURE` | `target-temperature` | command | `celsius`, `fahrenheit` | 30 / 70 | Hot water setpoint. Bounds are defaults: an integration publishes the appliance's real range. |
| `REMAINING_HOT_WATER` | `remaining-hot-water` | sensor | `percent`, `liter` | 0 / 100 | Hot water available for use, as a percentage of the tank (default) or as a V40 volume (litres usable at 40 °C). With `liter`, `max` carries the tank's V40 capacity. |
| `HEATING` | `heating` | sensor | — | 0 / 1 | `1` while the appliance is actively heating water, `0` at rest. |
| `BOOST` | `boost` | command | — | 0 / 1 | Forced heating. Writing `1` starts a boost, `0` cancels it. The appliance clears it on its own when the cycle ends — Gladys never expires it (B.2). |

Every unit above already exists in `DEVICE_FEATURE_UNITS`. `read_only` follows the Direction column (`sensor` → `true`, `command` → `false`); it is the field the frontend routes on (B.3), not the type name.

Nothing here is mandatory: an appliance publishes the subset it actually exposes.

### A.2 The mode enumeration

Integers, like `PILOT_WIRE_MODE` and `AC_MODE`: `ACTIONS.DEVICE.SET_VALUE` aborts a scene on a non-numeric value, so a string-valued mode would be unusable from a scene.

```js
const WATER_HEATER_MODE = {
  OFF: 0,          // appliance stopped (frost protection may remain active)
  AUTO: 1,         // the appliance decides, learning the household's consumption
  ECO: 2,          // the appliance's energy-saving mode: heat-pump-only on a heat-pump
                   // appliance, consumption learning on a plain electric tank
  BOOST: 3,        // the fastest heating the appliance is capable of
  MANUAL: 4,       // fixed setpoint, no learning
  AWAY: 5,         // holiday / away, minimum temperature kept
  PROGRAM: 6,      // follows the schedule stored in the appliance
};
```

- This is the **full generic set of operating modes a water heater can have**, deliberately wider than any single appliance (rule 6 of the taxonomy spec): an appliance declares its subset through `supported_options` (A.3).
- Every value is an **operating mode**, never a heat source: selecting a heat source is what section C defers under `heat-source`.
- Values are **append-only**. A new mode takes the next free integer; an existing integer never changes meaning, because it is stored in device states and hard-coded in users' scenes.
- `BOOST` exists both as a mode value and as the `boost` command type, mirroring Matter (boosting is a command, the operating mode lives in a separate cluster). **An integration maps whichever form its appliance natively reports, never both for the same function.** When the appliance exposes a real mode enumeration, `mode` is preferred.

### A.3 Supported options — how an appliance declares the modes it has

No two water heaters offer the same mode list. This is handled by `supported_options` (`t_device_feature_supported_option`) rather than by narrowing the taxonomy:

- integrations publish `supported_options: [{ value, label, sort_order }]` alongside the feature; the core validates it (integer values on enum-like features such as this one, non-empty labels, no duplicates, `sort_order` defaulted to the array index) and persists it on create/update;
- the frontend resolves the list with `resolveFeatureOptions` (`front/src/utils/supportedOptions.js`): the declared options drive **which** entries appear and in what order, while the static catalog supplies the i18n key so the labels stay translated. The integration's raw `label` is only a fallback for a value Gladys does not know.

A feature published **without** `supported_options` falls back to the full `WATER_HEATER_MODE` catalog — **not** bounded by the feature's `max`: the modes are a set, not a ladder, and offering every mode is the safe failure (the appliance rejects what it cannot do, whereas an empty selector is a dead end). Declaring `supported_options` is the recommended path.

**Appliances whose modes are separate toggles.** Many tanks expose "away" and "eco" as independent switches. They still map onto `mode`: the integration declares the reachable values in `supported_options`, translates the appliance's switch combination into the current value, and writes the corresponding switch when Gladys sets a new one. This is a mapping concern, kept out of the taxonomy — see D.2 for the one case where it is constraining.

### A.4 What belongs to other categories

The category covers only the metrics **intrinsic** to producing and storing hot water. Each other value goes to its own category **on the same device**:

| Value the appliance reports | Category to use | Why not a water-heater type |
|---|---|---|
| Temperature of the water in the tank | `temperature-sensor` / `decimal` (`DEVICE_FEATURE_TYPES.SENSOR.DECIMAL`, not `TEMPERATURE_SENSOR.PROBE`) | A temperature measurement is a temperature measurement whatever measures it (taxonomy rule 2). The water temperature is the appliance's primary reading, not an extra probe. |
| Electrical consumption, power, index | `energy-sensor` (`power`, `energy`, `index`) | Reusing them links the appliance to the household meter through `energy_parent_id` and to the whole energy pipeline (dashboard box, cost computation). A `water-heater.energy` twin would be invisible to all of it. |
| Ambient / room temperature, humidity | `temperature-sensor`, `humidity-sensor` | Same rule: the quantity, not the device reporting it. |

**`decimal` vs `probe` within `temperature-sensor`.** `decimal` is the temperature the device is _for_: the ambient reading of a room sensor, or the primary quantity the appliance measures and controls (the water in the tank). `probe` (`DEVICE_FEATURE_TYPES.TEMPERATURE_SENSOR.PROBE`) is an **extra** wired probe on a device that already reports its own temperature, measuring somewhere else (a fridge, a pipe, outdoors). The split exists because the room temperature averages every `decimal` feature of a room and excludes `probe`.

### A.5 Reference device A — a heat-pump water heater with a mode selector

```json
{
  "name": "Water heater",
  "external_id": "ext:my-integration:heat-pump-tank",
  "features": [
    { "name": "State", "external_id": "ext:my-integration:heat-pump-tank:binary", "category": "water-heater", "type": "binary", "read_only": false, "has_feedback": true, "keep_history": true, "min": 0, "max": 1 },
    {
      "name": "Mode", "external_id": "ext:my-integration:heat-pump-tank:mode", "category": "water-heater", "type": "mode",
      "read_only": false, "has_feedback": true, "keep_history": true, "min": 0, "max": 6,
      "supported_options": [
        { "value": 1, "label": "Auto", "sort_order": 0 },
        { "value": 2, "label": "Eco", "sort_order": 1 },
        { "value": 3, "label": "Boost", "sort_order": 2 },
        { "value": 5, "label": "Away", "sort_order": 3 }
      ]
    },
    { "name": "Setpoint", "external_id": "ext:my-integration:heat-pump-tank:target-temperature", "category": "water-heater", "type": "target-temperature", "unit": "celsius", "read_only": false, "has_feedback": true, "keep_history": true, "min": 40, "max": 62 },
    { "name": "Available hot water", "external_id": "ext:my-integration:heat-pump-tank:remaining-hot-water", "category": "water-heater", "type": "remaining-hot-water", "unit": "percent", "read_only": true, "has_feedback": false, "keep_history": true, "min": 0, "max": 100 },
    { "name": "Heating", "external_id": "ext:my-integration:heat-pump-tank:heating", "category": "water-heater", "type": "heating", "read_only": true, "has_feedback": false, "keep_history": true, "min": 0, "max": 1 },
    { "name": "Water temperature", "external_id": "ext:my-integration:heat-pump-tank:temperature", "category": "temperature-sensor", "type": "decimal", "unit": "celsius", "read_only": true, "has_feedback": false, "keep_history": true, "min": 0, "max": 100 },
    { "name": "Consumption", "external_id": "ext:my-integration:heat-pump-tank:energy", "category": "energy-sensor", "type": "energy", "unit": "kilowatt-hour", "read_only": true, "has_feedback": false, "keep_history": true, "min": 0, "max": 1000000 }
  ]
}
```

Two of its seven features are **not** water-heater types (A.4) — that is the intended shape.

### A.6 Reference device B — an electric tank exposing switches

The counter-example: an electric storage tank with no heat pump, whose native interface is three independent switches (away, eco, boost) plus a water temperature and a hot-water percentage. It publishes **no `binary`, no `target-temperature`**, and it is a valid water heater — this profile exists so that no later change quietly makes a type mandatory, and as the worked example of the mapping of A.3.

Its features: a `water-heater`/`mode` with `supported_options` `[{ "value": 4, "label": "Manual" }, { "value": 2, "label": "Eco" }, { "value": 5, "label": "Away" }]`, a `water-heater`/`boost`, a `water-heater`/`remaining-hot-water` in `percent`, and a `temperature-sensor`/`decimal` for the water temperature. The eco and away switches are folded into the single `mode` feature: the integration derives the current value from the switch states, and setting `ECO` flips the eco switch while setting `MANUAL` clears it.

## B. Detailed design

### B.1 Constants (`server/utils/constants.js`)

1. `WATER_HEATER: 'water-heater'` in `DEVICE_FEATURE_CATEGORIES`.
2. The `WATER_HEATER` block in `DEVICE_FEATURE_TYPES` (the six types of A.1), carrying the **inline scope comment** required by rule 8 of the taxonomy spec: the scope (producing and storing hot water), the boundary with `temperature-sensor`, `energy-sensor` and `heater`/`thermostat` (A.4), and the value conventions (all commands are non-negative integers; `mode` is an index into `WATER_HEATER_MODE`; boosting is mapped as a mode value or as the `boost` command, never both).
3. `WATER_HEATER_MODE`, exported next to the other enums.
4. `DEVICE_FEATURE_UNITS_BY_CATEGORY[WATER_HEATER] = [CELSIUS, FAHRENHEIT, PERCENT, LITER]`.
5. **`DEVICE_FEATURE_UNITS_BY_CATEGORY_AND_TYPE[WATER_HEATER]`, mandatory**: the category-level list mixes three dimensions, and the device edit forms fall back to it when there is no per-type entry. `TARGET_TEMPERATURE: [CELSIUS, FAHRENHEIT]`, `REMAINING_HOT_WATER: [PERCENT, LITER]`, and an empty array for `BINARY`, `MODE`, `HEATING` and `BOOST` (an empty array means "this type has no unit").

**No database migration.** The category and type lists are derived from the constants, and SQLite stores the enums as `TEXT` without enforcing them.

### B.2 Writing values and feedback

No server-side handler: `device.setValue` is generic. It forwards to the service's `device.setValue` and saves the value itself **only when `has_feedback` is false**. Water heaters answer slowly, so integrations should publish `has_feedback: true` on every command feature — `binary`, `mode`, `target-temperature`, `boost` — and let the appliance's own state report land through `saveState`; otherwise the dashboard would show a mode the appliance never accepted.

Gladys **never** resets `boost`. A boost ends when the appliance says so, by reporting `0` back.

### B.3 Dashboard UI

The category renders in the `devices-in-room` box (`front/src/components/boxs/device-in-room/`); there is no dedicated box (section C). Registration points:

- **Command features go in `ROW_TYPE_BY_CATEGORY_AND_TYPE` of `DeviceRow.jsx`, not in `ROW_TYPE_BY_FEATURE_TYPE`**: `binary`, `mode` and `target-temperature` are type strings other categories use, and the type-keyed map would hijack theirs. `binary` and `boost` use `BinaryDeviceFeature`, `target-temperature` uses `SetpointDeviceFeature`, `mode` uses `WaterHeaterModeDeviceFeature.jsx` (a static catalog of the `WATER_HEATER_MODE` values passed through `resolveFeatureOptions`, A.3).
- `SetpointDeviceFeature`: `SETPOINT_STEP_BY_CATEGORY[WATER_HEATER] = 1` and `DEFAULT_VALUE_BY_CATEGORY[WATER_HEATER] = 55`.
- Read-only features go in `DISPLAY_BY_FEATURE_TYPE` of `SensorDeviceFeature.jsx` — **not** in `DISPLAY_BY_FEATURE_CATEGORY`, which would force one renderer on the whole category: `remaining-hot-water` → `BadgeNumberDeviceValue`, `heating` → `BinaryDeviceValue`.
- `SUPPORTED_FEATURE_TYPES` (`SupportedFeatureTypes.jsx`): a command feature missing from it cannot be added to a dashboard box.
- `DeviceFeatureCategoriesIcon[WATER_HEATER]` in `front/src/utils/consts.js`: one entry per type, or the row renders a blank icon.

### B.4 Scenes

- **Triggers** (`front/src/routes/scene/edit-scene/triggers/DeviceFeatureState.jsx`): a `waterHeaterModeDevice` flag (category `water-heater` + type `mode`) renders `WaterHeaterModeDeviceState.jsx`, and the `binaryDevice` condition covers `water-heater`'s `binary`, `boost` and `heating`. **Every new flag must also be negated in `defaultDevice` and `thresholdDevice`**, or two widgets render on the same trigger.
- **Actions**: no dedicated `ACTIONS.WATER_HEATER.*`. The generic `ACTIONS.DEVICE.SET_VALUE` reaches every feature; what the category adds is the value editor, `SelectWaterHeaterMode.jsx`, wired into `DeviceSetValue.jsx`, and `binary` / `boost` in the branch that pre-fills a binary action with `value: 0`.

### B.5 i18n

Three files (`en.json`, `fr.json`, `de.json`), all key-parallel; `front/cli/check_translations.js` enforces coverage against the constants.

| Key | Required by | Content |
|---|---|---|
| `deviceFeatureCategory.water-heater.shortCategoryName` | `check_translations.js` (hard CI failure) | Name of the category |
| `deviceFeatureCategory.water-heater.<type>` | `check_translations.js`, one per type | Feature label shown in device lists, charts and the box editor |
| `deviceFeatureAction.category.water-heater.mode.<i18nKey>` | `WaterHeaterModeDeviceFeature`, `SelectWaterHeaterMode` | Mode labels: `off`, `auto`, `eco`, `boost`, `manual`, `away`, `program` |
| `deviceFeatureValue.category.water-heater.mode.<0..6>` | history, sensor rendering | Same labels, addressed by integer |
| `deviceFeatureAction.category.water-heater.binary.{state,stateLiveFinished}.{0,1}` | `BinaryDeviceFeature` | Turns the toggle into a labelled two-button group (stop / start) |
| `deviceFeatureAction.category.water-heater.boost.{state,stateLiveFinished}.{0,1}` | `BinaryDeviceFeature` | Cancel / start a boost |
| `deviceFeatureValue.category.water-heater.{boost,heating}.{0,1}` | `BinaryDeviceValue`, `BinaryDeviceState` | Read-only labels; without them the badge and the scene trigger fall back to the generic "Inactive" / "Active" |

`state.<n>` always reads as the action "set to n"; `stateLiveFinished.<n>` as the state the device is in.

**Do not add a `deviceFeatureValue.category.water-heater.binary` key.** `BinaryDeviceValue` and `BinaryDeviceState` look up `deviceFeatureValue.category.<category>.binary` as a plural key whatever the feature's type is: defining it as an object breaks the label of **every** binary-rendered feature of the category, `heating` and `boost` included. The `binary` type therefore falls back to the generic "Inactive" / "Active", like `light` and `switch`.

The MQTT feature catalog also reads `integration.mqtt.featureCatalog.categoryDescriptions.water-heater` and `.descriptions.water-heater.<type>`.

### B.6 Secondary registration points

Two files outside the dashboard path that degrade silently when skipped:

- `front/src/routes/history/categoryGroups.js` — `WATER_HEATER` in the `climate` group (with `HEATER`, `THERMOSTAT`, `AIR_CONDITIONING`, `FAN`); an unlisted category falls into "other".
- `front/src/routes/integration/all/mqtt/device-page/utils.js` — the MQTT catalog is how a user brings in an appliance no integration supports yet. `getFeatureDefaultValues` gets **per-type branches** (and `isSensorCategory` is not touched: it is category-wide and would make the four command features read-only):

  | Type | Defaults |
  |---|---|
  | `binary`, `boost` | `min: 0, max: 1, read_only: false` |
  | `mode` | `min: 0, max: 6, read_only: false` |
  | `target-temperature` | `min: 30, max: 70, read_only: false, unit: celsius` |
  | `remaining-hot-water` | `min: 0, max: 100, read_only: true, unit: percent` |
  | `heating` | `min: 0, max: 1, read_only: true` |

  Plus a `getFeaturePreviewValue(category, type)` entry, and one `CATEGORIES_WITHOUT_UNIT` entry per unitless (category, type) pair: `water-heater` × `binary`, `mode`, `heating`, `boost`.

### B.7 External integrations

**No protocol change.** The core validates `category`, `type` and `unit` of a discovered device against the constants and passes the rest of the feature through: an external integration publishes the A.5 payload to `POST /api/integration/v1/discovered_device` with nothing else to change — including `supported_options`, which travels to the Discovery screen and then to `device.create` through `POST /api/v1/device` (the field is described in `docs/specs/external-integrations/contracts/host-api-endpoints.md`).

Command semantics over `external-integration.device.set-value` (the core → integration WebSocket message carrying `{ device_feature: { external_id, category, type }, value }`):

| Feature | `value` | Integration contract |
|---|---|---|
| `binary` | `0` \| `1` | Stop / start the appliance |
| `mode` | a `WATER_HEATER_MODE` integer | Translate to whatever the appliance exposes (a mode index, a set of switches — A.3). Reject silently and report the real mode back if the appliance refuses; never echo an unapplied value |
| `target-temperature` | number, in the feature's unit | Clamp to the appliance's range and report the clamped value back |
| `boost` | `0` \| `1` | Start / cancel a boost; report `0` when the appliance ends it (B.2) |

Since these features are published with `has_feedback: true`, the integration must publish the resulting state through `POST /api/integration/v1/state` — nothing is persisted by the core on the write path.

### B.8 Compatibility

No migration, no existing device touched, no behavior change for any other category. Users who modelled a water heater with `switch` / `temperature-sensor` features keep a working device.

There is no in-place category change: `docs/specs/device-migration.md` moves history, scenes and dashboards **between devices**. Migrating a hand-rolled water heater means creating the device again in its integration.

## C. Non-goals for v1

Named explicitly, so their absence reads as a decision. Adding a type to an existing category later is non-breaking, so these are deferrals, not exclusions:

- **`heat-source`** — which source is currently producing heat. Matter models it as a **bitmap** of heater types and a Gladys feature holds a single scalar: deferred until the bitmap-to-scalar question is settled.
- **`cop`** — coefficient of performance: a heat-pump efficiency ratio, not intrinsic to producing hot water, and modelled by no standard (taxonomy rule 5).
- **Durations, as a whole** — how long the away mode lasts (`absence-duration`) and how long a boost runs. `boost` is a bare on/off even though Matter's boost command carries a duration (D.1, divergence 2). One question: whether such durations belong in this category or reuse the existing `duration` category.
- **Sanitary safety** — anti-legionella cycles and anti-scald protection deserve their own types and their own thinking about what Gladys may command on a health-relevant function.
- **A dedicated dashboard box.** The `devices-in-room` box renders the whole category; a bespoke box (hot-water gauge, off-peak schedule) is a UI project of its own.
- **Native scheduling.** Off-peak-hours control is expressible with scenes plus `CONDITION.CHECK_TIME`, and appliance-side programs are covered by `MODE = PROGRAM`.
- **Concrete integration mappings** — Zigbee2MQTT `exposes`, MQTT catalog device templates, and the Matter `WaterHeaterManagement` / `WaterHeaterMode` clusters (the natural follow-up; it updates the coverage table of `server/services/matter/README.md`).
- **Voice assistants and MCP** — `services/alexa`, `services/homekit`, `services/google-actions` and `services/mcp` keep their category allow-lists; extending them is orthogonal.

## D. Compliance with the taxonomy design rules

Audited against the checklist of `docs/specs/device-feature-categories.md`.

### D.1 Standards alignment (rule 3)

Matter is the primary reference and it **does** model this capability (`WaterHeaterManagement`, `WaterHeaterMode`). Each type states what kind of mapping it is — direct, lossy derivation or declared divergence — to be checked line by line when the Matter mapping is written:

| Water-heater type | Matter counterpart | Nature of the mapping |
|---|---|---|
| `mode` | `WaterHeaterMode` (a Mode Base derivative — an enumerated mode with per-device supported modes, the `supported_options` shape) | **Direct**, tag by tag (table below) |
| `binary` | `OnOff` | **Direct** |
| `remaining-hot-water` | `WaterHeaterManagement`'s tank-percentage attribute | **Direct** for a percentage; the `liter` unit has no Matter counterpart (appliances reporting a V40 volume) |
| `heating` | `WaterHeaterManagement`'s heat-demand attribute | **Derived, lossy** — divergence 3 |
| `boost` | `WaterHeaterManagement`'s boost command and boost state | **Partial**: the state maps directly, the command carries a duration in Matter — divergence 2 |
| `target-temperature` | `Thermostat` / `TemperatureControl` setpoint | **Declared divergence** on the Gladys side (divergence 1); the value maps directly |

Proposed mode-tag correspondence, to be confirmed against the Matter specification at implementation time (this section commits to the cluster- and tag-level model, not to attribute spellings):

| `WATER_HEATER_MODE` | Matter mode tag |
|---|---|
| `OFF` | `Off` |
| `AUTO` | `Auto` (Mode Base) |
| `ECO` | `LowEnergy` (Mode Base) |
| `BOOST` | `Quick` (Mode Base) — the _mode_, not the `Boost` command, which is carried by the `boost` type |
| `MANUAL` | `Manual` |
| `AWAY` | `Vacation` (Mode Base) |
| `PROGRAM` | `Timed` |

**Declared divergence 1 — the setpoint's category.** Matter carries the water heater's setpoint on the `Thermostat` (or `TemperatureControl`) cluster. This spec gives the category **its own** `target-temperature`: `thermostat` in Gladys means the ambient setpoint of a room, `thermostat`, `air-conditioning` and `electrical-vehicle-climate` already each carry their own `target-temperature`, and a heat pump heating both the house and the tank must expose both setpoints on one device without collision.

**Declared divergence 2 — boost has no duration.** Matter's boost command takes a duration; `boost` is a bare on/off, since a Gladys feature holds one atomic value and v1 has no duration type (section C). A Matter mapping issues the boost with the appliance's or the integration's default duration and cancels through the cancel path.

**Declared divergence 3 — `heating` is derived, not reported.** Matter has no boolean "is heating": `HeatDemand` is a **heat-source bitmap**. `heating` is `0` when the bitmap is empty, `1` as soon as any bit is set; _which_ source is demanding heat is the `heat-source` type deferred in section C. Appliances that natively report a heating boolean map it directly.

Zigbee (ZCL, via Zigbee2MQTT) has no water-heater-specific cluster.

#### Two decisions, settled by the author — still open to a maintainer's call

Both are cheap to reverse, and a maintainer may still overrule either one:

1. **Own `target-temperature`, kept** — not a reuse of `thermostat/target-temperature` (divergence 1).
2. **Gladys enum vocabulary, kept** — `ECO` / `AWAY` / `PROGRAM` rather than Matter's `LowEnergy` / `Vacation` / `Timed`: they match `PILOT_WIRE_MODE` and `AC_MODE`, and rule 7's naming conventions govern category and type _values_, not internal enum keys.

### D.2 Known limitation — appliances reachable only as booleans

A.3 folds switch-based appliances into `mode`, which requires the integration to translate between switch states and mode values. When an appliance reaches Gladys through a **generic boolean transport** — an unmapped Matter `OnOff` endpoint, or a device hand-built from the MQTT catalog — there is no integration code to do the translation, and a `0`/`1` payload cannot drive an enum-typed `mode`.

This is a **tooling gap, not a taxonomy one**: the fix belongs in the MQTT device page (a per-value mapping for enum features) or in the integration that owns the device. Per-mode binary types (`absence`, `eco-mode`) would duplicate values the mode enum already carries — what rule 6 forbids.

### D.3 Checklist

- [x] **No brand, product or vendor name** in the category, the types or their semantics.
- [x] **Could not be mapped onto an existing category.** `heater` is room heating via pilot wire, `thermostat` is an ambient setpoint, `switch` loses all meaning.
- [x] **The same quantity is not split across categories.** Water temperature stays `temperature-sensor`, consumption stays `energy-sensor` (A.4).
- [x] **Types are intrinsic to the capability** (A.4); six types, deferrals listed in C.
- [x] **Matter checked** (D.1): every mapping qualified, the three divergences argued.
- [x] **Generic, not modelled on one API**: two reference profiles of different appliance families map onto the same types.
- [x] **Enum-like types expose the full generic set** (A.2); per-device subsets go through `supported_options` (A.3).
- [x] **Naming**: kebab-case, English, no protocol name. No `*-sensor` suffix — it is a controllable appliance, not a measurement category.
- [x] **Names stress-tested** against neighbouring and future classes: gas and solar-assisted water heaters, heat pumps heating both house and tank (D.1), instantaneous water heaters (`target-temperature` + `heating`, no `remaining-hot-water`).
- [x] **Inline scope comment** on the constant, with the boundary and the value conventions (B.1).
- [x] **Translations** in all locale files, including `deviceFeatureValue` for the mode enum (B.5).
- [x] **Units** declared in both `DEVICE_FEATURE_UNITS_BY_CATEGORY` and `DEVICE_FEATURE_UNITS_BY_CATEGORY_AND_TYPE` (B.1).
- [x] **MQTT defaults and history grouping** specified (B.6).
- [x] **Tests and spec updates in the same diff**: constants plus frontend wiring, no server runtime behavior to test.
