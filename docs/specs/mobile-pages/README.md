# Mobile-first pages — Gladys as an app on a phone

> **Living specification — source of truth.** This folder specifies how the pages listed in
> section D behave on a phone, and the kit they share. **Rule: a PR that changes the design of one
> of these pages, or of the kit, modifies the file that owns it in the same diff; a bug fix or a
> small adjustment that changes neither leaves the spec alone** (see "Feature specs" in
> `AGENTS.md`). The dashboard and the scene pages have their own specs
> (`dashboard-flexible-layout-and-widgets.md`, `scene-editor-mobile.md`); this folder extends the
> same model to the rest of the app.

## A. Context

After the dashboard editor and the scene pages, the remaining pages were still desktop forms that
wrap on a phone: fields that make iOS zoom, tiny and destructive targets acting without a word,
the primary action at the end of the page, tables that scroll sideways, and no feedback where the
user is.

The goal: **Gladys is usable from a phone as if it were a native app, end to end** — installing
it (onboarding), signing in, configuring the house, renaming a device, checking the system,
drawing a zone, setting up an energy contract.

## B. Scope and principles

- **Breakpoint.** "Phone" is the rule of the scene pages (`utils/mobileViewport.js`): a viewport
  narrower than **768 px**, or a phone held in landscape (a touch screen at most 500 px high),
  re-evaluated when it changes — a component gets it as the `isMobile` prop from
  `withMobileViewport`. From 768 px the pages keep their current layout, unless the file of a page
  says otherwise.
- **One logic, two layouts.** A page keeps **one** container (state, requests, validation); the
  phone layout is another presentational component fed by the same props and callbacks. A phone
  page never re-implements a request, a validation or a mutation, and never changes a payload:
  **no data model or API change** comes with these layouts.
- **Mobile-native means** (same list as the scene pages): one decision per screen or sheet, the
  primary action in the bottom third, rare actions behind a row or "•••", every touch target
  ≥ 44 px, every field ≥ 16 px, no nested scroll area, nothing scrolling sideways (a chips row
  excepted), and nothing destructive without a confirmation or an undo.
- **Nothing is lost silently.** A page that edits something (a device, a house, a zone, a
  contract) tells when there are unsaved changes and asks before leaving through its back
  control (C.4).
- **Feedback where the thumb is.** A successful action shows a toast; an error shows in the
  bottom bar or in the sheet the user is in, never only at the top of the page.
- **A Gladys that is unreachable is said once, by the shell**, at the top of every signed-in page
  (its behavior is specified with the app navigation,
  `../dashboard-flexible-layout-and-widgets.md`, H2). A page does not build its own. It is the one
  exception to "feedback where the thumb is": it is a lasting state of the app, not the feedback
  of an action, and must not sit on what is operated at the bottom of the screen.

## C. The kit (`front/src/components/mobile/`)

The surfaces the pages share, with the vocabulary of the scene pages (which keep their own copy
for now); a new page uses the kit. `index.js` exports the components, `kit.css` holds the styles.

### C.1 Navigation bar and focus pages

- A **list or consultation page** (devices, settings, energy dashboard) keeps the app's mobile
  top bar and its own title.
- An **edit page or a flow** (a device, a house, a zone, the contract wizard, the onboarding) is a
  **focus page**: `FocusPage` sets `body.gladys-focus-page` while mounted, the app's mobile top
  bar gives way, and the page brings its own `MobileNavBar` — the way back on the left, named
  after the page it returns to, the title, and at most one action on the right.

### C.2 Groups and rows

The replacement for a table, a grid of cards and a list of form-groups: **rows in grouped
cards**, the pattern of the devices list.

- `MobileSectionHeader`, `MobileGroup`, `MobileRow`: a titled group of rows. A row holds an icon,
  a title, secondary lines, the value it is set to, then a chevron when it opens something — or a
  trailing control (a switch, a pill, a button). **The whole row is the target** when it opens
  something; a row holding its own control is not itself a button.
- `MobilePill`: a status in a neutral / success / warning / danger / accent tone — never the
  color alone: the pill always carries its word.
- `MobileNotice`, `MobileEmptyState`: an information / warning / error block, and what a list
  shows when it is empty.

### C.3 Fields

- `MobileField`: the label above, the control, then the error or the help as a footnote.
- **One look for every control** (`fieldClass`): text fields, selects and textareas share their
  height, border and focus ring; a field and its unit or its reveal button are one control.
- `MobilePasswordField`: a password and its reveal button in one control, with the right
  `autocomplete` ("current-password" or "new-password"). A form that shows two passwords together
  drives both.
- The right keyboard for each field (`inputmode`, `autocomplete`, `enterkeyhint`…), and the native
  field of the system for a date or a time.
- `MobileSwitch`, `MobileSegmented` (two to four options that are all visible), filter chips (the
  one row allowed to scroll sideways).
- `MobileSteps`: where the user is in a flow of several screens.

### C.4 Bottom bar and save model

- `MobileBottomBar`: a bar fixed at the bottom holding the primary action of the page.
- **An edit page** shows there that there are unsaved changes, and **Save**, as soon as something
  differs from what was loaded; Save is disabled while nothing changed or while it is in flight.
  A failed save shows its message **in the bar**, so it is visible wherever the user is. A
  successful save shows the "Saved" toast.
- **Leave guard.** Leaving an edit page through its back control with unsaved changes opens a
  confirmation sheet: **Save and leave** / **Leave without saving** (destructive) / **Keep
  editing**. While there are unsaved changes the page also registers a `beforeunload` handler.
- **The system "back" goes through the same guard** (the Android button, the iOS edge swipe, the
  browser button): `SystemBackGuard`, rendered by the phone layout of an edit page.
  - It shares the history entry of the sheets (`components/sheet/sheetHistory.js`): while the
    page has unsaved changes, **one** entry of the same URL sits above the page's one. A "back"
    closes the sheet on top if there is one; otherwise it opens the leave sheet, and a second
    "back" closes it, like "Keep editing".
  - With nothing to lose the "back" leaves in **one** press, also right after a save.
  - Leaving from the sheet leads where the back control of the page leads.
  - It is a phone behavior: from 768 px the pages keep what they did (the desktop cards have no
    leave guard). The houses editor, which is not a route of its own, keeps its own entry
    (`house-and-rooms.md` B); the scene editor relies on its local draft
    (`scene-editor-mobile.md` C.2).

### C.5 Sheets and confirmations

- A secondary form (adding a room, renaming a feature, the parameters of a zone) opens in the
  `BottomSheet` of the scene pages (`components/sheet/BottomSheet.jsx`): a bottom sheet on a
  phone, a centered dialog on wider screens, dragged down to close, closed by the system "back",
  stackable. A form sheet shows **OK**, a picker or a menu shows **×**.
- `size` picks the shape of the sheet: the height of its content by default, `full` for a fixed
  height (a list whose search must not resize it), `wide` and `wide-full` for a dialog as large as
  the screen allows (a chart read closely, `dashboard-flexible-layout-and-widgets.md`, L).
- A short form whose button stands under its field stays above the keyboard of a phone
  (`aboveKeyboard`), and a sheet that only holds a field to type in gives it the focus as it
  opens, keyboard included (a text to read out loud,
  `external-integrations/capabilities/music.md`, section 6).
- `ConfirmSheet`: the confirmation of a destructive action — what will happen in one sentence,
  the confirming button, "Cancel". **Nothing is deleted, revoked, restored or restarted on a
  single tap.**

### C.6 Toast

`MobileToast`: a short message at the bottom of the screen, above the sheets and above the bottom
bar of a page that has one, gone after a few seconds — a little longer when it carries **Undo**.
It does not leave under the user's hand: the delay stops while a mouse is over it or the keyboard
is on its action.

One error goes through it, because it has no place of its own: **a device command that failed**
(`components/device/DeviceCommandError.jsx`, mounted once in the app shell, on every screen
size; the contract is `dashboard-flexible-layout-and-widgets.md`, section K). That toast is an
alert, can be closed, and always sits above whatever the page pins to the bottom of the screen.

### C.7 Accessibility, motion, dark mode

- Every control is a real `<button>` / `<a>` / `<input>`, named by its text or an `aria-label`.
- Animations are skipped under `prefers-reduced-motion: reduce`.
- Dark mode is the app-wide inversion; colors that carry a meaning (primary and danger buttons,
  the floating "+", a selected chip, the switch) are inverted back to themselves.

### C.8 A page that changes layout while it is open

A window resized across the breakpoint (a tablet turned) swaps the two presentations of a page,
**with its container and its state kept**: no new request. What a page keeps below its container
does not survive the swap (the device cards of Matter and Airplay, `integration-devices.md` F). A
Leaflet map unmounted by that swap is removed with `removeMapWhenSettled`
(`utils/mapTileLayer.js`).

### C.9 Glass variant

The kit is made of opaque surfaces, for pages that sit on the gray of the app. A page that sits
on the **Horizon wallpaper** (the logged-out pages, [`auth.md`](auth.md), and the onboarding,
[`onboarding.md`](onboarding.md)) sets the global class `gladys-mobile-glass` on its shell, and
the same components are then the **frosted glass of the theme**: bars, groups, rows and fields
become glass surfaces, and the primary action is the ink pill of the Horizon buttons.

Only the material changes: sizes, targets, structure and behaviors are the ones above. A sheet or
a toast, rendered outside the shell, keeps the opaque surfaces of the kit.

## D. Pages

Each file owns the phone behavior of its pages.

| File | Pages |
| --- | --- |
| [`device-edit.md`](device-edit.md) | Editing a device (`components/device/UpdateDevice*.jsx`), shared by the integrations |
| [`house-and-rooms.md`](house-and-rooms.md) | Houses and rooms (`settings/settings-house`, `components/house/`) |
| [`settings-pages.md`](settings-pages.md) | Settings sub-pages: sessions, services, background jobs, backups, system, Open API keys |
| [`energy.md`](energy.md) | Energy monitoring: consumption, "My devices", contracts and the contract wizard |
| [`map-areas.md`](map-areas.md) | Zones of the map (`routes/map/NewArea.jsx`, `NewAreaMap.jsx`) |
| [`onboarding.md`](onboarding.md) | Onboarding (`routes/signup`), the five steps |
| [`auth.md`](auth.md) | The logged-out pages: sign-in, password recovery, keypad of an armed house, and the Gladys Plus sign-in, two-factor, e-mail and account pages |
| [`integration-devices.md`](integration-devices.md) | The "Devices" and "Discovery" tabs of the integrations (`components/integration/mobile/`): Matter, MQTT, Bluetooth, Airplay, LAN Manager, Enedis, Thermostat, external integrations, RTSP cameras, Zigbee2MQTT |
| [`server/services/zigbee2mqtt/docs/installation.md`](../../../server/services/zigbee2mqtt/docs/installation.md) M.3 and N.5 | The setup tab of Zigbee2MQTT: its installation wizard, its dashboard and their advanced settings |
