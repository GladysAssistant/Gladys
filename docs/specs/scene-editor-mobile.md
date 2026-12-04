# Scenes on mobile — a mobile-native list and editor

> **Living specification — source of truth.** This document specifies how the scene list and the
> scene editor behave on a phone, and the editor behaviors shared by every screen size (unsaved
> changes, local draft, save errors, step summaries, what a condition compares, a deletion that
> can be undone, what a device state trigger tells the steps). **Rule: a PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> Status: **phases 1 and 2 implemented** (sections C to F). Section G lists what is designed but
> not built yet.

## A. Context

The scene pages were usable on a phone, but they were a desktop form that wraps, not an app: edits
lost silently on "back" or a reload, no save state and no visible save error, fields that make iOS
zoom, tiny destructive targets with neither confirmation nor undo, desktop pickers opening in the
page flow, and more chrome than content.

The answer is a different interaction model on phones, not more media queries: **read the scene as
a timeline, edit each element in a bottom sheet**, with the pickers made for a thumb and a save
model that never loses work.

## B. Scope and principles

- **Breakpoint.** "Mobile" is a viewport narrower than **768 px**, or **a phone held in
  landscape**: a touch screen at most 500 px high
  (`(max-width: 767.98px), (max-height: 500px) and (pointer: coarse)`, `utils/mobileViewport.js`),
  re-evaluated when it changes (rotation, window resize). Turning a phone must not swap the mobile
  editor for the desktop one in the middle of an edit. A tablet is higher than 500 px and a low
  desktop window has a mouse: both keep the desktop layout, as does every other screen from 768 px
  up.
- **No data model or API change.** The mobile editor edits the same `scene` object with the same
  mutations as the desktop editor (`front/src/routes/scene/edit-scene/index.js`). The
  variable-path bookkeeping those mutations carry (renaming `{{1.0.…}}` references when steps move)
  is therefore shared, never re-implemented.
- **The step and trigger parameter forms are shared.** A sheet renders the very component the
  desktop card renders. The sheet dresses that form for a phone (E.11), and a few fields render
  another control below 768 px (E.10, E.11), but there is one form per step type, never a mobile
  copy of it.
- **Mobile-native means:** one decision per screen or sheet, primary actions in the bottom third,
  rare actions behind "•••", every touch target ≥ 44 px, fields ≥ 16 px, no nested scroll areas,
  and nothing destructive without an undo or a confirmation.

## C. Behaviors shared by every screen size

### C.1 Summaries name things

A collapsed step or trigger (desktop card, mobile row) shows a short summary. **A summary never
shows an identifier whose name the editor knows:**

- **Devices and features**: their names, not their selectors.
- **Values**: the label of a constant ("Open", not `1`), a number with its unit, the operators as
  signs.
- **Users, houses, scenes, calendars and areas**: their names. The editor loads those lists when
  it opens, each failing on its own.
- **Variables**: the label the step exposing it declared — a condition reads "Living room sensor
  (Temperature) < 19", not `0.0.last_value < 19`. A condition comparing the current state of a
  device (C.6) reads like a device state trigger.

Anything unknown (deleted, or not loaded yet) is shown as is.

### C.2 Unsaved changes are never lost silently

"Unsaved" means the scene differs from the last version the server acknowledged; the `active`
switch is excluded (it is persisted on its own).

The step forms normalize their step when they mount (a default unit, the `if` / `then` / `else`
arrays of a block…). Those writes are not changes: once the forms are mounted, if the user has not
acted on the editor yet, the saved version is re-based on the normalized scene. The leave guard
never asks about a scene nobody edited.

1. **Leave guard.** Leaving the editor through its back control with unsaved changes opens a
   confirmation: **Save and leave** / **Leave without saving** (destructive) / **Keep editing**.
   "Keep editing" while a "Save and leave" is in flight cancels the leave: the save may land, the
   editor stays.
2. **Reload / tab close.** While there are unsaved changes, the page registers a `beforeunload`
   handler.
3. **Local draft.** While there are unsaved changes, the editor writes a draft to `localStorage`
   (key `gladys-scene-draft:<user id>:<scene selector>`):
   `{ version: 1, base: <saved version without its server-managed fields>, scene: <scene>, saved_at: <ISO date> }`.
   The server-managed fields — `active`, `updated_at`, `last_executed`, `created_at` — are left
   out of the base, so a toggle or a run never orphans a draft; a restored draft takes them from
   the version just loaded.
   - A pending write is flushed when the page unloads and when the editor unmounts.
   - A draft never outlives its session (nothing is written back after a logout), and the user id
     in the key keeps another account of the same browser from reading it.
   - The draft is removed when the scene is saved (edits made while the save was in flight are
     written again, against the version just saved), when the user leaves without saving, when
     the scene is deleted, and when the edits are undone back to the saved version.
   - When the editor opens a scene and finds a draft **whose `base` equals the scene just loaded
     from the server** (server-managed fields left out of both), it offers it back in a banner:
     **Restore** / **Discard**. Restore loads the draft scene and shows it as unsaved. A draft
     offered and neither restored, discarded nor superseded by a save stays stored. A draft whose
     base differs (the scene was saved elsewhere since) is discarded silently: restoring it would
     overwrite newer work.
   - Every `localStorage` access is guarded: when storage is unavailable, the editor works
     without drafts.
   - This is what protects the cases no guard can catch: the iOS swipe-back gesture, the global
     navigation, and iOS killing the home-screen app in the background.

### C.3 Save errors are visible

A failed save (client-side validation or server refusal) shows the error **where the user is**:
the page scrolls to the alert on desktop; on a phone it is a banner above the bottom bar, which
can be closed. Closing it only hides the alert, the changes stay unsaved.

### C.4 Fields never trigger the iOS zoom

Below 768 px, every text field, select and react-select input of the scene pages has a computed
`font-size` of at least 16 px.

### C.5 The condition picker speaks about conditions

When the type picker chooses a **condition** (the "if" list of an if/while block), its search field
and its descriptions speak about conditions (`editScene.conditionsDescriptions`, falling back to
`editScene.actionsDescriptions`): "only continue if" is described as comparing variables, not as
stopping the scene, which is wrong inside an if block.

### C.6 A condition compares a device or a variable

Each condition of an "only continue if" step (at the root of the scene, or in the "if" list of an
if/while block) compares **one** of two things with a value:

- a **variable** of the scene (`variable`, a scope path such as `0.0.last_value`), exposed by a
  previous step or by the trigger;
- the **current state of a device** (`device_feature`, a feature selector), read from the state
  of the house **when the condition runs** — no "get the last state" step is needed before it.
  The value compared is the one that step would expose: `last_value_string` for a feature whose
  state is a string (text, select, the string types of music), `last_value` otherwise.

The scene model accepts exactly one of the two per condition (`xor`), and so does the scene schema
given to the assistant. A feature that no longer exists when the condition runs stops the scene
(`DEVICE_FEATURE_NOT_FOUND`), like a value that cannot be computed
(`CONDITION_VALUE_NOT_A_NUMBER`): a condition that cannot be evaluated is never read as true or
false. **A feature that never reported its state** (`null`) **verifies no condition, whatever the
operator**; unlike a missing feature it does not stop the scene by itself — it is one condition
that is not verified, so another condition of the box can still be. An empty string is a state. A
condition on a _variable_ keeps comparing what the scope holds. `device_feature` is a device
reference like any other: a device migration rewrites it (`device-migration.md`, B.3).

The form is the same wherever the step sits. The field "Device or variable" writes the attribute
of what is picked and removes the other one; a feature holding constants offers their list as the
value. The features come from the devices the editor loads when it opens: a condition box sends no
request. A stored feature that cannot be resolved (deleted device, devices still loading) is shown
as it is stored, never dropped.

- **From 768 px, one select**: the variables available at this step first, then every feature of
  the house, grouped by room.
- **On a phone, two fields and never a menu of every device** (E.10): a device picker field taking
  one feature, and a select of the variables alone, behind a "Device / Variable" switch that only
  exists when the step has variables to offer. Switching sides loses nothing of what was picked.

### C.7 A deletion can be undone

Deleting a step, a condition of an If / While block, a trigger or a whole block (If / Then /
Else, While, a group of parallel steps) is one tap or one click, never a question — so it can be
taken back. The editor shows a toast with **Undo** for 5 seconds; Undo restores the scene and its
variables as they were just before the deletion, except the active switch and the last run, which
keep their current (server) values. One level: a second deletion replaces what Undo brings back.
(The rows of an "Only continue if" step are fields of that step: they have no undo. A card that
has no type yet holds nothing to bring back: it is removed without a toast.)

- **On a phone**: E.6.
- **On a wider screen**, the "x" of a card does the same, with the toast of the kit. There the
  whole editor stays usable while the toast is up, and Undo restores a snapshot of the whole
  scene: **the first edit made after a deletion withdraws the "Undo"** (the deletion stands), so
  Undo never takes back what was done after it. "Edit" is what the leave guard calls one,
  a step dragged included. The keyboard focus moves to "Undo", and the delay stops while the
  keyboard or the mouse is on the toast.

"Scene saved" after a successful save is a toast on a phone only: on a wider screen the footer
already says it.

### C.8 A device state trigger tells the steps what fired it

One device state trigger watches several features (`device_features`), and a scene can hold
several of those triggers: the steps need to know which device started the scene. The trigger
hands them four variables, read like any other variable of the scene (`{{triggerEvent.…}}` in a
text, a formula or a declared `string` field of an integration step):

| Variable                          | What it holds                            |
| --------------------------------- | ---------------------------------------- |
| `triggerEvent.device.name`        | name of the device whose feature changed |
| `triggerEvent.deviceFeature.name` | name of that feature, as it is stored    |
| `triggerEvent.last_value`         | the value which fired the trigger        |
| `triggerEvent.previous_value`     | the value of the feature just before     |

- **On the server**, the checker of the trigger returns the trigger event instead of `true` when
  it matches, as the trigger of an integration does: the event as it was emitted (`type`,
  `device_feature`, `last_value`, `previous_value`…), plus `device` (`name`, `selector`) and
  `deviceFeature` (`name`, `selector`), read in RAM. The event the other scenes are checked
  against is not modified. A variable that cannot be filled (feature or device not in the state)
  renders an empty text and never stops the scene. With `for_duration`, the scene starts when the
  timer ends: `last_value` is the value at that moment and `previous_value` the one which started
  the timer.
- **In the editor**, the form of the trigger declares the four variables, so every text field
  lists them and a summary names them (C.1). Their labels name the trigger ("Trigger device
  name"), and they are listed once however many device state triggers the scene holds.
- The scene schema given to the assistant names the four variables, so a scene written through
  MCP can use them.

A scene started by anything else (another trigger, the "Start" button) holds none of them: they
render an empty text. A scene started by another scene reads the trigger event of its caller.

## D. Mobile scene list (`/dashboard/scene`, < 768 px)

### D.1 Layout

The page title, a search field, a row of **tag chips** (multi-select), the scene rows, and a
floating "+" button that creates a scene. Same URL parameters as the desktop list (`search`,
`tags`, the order): the search, the tags and the order **combine**, changing one keeps the others
in the URL — on desktop too. The sort select is not shown on a phone (the order of the URL is
still applied).

### D.2 A scene row

A row shows the scene icon, its name, its description and its last execution (from
`last_executed`; "Never run" when null), a disabled scene being marked as such. Tapping the row
opens the editor, keeping the list's search and tags in the URL; a play button starts the scene
and becomes the running / stop control while it runs.

The scene manager stamps `last_executed` when a run starts (`scene.execute`: a write that is not
awaited, never fails the run and leaves `updated_at` alone), and a scene update never overwrites
it (`scene.update` drops the field). The row follows the `scene.started` websocket event, whose
payload carries `startedAt`.

### D.3 Swipe actions

Swiping a row to the left reveals **Disable / Enable** (patches `active`, as the desktop switch
does) and **Duplicate** (the existing duplicate page). The gesture never captures the vertical
scroll.

### D.4 Creating a scene

The "+" button opens a **New scene** sheet asking for the **name only**. The icon is guessed from
the name (`front/src/routes/scene/guessSceneIcon.js`: keywords in the four languages of the
interface, `zap` when nothing matches) and can be changed later in the scene settings. Creating
posts the scene (same payload as the desktop page) and opens the editor with `?new=1`: on a
phone, the editor then opens the trigger type picker right away. A 409 says in the sheet that the
name is taken. The `/dashboard/scene/new` page is unchanged and stays reachable.

## E. Mobile scene editor (`/dashboard/scene/:selector`, < 768 px)

### E.1 Chrome

The editor is a focus page: the app's mobile top bar is hidden, and the editor brings its own
navigation bar — the way back to the scenes (leave guard of C.2), the scene icon and name (a tap
opens the scene settings) and "•••" (E.8). Under it, a status line holds the active switch
(patched on its own) and the last execution. The content scrolls between the navigation bar and
the bottom bar (E.7); there is no other scroll area on the page.

### E.2 "When" — triggers

Each trigger is a row (type icon, type label, summary), the whole row being the button; the rows
are separated by "OR". A button under them adds a trigger through the type picker.

### E.3 "Then" — the timeline

The action groups of the root level render as a **numbered vertical timeline**:

- a group with **one action** is one row (icon, type label, summary);
- a group with **several actions** is one "at the same time" card holding one row per action and
  a button adding a simultaneous action;
- an **if/then/else** or **while** action is one card: its header row (the conditions' summary,
  opening the block's sheet), then its branches (Then / Else, or Repeat) as indented lists of
  rows, each with its own "add" button;
- the groups of a branch are rendered with the same rules, recursively;
- the trailing empty groups the data model keeps at the end of every level are never rendered.

While the scene runs, the row whose action is executing is marked, at every level. The
`scene.executing-action` / `scene.finished-executing-action` websocket events name the action by
its **path** and its scene (`{ path: "2.0.then.0.0", sceneSelector: "good-night" }`), the path
being the one the editor gives each step: the desktop card and the mobile row are both matched on
it. These events are sent to every client, whichever scene runs: an editor ignores those of
another scene, and an event without a path. Actions of a group run at the same time and are each
marked on their own. `scene.finished-executing-action` is sent whenever an action that was marked
ends, including when it fails and aborts the scene. A Stop does not cancel an action still
pending, so the editor also clears every mark when `scene.stopped` leaves no running execution of
the edited scene.

### E.4 Sheets

- Tapping a row opens **its sheet**: a bottom sheet (`components/sheet/BottomSheet.jsx`) holding
  **the parameter form of that step or trigger**, followed by its actions — for a step: add a
  simultaneous action (not for if/while), insert a step after (root steps only), delete; for a
  trigger: delete; for an if/while block: its own fields, its **conditions as rows** (each opening
  its own sheet, stacked above, combined with an AND) and "add a condition".
- **Closing a sheet.** A form sheet shows **OK**, a sheet with nothing to validate (a picker, a
  menu) a **×**. Every sheet also closes on its backdrop, on Escape, dragged down, and with **the
  system "back"** (the Android button, the iOS edge swipe, the browser button), which closes the
  sheet on top instead of leaving the editor, one sheet per press (`sheetHistory.js`: one history
  entry of the same URL sits above the page's one while a sheet is open; a navigation started
  from a sheet replaces it).
- Sheets **stack**: a condition sheet opens above its block's sheet; closing it returns to the
  block.
- **Invariant — every form stays mounted.** The step and trigger forms register the variables they
  expose and initialize their action when they mount. So the mobile editor mounts **one sheet per
  action and per trigger, for the whole scene, all the time**, and only shows the open ones. A
  sheet never mounts its form on opening. (The desktop editor keeps the same invariant by hiding
  collapsed card bodies.)
- Sheets are addressed by position (path, trigger index). After a change of structure — a step,
  condition or trigger inserted, deleted, moved, or an undo — every sheet is remounted, so no form
  keeps the local state of the step that used to sit at its position.
- **Adding** a step, a condition or a trigger first adds an empty one (`type: null`) through the
  shared mutations, then opens its sheet on the **type picker** (E.5). Picking a type turns the
  same sheet into the parameter form. Closing the sheet while the type is still `null` removes the
  empty element: nothing half-created is left in the scene.

### E.5 Type picker sheet

The type picker (same content as on desktop: search, categories, descriptions, external
integration declarations) fills a sheet, with no inner scroll box of its own, and focuses its
search field when it opens.

### E.6 Deleting and undoing

- Swiping a step, condition or trigger row to the left reveals **Delete**; the sheet's "Delete"
  button does the same.
- A deletion shows the toast with **Undo** of C.7, rendered above the sheets so Undo stays within
  reach.
- Deleting a **condition** leaves the sheet of its block open; any other deletion goes back to the
  timeline.
- Deleting the scene itself cannot be undone: it is confirmed in a sheet.

### E.7 Bottom bar

A bar fixed at the bottom whose content follows the state:

| State                    | Content                                             |
| ------------------------ | --------------------------------------------------- |
| Saved, not running       | **Run the scene**                                   |
| Saved, running           | the running/stop control                            |
| Unsaved changes          | "● N changes" · **Test** · **Save**                 |
| Unsaved changes, running | "● N changes" · the running/stop control · **Save** |
| Saving                   | the buttons disabled                                |
| Reorder mode             | **Done**                                            |

- **Test** saves, then starts the scene: on a phone, starting always runs what is on screen. (The
  desktop "Start" button keeps its current behavior.)
- A successful save shows a "Scene saved" toast (on a phone only, C.7).

### E.8 "•••" menu

A sheet with: **Name, icon and tags** (the settings form in a sheet), **Reorder steps**, **Duplicate
the scene** (the existing duplicate page), and **Delete the scene** (destructive, confirmed — E.6).

### E.9 Reordering the steps

- **A long press** on a root step of the timeline lifts it; it follows the finger and is dropped
  where it is released. A press that moves first stays a scroll or a swipe.
- **Reorder mode** ("•••" menu) is the equivalent without a gesture: the root steps with delete
  and up / down buttons, left with "Done".
- Both go through `moveCardGroup`, so variable references follow the steps. Steps inside branches
  keep their order (G).

### E.10 Device fields: the picker sheet

On a phone, a select listing every device of the house is the wrong tool inside a sheet. The
**device fields** of the scene forms — the ones selecting several devices and the ones selecting a
single one — therefore become, below 768 px, a `DevicePickerField`
(`components/device/DevicePickerField.jsx`):

- the selection as **rows** (icon, device name, what is measured and the room), each removable;
- one button opening the **device picker of the dashboard** (`DeviceFeaturePicker`,
  `dashboard-flexible-layout-and-widgets.md` A.3.1) in a sheet above the step's one. Devices are
  added and removed in **one validation**; closing the sheet keeps the selection as it was;
- a field taking **one device** (`single`): tapping a row of the picker selects it and closes the
  sheet, with nothing to confirm. Only an optional field (`clearable`) can be emptied.

From 768 px the field renders the select the form already had, unchanged.

The fields concerned, and what they select:

| Form                                              | Selection                                                                                                                                                                                                                            | Picker options                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Turn on / turn off / toggle the lights            | device selectors (`devices`)                                                                                                                                                                                                         | `pickDevices`                        |
| Turn on / turn off / toggle the switches          | feature selectors (`device_features`): one row per writable switch, so each switch of a multi-switch device can be picked. A scene still storing `devices` shows the first switch of each, and stores features from its next change | —                                    |
| Blink the lights                                  | device selectors (`devices`), lights and switches                                                                                                                                                                                    | `pickDevices`                        |
| Change the thermostats' schedule                  | device selectors (`devices`), the thermostats of the schedule's house; disabled until a schedule is chosen                                                                                                                           | `pickDevices`                        |
| "Device state change" trigger                     | feature selectors (`device_features`)                                                                                                                                                                                                | `sameKindOnly`                       |
| Check the presence of a user                      | feature selectors (`device_features`), the first presence feature of each device                                                                                                                                                     | —                                    |
| Get the last state                                | one feature selector (`device_feature`)                                                                                                                                                                                              | `single`                             |
| Condition ("only continue if"), device side (C.6) | one feature selector per condition (`conditions[].device_feature`)                                                                                                                                                                   | `single`                             |
| Control a device                                  | one feature selector (`device_feature`), writable features only                                                                                                                                                                      | `single`                             |
| Speak on a speaker                                | one device selector (`device`)                                                                                                                                                                                                       | `pickDevices`, `single`              |
| Play music                                        | one device selector (`device`)                                                                                                                                                                                                       | `pickDevices`, `single`              |
| Send a camera image                               | one device selector (`camera`)                                                                                                                                                                                                       | `pickDevices`, `single`              |
| Ask the AI                                        | one device selector (`camera`), optional                                                                                                                                                                                             | `pickDevices`, `single`, `clearable` |

- `pickDevices`: a row is a **device**, selected as a whole (an action on lights takes lights, not
  their features).
- `sameKindOnly`: the features of a trigger share one condition, so they must be comparable. Once
  a first feature is ticked, **only the features of its category and type are listed**, exactly as
  the select narrows its options.

Rules of the field:

- `SelectDeviceFeature` opts in with `mobilePicker`: its other callers — the dashboard widgets —
  keep the select. The fields that select something else than a device (a user, a house, a
  calendar, a schedule, the variable of a condition) keep their select too.
- **A selector whose device no longer exists is never dropped**: it keeps a removable row in the
  field, every field hands the picker the **stored** selectors, resolved or not, and writes back
  the whole selection.
- **A picker validated as it was changes nothing**: a form never runs what it does on a change
  (clearing the media of a player, rewriting an older scene in the current format) for a selection
  that did not move.
- No data contract changes: the forms write the same `devices` / `device_features` arrays.

### E.11 Forms dressed for a phone

In a sheet, the forms of the desktop cards are dressed by the card that holds them
(`mobile/SheetForm.jsx`), without a second copy of any form — the ones declared by integrations
included:

- **one look for every field** (text fields, native selects, react-selects, fields with
  variables); a checkbox is a switch row; "Simple / Computed" is a segmented control;
- **explanations are footnotes**, a long one folded until it is tapped; colored alerts are
  warnings and are never folded. Unfolding is not an edit (C.2);
- **times and dates** use the native field of the system instead of the desktop picker. The
  stored formats do not change (`HH:mm`, `yyyy-MM-dd`);
- **days of the week** are seven toggles instead of a multi-select. The selection is stored in the
  order of the week, as before; the time ranges keep their rule (the last day cannot be unticked);
- nothing scrolls sideways in a sheet.

From 768 px the forms are untouched.

## F. Accessibility and motion

- Every control is a real button, link or input, named when it has no visible text; sheets are
  modal dialogs that trap the focus and give it back; toasts are announced.
- Every gesture has an equivalent without it: the swipe actions (the sheet buttons, the menu), the
  drag of a sheet (OK / ×, Escape, the backdrop), the long-press drag of a step (reorder mode).
- Animations are skipped under `prefers-reduced-motion: reduce`.
- Dark mode is the app-wide inversion; colors that carry a meaning (destructive actions, the
  switch, the floating "+") are inverted back to themselves.

## G. Designed, not built yet

- "Weekdays / Weekend / Every day" shortcuts above the day toggles.
- **"Insert a value" chip bar** above text fields accepting variables, replacing the typed `{{`.
- Reordering inside branches (the long press moves root steps only).
- A dark theme of its own for these pages (dark mode is the app-wide inversion, see F).
- Opening a deeply nested branch (3+ levels) in its own sheet with a breadcrumb.
- **Test a draft without saving** (needs a server endpoint running an unsaved scene).
- Scene templates in the creation sheet.
- Bringing the timeline + sheet model to the desktop editor (side panel instead of a sheet).
