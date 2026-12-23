# Dashboard: flexible layout & wall-panel widgets

> **Living specification — source of truth.** This document specifies the Gladys dashboard as a wall-panel-grade surface: the section-based flexible layout and its editor, the compact widgets (chips, quick actions, scene state subtitles), the house-view, thermostat, energy-flow, external-widget and energy-price boxes, dashboard assets, per-dashboard appearance and the Horizon glass theme, dashboard and app navigation, what happens when a device command fails, and the enlarged chart. **Rule: a PR that changes the design or a contract described here modifies this file in the same diff — spec first, code second; a bug fix or a small adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> Status: **phases 1–4 implemented**, plus **in-place editing** of the dashboard's content on a phone (A.3.2) (sections layout, chips bar + quick actions + scene status subtitles, appearance + tablet tab bar, house-view widget with asset storage — see Phases). Phases 5–6 are design only.

## Context

Community members build wall-mounted tablet dashboards (see [forum topic 10553](https://community.gladysassistant.com/t/dashboard-mise-en-page-flexible-pouvoir-melanger-les-lignes-a-1-2-et-3-colonnes/10553)): a row of compact status chips, a large energy panel with live values pinned on a house illustration, small temperature tiles, a camera, scene buttons showing the state of their devices. The dashboard of N equal-width columns of cards could not express this density: no mixed column counts, no widget smaller than a card, no value overlaid on an image, no state on a scene button, no per-dashboard appearance, and a dropdown to switch dashboards.

**Design goals (the Gladys philosophy, non-negotiable):**

1. **A few clicks, never YAML.** Every feature below is configurable entirely from the dashboard editor with visual choices. No free-text prompt or config file is ever required.
2. **Beautiful by default.** Icons, colors, and layout behavior derive automatically from device feature categories and fixed design presets. Users pick _content_, Gladys guarantees _rendering_.
3. **Backward compatible.** Existing dashboards keep working unchanged; migrations are lazy and lossless.
4. **Open-source first.** Every widget is fully usable without Gladys Plus. Plus makes some of them _personalized_ (AI-generated illustration), never _possible_.

## A. Flexible layout: sections

Decided with the maintainer in forum topic 10553: instead of a per-row column count (which conflicts with the column-based storage model) or a free grid (rejected, see Alternatives), the dashboard is a **vertical stack of sections, each with its own column count**.

### A.1 Current data model

`t_dashboard.boxes` is a JSON column validated by a Joi schema (`server/models/dashboard.js`). Its legacy shape is an **array of columns**, each column an **array of box objects** (`{ type, ...per-type fields }`).

### A.2 Target data model

`boxes` is an **array of sections**:

```js
[
  { columns: [[box, box], [box]] }, // section 1: 2 columns
  { columns: [[box], [box], [box], [box]], widths: [2, 1, 1, 1], mobile_order: 'rows' }, // section 2: 4 columns
];
```

- **No SQL migration, lazy and lossless normalization**: the column stays JSON. A legacy value (array of arrays) is normalized to a single section `[{ columns: legacyValue }]` in a `beforeValidate` hook (`server/utils/dashboardSections.js`), so validation only ever sees the section shape and any save — even one that does not touch `boxes` — migrates the row. `dashboard.getBySelector` returns the normalized shape: the frontend only ever sees sections.
- **Column count per section: 1 to 6** (`MAX_COLUMNS_PER_SECTION`). Beyond that, dense rows of small items are the job of the chips bar (B), not of narrow columns.
- **Optional `widths`**: one small integer weight per column, `1` = normal, `2` = wide. Weights are shares, not pixels: a column renders at `weight / totalWeight` of the section width. Absent `widths` means an equal split.
- **One canonical form**: the hook aligns `widths` to the columns (pads a missing or malformed weight with the default, truncates the extras) and **drops the field when every column has the default weight**. Joi then validates what survives: integers `1..2`, at most `MAX_COLUMNS_PER_SECTION` entries. An out-of-range weight on a real column is rejected (422), not clamped.
- **Optional `mobile_order: 'columns' | 'rows'`** (`DASHBOARD_SECTION_MOBILE_ORDER`): it only matters where the columns stack (A.5). `columns`, the default, reads column by column and its canonical form is the key **absent** (a client-sent `mobile_order: 'columns'` is dropped); `rows` reads row by row (the first widget of every column, then the second…). An unknown value is rejected.
- A section carries no name or title; an optional `name` field may be added later without migration.
- The editor works on a _flat_ list of columns plus per-section sizes, per-column widths and per-section phone orders (`front/src/utils/dashboardSections.js`: `flattenSections` / `buildSections`), so box-level editing keeps global coordinates; sections are reassembled on save. The front clamps malformed stored weights to an equal split.

### A.3 Editor UX

The goal is editing that is simpler than Home Assistant, especially on a phone. **The editor shows the real rendered dashboard** — the same widgets, live — and every setting opens in a panel next to it. It never offers a free ratio, a size picker or a per-widget style.

- **Structure.** "Add a section" appends a one-column section; a section header adds a column (up to 6), moves the section one step up or down, and sets the phone order (A.2) when the section has several columns; a column header removes an empty column (removing the last one removes the section) and toggles the column between **normal** and **wide** — two values, shown only when the section has more than one column.
- **Canvas layout parity.** The canvas renders sections and columns with the viewer's own layout rules (shares, wrap, breakpoints of A.5) and previews the selective stretch of A.4, so what is seen while editing is what the dashboard shows. The deliberate differences are the ones editing requires: empty columns stay visible and droppable (the viewer skips them, A.5), and the edit chrome around each widget.
- **Widgets.** Each widget is wrapped in an edit frame that blocks its own interactions: a tap opens its settings, and its toolbar moves it (drag handle on desktop, one-step arrows, "Move to…" — any column of any section, also the keyboard alternative to dragging), opens its settings or removes it. "+" targets between widgets, above the first one and on empty columns add a widget and open the widget picker: a **searchable tile grid** (icon and localized name per type, a "Most used" row first).
- **Drag & drop** runs on one vanilla Pointer Events engine (`front/src/utils/pointerDrag.js`, placement math in `widgetDropPlacement.js`) — no react-dnd, no native HTML5 drag: one code path for mouse, touch and pen. The droppable surfaces are the columns themselves, the feedback is an overlay insertion line, and **starting a drag never shifts the layout**. The dashboard list of the editor and the scene editor ride the same engine.
- **Edit panel.** Settings open in a side panel on desktop and in a bottom sheet below 992px (two heights, so the edited widget stays visible above it). The panel hosts the widget picker for a typeless box and the widget's own form otherwise; every structural operation closes it, so it never points at a stale box. A form with several views drives the panel through `setPanelHeader({ title, backLabel, onBack })` and `setPanelExpanded(bool)`. Every select of the forms goes through the shared wrapper `front/src/components/form/Select.jsx`, whose menu is portaled to `<body>` and placed against the visible viewport.
- **Dashboard-level settings** (name, visibility, background, width, icon, and deleting the dashboard, behind an explicit confirmation) live in the same panel. **Dashboard creation** happens there too; the standalone `/dashboard/create/new` page remains for the no-dashboard state.
- **Dashboard list**: a row of pills above the canvas (the viewer's tab-bar grammar), reordered by dragging; a click opens that dashboard's edit page.
- **Empty state.** A dashboard without any widget shows a first-run checklist — connect devices, create or fill the dashboard, automate with scenes, invite the household — each step linking to where it gets done and checked from the real state of the instance.
- **Saving and leaving.** The footer shows **Done** when nothing is pending, **Discard** / **Save** otherwise. From 992px saving keeps the user in the editor; on a phone Save ends the edit. **Unsaved changes are never lost silently**: every way out (discard, another dashboard, an in-app link, the browser's back gesture, a reload) asks first, and creating a dashboard from the panel asks before its POST. Removing a widget needs no confirmation: it offers **Undo**, which stands only while the canvas is still the one the removal left.
- **Phone editing.** Below 992px the canvas looks like the dashboard: **a tap selects a widget** and shows its toolbar and its "+" targets, a second tap opens its settings. A **Reorganize mode** collapses every widget to a row naming it (its name, title or room, and its type), which turns a long canvas into a short list. Entering and leaving the editor keeps the widget that was in view in view.
- **Device rows.** In the devices / devices-in-room widgets, the controllable light features of a **same device** (`binary`, `brightness`, `color`, `temperature`, `hue`, `saturation`) are merged into a single row — tint of the lamp, name, live state, on/off switch — opening a **light panel** (brightness, power, color wheel and presets, color temperature). Grouping happens at render time only and reads no box field: the group takes the place of the device's first light feature, a light exposing only `binary` keeps its plain switch row, and **a device whose selected light features repeat a type is not grouped at all**. The name the user typed in the widget editor still wins over the device name. The color wheel writes only when the finger leaves it.
- **Touch targets.** On coarse pointers every control of the editor and of the widgets grows towards a 44px floor, and the whole row of a binary device is tappable. Documented exceptions: the chart's period toolbar (one slim line) and the photo carousel dots.

### A.3.1 Devices widget editor (mobile-first)

The settings form of the `devices` widget is three views that replace each other **inside the edit panel** (A.3):

1. **List** (default): the picked features as compact rows — icon, display name, `device · feature`, current value — with no text input. A row opens its detail; its handle reorders by dragging. "Add devices" opens the picker; the widget title field comes after the list.
2. **Detail**: the display name (placeholder: the default name, with "Use the default name" while it is custom), move up / down, remove from the widget. The row being edited is outlined in the widget's live preview. The widget does not refetch when only the names or the order change.
3. **Picker** (`components/device/DeviceFeaturePicker.jsx`, generic): a **multi-select** over every feature of the house — search, room chips ("All", "Selected", one per room), the list grouped by room then by device, a footer with the pending diff. Features already in the widget start checked: the picker adds _and_ removes in one validation. Kept features keep their order and names; leaving the picker discards the pending selection. A new devices widget opens straight on the picker.

**Undo instead of confirmation**: removing a feature and validating the picker offer an undo for a few seconds, which restores the previous `device_features` / `device_feature_names`; any later edit dismisses it.

**What the picker does for the user:**

- **A light is one row**, as in the widget (same rule as A.3). Ticking it takes the whole light; its features can still be picked one by one.
- **Suggestions**, above the full list: the features of the same category and type as the ones the widget shows, then the main features (all but battery, signal and internal temperature) of the devices created in the last 7 days.
- **Names that look like the widget**: a new row is named the way the rows already in the widget are — after their room, after their device, or with the generated label.
- A light color is shown as a color swatch, never as the integer it is stored as — in the picker, the chips, the scene subtitles and the house-view pins (`DeviceFeatureValueText`).

**Data contract — unchanged.** The box stores `device_features` (ordered selectors) and `device_feature_names` (aligned names, strings only, **pre-filled with the generated default label**: viewers treat a name equal to the default as "not renamed"). Names are matched to features by selector. An empty name writes the default label. A selector whose device no longer exists keeps its row (removable), so a save never silently drops it. If the devices cannot be loaded, the list is read-only. No server, migration or `device.migrate` change.

**Scope.** In the dashboard, only the `devices` widget uses these views; the other callers (chips, actions, house view, charts) keep `SelectDeviceFeature`. The picker is reused outside the editor: by the in-place editing of A.3.2 (`EditDevices` takes `initialView="picker"`, `onPickerDone(changed)` and `pickerValidateLabel`) and by the scene forms on a phone (`scene-editor-mobile.md`, E.10), which brought three options, off by default: `pickDevices` (a row is a device, the selection device selectors), `sameKindOnly` (once a feature is ticked, only the features of its category and type are listed) and `single` (one row at most, validated on tap). The picker takes the devices list as a prop and an optional `filterFeature` predicate.

### A.3.2 In-place editing of the dashboard (phone)

On a phone most changes are content changes on a layout that moves little, so **the content changes from the dashboard itself**, without a mode and without a Save button; the editor stays for the layout.

**Long press on a widget** (`routes/dashboard/quick-edit/`; touch and pen only, never in tablet mode, not on a control that owns its own press) opens a menu in a bottom sheet:

- for a `devices` widget: **Add devices** (the picker of A.3.1, straight) and **Rename, reorder** (the list view; what changed is saved when the sheet closes);
- for any other widget: **Edit the widget** — the editor, opened on that widget's settings;
- **Move** — the editor, with "Move to…" open on the widget;
- **Remove from the dashboard** — at once, with Undo;
- **Edit the layout** — the editor, the widget selected and kept in view.

**The "+" of the dock** (every width, not in tablet mode): **Add a device**, **Add a widget** (the editor, a new widget at the top with the widget picker open) and **Edit the layout**. On the mobile dock it replaces the edit button; the desktop keeps the edit button next to it. **Add a device** starts from the device, not from a widget: the picker, then **Where to add it?** (`components/dashboard/AddToDashboardSheet.jsx`) — one of the "devices" widgets of the dashboard, or a new "devices" widget at the top or at the bottom of the dashboard (the bottom being the last widget displayed on a phone). The new rows are named like the rows of the widget they join (A.3.1).

**From a device** (`components/dashboard/AddDeviceToDashboard.jsx`, `mobile-pages/device-edit.md`): "Add to a dashboard" on the page of a saved device opens the same sheet with the dashboards to choose from, and adds the device's main features.

**Saving** (`utils/dashboardQuickSave.js`): every change is saved at once. The dashboard is read again, the change is applied to its sections as saved now, and only `boxes` is sent (`PATCH /api/v1/dashboard/:selector`). Rules:

- If a widget the change is about is no longer the one the page showed — the dashboard was edited elsewhere meanwhile — nothing is saved and a toast asks to reload.
- The saves of a page run one after the other, each on the dashboard shown when its change was made.
- A toast says what changed, with **Undo**, which puts the sections back as they were — unless the dashboard changed since: Undo then writes nothing and says so.
- The check and the write remain two requests (the dashboard API has no conditional write): a change landing between them is the one case not caught.

**Not done (yet)**: the end of a pairing does not offer "Add to a dashboard"; a precise place for a new widget goes through the editor.

### A.4 Heights: selective stretch, not masonry

Sections of different heights create blank space below short columns. Resolution, decided over masonry (see Alternatives):

- Columns stretch to the height of the tallest one **of their wrap line** (A.5), not of the whole section.
- Each box type declares a static stretch behavior **in the frontend code** (`front/src/utils/dashboardSections.js`): a per-type constant, never a per-box user setting. Stretchable boxes absorb the remaining height of their column; the others keep their natural height.
- Two stretch behaviors: _media_ boxes (`photo`) let their image absorb the extra height; _tile_ boxes (`temperature-in-room`, `humidity-in-room`, `house-view`) center their content in the taller card. `chart` is excluded until chart heights are responsive, and `thermostat` does not stretch (E2): the tile list is `TILE_STRETCH_BOX_TYPES`. The `photo` widget keeps its own user-facing `photo_fit` choice (cover / contain).
- **The camera never stretches**: a snapshot is information at a fixed aspect ratio, and every way of stretching its card either cropped it or padded it. Its column simply ends earlier.
- **Capped absorption**: stretch is a shock absorber, not an elastic. A box absorbs the free height of its column up to a per-type cap; beyond it the column ends earlier and the background shows. The house-view illustration is fitted inside its cap and keeps its aspect ratio, so its `%`-positioned pins stay on the same points.
- **The house view absorbs leftover height only as the last box of its column**; **value tiles share it only when every box of their column is a value tile**. Both decisions are structural, so the viewer and the editor canvas apply them identically without measuring anything.
- **Adaptive value tiles**: a temperature / humidity tile switches from a compact icon + value row to a centered "big tile" when it is stretched. Browsers without container queries keep the compact layout.
- The editor canvas previews all of this (A.3).

### A.5 Mobile & intermediate widths

**Three bands, keyed on the viewport width.** The columns breakpoint is **700px**, deliberately distinct from the **992px** breakpoint that drives the navigation (rail vs. mobile dock, H and H2): "is there room for a rail?" and "is there room for two columns?" have different answers on a portrait tablet.

- **Below 700px**: columns collapse to a single column and sections stack in order, column by column by default, row by row when the section's `mobile_order` is `rows` (A.2) — in CSS only, so nothing re-renders on rotation. Weighted columns stack full-width like the others.
- **700px ≤ width < 992px** (portrait tablets, landscape phones): **at most two columns per line**, weights ignored — a 3-column section renders 2+1, a `2 | 1` section two equal halves.
- **width ≥ 992px: shares are a target, not a promise.** Each column takes its share with a minimum readable width, and columns that no longer fit **wrap onto the next line and share it** (6 across on a big screen, then 3+3, 2+2+2…). The floor reacts to the real available width, so the navigation rail, full-screen mode and the width setting (G) need no dedicated breakpoint.

Intended tradeoffs, not bugs: a 4-column section wraps 3+1 in a narrow band just above 992px (readable cards beat keeping the count), and a leftover wrap line is centered and capped near a regular column width instead of growing to the full dashboard width.

**Empty columns are editor scaffolding, not spacers — the viewer skips them.** A column with no widget renders nothing in the viewer and does not count in the weight total (`2|1|1` with the wide column empty renders as an equal `1|1`). This is a deliberate contract choice with no migration: holes are not a layout primitive in Gladys. The editor keeps rendering empty columns, since they must stay editable and droppable.

## B. New box type: `chips`

A **full-width bar of compact pills**, each pill summarizing one state with an automatic icon and color. Boxes have no span field: a chips bar takes the full dashboard width by living in its own **1-column section**.

- `DASHBOARD_BOX_TYPE.CHIPS = 'chips'` in `server/utils/constants.js`.
- Box config: a `chips` array (max 20, `DASHBOARD_BOX_MAX_ITEMS.CHIPS`), each item `{ chip_type, ... }` with an optional `icon` overriding the automatic one. Four kinds:

| Kind                  | Config                                     | Renders                                                                                         |
| --------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `device-feature`      | `device_feature`, optional `label`         | icon + label + last value, icon derived from the feature category                               |
| `openings`            | `house` and/or `room`                      | aggregate over the opening sensors in scope: "All closed" (neutral) or "2 open" (warning color) |
| `alarm`               | `house`                                    | current alarm mode                                                                              |
| `calendar-next-event` | optional `calendars`, optional name filter | next matching event: name + date (covers "next trash collection" from a synced calendar)        |

- **List caps are enforced by the editor too**: the maximum number of entries of the `chips`, `actions` and `pins` lists lives in one constant, `DASHBOARD_BOX_MAX_ITEMS` in `server/utils/constants.js`, read both by the Joi schema and by the box editors. At the cap the editor stops adding entries and says the maximum. Unfinished entries (no type, no target, no feature) are dropped on save.
- Every chip resolves through existing endpoints — `GET /api/v1/device?device_feature_selectors=`, `GET /api/v1/room?expand=devices` (+ `GET /api/v1/house/:selector` for house scoping), `GET /api/v1/calendar/event` — no new server endpoint. The openings aggregate counts `opening-sensor` binary features (`OPENING_SENSOR_STATE.OPEN`). Device and openings chips update live over the device websocket; the alarm chip refreshes on alarm websocket events.
- Tapping a chip is **not** an action (display only); tap-to-detail may come later.

## B2. New box type: `actions` (quick actions)

The command-side sibling of the chips bar (forum 10614): chips are compact _states_ to read, quick actions are compact _commands_ to tap. One card holds a wrapping row of touch-friendly buttons — "one tap = one action".

- `DASHBOARD_BOX_TYPE.ACTIONS = 'actions'`; box config `{ type, name?, actions: [...] }` (max 20 items, `DASHBOARD_BOX_MAX_ITEMS.ACTIONS`, capped in the editor too, see B). Each action is one of:

| Kind                       | Config                                                      | Tap does                                                                                           | Active state                                            |
| -------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `scene`                    | `{ action_type: 'scene', scene, label? }`                   | `POST /api/v1/scene/:selector/start` (same call as the scene box)                                  | none (momentary spinner) — icon is the scene's own icon |
| `device-feature` (binary)  | `{ action_type: 'device-feature', device_feature, label? }` | toggles 0/1 via `POST /api/v1/device_feature/:selector/value`                                      | tinted when `last_value = 1`                            |
| `device-feature` (command) | same + `value`                                              | sends the configured value (shutter/curtain state: `COVER_STATE` open `1` / stop `0` / close `-1`) | tinted when `last_value` equals `value`                 |

- **Automatic state colors, zero styling config**: active positive commands and binary "on" tint green; an active _close_ command (`value < 0`) tints red. Inactive buttons stay neutral. Icons are automatic too (the scene's icon, the feature category icon, arrows for cover commands); an optional per-action `icon` is accepted by the schema but not surfaced in the editor.
- Editor: per action, a kind (scene / device), its target, a command (open / stop / close) for a shutter or curtain state feature, and an optional short label (defaults to the scene or device name).
- **The contract is enforced at both ends** (`actionableFeatures.js`): the picker only lists what the runtime knows how to command — writable binary features and shutter/curtain state (`exclude_read_only_device_features` + a feature filter) — and the runtime refuses everything else: a configured `value` is only sent to a cover-state feature, a toggle only fires on a loaded writable binary, anything else is a no-op. A dashboard is editable by any authenticated user and can hang on a public wall panel: a mis-wired pill must never become a blind write to a thermostat, dimmer or sensor.
- Live updates over the device websocket like the chips bar; features are loaded in one `GET /api/v1/device?device_feature_selectors=` batch.
- **Not** a generic container: nestable horizontal/vertical stacks were considered and rejected (see Alternatives).

## C. Scene box: live state subtitle

The scene box (`front/src/components/boxs/scene/`) has an **optional state subtitle** per scene button:

- Config: `scene_status_features`, a map of scene selector → device feature selector on the scene box. The feature's compact value renders as a second line under the scene name and updates live over websocket.
- The compact value rendering is shared with the chips bar (`front/src/components/device/DeviceFeatureValueText.jsx`: open/closed for opening sensors, on/off for binaries, rounded value + short unit otherwise).
- An openings-style counter subtitle ("0/4 open") is **not** implemented; it can be added later as an alternative entry in the same map without breaking the shape.
- Additive fields on the scene box schema; fully backward compatible.

## D. New box type: `energy-flow`

A real-time energy synthesis replacing hand-assembled gauge/chart combinations: a stats banner (production, grid import, grid export, self-consumption %) plus a live flow diagram (solar → home / battery / grid). Design only (phase 6).

- New `DASHBOARD_BOX_TYPE.ENERGY_FLOW = 'energy-flow'`.
- Config: the user assigns existing device features to **roles mapped 1:1 on the energy taxonomy that already shipped**: production (`energy-sensor`/`home-output-sensor` power), home consumption, grid exchange (a **signed** `grid-sensor.power`, import > 0 / export < 0 — not separate import/export slots), and battery (`battery-storage` charge/discharge power, with the SoC shown from the battery feature itself). The widget computes self-consumption and draws the flow from whichever roles are present; it must not invent a solar-specific model that fights those categories.
- Periods: instantaneous values from the latest states; daily totals reuse the aggregate mechanisms already backing the `chart` and `energy-consumption` boxes. No new storage.
- The diagram is a fixed, designed rendering, not user-customizable. Roles not configured simply do not appear.

## E. New box type: `house-view` (image + live data pins)

The signature widget: an illustration (typically the user's house) with live device values pinned on it.

- `DASHBOARD_BOX_TYPE.HOUSE_VIEW = 'house-view'`, stretching as a _tile_ (A.4).
- Config:
  - `image`: illustration reference, validated as `gallery:<key>` (bundled) or `asset:<id>` (uploaded);
  - `night_mode` (optional): on for a new box, set with the first house when its first image is picked; a box saved without it stays off until turned on. It swaps in the night image while the sun is below the horizon at the box's `house` (the shared `house` key, read through `GET /api/v1/house/:house_selector/sun`). Without a house, or when the sun cannot be read (no coordinates), the day image stays. With it off, the box never asks for the sun;
  - `image_night` (optional): an uploaded night image, `asset:<id>` only (a gallery image brings its own night drawing). Without it, a gallery image uses its bundled night drawing. The pins are shared by both images, so the night image keeps the day image's framing;
  - `pins`: array of `{ x_pct, y_pct, device_feature, label?, icon? }` (max 50, `DASHBOARD_BOX_MAX_ITEMS.HOUSE_VIEW_PINS`, capped in the editor too, see B) — coordinates in percent of the image so it scales freely. In the editor, clicking the image places a pin and an existing pin is moved by dragging it or with the arrow keys. Values render as floating badges in the chips visual family, updated live over websocket, with the icon derived from the feature category.
- **Image sources**, in order of effort:
  1. **Bundled gallery**: isometric house illustrations shipped with the frontend (`house-solar`, `house-family`, `house-modern`, `apartment`), in one consistent style. The no-Plus, zero-effort path and the showcase of the expected rendering.
  2. **Upload**: any user image (floor plan, garden photo, custom render). The frontend downscales and re-encodes it so that the payload fits the server bound, or fails client-side.
  3. **AI-generated via Gladys Plus** (F, phase 5): the user's actual house, in the gallery's exact style.
- **Storage**: uploaded images live in a dedicated `t_dashboard_asset` table (`id`, `dashboard_id` FK with `ON DELETE CASCADE`, `content_type`, `data` BLOB — migration `20260815000000`), referenced from the box config by id so the `boxes` JSON stays small.
  - `POST /api/v1/dashboard_asset/:dashboard_selector` uploads `{ content_type, data }` (base64). Server-side bounds in `dashboard.createAsset`: raster types only (`image/png`, `image/jpeg`, `image/webp`), valid base64, ≤ 4 MB of base64. The route carries a dedicated 6 MB JSON body bound mounted **behind authentication** (`largeJsonBody` route flag) — the global 100 kB bound is untouched.
  - `GET /api/v1/dashboard_asset/:id` returns `content-type;base64,data`, the exact shape of the photo proxy, consumed as a data URI — same access rules as the dashboard (owner or public).
  - Assets are deleted with their dashboard — explicitly by `dashboard.destroy` (production never sets `PRAGMA foreign_keys`, so the declared FK cascade alone would not fire on SQLite). An asset orphaned by replacing a box image lives until then.
- **Night variant**: driven by the sun only, never by the app's dark mode (which inverts illustrations back, see G). Each gallery illustration ships a night drawing (`<key>-night.svg`, same viewBox, lights on); with the night mode on, the editor previews the gallery half day, half night.

## E2. New box type: `thermostat`

A circular-gauge widget for the thermostat integration (`docs/specs/thermostat.md`): current temperature and humidity, target setpoint, a preset bar and a drag-to-set dial.

- `DASHBOARD_BOX_TYPE.THERMOSTAT = 'thermostat'` in `server/utils/constants.js`. It is **not** a stretching box (A.4).
- Box config — deliberately **one device-referencing key and nothing else**:

| Key                  | Meaning                                                                |
| -------------------- | ---------------------------------------------------------------------- |
| `thermostat_feature` | selector of the `thermostat` / `target-temperature` feature to display |
| `name`               | optional card title override (shared with every other box type)        |

- **Why the config is this small.** Regulation settings — the sensor, the switch, the preset temperatures, hysteresis, TPI cycle and band — are **device params**, never box fields; which schedule the thermostat follows is a relation (`t_thermostat_schedule_device`). Putting them in `t_dashboard.boxes` would make a per-user dashboard document the source of truth of a control loop that turns real heaters on and off, and the same thermostat displayed on two dashboards with different settings would resolve non-deterministically. The widget chooses _which_ thermostat to display; it never owns the regulation.
- `thermostat_feature` is a device-referencing field: it is listed in `FEATURE_STRING_FIELDS` (`server/lib/device/device.migrate.js`) and in `docs/specs/device-migration.md` B.3, so migrating the thermostat device rewrites the widget's selector.
- **The widget is a renderer.** Everything it shows is state of the device: the setpoint, the preset, the mode and the operating state are features, and the manual hold is a device param. It holds no state machine of its own, and every action is a value written on one of those features through the generic `POST /api/v1/device_feature/:selector/value` route — picking a preset is one write.
- `off` is a **mode**, not a sixth preset: stopping the thermostat writes `THERMOSTAT_MODE.OFF` on its mode feature, and the regulation loop then leaves it alone whatever the programme says.
- Values update live over the device websocket, whoever caused the change. The `THERMOSTAT.*` messages (`PRESET_UPDATED`, `MANUAL_MODE_UPDATED`, `CONFIG_UPDATED`) name the thermostat by selector and tell open widgets what moved.

## F. AI illustration generation through Gladys Plus

Generating the `house-view` illustration is the one step that cannot be beautiful-by-default from a form alone. Gladys Plus already proxies AI calls; illustration generation follows the same pattern. Design only (phase 5).

### F.1 Existing plumbing (verified)

- `server/lib/gateway/gateway.aiChat.js`: the local instance forwards an OpenAI-compatible body through `gladysGatewayClient` and maps gateway 403/429 into local HTTP errors. The provider account, prompt policy and billing live server-side in Gladys Plus.
- `server/lib/gateway/gateway.getOpenAIQuota.js`: the Plus quota endpoint already models text and image quotas separately.

### F.2 New contract

- New gateway method `gateway.generateImage(body)`, same structure as `aiChat`: OpenAI-Images-compatible request, 403/429 mapping, exposed through one local API route called only by the `house-view` editor.
- **Two generation paths, both prompt-free for the user:**
  1. **Photo → illustration** (primary): the user uploads or takes a photo of their house; Plus runs image-to-image to produce the illustration.
  2. **Guided form** (fallback): 4–5 visual choices (house type, roof color, solar panels, pool, garage…) assembled into a template prompt **server-side**.
- **Style is locked server-side in Gladys Plus**: the style prompt is injected by the Plus backend and never exposed to or editable by the client. Every generated house matches the bundled gallery and both themes, and the style can be improved for everyone without a Gladys release.
- The editor generates 2–3 variants, the user picks one or regenerates.
- **Quota**: enforced by Plus on the existing image quota. Generation is a setup-time operation, so a small monthly allowance (order of 10/month) is sufficient and bounds cost.
- **Privacy**: the source photo is sent to the provider for the transformation only and is never stored by Gladys Plus; the UI states this explicitly before the first generation. The resulting illustration is stored **locally** as a dashboard asset (E) — nothing persists in the cloud.
- **No Plus → no dead end**: without Plus the gallery and upload paths are fully functional; the generate button is a Plus upsell in place, not a gate on the widget.

## G. Per-dashboard appearance

Additive, optional (nullable) columns on `t_dashboard` (migration `20260815000000`, with the asset table); absent fields render the defaults:

- `background_scene`: the background is picked from a **catalog of built-in CSS scenes** (`DASHBOARD_BACKGROUND_SCENE` in `server/utils/constants.js`: `horizon` — the default, stored as `null` — plus `aurora`, `dusk`, `forest`, `lagoon`, `sand`, `lavender`, `mist`), through thumbnails in the dashboard settings. An unknown value falls back to the default, so a dashboard saved by a newer version never renders bare. A free image URL was built and **removed before release**: nobody knows what to paste in it, it breaks offline or when the link dies, and it leaks a third-party request from every viewer. "My own photo" as a background points to a dashboard-asset reference (E) as a follow-up — offline-safe by construction.
- `icon`: feather icon shown in the dashboard tab bar (H). Nullable and optional at the API level, but both creation forms require picking one.
- `width`: `standard` (default, a capped container — the opinionated readable default) | `full` (the container spans the whole screen — for large wall panels, where up to 6 columns per section become useful); `DASHBOARD_WIDTH` in `server/utils/constants.js`. _Opinionated defaults, never walls._ The `standard` cap is 1600px, **shared by the viewer and the editor canvas** so switching between view and edit never shifts the layout.

**The "Horizon" glass theme is the one and only dashboard style — imposed, not chosen.** Maintainer decision, in line with the Gladys philosophy: ship the best look for everyone instead of a style picker (see Alternatives). Appearance stays a dashboard-level decision so every widget remains consistent — no per-box styling.

- **One gate.** A global `glass-theme` class gates the whole theme; its tokens (`--gl-*`) live in `front/src/routes/dashboard/style.css`, and each component composes its variant on that class next to its own code. The theme also normalizes the shared primitives widgets lean on (card headers, alerts, badges, buttons, the opt-in `hz-segmented` segmented control), so no widget escapes the family.
- **Default scene**: with nothing configured, the default scene is applied — the wow with zero configuration.
- **Dark mode by inversion**: the app darkens through the global inversion filter (`style/dark-mode.css`), so the theme authors **no dark colors**; images and the layers that carry a real color (a lamp's tint, a house illustration) are inverted back.
- **A shared layer beyond the dashboard**: the Activity page, the settings and profile pages, the logged-out pages (one shared `AuthLayout`), the calendar, Discussion, the devices page, the integration catalog and every integration sub-page (one gate in the shared `Layout`, so a new integration is themed for free), the scene pages and the Plans page sit on the same scene and the same grammar, by reusing the gate rather than forking the theme. Shared chrome (the navigation rail, H2) stays outside the gate.
- **Degradation**: browsers without `backdrop-filter` get more opaque surfaces; browsers without container queries (still in the build target) render every component that adapts to its card **in its narrowest form** — a compact component in a wide card is still readable, a wide one in a narrow card is cut (`front/vite-plugins/container-query-fallback.js`).
- The rendering contract of the buttons of integration widgets lives in `external-integrations/capabilities/dashboard-widgets.md` section 12.

A `theme` override (`auto`/`light`/`dark`) per dashboard was considered and **deferred**: the app-level dark mode is a user preference and a per-dashboard override needs a clean way to scope it.

## H. Dashboard navigation: one-tap pill tab bar

- Each dashboard has an `icon` next to its name; `GET /api/v1/dashboard` returns it in the list payload. For a dashboard without one, the tab bar falls back, in order, to an icon mapped from the **leading emoji of the name** (`front/src/utils/emojiIconMapping.js`; the emoji is stripped from the label) and to the first letter of the name. The emoji itself is **never rendered as the icon**: emoji rendering depends on the viewer's platform.
- The dashboard selector is an **always-visible pill tab bar in every mode** — switching dashboards is one tap, never a menu to open first. Pills are in dashboard order (the order the user sets in the edit view), in two layouts on either side of the dock breakpoint (992px):
  - **desktop (≥ 992px)**: a "priority+" row of icon + name pills, pinned at the top while the dashboard scrolls under it; the pills that do not fit collapse behind a "…" button opening the full list, which shows the current dashboard when it is one of the collapsed ones.
  - **mobile dock (< 992px)**: a bottom dock within thumb reach, whose pill track **scrolls sideways** — no collapse, so every dashboard keeps a stable position. Only the active pill keeps its name, and it is kept centered; a list button opens the full **named** list when the track overflows.
  - **tablet mode** (the `tabletMode` store flag, fed by `session.tablet_mode`): compact icon-only pills in whichever layout the width selects.
- **Switching is a client-side swap, not a page reload**: the container prefetches every dashboard's configuration into a per-selector cache and renders the target from it at once, its widgets fetching their own live data, while a background refresh checks the configuration is current. **Only the latest request per selector may write the cache or be rendered**, and a refresh that returns an identical configuration re-renders nothing. No loading dimmer after the first load.
- **Header actions** are icon pills on the bar's own row at every width: the header never wraps. Wall-tablet configuration and fullscreen are hidden on phones.
- **Touch swipe between dashboards** (`DashboardSwiper.jsx`) is the phone pager — a complement to the pills, never their replacement:
  - **phone layout only**: `pointer: coarse` **and** < 992px, **and off in `tabletMode`** — a brushed sleeve on a wall panel must not switch dashboards.
  - **the whole page swipes**, except from the dock and a guard strip above it, from an element that owns its touch (inputs, buttons, links, maps, open menus) and from a horizontally scrollable strip. Charts are deliberately swipable.
  - **a strict directional threshold** locks the gesture to one axis, so vertical scroll and widget gestures are never stolen.
  - **the finger drags a real pager**: the neighboring dashboards appear as data-less skeletons drawn from the cached configuration, the content follows the finger, and the switch commits past a share of the page width or on a fast flick. A cancelled touch aborts the gesture in flight; a committed swipe is not aborted by a stray touch, but **the route wins**: any navigation elsewhere meanwhile takes over.

## H1. Wall-tablet provisioning from the start URL (`?tablet_mode_house=`, `?fullscreen=force`)

A wall tablet is provisioned by its **start URL** alone (Fully Kiosk and the like): both parameters are read at mount only, never on a client-side route change, and both are idempotent for a kiosk that keeps them in its URL forever.

- **`?fullscreen=force`**: requests browser full-screen on load and hides the exit-full-screen button. Client-only, no server state.
- **`?tablet_mode_house=<house_selector>`**: activates tablet mode for that house on load, exactly as the "Tablet Mode" menu does — `POST /api/v1/session/tablet_mode` `{ tablet_mode: true, house: selector }`. The value is the **house selector only**, validated server-side — never the name.
- **The menu documents the URL, nobody types a selector**: the "Tablet Mode" menu shows the ready-to-use URL for the selected house, keeping the current dashboard (`<origin><pathname>?tablet_mode_house=<selector>&fullscreen=force`), and re-reads the session when it opens so a plain Save never silently turns a URL-forced tablet mode off.
- **Ignored wherever tablet mode cannot be turned off again** — the "Tablet Mode" menu is the only way out, so the parameter is a no-op where that menu is unreachable: through **Gladys Plus**, and **below 768px**.
- **Failure is always on screen**: an unknown selector (the server's 404) and a network or server error each raise their own dashboard alert.
- **Idempotent on reload**: the parameter reads the authoritative session state (`GET /api/v1/session/tablet_mode`) and skips the POST when the session is already in tablet mode for this house.
- **Combines** with a dashboard selector and full-screen into one provisioning URL: `/dashboard/<dashboard_selector>?tablet_mode_house=<house_selector>&fullscreen=force`.

## H2. App navigation: left sidebar, top of the screen owned by the page

**App-level navigation lives in a fixed left sidebar** (`components/header`), and the top of the screen belongs to the current page — on dashboards, to the dashboard switcher pills (H).

- **Desktop (≥ 992px)**: an always-visible rail — brand, the app sections, and a footer with the dark-mode toggle and the profile menu (profile / settings / help / sign out). There is **no top bar**.
- **Mobile (< 992px)**: a slim fixed top bar (menu button, brand, dark-mode toggle); the sidebar is an **off-canvas drawer** over a backdrop, closed by a tap on the backdrop, Escape or a navigation.
- **Collapsible on desktop**: a button in the rail's footer hides the rail, the page takes the width back, and a floating button at the top-left shows it again. Both are **resting states with the content beside them — neither is an overlay**; the overlay grammar stays mobile-only. The choice is a **per-device** preference in `localStorage` (`sidebar-collapsed`), like dark mode: the same user wants the rail on a wide screen and out of the way on a wall tablet. **Until the device has a stored choice, a touch screen narrower than 1200px starts collapsed** (a tablet in landscape); that default is not written, so the first toggle is the device's choice. The floating button carries the same dot as the mobile menu button when a notice waits in the hidden rail.
- **Home is active on every dashboard view**, not only on `/dashboard`.
- **Layout mechanics.** The component sets `body.gladys-sidebar-nav`, plus `body.gladys-sidebar-collapsed` while collapsed; the width the chrome takes on the left lives in one custom property, `--gladys-sidebar-offset`, which the page padding and the pages that draw under the chrome (the chat, the full-page map) read. Auth pages and fullscreen (wall-panel) mode render no navigation. The wallpaper pages paint their scene through `.dashboardBackground` on a fixed, full-viewport layer — composited once, never repainted while the page scrolls — which runs under the rail and the top bar; a full-screen overlay opened from such a page is portaled to `<body>`. Clearing the mobile switcher dock is the opt-in `withBottomDock` class, set by the dashboard page alone. Full-height pages (chat, map) size themselves against this chrome.
- **Dark mode**: light colors only, inverted by the global filter like the glass theme.
- **"Gladys is unreachable" notice** (`components/header/ConnectionLostNotice.jsx`): the one notice that does not live in the rail, because the rail is a closed drawer on a phone and does not exist in full-screen mode — the two places that most need to be told.
  - **Active** on every signed-in page, full-screen dashboards included, in two cases: the session dispatched `websocket.connected` `{ connected: false }` and no `{ connected: true }` followed within **4 s** (a phone waking up or an immediate reconnection must not flash it), **or** the session check at load got no answer from Gladys (`gladysUnreachable` in the store).
  - **What "no answer from Gladys" means** (`isUnreachableError` in `utils/connectionError.js`): no response to the request; a 502 / 503 / 504; in local mode, any error status whose body is not an error of Gladys (a JSON object with a `code`), the 429 of the rate limiter aside; through Gladys Plus, the connection of the browser being lost (`GATEWAY_CONNECTION_LOST` / `GATEWAY_CONNECTION_TIMEOUT` / `GATEWAY_REQUEST_TIMEOUT`). `NO_CONNECTED_TO_THE_INTERNET` is not one of them: it is the instance saying it cannot reach Gladys Plus.
  - **It asks Gladys before saying anything, and keeps asking** (every 5 s; `isGladysReachable`: `GET /api/v1/ping`, where only the `{ status: 200 }` of Gladys counts — a proxy's maintenance page answers 200 too). Gladys does not answer → "Gladys is unreachable", with **Retry**. Gladys answers and the page is still cut from it → "Live updates are interrupted", with **Reload**.
  - **Hidden** as soon as the live connection is back, when its loss was the only cause. The notice only listens: the session owns the reconnection. In Gladys Plus mode it follows the connection of the browser to Gladys Plus.
  - **A page that can be reloaded without losing anything is reloaded by the notice itself**, once Gladys answers: a wall tablet has nobody in front of it. Such a page declares itself (`declareReloadablePage()` in `utils/reloadablePage.js`): today the dashboard viewer — never an editor or a form. The reload is **never repeated** until the app is healthy again, and never happens in Gladys Plus mode.
  - **Retry / Reload never trade the app for the browser's error page**: the front is served by Gladys itself, so the button asks Gladys first and only then reloads — and only the page it was pressed on.
  - **Placement — where nothing is operated**: at the bottom from 992px, at the top below.
  - While the notice is on screen, a device command that got no answer adds no toast of its own (K). A dashboard that could not be loaded says so instead of showing its first-run checklist.
- **Signing out always signs out**: the session is revoked on the server when it can be, but a revoke that fails or is not answered within 5 s still signs the device out; a token renewed by a request given up on is neither stored nor used.

## I. Box type `external-widget`: widgets declared by integrations

A single core box type renders every dashboard widget an **external integration declares in its manifest** (forum topic 10641). The box carries `{ type: 'external-widget', integration, widget, name?, settings? }`; its content is a declarative component tree the integration produces at runtime, normalized and bounded by the core, rendered by one core component with the same theme, states and live updates as every other widget. The whole design — manifest field, vocabulary, data path, endpoints, WebSocket messages, SDK — is owned by [`external-integrations/capabilities/dashboard-widgets.md`](external-integrations/capabilities/dashboard-widgets.md): a change to that box's contract edits that file, and this section only records that the type exists and where it is specified. The `settings` object is deliberately not a device-referencing field in the sense of `device-migration.md` B.3 (it holds an external integration's `external_id`, never a migratable selector).

## J. Box type `energy-price`: current price of an energy contract

A core box type showing the current unit price of an electric meter's active energy contract, its tier or rule label and its next change. The box carries `{ type: 'energy-price', electric_meter?, name? }`, where `electric_meter` is the **device selector of the meter** (absent: the main meter), so the box follows the contract active on that meter and a tariff change (a new successive contract) needs no reconfiguration. `electric_meter` **is a device-referencing field**: it is listed in `device-migration.md` B.3 and rewritten by `device.migrate` (`DEVICE_STRING_FIELDS`). A box saved before the meter targeting carries `energy_contract` instead, a **contract selector** (`t_energy_contract`) read as the meter of that contract and replaced by `electric_meter` when the box is next saved from its editor (lazy normalization, no data migration); that legacy field is not device-referencing (a device migration re-points the contract itself, section A of `device-migration.md`). The whole design — the `/energy_contract/current` endpoint the box reads, the "no active contract" state, the editor — is owned by [`energy-contracts.md`](energy-contracts.md) §8.1 and §8.2: a change to that box's contract edits that file, and this section only records that the type exists, its device-referencing field, and where it is specified.

## K. A device command that fails: every widget goes back to the real state

A widget shows a value as soon as it is asked for, and `POST /api/v1/device_feature/:selector/value` (like the route by device, category and type) answers before the device is driven. When the device cannot be driven, the screen must not keep the value that never landed.

- **The command carries its author.** Every command of the front goes through `sendDeviceFeatureValue` (`front/src/utils/deviceCommand.js`), which adds `client_id` to the body: an opaque id, one per open page (a tab, a wall tablet, the app on a phone). The body is the only thing that reaches the controller through Gladys Plus, hence a body field and not a header. The controller keeps `user_id` and `client_id` (a string, cut at 64 characters, `null` otherwise) with the action it emits; the HTTP answer is unchanged.
- **The server reports the failure.** When a `device.set-value` asked by a user fails, the server sends `device.set-value-error` to **every screen of that user** (Gladys Plus sessions included): `client_id`, `cause`, `device_feature_selector`, `device_feature_name`, `device_selector`, `device_name`, `value` (the one asked for), `speak: true` for a text to read out loud, and the state Gladys really holds (`last_value`, `last_value_string`, `last_value_changed`, all `null` when the device or the feature does not exist). `cause` is one of `DEVICE_SET_VALUE_ERROR_CAUSES`: `not-found` (the device, its feature or its integration no longer exists), `not-configured` (`ServiceNotConfiguredError`), `refused` (`BadParameters`, or an aborted action), `voice-unavailable` (a text to read out loud which could not be turned into speech, `external-integrations/capabilities/tts-type.md`), `voice-subscription-required` and `voice-quota-reached` (the same, Gladys Plus being the voice: no subscription or no Gladys Plus account linked, or its quota reached) and `unreachable` for anything else. The message of the error never leaves the server. Actions from other sources (voice assistants, HomeKit, scenes) carry no `user_id` and are not reported. An error raised **after** the device was driven (the record of its new state failed) is not reported either: the command did reach the device.
- **The state: a rollback every widget already understands.** The app shell hands the state of the message to the widgets as a `device.new-state` (or `device.new-string-state`) **flagged `rollback: true`**. A `null` state is a state too (the feature never had any); an `undefined` one means the sender does not know it, and nothing is dispatched. **Rule for every widget: a `device.new-state` may be a rollback**, and must then win over whatever the widget holds for its own command; a widget applies its optimistic value **before** the request leaves, never after its answer (the failure can come back first). The History page ignores a flagged state: nothing happened on the device.
- **The message: only on the page which sent the command.** The toast (`mobile-pages/README.md`, C.6) shows when `client_id` is the id of the page; a wall tablet signed in with the same account takes the state and says nothing, and a command sent without an id (a script, an API key) shows a message nowhere. It names the device and says why; several devices failing together are counted in one sentence.
- **A request Gladys did not answer** is the same failure for the user, told with its own cause: the devices widgets and the actions box dispatch the message locally — `gladys-unreachable` when Gladys did not answer (the `isUnreachableError` test of H2), `refused` when Gladys answered with an error of its own — with the state to go back to. With no answer, the request may still have reached Gladys: the toast says the command **may not** have been sent, never that it was not. The state to go back to is the one displayed before the first optimistic update, replaced by any state coming from Gladys while the request is on its way, and kept per feature until every request for that feature has settled.

**Not covered:** a command the integration accepts and the device never executes (a Zigbee device out of range: the MQTT publish succeeds). That needs a "no confirmation received" deadline per integration; the music box has its own (`external-integrations/capabilities/music.md`, section 6).

**Known exception, for now:** the thermostat setpoint and the camera PTZ controls only log a request Gladys did not answer: they dispatch no local failure. They do get the failures reported by the server like every widget.

## L. Chart box: enlarged view

A chart on a dashboard is a glance. Reading it closely takes the same chart **enlarged over the dashboard**, opened from the card and closed back onto it. Nothing is stored and nothing more is asked of the server: the view is another presentation of what the card already holds (`components/boxs/chart/ChartExpandedView.jsx`).

- **Opening.** Every chart card with a chart type carries an enlarge button in its title row, in the dashboard and in the editor canvas alike.
- **Shell.** The view is the shared `BottomSheet` (`mobile-pages/README.md`, C.5) in its wide sizes: a bottom sheet on a phone, a large dialog from 576px. `wide-full` (the value charts) takes the height of the screen, `wide` (the binary chart) the height of its content.
- **One period, shared with the card.** The view shows the period toolbar of the card and drives the **same state**: it opens on what the card shows, costs no request to open, and a period picked in the view stays on the card once closed. The requests are the ones of the card (`GET /api/v1/device_feature/aggregated_states`, same parameters): the view never asks for more points.
- **Layout.** The headline of the card (last value and variation, when the box has `display_variation`), the period toolbar, the chart — which takes the height the rest leaves, with its axes always drawn whatever `display_axes` says on the card — and the table of the series. A binary (`timeline`) chart keeps a height per device and its own legend, with no table.
- **The table of the series is the legend.** One row per series: its color, its name, and **min / average / max / last** over what is on screen. Tapping a row hides or shows its series; the last series shown cannot be hidden. The headline is computed on the series shown: the average of the visible series when they all have the same unit, and **the first visible series alone, with its own unit, when the units differ**. The card follows the same rule with the legend of its chart.
- **Zoom.** A mouse drags a selection on the chart; two fingers pinch it, which zooms and pans at once. **No zoom goes closer than the data**: a value chart keeps at least four points of one of the shown series on screen (and 10 seconds), a binary chart goes down to 10 seconds. One finger keeps reading the values and scrolls the sheet. The table and the y axis follow the zoom. A zoom ends with the period it was made on. **The wheel does not zoom**: over the chart it scrolls the sheet.

**Not covered:** a higher resolution when zooming (the view shows the points the card loaded), a wheel zoom, and a link to this view from elsewhere than the card. The chart **of the card** is unchanged.

## Phases

Ordering principle, decided with the maintainer: **plumbing first, showcase widgets last.**

1. **Sections layout** (A) — **implemented**, including selective stretch (A.4).
2. **Density widgets**: chips bar (B), scene state subtitle (C), quick actions (B2) — **implemented**.
3. **Appearance (G) + tablet tab bar (H)** — **implemented** (`theme` override deferred, see G).
4. **House view** (E) — **implemented** with bundled gallery + upload + pins, including the dashboard-asset storage.
5. **Plus AI generation** (F) — design only; requires the Gladys Plus backend endpoint.
6. **Energy flow** (D) — design only; deliberately last: a self-contained visualization that unlocks nothing else.

## Alternatives considered

- **Free grid / drag-anywhere layout** (Home Assistant style): rejected. It moves the design burden onto the user, breaks "beautiful by default", and is a disproportionate rewrite of storage and editor.
- **Per-row column counts stored as rows**: rejected in forum 10553 — the storage model is column-based; sections deliver the same expressiveness while reusing the existing model and editor code.
- **Masonry for blank space**: rejected. Native CSS masonry is not broadly supported, and JS masonry libraries reorder boxes — unacceptable when the user placed them deliberately. Selective stretch (A.4) solves the real-world cases with zero configuration.
- **Free-text prompt for AI generation**: rejected. A prompt field is configuration in disguise and produces inconsistent quality.
- **Client-side style prompt**: rejected — the style must be a server-side guarantee (consistency across users, improvable without a release).
- **Plus-only house-view widget**: rejected. The widget ships with a bundled gallery and upload; Plus personalizes it.
- **Many narrow columns for chip rows**: rejected (capped at 6 columns) — compact rows are a widget concern (`chips`), not a layout concern.
- **A dashboard style picker** (`card_style: default | glass`): built, then **removed before release**. Two styles means designing, testing and dark-moding every widget twice forever, for a choice most users would never make. Horizon glass is the style.
- **Generic nestable stacks** (Home Assistant horizontal/vertical stacks, forum 10614): rejected. A layout language the user composes by hand is configuration without an end; Gladys ships finished widgets instead — chips for dense states, quick actions (B2) for dense commands.

## Out of scope

- Per-box user-facing sizing controls (S/M/L pickers): sections, selective stretch and compact widgets cover the target layouts. **Per-column** widths are _in scope_ (A.2/A.3): a two-value toggle on a column the user already created, not a size to manage on every widget.
- Free column ratios and drag-to-resize handles: a discrete `1|2` weight is one tap and always renders sensibly at every width. A third weight can be added later without a migration if real-world feedback asks for it.
- Interactive chips (tap-to-act) and chip-level scene triggers: chips are display-only.
- AI-assisted pin placement: manual placement is reliable and takes seconds.
- Floor-plan editors, 3D rendering, or camera-based live overlays.
