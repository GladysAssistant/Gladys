# Thermostat: weekly schedules, virtual, on a real thermostat or on a pilot-wire heater

## Context

Gladys can already _read and command_ real thermostats (Netatmo, Matter, Zigbee, Z-Wave) through the `thermostat` device feature category. Two things are missing, and this integration fills both.

**It cannot _be_ the thermostat.** Turning a plain temperature sensor plus a plain switch — a relay, a smart plug, a boiler contact — into a regulated heating zone with a weekly programme is the most common French setup. Without this integration the answer is a hand-written scene per temperature threshold, with no schedule, no hysteresis and no anti-short-cycling.

**It cannot _programme_ the thermostats it already reads.** A Netatmo or a Zigbee thermostat regulates itself, but nothing in Gladys drives its setpoint on a weekly schedule: the programme lives in the vendor's app, out of reach of scenes and of the rest of the house.

The two needs share everything except the last step: the schedule, the presets, the manual override, the widget and the window handling are the same; Gladys either actuates a switch itself, or writes a setpoint onto a device that actuates its own. Hence one integration with **two device types**, `virtual` and `external`, and a single code path that branches once, at the end of the regulation pass.

A third, `pilot-wire`, covers the French pilot-wire heaters (C.1.1): a heater that regulates on its own thermostat and takes an order rather than a setpoint. It drives no real setpoint, so it runs the virtual thermostat's path, and stops at step 4 like an external one.

## A. Device model

One device per heating zone, created by the integration. `THERMOSTAT_TYPE` says which of the three kinds it is; a device without the param is a virtual one, so no migration is needed.

### A.0 Virtual and external

A **virtual** thermostat carries its whole state on its own features, in the `DEVICE_FEATURE_CATEGORIES.THERMOSTAT` category, because Gladys _is_ the thermostat (B.3). It must be indistinguishable from a Netatmo one to the rest of Gladys (scenes, MQTT, Gladys Plus, the device pages). One new **type** is introduced, `preset` (B.2); no new category.

Every feature is resolved **by category and type**, never by its index in `device.features`: feature order is not a contract.

A **pilot-wire** thermostat (`pilot-wire`) is a heater on a French pilot wire that regulates on its own thermostat: Gladys only sends it the order each preset is set to (C.1.1). It drives no real setpoint, so it carries the features of a virtual thermostat. A pilot-wire heater regulated by Gladys is a virtual thermostat whose actuator is a pilot wire.

An **external** thermostat carries only Gladys's own state (B.3): its setpoint and its operating state belong to the real device. The setpoint is a feature of the real device — a Netatmo, a Zigbee TRV, a Matter thermostat, an MQTT climate entity — named by `THERMOSTAT_TARGET_FEATURE`. No mirror feature is created: the house would have two setpoints that drift apart, and the real device stays the authority on its own state. The widget's `thermostat_feature` therefore names that **external** selector, and a client writing a setpoint writes it on the real feature, through the same generic route as anywhere else (D).

### A.0.1 What real thermostats actually expose

The design is constrained by what integrations publish, which is much less than the core defines:

| Integration           | `target-temperature`                                       | `operating-state`                          | `mode`                                                                                                            |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Netatmo               | yes                                                        | no — a boiler contact as `switch`/`binary` | no                                                                                                                |
| Zigbee2MQTT           | yes, **up to five** (heating/cooling, occupied/unoccupied) | no                                         | no                                                                                                                |
| Matter                | yes, **two** (heating, cooling)                            | no                                         | no                                                                                                                |
| MQTT / Home Assistant | yes, when the discovery declares it                        | no                                         | no                                                                                                                |
| Air conditioners      | yes, as `air-conditioning`/`target-temperature`            | no                                         | yes, as `air-conditioning`/`mode` (`AC_MODE`) — no `off` value; stopped by its `air-conditioning`/`binary` power  |

Air conditioners and heat pumps do not publish the `thermostat` category at all: their setpoint, their mode and their power live in `air-conditioning` (A.0.3).

Three rules follow:

- **No auto-discovery of the target.** A device may expose several setpoints and only the user knows which one drives the heating: the selectors are picked by hand in the edit form, out of every device in the house (A.3).
- **The state feature accepts two shapes**: `thermostat`/`operating-state` (0 idle / 1 heating / 2 cooling) and a read-only `switch`/`binary` boiler contact. It also accepts **nothing**: the widget then shows the setpoint without a heating indication.
- **The mode feature is optional.**

### A.0.2 No loops

The feature pickers exclude devices owned by this service. Pointing an external thermostat at a virtual one would make Gladys write its own setpoint back to itself for ever.

### A.0.3 Air conditioners as external thermostats

An `air-conditioning` device is driven like any external thermostat — Gladys writes its setpoint and leaves the regulation to it — with three differences, all of them in what the features accept:

- **The target** may be an `air-conditioning`/`target-temperature` feature as well as a `thermostat` one. The unit conversion, the step snap, the clamp to the feature's `min`/`max` and the echo handling (C.0.1) apply as they are.
- **The mode** may be an `air-conditioning`/`mode` feature. Its values are `AC_MODE`, not `THERMOSTAT_MODE`, so the value is **translated** on write: heating → `AC_MODE.HEATING`, cooling → `AC_MODE.COOLING`, auto → `AC_MODE.AUTO`. `AC_MODE` has no `off`: an `OFF` write on such a feature is skipped, never sent as `0`, which is `AC_MODE.AUTO` and would start the unit. The `max` clamp of C.0 does not apply to an `AC_MODE` feature.
- **The stop** goes through the unit's power, `THERMOSTAT_POWER_FEATURE` (A.1): a writable `binary` of the `air-conditioning` or `switch` category. Stopping writes `0` on it, starting writes `1` (order in C.0). The power is also read back: a unit switched off or on from its remote stops or starts the thermostat (C.0.1). It is optional and may name the power of any external thermostat; an air conditioner without it can only be "stopped" by the setpoint, which a heat pump in heating mode clamps to its own minimum and keeps heating to.

Two thermostats may drive one unit, one per setpoint of a device that exposes a heating and a cooling setpoint (G) — a reversible heat pump with one setpoint is one thermostat (A.4): a stopped one leaves the power — or, on a unit with no power, the mode — to the one running.

In the edit form, picking an `air-conditioning` target pre-fills the mode and the power with the features of the same device when the fields are empty, and picking the setpoint of another device drops a mode or a power that belongs to the previous one. With an `air-conditioning` setpoint and no power, the form warns that nothing will stop the unit; it does not refuse the save.

### A.1 Configuration lives on the device

Everything the control loop needs is a `THERMOSTAT_*` device param:

| Param                                              | Meaning                                                                                                                                                                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `THERMOSTAT_TYPE`                                  | `virtual`, `external` or `pilot-wire`; absent means `virtual`; `external` with a pilot wire reads `pilot-wire`                                                                                                          |
| `THERMOSTAT_TEMPERATURE_FEATURE`                   | the sensor(s) the loop regulates on (virtual); displayed only (external, pilot-wire). One or several (A.1.1): the loop uses their **average**                                                                           |
| `THERMOSTAT_HUMIDITY_FEATURE`                      | optional, displayed only                                                                                                                                                                                                |
| `THERMOSTAT_SWITCH_FEATURE`                        | **virtual only** — the actuator the loop drives                                                                                                                                                                         |
| `THERMOSTAT_PILOT_WIRE_FEATURE`                    | **virtual or pilot-wire** — a writable `heater` / `pilot-wire-mode` feature, driven by an order (C.1.1)                                                                                                                 |
| `THERMOSTAT_PILOT_WIRE_ORDER_<PRESET>`             | **pilot-wire only** — the order the preset sends (a `PILOT_WIRE_MODE`), default in C.1.1                                                                                                                                |
| `THERMOSTAT_PILOT_WIRE_STANDBY_ORDER`              | **virtual with a pilot wire only** — the order sent once the room is warm enough: `1` frost protection (default), `2` eco or `0` off (C.1.1)                                                                            |
| `THERMOSTAT_TARGET_FEATURE`                        | **external only** — the real device's setpoint, written by the loop. Required                                                                                                                                           |
| `THERMOSTAT_STATE_FEATURE`                         | **external only**, optional — `operating-state` or a binary boiler contact, read to show whether the equipment runs                                                                                                     |
| `THERMOSTAT_MODE_FEATURE`                          | **external only**, optional — the real device's operating mode, if it has one: `thermostat`/`mode` or `air-conditioning`/`mode` (A.0.3)                                                                                 |
| `THERMOSTAT_POWER_FEATURE`                         | **external only**, optional — the real device's power, a writable `air-conditioning` or `switch` `binary`: `0` to stop it, `1` to start it (A.0.3, C.0)                                                                 |
| `THERMOSTAT_WINDOW_FEATURE`                        | optional opening sensor(s); one or several (A.1.1). **Any** of them open cuts the switch (virtual) or stops the real thermostat (external) — whatever the mode, so a running air conditioner is suspended like a heater |
| `THERMOSTAT_WINDOW_DELAY`                          | how long an opening sensor has to stay open before the heating is suspended, in seconds, from `0` to `3600`; `60` when absent, `0` cuts at once (C, step 1)                                                             |
| `THERMOSTAT_MODE`                                  | `heating` or `cooling`: the use. On a reversible heat pump, the use in force, rewritten when it is switched (A.4)                                                                                                       |
| `THERMOSTAT_REVERSIBLE`                            | `true` on a heat pump that heats and cools (A.4); absent otherwise, and only ever on a real (`external`) thermostat                                                                                                     |
| `THERMOSTAT_CONTROL_TYPE`                          | `hysteresis` or `tpi`                                                                                                                                                                                                   |
| `THERMOSTAT_MIN_TEMP` / `_MAX_TEMP`                | bounds of the setpoint feature and of the widget dial; an inverted pair (min above max) or one with no width is refused at save time, a missing bound counting as the default in the thermostat's unit                  |
| `THERMOSTAT_TEMP_UNIT`                             | `C` or `F`                                                                                                                                                                                                              |
| `THERMOSTAT_MANUAL_DURATION`                       | how long a manual hold lasts, in minutes, when it is not set to run until the next transition (E.3)                                                                                                                     |
| `THERMOSTAT_MANUAL_SETPOINT` / `_MANUAL_UNTIL`     | the hold itself: the held setpoint and its expiry, absent when no hold is armed                                                                                                                                         |
| `THERMOSTAT_SCHEDULE_STOP`                         | a stop the service made on a programme's Off point (E.6), `true` until a mode is written or a programme lifts it                                                                                                        |
| `THERMOSTAT_REMOTE_STOP_UNTIL`                     | a stop made on the unit itself: when it ends, the programme's next point as a timestamp, or `unit` with no programme (C.0.1); cleared by any mode write                                                                 |
| `THERMOSTAT_MODULE_STOP`                           | a stop pressed on a pilot-wire module (C.1.1), `true` until a mode is written; only this stop is lifted by an order the module reports                                                                                  |
| `THERMOSTAT_PRESET_*`                              | the five preset setpoints (`off` has no setpoint)                                                                                                                                                                       |
| `THERMOSTAT_PRESET_COOLING_*`                      | **reversible only** — the five cooling setpoints; `THERMOSTAT_PRESET_*` are then the heating ones (A.4)                                                                                                                 |
| `THERMOSTAT_COOLING_MIN_TEMP` / `_MAX_TEMP`        | **reversible only** — the range of the cooling use; `THERMOSTAT_MIN_TEMP` / `_MAX_TEMP` are then the heating one (A.4)                                                                                                  |
| `THERMOSTAT_HYSTERESIS_START` / `_STOP`            | hysteresis band, in degrees of **difference**                                                                                                                                                                           |
| `THERMOSTAT_TPI_CYCLE_TIME` / `_PROPORTIONAL_BAND` | TPI tuning, clamped by the regulation loop to 5-120 min and 0.5-10 degrees                                                                                                                                              |

#### A.1.1 Several sensors in one param

A room has several windows, an open-plan floor is one volume for two rooms, and a large room has several temperature probes. `THERMOSTAT_WINDOW_FEATURE` and `THERMOSTAT_TEMPERATURE_FEATURE` therefore name **one or several** features.

**Format.** The value is either a single selector or a JSON array of selectors, `["salon-window","kitchen-door"]`. A single sensor is always written as a plain selector, so a device with one sensor is unchanged and no migration is needed. Every reader, server and front alike, goes through one parser (`server/utils/thermostatSelectorList.js`), which accepts both and drops empty and duplicate entries; a value that starts with `[` but is not valid JSON is read as a single selector rather than throwing. No other `*_FEATURE` param takes a list.

**Windows: any open stops.** The heating is suspended as soon as one listed sensor has read `0` for `THERMOSTAT_WINDOW_DELAY` seconds (C, step 1), each sensor counting from its own opening, and resumes only when all are closed. A sensor that cannot be read is ignored — it is not taken as open.

**Temperature: the average.** The loop regulates on the arithmetic mean of the listed sensors that carry a value, each converted into the thermostat's unit first (C.3). A sensor with no value is left out; when none has a value, the pass makes no switch decision. A sensor whose last report is more than an hour old is left out too while a fresher one reports; when every sensor is that old they are all kept. The widget displays the same mean.

A pilot-wire heater Gladys regulates (C.1.1) reads its room the same way.

**Around the list.**

- Which schedule a thermostat follows is **not** a param: it is a relation, held by `t_thermostat_schedule_device` (E.1).
- `createDevice` accepts only the params above plus the thermostat's own features (B.3); anything else in the request body is dropped. Every field the edit form offers is in that list.
- **The state features are named after the device's `external_id`, never its selector** (`<external_id>:active-preset`…): the selector does not exist yet on the first save, and a feature renamed between two saves is deleted and recreated, losing its value, its history and the scenes written against it.
- On an external device `createDevice` keeps only the features of B.3 and refuses a payload with no `THERMOSTAT_TARGET_FEATURE`. Switching a device back to `virtual` clears the external params (target, state, mode, power). The hysteresis, TPI and switch params are meaningless on an external device and the edit form hides them.
- The `*_FEATURE` params name a feature of another device by its selector. Migrating that device to a replacement integration rewrites them to the destination feature (`device-migration.md` B.3); inside a list only the migrated entry is replaced, in place.
- The defaults live in `server/utils/thermostatConstants.js`, shared by the regulation loop, the widget and the edit form, so a device saved without a param is regulated exactly as the form displayed it. The preset temperatures default by use: frost 7, away 16, night 17, eco 18 and comfort 21 °C in heating; 30, 28, 25, 26 and 24 °C in cooling.

### A.2 Runtime state is on the features

The current preset, the current mode and the heating state are the `last_value` of the features described in B — not variables, not a dashboard document, not a client-side store. A feature is deleted with its device, and read by everything that reads devices.

The only `THERMOSTAT_*` data that are neither configuration nor features are the bookkeeping of the regulation loop: the manual hold and its expiry, and the marks of the stops the service made or followed (A.1). They are device params, and are carried over when the edit form saves the device.

**Not on the dashboard.** See `docs/specs/dashboard-flexible-layout-and-widgets.md` E2: the widget carries `thermostat_feature` and nothing else. A control loop that actuates real heaters must not read its settings from a per-user dashboard document.

### A.3 The feature pickers start from the thermostat's room

Each picker of the edit form lists, by default, the features of the devices in the room chosen for the thermostat. A switch widens all of them to every room at once; it is a display choice, not saved. Narrowing never hides a choice already made: a saved feature that lives in another room is still listed, with its room in its label.

### A.4 A reversible heat pump is one thermostat

A heat pump that heats in winter and cools in summer is one appliance in one room: `THERMOSTAT_REVERSIBLE = true` makes it one thermostat, with one card and one programme, rather than one thermostat per use sharing the unit (A.0.3).

**The use in force is `THERMOSTAT_MODE`.** Everything the use changes reads it: the set of presets, the direction of the hysteresis (C.2), the cooling stop setpoint (C.0), the mode written to the unit (A.0.3). On a reversible thermostat it is state rather than a setting: switching rewrites it, so every reader follows, and a thermostat stopped in summer starts again in cooling. The thermostat's `mode` feature does not store the use: it reads `off` while stopped.

**Switching is a mode write** of `heating` or `cooling` on the thermostat's own `mode` feature (D). When the use differs, `setValue`:

- drops a manual hold, before it saves the new use: a setpoint held in one use means nothing in the other. Whether a hold is armed is read from the database; one that cannot be checked is cleared;
- keeps the preset in force (Comfort in summer is Comfort's cooling setpoint);
- saves the new use on the device and on the core's in-memory copy, which a scene, the widget and the API hand the service;
- tells the dashboards and runs a pass, which writes the unit's mode before its setpoint (C.0).

**A stopped thermostat only changes its use.** The other use written to a stopped reversible thermostat switches the use and leaves it stopped: switching to cooling for the summer, by hand or from a scene, is not starting a heat pump stopped for the season. Writing its own use starts it. This rests on the `mode` feature having `has_feedback: true`, so that the core never saves the use written as the mode of a stopped thermostat, which the next pass would read as running; migration `20261031000000-thermostat-mode-has-feedback` sets it on the thermostats saved before. On a thermostat that is not reversible, a mode write only starts or stops it.

**Two sets of presets, one programme.** The heating setpoints stay in `THERMOSTAT_PRESET_*`, the cooling ones are `THERMOSTAT_PRESET_COOLING_*`, with the cooling defaults (A.1.1); the loop, the widget and the form read the set of the use in force. The programme is shared: a Comfort point means 21 °C in January and 24 °C in July. Frost protection keeps its key and its slot in the programme; while cooling, it keeps an empty house from overheating, and the widget names it for that. A thermostat without the param reads one set: no migration.

**A range per use.** `THERMOSTAT_MIN_TEMP` / `_MAX_TEMP` are the heating range, and `THERMOSTAT_COOLING_MIN_TEMP` / `_MAX_TEMP` the cooling one, read while the heat pump cools and falling back to the single range when not set; it is not read on a thermostat that is not reversible. It follows the rules of the single range (D.0) — a bound left empty standing for the heating one —, bounds the dial (F), and its maximum is the stop setpoint of a unit cooling (C.0).

**The unit's remote wins** (C.0.1). Heating or cooling picked on the unit, on an `air-conditioning` or a `thermostat` mode, switches the use of the reversible thermostats driving that mode feature, rather than being written back by the next pass. Auto, drying and fan pick no use.

- A **running** thermostat switches, runs a pass and **keeps its hold**: a remote sends its whole state with each press, so the setpoint held from that press is the unit's own, in the use it now runs.
- A **stopped** one only takes the use: a mode picked on the remote is no reason to start a thermostat someone stopped.
- A unit **switched on** from its remote is started in the use its mode reports, keeping the hold the press arms. Taking that use is best effort: a failure is logged and costs neither the hold nor the start.

**What counts as a remote change.** A difference from the previous report, kept per mode selector and seeded from the database at start-up, so a unit coming back in its stored mode is no press. The modes the service writes are marked, and dated on the counter that dates each report on arrival: a report equal to the mark is the service's own echo and is not followed, and a report of another mode received after the mark drops it. The reports of one unit are followed one at a time, in the order Gladys received them. A switch that fails leaves the observed mode unknown, so the next report is followed whatever it says. A running thermostat already in the use reported whose `mode` feature still shows the other one has the feature saved again.

**Which thermostats are reversible.** Only a real (`external`) one whose `THERMOSTAT_MODE_FEATURE` is writable and can cool: an `air-conditioning` mode, or a `thermostat` mode whose `max` reaches cooling — a mode written is clamped to its `max` (C.0), and one declaring no maximum is taken at its word. A virtual thermostat drives a single relay, which cooling would turn on in a room too warm (C.2), and a pilot-wire heater only heats. The form and `createDevice` refuse a reversible thermostat with no mode or with a mode that cannot cool; the device route answers `400` with `REVERSIBLE_NO_MODE` or `REVERSIBLE_MODE_CANNOT_COOL`. On any other type, `createDevice` clears the param.

**The edit form** offers the switch on a real thermostat only, and then shows the presets and the range in a heating and a cooling column. It sends `THERMOSTAT_MODE` when it creates the thermostat, when the user changed the use in it, or for a thermostat that is not reversible; otherwise `createDevice` carries the use in force over from the stored device, since the widget and the remote switch it too and the form's copy may predate their switch. A use switched from the form drops the hold carried over, like a switch from the widget; a hold the payload sends is kept.

**The widget** has a heating / cooling switch above the presets, and the full preset bar in both uses. The use it switched to is shown at once until a reload of the device carries it; on a stopped heat pump it is held apart from the mode, so the card does not read as running.

## B. Presets and modes are features of the device

The integration exposes six presets — `schedule`, `frost`, `away`, `eco`, `night`, `comfort` — and `off`, which is **not** one of them but a mode.

### B.0 Why they are not variables

A preset is _state of the thermostat_, and state of a device belongs on a feature: **the preset and the mode are device features, and the current preset is the feature's `last_value`.** Kept in `t_variable`, scenes could neither read nor set a preset, MQTT, HomeKit, Google and Alexa saw neither preset nor mode, and the widget had to rebuild the state from several requests. As features, everything that reads Gladys devices gets them for free, and the widget reads one device.

The manual hold and its expiry stay service data — a device param: a hold is not a property of the equipment, it is bookkeeping of this regulation loop.

### B.1 Preset and mode compose, they do not compete

`THERMOSTAT_MODE` (`off` / `heating` / `cooling` / `auto`) already exists, and Matter, Zigbee and Z-Wave map onto it. A preset answers another question:

- **the mode says what the machine does** — off, heating, cooling, auto. It is a property of the equipment;
- **the preset says which temperature to aim for** — frost, away, comfort. It is a property of the programme.

They compose: a thermostat in `heating` mode follows a weekly programme whose 07:00 point is `comfort`. This is the `hvac_mode` / `preset_mode` split of Home Assistant, the `system_mode` / `preset` split of Zigbee TRVs, and the Netatmo/Tado vocabulary. Two consequences:

- **`off` is a mode, not a preset.** `THERMOSTAT_MODE.OFF` carries it. It is accepted in a schedule transition (E), where it is applied as a mode write, but it is not a value of the preset feature.
- **`schedule` is a preset.** It means "follow the weekly programme". Writing any other preset takes the thermostat off its programme and arms a hold; writing `schedule` back hands it to the programme again.

### B.2 The new feature type

`DEVICE_FEATURE_TYPES.THERMOSTAT.PRESET`, with the `THERMOSTAT_PRESET` enum:

| Value | Name       | Meaning                               |
| ----- | ---------- | ------------------------------------- |
| `0`   | `SCHEDULE` | follow the weekly programme           |
| `1`   | `FROST`    | frost protection, the lowest setpoint |
| `2`   | `AWAY`     | nobody home                           |
| `3`   | `ECO`      | reduced                               |
| `4`   | `NIGHT`    | night-time reduced                    |
| `5`   | `COMFORT`  | the normal occupied setpoint          |

It is a **Gladys-wide** type, documented in `docs/specs/device-feature-categories.md`, not a private notion of this service: Netatmo, Tado and Overkiz publish the same thing. A device that supports only some of these values declares them in `supported_options` rather than getting a narrower enum.

**The values are integers, not strings**, as `device-feature-categories.md` requires for a capability standards cover: an integer enum like `THERMOSTAT_MODE` and `WATER_HEATER_MODE`, the state in `last_value`, the labels from the `deviceFeatureValue` translations. The values are **append-only**: an integer already written into device states and users' scenes can never change meaning.

### B.3 What a virtual thermostat carries

| Type                 | Unit                     | Written by                                              | Read by                          |
| -------------------- | ------------------------ | ------------------------------------------------------- | -------------------------------- |
| `target-temperature` | `celsius` / `fahrenheit` | the loop, the widget, scenes                            | everything                       |
| `preset`             | —                        | the widget, scenes, the loop (on a schedule transition) | everything                       |
| `active-preset`      | —                        | the loop                                                | scenes, everything               |
| `mode`               | —                        | the widget, scenes                                      | everything                       |
| `operating-state`    | —                        | the loop                                                | the widget's heating indication  |

A virtual thermostat knows whether it is heating, and says so on the standard `operating-state` feature, visible to HomeKit and the rest of the house.

An **external** thermostat mirrors none of the real device's features (A.0). It carries three features, all of them Gladys's own state rather than the appliance's, and no others:

- its **`preset`** and **`active-preset`** — no real thermostat publishes Gladys's preset vocabulary;
- its **`mode`**, which carries one decision: whether Gladys has stopped this thermostat. `THERMOSTAT_MODE.OFF` here tells the loop to stop writing to it and the widget to show it stopped. It is distinct from `THERMOSTAT_MODE_FEATURE`, which names the **real device's** mode, written by this service when one exists (C.0). A device may have both, one, or neither.

### B.4 The preset in force

The `preset` feature is the standing choice: while the thermostat follows its programme it reads `schedule` whatever the current point is (storing the resolved point would read as a deliberate choice on the next pass, E.3). So it does not change when the programme moves from `comfort` to `frost`, no `NEW_STATE` is emitted, and a scene listening to it never starts on a programme change. The dashboards are told of the point in force over the WebSocket (`thermostat.preset-updated`), which does not reach the scene engine.

`DEVICE_FEATURE_TYPES.THERMOSTAT.ACTIVE_PRESET` carries the preset in force instead, read-only and written by the loop through `saveState`, so a scene trigger sees it change. Its `THERMOSTAT_ACTIVE_PRESET` enum takes `THERMOSTAT_PRESET`'s integers for the five temperatures, and `0` means stopped:

| Value   | Name                | Written when                                                                                          |
| ------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `0`     | `OFF`               | the mode is `off` (stopped by hand), or the programme's point is `off`                                |
| `1`–`5` | `FROST` … `COMFORT` | that preset is in force: the programme's point, or a preset picked by hand (with or without its hold) |

It is written only when its value changes, so the minute loop starts no scene on its own. The write is a report only: one that fails is logged and the pass goes on. Three cases leave it as it is: an open window, which interrupts the heating but not the preset; a hold taken on the dial, which names no preset; and a programme with no point in force (C). The scene editor offers the presets by name for this feature.

Thermostats created before this feature get it from the migration `20261023000000-add-thermostat-active-preset-feature`, with the external_id `createDevice` builds (`<external_id>:active-preset`), without a value; the loop writes it within the minute.

## C. Regulation loop

The service ticks every 60 s and regulates every thermostat device in parallel; a failing device does not stop the others.

**Order of decisions**, per device. Steps 1 to 3 are identical for every device type; only steps 4 and 5 differ.

1. **Window open** — if **any** configured window sensor has read `0` for `THERMOSTAT_WINDOW_DELAY` seconds (A.1.1), the pass stops after suspending the heating: the switch is cut or the pilot-wire heater is sent `FROST_PROTECTION` (virtual, C.1.1), or the device is stopped through the stop path of C.0 (external). Until the delay has run out, the thermostat regulates as if the window were closed. A `NEW_STATE` listener applies the same cut without waiting for the next tick — at once with a delay of `0`, otherwise through a pass run when the delay ends — on every kind of thermostat, through the same path. The count runs from the **opening**, recorded in memory by the listener — not from the feature's `last_value_changed`, which moves on every report; a sensor found open with no opening recorded (after a restart) is taken as open since its `last_value_changed`. A press on a pilot-wire module, or an air conditioner switched on from its remote during an `off` point, is only refused once a window has suspended the heating. The widget shows its "window open" banner on the same delay.
2. **Manual hold** — if a hold is armed and has not expired, the loop regulates on the held setpoint. On expiry it clears the hold, writes `schedule` back on the `preset` feature and falls through to the schedule.
3. **Target preset** — when the `preset` feature reads `schedule`, the last transition point at or before now, broadcast to the dashboards without being written on the feature (E.3); otherwise the preset the feature carries. With the feature on `schedule` and **no point in force** — no schedule followed, or one with no point — the thermostat keeps the setpoint it has: a virtual one regulates on its setpoint feature, nothing is written to an external one.
4. **Setpoint** — on a virtual thermostat, saved on this service's own `target-temperature` feature when it changed, alongside `operating-state`. On an external one, **written onto the real device** through the core, which routes it to the owning integration, preceded by its **power** and then its **mode** when the device exposes them (C.0). A `pilot-wire` thermostat stops here too: it is handed the preset's order and regulates alone (C.1.1).
5. **Actuator** — **virtual only**: the switch, actuated only when its state differs from the computed one, or a pilot-wire heater Gladys regulates, sent comfort or its standby order on the same hysteresis — never TPI (C.1.1).

### C.0 An external thermostat stops at step 4

There is no step 5, and no hysteresis or TPI computation: the real thermostat runs its own heuristic off the setpoint it was given, and a second control loop would fight it. This is the entire difference between a virtual and an external thermostat.

Stopping has no setpoint of its own. On an external device it is expressed by what the device has:

- **`THERMOSTAT_MODE.OFF` on `THERMOSTAT_MODE_FEATURE`**, when the real device exposes a thermostat mode — the actual stop, written **first**. An `air-conditioning` mode has no `off` and is left untouched (A.0.3);
- **`0` on `THERMOSTAT_POWER_FEATURE`**, when one is configured — written right after the mode, and **last**: no setpoint follows a power cut, since most air-conditioning stacks take a setpoint command as "turn on and aim at this". A power that cannot be cut — its feature gone, or the write failing — is no stop: an air conditioner still gets no setpoint and the next pass retries; any other device falls back on the setpoint below;
- otherwise the **frost-protection setpoint**, written after the mode when there is one. A **cooling** thermostat is given the top of its range instead (`THERMOSTAT_MAX_TEMP`, clamped to the device's own maximum).

**The order matters in both directions.** Stopping writes the mode, then the power — or, with no power configured, the setpoint. Starting writes the power, the mode, then the setpoint: the mode precedes the setpoint because the mode is what the machine obeys, and a unit that is powered off ignores both.

The mode is handed back to `heating` (or `cooling`, from `THERMOSTAT_MODE`), and the power to `1` right before it, as soon as a heating preset takes over, on a manual setpoint (widget, scene or device API), and on a start written on the thermostat's own `mode` feature (D.0). A mode write is clamped to the feature's `max` (a heating-only thermostat declares `max = 1`); an `air-conditioning` mode is translated into `AC_MODE` instead (A.0.3).

Properties of every write on the real device:

- **Converted into the target feature's unit**, and rounded to what a device in that unit displays — a whole degree Fahrenheit, half a degree Celsius — so that the device's echo compares equal.
- **Snapped to the feature's `step`** when it declares one.
- **Clamped to the feature's own `min`/`max`**, and logged.
- **Skipped when the value already matches** — setpoint, mode and power alike: several integrations call a cloud API on every write.

A write that fails — an unreachable integration, an expired cloud token, no acknowledgement within the core's 5 s budget — is logged and swallowed: one dead thermostat must not stop the others, and the next tick retries it.

### C.0.1 The device is a second writer, and wins

A real thermostat has its own dial, its vendor app and often its own programme. Left alone, the loop would re-apply the stored preset on the next tick and undo whatever was set on the device. A setpoint change observed on a driven thermostat is therefore held exactly like a turn of the widget dial: the hold is armed (`THERMOSTAT_MANUAL_SETPOINT`, `THERMOSTAT_MANUAL_UNTIL`) with the expiry rule of D.0.

**Telling our own write apart from a real one.** Gladys's own write comes back as the same `NEW_STATE` event, and integrations re-emit an unchanged value periodically (Zigbee2MQTT reports, Netatmo polling). **A change is what differs from the previous report and is not the value Gladys stands behind**, whatever the number of times a report repeats. Two marks serve this, both in memory, per selector:

- the last value this service **wrote**, kept rather than consumed — recorded too when a write is skipped because the device already carries the value;
- the last value **observed**, whatever wrote it, recorded before the written-value check. A hold is armed only when a report differs from it.

The observed reference is **seeded from the setpoint feature's own `last_value`** at service start, before the listener is attached, and again whenever a thermostat is updated (`postUpdate`). So a restart, an update or a power cut never leaves an external thermostat in manual mode, the first genuine change after a restart is still held, and a change made while Gladys was down is adopted as a hold.

**Holding a change costs nothing on the wire.** The hold is armed directly — the param is written and the WebSocket message sent — never routed through the setpoint write path: the device already carries the value, and that path would hand the running mode back (C.0). The value is stored in the feature's own unit (C.3).

**The power is a second writer too.** A power report is followed with the same two marks, kept per power selector, but **not seeded**: the first report after a start establishes the reference (a house losing power restarts Gladys and the unit together, and the unit coming back off must not read as a stop). The cost is one remote press missed after a restart on an integration that only reports changes. The mark of a power write that fails is kept, since a cloud may obey after the core's timeout. A report that differs is followed this way:

- switched **off** during an `off` point of the programme the thermostat follows: what kept the unit on is undone — the hold goes, or the preset picked by hand goes back to `schedule` — and the `off` point keeps the unit off;
- switched **off** on any other point: the thermostat is stopped **until the programme's next point**. `OFF` is written on the thermostat's own `mode` feature through `setValue` (D.0), then `THERMOSTAT_REMOTE_STOP_UNTIL` records that point; the first pass past it writes the running mode back, hands the thermostat back to its programme (preset `schedule`, hold dropped) and regulates. Any mode written in the meantime lifts the stop sooner. With no programme, or one with no point, the stop is kept until someone starts the thermostat again and the param reads `unit`. A stop whose end cannot be recorded starts the thermostat again rather than leave it off with nothing to start it;
- switched **on**: the thermostats **the unit stopped** — those carrying `THERMOSTAT_REMOTE_STOP_UNTIL` — are started again by writing the running mode on their `mode` feature; one stopped from Gladys is left alone, unless it is the only thermostat driving the unit. It starts **on the setpoint the unit carries** when that setpoint is not the last one Gladys wrote: it is held before the start.

A unit powered on from its remote during an `off` point of the programme is a decision, like a turn of its dial: the setpoint the unit carries is held with the expiry rule of D.0, and the unit is kept on. A unit powered on with a window open is not followed: the window wins.

In the widget, Off pressed over a hold or a hand-picked preset on an Off point ends it and hands the thermostat back to the programme, which keeps the unit off; with no hold, Off still stops it. It is the widget's reading of its Off button, the one exception to D.1: a scene or the API writing `off` always stops the thermostat. Every hand-back to the programme writes `schedule` **before** the mode.

**The mode is a third writer, on a reversible heat pump** (A.4): heating or cooling picked on the unit switches the thermostat's use rather than being written back. Unlike the power, the observed mode is seeded from the database at start-up: a mode report only ever switches to the mode reported, so one equal to the stored mode does nothing. On a thermostat that is not reversible, the unit's mode is not followed: the pass writes the use back.

The setpoint marks apply to external thermostats and to the order of a pilot-wire heater (C.1.1); the power marks to external thermostats only. A virtual thermostat has no second writer: its own writes must never arm a hold. The driven selectors are cached, since `NEW_STATE` fires for every feature in the house and the check may not cost a query.

### C.0.2 The setpoint must be written on the owning device

`gladys.device.setValue` routes on `device.service.name`. An external write therefore has to be handed **the device that owns the feature**, resolved from the selector — never this service's own thermostat device, which would route the write straight back into this integration's `setValue`.

### C.1 Timezone

Schedules are wall-clock times **in the house**: the day and minute are read in the timezone of `SYSTEM_VARIABLE_NAMES.TIMEZONE`, like scenes and the energy jobs — the official Docker image runs in UTC. Every reader falls back on the same default, the shared `DEFAULT_TIMEZONE` of `server/utils/constants.js` (`Europe/Paris`): the setting only exists once it is saved in Settings › System.

The matching lives on the **server only**. The widget is handed `current` and `next` already computed (E.5) and never reads the timezone, so a phone in another zone cannot display a preset other than the one heating the house.

### C.1.1 Pilot-wire heaters

A French pilot-wire heater is not a switch: it keeps its own thermostat and takes **one of six orders** (`PILOT_WIRE_MODE`) on a command wire — off, frost protection, eco, comfort, and the two derived comforts. An order carries no temperature: on eco or comfort the heater regulates on a setpoint of its own and ignores the one Gladys shows.

**Who regulates is said by the thermostat type** (A.0). A virtual thermostat offers a switch **or** a pilot wire as its actuator; a `pilot-wire` thermostat has its pilot wire and an order per preset. An `external` thermostat never carries a pilot wire; one saved with a pilot wire is read, shown and saved again as `pilot-wire`. A heater is driven by one actuator or the other, never both: the switch is saved empty whenever a pilot wire is set, and every path takes the pilot-wire branch first.

**A `pilot-wire` thermostat — the heater regulates (`heater`).** The thermostat stops at step 4 like an external one (C.0): each preset sends the order it is set to, and the heater regulates alone. A room sensor, if any, is only displayed. It is not "external" for the rest of this spec: it drives no real setpoint, owns its `target-temperature` feature and carries the features of a virtual thermostat. `createDevice` clears `THERMOSTAT_TARGET_FEATURE`, `THERMOSTAT_STATE_FEATURE`, `THERMOSTAT_MODE_FEATURE` and the switch on it, and requires its pilot wire and the setpoint feature.

The presets table of the edit form sets an **order** per preset instead of a temperature, saved as `THERMOSTAT_PILOT_WIRE_ORDER_<PRESET>`; a value that is not a `PILOT_WIRE_MODE` falls back on the default:

| Preset    | Default order      |
| --------- | ------------------ |
| `off`     | `OFF` (fixed)      |
| `frost`   | `FROST_PROTECTION` |
| `away`    | `FROST_PROTECTION` |
| `eco`     | `ECO`              |
| `night`   | `ECO`              |
| `comfort` | `COMFORT`          |

The presets stay Gladys's, not the six orders: a schedule belongs to the house and is shared by every thermostat in it, and scenes pick presets too. The preset setpoints stay stored (a hold is keyed by them) but the form does not show them.

**A virtual thermostat with a pilot wire — Gladys regulates (`gladys`).** It needs a room sensor, as any virtual thermostat does. Gladys regulates at step 5 on the setpoint the thermostat carries (or the held one), and **the wire is used as a switch**:

- below `setpoint − THERMOSTAT_HYSTERESIS_START`, `COMFORT` is sent, whatever the preset — `off` aside, which always sends `OFF`;
- above `setpoint + THERMOSTAT_HYSTERESIS_STOP`, the standby order is sent (below);
- in between, the heater keeps the order it carries: it counts as heating when that order is neither `OFF`, `FROST_PROTECTION` nor the standby order.

Comfort whatever the preset: the preset only sets the temperature Gladys aims for, and sending `ECO` to heat would hand the decision back to the heater's own thermometer. The heater's own comfort setpoint is to be set high, as a safety ceiling; the edit form says so. A virtual thermostat saved without a sensor (through the API) is read as `heater`, and a sensor that cannot be read falls back on the preset's order for that pass.

**Heating and hysteresis only.** A pilot-wire heater only heats, whatever `THERMOSTAT_MODE` says, and TPI is not used. The edit form does not offer cooling or TPI with a pilot wire, and `createDevice` applies both rules to any thermostat carrying a pilot wire. On a `pilot-wire` thermostat the form also hides the tuning, the use and the temperature range.

**The standby order** is what a heater Gladys regulates rests on once the room is warm enough: `THERMOSTAT_PILOT_WIRE_STANDBY_ORDER`, `FROST_PROTECTION` by default, `ECO` or `OFF` when forced (a stored value that is not a whole number among the three reads as frost protection). Frost protection and off lock some heaters' own functions (a towel rail's boost); eco keeps them, but hands the rest back to the heater's own eco setpoint, a floor Gladys cannot go below; off leaves the room without the heater's frost guard should Gladys stop. Hence the default, and an opt-in in the form, offered on a virtual thermostat with a pilot wire only and among the orders the module declares; the param is cleared on any other thermostat. The `frost` and `away` presets, a hold standing for them, and an open window always rest on frost protection, whatever order is forced.

**Only an order the module takes is sent.** A module may declare the orders it takes in its feature's `supported_options`; a feature that declares none is sent every order. A derived comfort the module does not take is sent as `COMFORT`, and `FROST_PROTECTION` as `OFF`. A **rest** — an open window's frost protection, and the standby order — goes to the lowest order the module takes: frost protection, then off, then eco. Any other order the module does not take is not sent, and the heater keeps the order it carries. The presets table only offers the orders the module declares.

**Writes.** An order already carried is skipped, and nothing re-sends it on a timer. The requirement is on the integrations instead: a `pilot-wire-mode` feature **reports the order confirmed by the module, never the one requested**; a module that cannot confirm is polled by its integration. A stop by hand sends `OFF`. A window opening sends `FROST_PROTECTION` rather than `OFF`, which would also turn the heater's own frost guard off — at once from the `NEW_STATE` listener as well as on the next pass; a heater already stopped keeps its `OFF`. A window closing runs a pass at once, for every kind of thermostat.

**A manual hold** (D) is a setpoint, and the wire takes no temperature. Under `gladys`, the hold is regulated on the held setpoint itself. Under `heater`, it is turned into the order of the preset it stands for: the preset the thermostat carries when its setpoint equals the held one, otherwise the nearest of `frost`, `eco` and `comfort`, a tie going to the warmer one. While comfort is held and the order is the preset's rather than Gladys's regulation, the comfort the heater carries (`COMFORT`, `COMFORT_1` or `COMFORT_2`) is kept rather than overwritten.

**An order changed on the module is taken as that preset picked by hand** — from the heater's button, the vendor app or the module's own scene. It goes through the same write path as the widget (D.0): the preset is saved on the `preset` feature and a hold is armed on its setpoint, with the usual expiry. Which preset an order stands for:

- under `heater`, **the preset set to send that order** in the presets table. When several send it, the one named after it wins, in this order: `frost`, `eco`, `comfort`, `night`, `away`;
- an order no preset sends, and every order under `gladys`, falls back on the fixed vocabulary: `FROST_PROTECTION` is `frost`, `ECO` is `eco`, and `COMFORT`, `COMFORT_1` and `COMFORT_2` are `comfort`.

The detection is the one of C.0.1, keyed by the pilot-wire selector: the two marks, the observed reference seeded from the feature's `last_value` at service start and on `postUpdate`, the selector in the cached set. A report that takes a preset the thermostat already carries, with a hold already on its setpoint, is not taken again. An order that is not a `PILOT_WIRE_MODE` value is ignored.

**Stops and the module.**

- **`OFF` on the module is a stop, not a preset**: `THERMOSTAT_MODE.OFF` is written on the thermostat's own `mode` feature, as the widget's stop does, and the stop is marked as the module's (`THERMOSTAT_MODULE_STOP`). Any mode written on the thermostat clears the mark.
- **Another order pressed on a thermostat stopped from the module starts it again, on that preset**: the preset is taken, then the running mode is written, in that order.
- **A stop made from Gladys is not lifted by the module** — the widget, a scene, the programme's Off (E.6) carry no mark: an order the module reports then is answered with `OFF`. A report Gladys did not write is not always a press (a module rebooting, a vendor programme left on).
- **Nothing but `OFF` is taken while a window is open**: the window outranks a press (C, step 1), and its `FROST_PROTECTION` — `OFF` on a stopped thermostat — is written back over the order pressed at once.

**`schedule` with no point in force** names no order, just as it names no temperature (C, step 3): under `heater` the heater keeps the order it carries and nothing is written; under `gladys`, Gladys regulates on the setpoint the thermostat kept.

**The operating state** says what Gladys decided. Under `gladys` it reads `heating` when the loop asks for heat **and** the order the heater carries afterwards is neither `OFF`, `FROST_PROTECTION` nor the standby order, `idle` otherwise. Under `heater` it is not written — the wire gives no feedback — except that a `heating` left by an earlier pass under Gladys is written over with `idle` once.

**The widget.** Under `heater` it has no setpoint to offer: the presets are the only control, each sending its order, and the card names the order the module confirms, or says that it is on its way. Under `gladys` it reads `operating-state` and says whether the heater heats or rests.

`THERMOSTAT_PILOT_WIRE_FEATURE` names another device's feature, so a device migration rewrites it like the other `THERMOSTAT_*_FEATURE` params (`device-migration.md` B.3).

### C.2 Hysteresis and TPI

**Virtual thermostats only** — see C.0.

- **Hysteresis** (default): heat below `setpoint - hysteresis_start`, stop above `setpoint + hysteresis_stop`, hold the current state in between. Both values are temperature **differences**, so converting a thermostat to Fahrenheit scales them by 9/5 with **no** 32° offset.
- **TPI**: the switch is on for a fraction of each cycle proportional to the error within the proportional band. Heating only — cooling always falls back to hysteresis. An on-time below one minute is rounded down to off: the regulation step is one minute.
- **TPI phase.** The position inside the cycle is offset by a hash of the thermostat's feature selector, so that thermostats sharing a cycle time do not all switch on at the same minute.

### C.3 Sensor unit vs thermostat unit

The room sensor is a **separate device** from the thermostat, so nothing forces the two to share a unit. The reading is converted into the thermostat's unit before any comparison, from the sensor's declared `feature.unit`; a sensor with **no** declared unit is assumed to already be in the thermostat's unit. On an external thermostat the same conversion is applied for display, and the symmetrical one to the setpoint on the way out (C.0). The widget converts the same way.

**The unit a manual hold is stored in** is the unit it was set in, and it differs by device type:

- on a **virtual** thermostat, the thermostat's unit (`THERMOSTAT_TEMP_UNIT`), like a preset setpoint;
- on an **external** one, the unit of the real device's _feature_ — the widget dial reads that feature, and a setpoint changed on the appliance arrives in it — and it is written through untouched.

The marks that tell our own write apart from a real change (C.0.1) are in the feature's unit too.

## D. One write path: the generic feature value route

Once the preset and the mode are features (B), this service exposes no write API of its own. **Everything a client does to a thermostat is a value written on one of its features**, through the route the whole of Gladys already uses:

```
POST /api/v1/device_feature/:selector/value
```

| Intent               | Feature              | Value                                      |
| -------------------- | -------------------- | ------------------------------------------ |
| Pick a preset        | `preset`             | `comfort`, `eco`, `away`, `night`, `frost` |
| Resume the programme | `preset`             | `schedule`                                 |
| Hold a temperature   | `target-temperature` | the number                                 |
| Stop the thermostat  | `mode`               | `off`                                      |
| Start it again       | `mode`               | `heating` / `cooling`                      |
| Switch the use       | `mode`               | the other of `heating` / `cooling` (A.4)   |

On a reversible heat pump, `heating` / `cooling` also picks the use, and on a stopped one the other use only switches it (A.4). The widget, scenes, MQTT, Gladys Plus and the connectors all take that one path, with the authentication and the checks of the generic route. Only the schedule CRUD stays a service API (E): a weekly programme is not the value of a feature.

### D.0 What `setValue` does

`setValue` is the single entry point: `device.set-value` in a scene, the generic device API, the widget's dial and its preset bar all land there.

**On `target-temperature`** — a write from outside the loop is a **manual hold**: the setpoint is saved, the hold is armed, and a regulation pass is triggered. Otherwise the next pass would re-apply the scheduled preset.

**The expiry is armed only when the device follows a schedule.** With a schedule, the hold lasts `THERMOSTAT_MANUAL_DURATION` when the device sets it, or runs until the next transition (E.3), and the programme then resumes. Without a schedule the hold is **permanent**, like on a physical thermostat.

**On a virtual thermostat, the held setpoint is first brought within `THERMOSTAT_MIN_TEMP` / `_MAX_TEMP`**, and the clamp is logged. The default range is the same for every reader and in the thermostat's unit: 5-35 °C, or 41-95 °F (`server/utils/thermostatConstants.js`). An inverted range or one with no width is refused at save time, by the edit form and by `createDevice`; one an older device still carries stands for the default range, for every reader at once. Limits of the clamp:

- only a number, or a text holding one as a scene sends it, is bounded; any other value is passed through untouched;
- a scheduled write is not clamped: the programme is written as the user entered it;
- a heater that regulates itself (C.1.1) is not clamped: it takes no range, and a setpoint from a scene picks the nearest preset;
- a **state report** on the thermostat's own feature (over MQTT) does not enter this service: it is neither clamped nor held, and the next pass writes the programme's setpoint back.

**The setpoint feature of a virtual thermostat has `has_feedback: true`**: this service saves the clamped setpoint itself, and the core must not save the requested value after it. The migration `20261105000000-thermostat-setpoint-has-feedback` gives it to every existing thermostat. The other state features (preset, mode) keep `has_feedback: false`.

**An external thermostat is not clamped here, because its setpoint writes do not come through here**: the core routes a write to the service owning the feature, so a scene, the API, HomeKit and the widget's dial write the real device's feature directly. Its dial is bounded by the widget (F); a scene or the API is only bounded by the device's advertised range, and the change is then held as one made on the device (C.0.1).

**On `preset`** — the value becomes the feature's state. `schedule` clears the hold and hands the thermostat back to its programme; any other preset arms a hold on that preset's setpoint, with the same expiry rule.

**On `mode`** — `off` stops the thermostat: the switch is cut (virtual), or the real device is stopped (external, C.0). Any other mode starts it again on whatever the preset or the hold currently says — except the other use on a stopped reversible heat pump, which only switches the use (A.4); on an external thermostat, the real device's running mode is written at once (C.0). One exception: a start that goes straight back to an Off point of the programme the thermostat follows, with nothing taking it off that programme — no hold still in force, no preset picked without a hold — is left to the regulation pass, so the unit is not switched on then off. The same reading of an Off point serves a unit switched on from its remote (C.0.1). A programme or a thermostat that cannot be read is no Off point.

Whoever writes the mode owns the stop or the start: the marks of a stop the service made (`THERMOSTAT_SCHEDULE_STOP`, `THERMOSTAT_REMOTE_STOP_UNTIL`, `THERMOSTAT_MODULE_STOP`) are cleared. The hold, the preset and these marks are read from and cleared in the database, not on the device the write hands over, whose params may be stale.

**On an external thermostat**, none of these are merely saved: they are written onto the **real device** through the core, on the device that owns the feature (C.0.2).

### D.1 The widget writes values, and nothing else

The thermostat box is a renderer: it displays the device's features and writes values on them. The server is the only place the state machine exists, and a single `NEW_STATE` per feature tells the widget what happened, whoever caused it: the dial, a scene, the vendor app, or the schedule. What it guarantees on screen:

- **A card whose thermostat was deleted says so, and draws nothing else.** The box stays on the dashboard, to be edited onto another thermostat. Deleting a thermostat broadcasts `CONFIG_UPDATED`, so an open dashboard shows it at once; a failed load proves nothing either way.
- **Stopped is read from the mode, never from the preset.** A programme point on `off` shows Off, but the thermostat is following its programme: the banner names that point like any other and offers no way back to a programme it never left. On such a point the dial sets a hold as on any other point; the preset stays `schedule`.
- **A stopped thermostat stays drawn as stopped**, whatever is written on its other features: a preset written meanwhile is stored and shown as the one it will start back on.
- **Leaving a stop from the dial is three writes, in order**: the mode, the preset it was last on, then the setpoint. A thermostat stopped while following its programme restarts on Comfort, since `schedule` names no temperature.
- **A preset picked elsewhere replaces a hold set on the card.**
- **A hold is compared with a preset in the setpoint feature's unit** (C.3). A setpoint set by hand on a preset's temperature shows as that preset; it is display only, the server still holds a manual setpoint.

## E. Weekly schedules: transition points, owned by a house

### E.0 Why not intervals

A schedule is stored as **transition points**, as Netatmo and Tado do: _from this day and this time, this preset, until the next point_, the last point of the week wrapping onto the first. Intervals (a start and an end) cannot cross midnight without two encodings of the same night, and allow gaps and overlaps. With points there is no cut night, no gap, no overlap: copying a day is copying its points, deleting a point extends the previous one, and matching is "the last point at or before now".

### E.1 A schedule belongs to a house

- **The schedule is attached to a house.** A name is unique within a house, and a thermostat can only follow a schedule of its own house. Heating is the domain where the house matters: presence and the alarm live there, and so will the future away and holiday modes (G).
- **The schedule → thermostat link is a table, not a param.** It is a relation between two entities: it has integrity, a cascade and a reverse query ("which thermostats follow this schedule?").

### E.2 Schema

```
t_thermostat_schedule
  id          UUID    PK
  house_id    UUID    NOT NULL, FK → t_house.id, ON DELETE CASCADE
  name        STRING  NOT NULL
  selector    STRING  NOT NULL, UNIQUE
  UNIQUE (house_id, name)

t_thermostat_schedule_transition
  id           UUID     PK
  schedule_id  UUID     FK → t_thermostat_schedule.id, ON DELETE CASCADE
  day_of_week  INTEGER  NOT NULL, 0 = Monday … 6 = Sunday
  time         STRING   NOT NULL, "HH:MM"
  preset       STRING   NOT NULL, a THERMOSTAT_PRESET value or "off"
  UNIQUE (schedule_id, day_of_week, time)

t_thermostat_schedule_device
  schedule_id  UUID  FK → t_thermostat_schedule.id, ON DELETE CASCADE
  device_id    UUID  FK → t_device.id,              ON DELETE CASCADE
  PRIMARY KEY (device_id)
```

The primary key on `device_id` alone enforces **one schedule per thermostat**. Deleting a schedule, a house or a thermostat cleans the link up by cascade.

`preset` is a string holding a preset **name**, or `off` — not the integer of the feature (B.2): a transition also accepts `off`, which is a mode, and a column ENUM would mean a migration for every new preset. Validation is in Joi and in the model. The loop maps the name to its enum value when it writes the `preset` feature, and `off` to a mode write (B.1).

Migration `20260823000000` creates these tables.

### E.3 Application

The loop reads the schedule of every thermostat whose `preset` feature reads `schedule`, takes the **last transition at or before now** — in the Gladys timezone (C.1) — and applies its preset. When no point of the week precedes now, the last point of the week applies: the programme wraps.

**A preset resolved from the programme is broadcast, never stored on the `preset` feature.** The feature keeps reading `schedule`, the standing intention; storing the point would make the next pass read a deliberate choice and take the thermostat off its programme (B.1). The `preset` feature is written only when a preset is _chosen_ — by the widget, a scene, or the loop handing the thermostat back to `schedule` when a hold expires. The broadcast (`thermostat.preset-updated`) is sent when the point in force changes or a hold has just expired, not on every pass.

**A day with no point of its own is not an idle day.** It starts on the last point before it, which may be several days earlier, or the day's own point carried from the week before. The editor, the schedule list and the widget all draw the week that way; only a schedule with **no point at all** is empty, and a thermostat following it keeps the setpoint it already has (C, step 3).

A `PATCH` replacing a schedule's points, or a thermostat newly attached to one, triggers a regulation pass. There is no dedicated route for it (D).

**Attaching a thermostat hands it to the programme.** Attaching writes `schedule` on its `preset` feature, which also ends a hold (D.0). A stop the previous programme left behind (E.6) is lifted — only Gladys's own mode is written, the pass that follows applies the point to the appliance — while a stop made by hand is left as it is: it outranks any programme. The widgets are told to reload. Attaching a thermostat to the schedule it already follows changes nothing.

**A hold "until the next transition".** Because a transition point has a known successor, a manual hold can run to it instead of lasting the fixed `THERMOSTAT_MANUAL_DURATION`; it is the default on a scheduled thermostat. The choice is stored as the **absence of the param**: set, it asks for that fixed duration; unset, for the next transition. So `manual_duration` is `null` in the config of a device that does not set it, and the callers that need a number apply `DEFAULT_MANUAL_DURATION_MINUTES` themselves. Such an expiry:

- lands on the point's own minute, not on the second the hold was taken;
- is resolved in the Gladys timezone (C.1), and lands on the point's wall-clock time across a change of the clocks; a point inside the hour skipped in March ends the hold on the jump;
- **follows the points when they change**: saving the programme's points moves a hold whose end is exactly the old next point onto the new one, and the widget is told (`MANUAL_MODE_UPDATED`). A hold of a fixed duration, a permanent one and an expired one are left as they are; a programme left with no point gives the hold the shared default duration.

**The banners name the day of a return that is not today**, from `next.days_ahead` for the programme (E.5), and stay true past midnight.

### E.4 API

Every route is authenticated, under `/api/v1/service/thermostat`. The schedule's selector is generated by the server on creation, like a scene's. Houses and devices are named by their selector, as everywhere else in the API.

| Route                                                | Body                           | Effect                                                                                             |
| ---------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `GET /schedule?house=:house_selector`                |                                | All schedules, filtered by house when the parameter is given.                                      |
| `GET /schedule/:selector`                            |                                | One schedule.                                                                                      |
| `POST /schedule`                                     | `{ house, name, transitions }` | Creates a schedule in that house, with its points, in a transaction. `transitions` may be empty.   |
| `PATCH /schedule/:selector`                          | `{ name?, transitions? }`      | Renames and/or **replaces the points wholesale**, in a transaction. An absent field is left alone. |
| `DELETE /schedule/:selector`                         |                                | Deletes the schedule; the links go by cascade.                                                     |
| `POST /schedule/:selector/device/:device_selector`   |                                | Makes that thermostat follow this schedule, replacing the one it followed. Idempotent.             |
| `DELETE /schedule/:selector/device/:device_selector` |                                | The thermostat follows no schedule any more.                                                       |

Attaching is a `POST` rather than a `PUT`: neither the front's `HttpClient` nor the Gladys Plus gateway client sends `PUT`. `PATCH` replaces the whole set of points: the editor always holds the complete programme, and a partial protocol would need deletions, reorderings and a conflict policy for no gain.

### E.5 The schedule object

Returned by every route that returns a schedule:

```json
{
  "id": "…",
  "selector": "semaine",
  "name": "Semaine",
  "house": "maison-principale",
  "transitions": [
    { "day_of_week": 0, "time": "06:30", "preset": "comfort" },
    { "day_of_week": 0, "time": "08:30", "preset": "eco" },
    { "day_of_week": 0, "time": "22:30", "preset": "night" }
  ],
  "devices": [
    {
      "selector": "thermostat-salon",
      "name": "Thermostat salon",
      "room": "salon"
    }
  ],
  "current": { "day_of_week": 0, "time": "06:30", "preset": "comfort" },
  "next": {
    "day_of_week": 0,
    "time": "08:30",
    "preset": "eco",
    "days_ahead": 0,
    "refresh_at": 1787553000000
  }
}
```

`transitions` is sorted by day then time. `current` and `next` are computed **by the server**, in the Gladys timezone, read-only, and are `null` on a schedule with no point: the widget never reads the timezone nor recomputes the active point. `next.days_ahead` counts the days from the house's today to that point (0 to 7). That count holds until `next.refresh_at` (a timestamp): the house's next midnight, or the point itself when it comes first; the widget loads the schedule again then.

**The editor shows ranges and stores points.** A range is the stretch from a point to the next one; the editor converts both ways and guarantees that what it shows is what the schedule does:

- **A stop is a range, not a hole.** An `off` point is a range like any other, listed and editable; every minute of the week is covered by a range the user can see. An `off` range is not closed by a stop of its own.
- **Deleting a range extends the one before it** — never a stop as a side effect of a deletion. When the range before is a stop, the stop is what extends.
- **Ranges of the same preset that touch are one range**, after every operation and on loading, never past 24 hours.
- **A range may not end where it starts**, except "All day", which covers the day midnight to midnight (`00:00 → 00:00`).
- **Adding a range trims what it covers; it is not refused**: on a real schedule every minute is already covered. A range it sits inside is split, one it clips is shortened, one it swallows disappears, across midnight included.
- **Copying a day trims the same way**, and each target day then reads as the source does, from its midnight to the next one, whatever the order the target days were picked in.

### E.6 Validation

In Joi, shared between the API and the model:

| Rule                                                                                                                          | Failure                            |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `house` is the selector of an existing house                                                                                  | `404 HOUSE_NOT_FOUND`              |
| `name` is a non-empty string, unique within the house                                                                         | `409 SCHEDULE_NAME_ALREADY_EXISTS` |
| `day_of_week` is an integer 0–6, `time` matches `HH:MM`, `preset` is a `THERMOSTAT_PRESET` value minus `schedule`, plus `off` | `400`                              |
| no two points share a day and a time                                                                                          | `400 DUPLICATE_TRANSITION`         |
| an attached device belongs to the thermostat service                                                                          | `400 NOT_A_THERMOSTAT`             |
| an attached device has a room, and that room is in the schedule's house                                                       | `400 DEVICE_NOT_IN_HOUSE`          |

Name uniqueness is carried by the database as well, and the constraint violation returns the same `409`. `schedule` is excluded from the transition presets: a point saying "follow the programme" is the programme referring to itself.

The house is checked when a thermostat is **attached**, never when it is detached: a thermostat moved to a room of another house, or left with no room, keeps its link and can still be detached. The edit form keeps offering the schedule such a thermostat follows, named with its house.

**Leaving a programme leaves the thermostat on the point that was in force.** Detaching a thermostat, or deleting the schedule it follows, would otherwise leave `schedule` on its preset feature with nothing to resolve:

- on a point naming a preset, that preset is written on the feature;
- on an Off point, the thermostat is stopped, and the stop is marked as the service's (`THERMOSTAT_SCHEDULE_STOP`), so the next schedule attached starts it again;
- a hold running to the programme's next point becomes permanent, as any hold on a thermostat with no schedule is;
- a stopped thermostat, one on a preset of its own, and one whose schedule had no point in force are left alone.

The widgets are told to reload. A schedule is deleted even when one of its followers cannot be released: that follower is logged.

**Emptying a programme on an Off point stops its followers**, marked as the service's stops, their preset still reading `schedule`; a hold over the Off point ends with the stop. When the programme has points again, the stops it made are lifted and its followers take its point; a stop made by hand stays. As on a deletion, the points are saved even when a follower cannot be stopped or started again.

### E.7 The integration page

The page lists schedules **by house**, and under each schedule the thermostats that follow it. The schedule editor draws the week as coloured bars and edits ranges (E.5). Deleting a schedule asks for a confirmation that says what happens to the thermostats following it (E.6).

### E.8 Switching programmes from a scene

A house keeps several schedules — school term, holidays, a week away — and the thermostats move between them with the calendar. The scene action `thermostat.set-schedule` (`schedule`: a schedule selector, `devices`: thermostat selectors) does, for each thermostat, exactly what `POST /schedule/:selector/device/:device_selector` does (E.4, E.3). A thermostat already on that schedule is left as it is.

One thermostat failing — deleted, moved to another house — is logged and leaves the others switched. The action does nothing when no thermostat was picked or when the thermostat service is not running (read from the service's own `running` state): a stopped service runs no regulation pass at all, whatever its API is asked to write. The scene editor offers only the thermostats of the schedule's house, and names the schedule and the thermostats rather than their selectors. The MCP `scene.create` tool lists the selectors of the Gladys thermostats — not the climate devices they drive — and of the existing schedules.

## F. The widget, on an external thermostat

The dashboard widget is the same for every kind of thermostat; on an external one:

- **It targets the real device's selector.** `thermostat_feature` holds the external selector; the box picker lists this service's devices and resolves it through `THERMOSTAT_TARGET_FEATURE`.
- **The heating indication reads `THERMOSTAT_STATE_FEATURE`**, normalising the two accepted shapes (A.0.1). With no state feature configured, the widget estimates the state from the setpoint. On a virtual thermostat it reads the device's own `operating-state` (B.3).
- **The real device is a second source of truth.** A setpoint changed on the thermostat itself arrives as a `NEW_STATE` and is displayed; the dial does not jump while the user's own write is in flight.

On every kind of thermostat:

- **The preset bar stays visible on a scheduled thermostat**, under the banner that says what the thermostat goes back to: picking a preset arms a hold, the normal way to step off a programme for an afternoon. That hold defaults to "until the next transition" (E.3).
- **A hold un-highlights the preset only when the setpoint left it.** A hold sitting on the preset's own setpoint _is_ that preset being applied: it stays highlighted and the banner names it ("Night until 11:30"). "Manual mode" is for a setpoint no preset carries. One rule, for virtual and external thermostats, on a live `MANUAL_MODE_UPDATED` event and on a reload alike.

**The dial spans `THERMOSTAT_MIN_TEMP` / `_MAX_TEMP`** (the default range of D.0 when they are missing), converted into the target feature's unit as the presets are (C.3). The target feature's own `min`/`max` only narrow it — they never widen it: Matter advertises the cluster's -100-200 °C whatever the appliance. An inverted range or one with no width stands for the default range, as on the server (D.0). A range the device cannot reach at all makes the dial follow the device's own range. The + and − buttons are bounded both ways. The edit form follows the same rule: a bound still at the form's default is replaced by the bound of the target feature picked only when that bound narrows it and the feature reports in the same unit. Migration `20261113000000-thermostat-matter-default-range` drops the -100-200 pair an earlier form saved on external thermostats, which then take the default range.

## G. Out of scope

- **House modes**: away tied to presence, holiday until a date, a global frost setting. A schedule owned by a house (E.1) makes an active schedule per house expressible later with no schema change.
- **The gauge widget on any `thermostat` / `target-temperature` feature**, the schedule being an optional layer on top. Today, showing a Netatmo on a dashboard means creating an "external" thermostat device for it.
- **An external thermostat that keeps its own vendor programme.** Gladys's hold and the device's programme then take turns writing the setpoint (C.0.1). Until that is handled, the edit form says to disable the programme on the vendor side.
- **A pilot-wire module that keeps its own programme or thermostat mode** (Tuya's `program` / `thermostat` modes, Heatzy's `timer_switch`): every order the programme writes is taken as a change made on the module (C.1.1). The edit form says to disable it on the module side.
- Multi-zone grouping, open-window _detection_ by temperature drop (as opposed to a sensor).
- **A stale unit mode on a reversible heat pump** (A.4). A report of the unit's mode taken before Gladys wrote a mode but received after that write's echo — a cloud poll in flight — switches the use back. The power has the same race. Telling them apart would need dated reports, or a grace period after each write that would also swallow a real press.
- **An edit form left open during a switch** shows the use it loaded and is not refreshed; saved with the use changed, it saves the use it shows (A.4).
- **Driving a second setpoint on an external thermostat.** A reversible heat pump with one setpoint is one thermostat (A.4). A Matter or Zigbee device that exposes a heating _and_ a cooling setpoint still has one `THERMOSTAT_TARGET_FEATURE` written, whatever the use, and a house wanting both creates two thermostats. Additive.
