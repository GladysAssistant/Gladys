# The "Devices" and "Discovery" tabs of an integration on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

Every integration that manages devices has a "Devices" tab and, most of the time, a "Discovery"
tab (`front/src/routes/integration/all/<integration>/`). They were a desktop grid: one card per
device holding its name, its room, its features, its parameters and its buttons. On a phone the
cards stack into pages of repeated fields, and "Delete" deleted on a single tap.

What people come to do there: **find a device, rename it or move it to another room, delete it**
— and on the discovery tab, **scan and add what was found**.

This file covers the integrations below. The other ones keep their desktop grid on a phone until
they are moved to the same layout, **with the components of section B** — and are then added to
this table.

| Integration           | Devices                                         | Discovery                                      |
| --------------------- | ----------------------------------------------- | ---------------------------------------------- |
| Matter                | `matter/MatterDevices.jsx`                      | `matter/MatterDiscoverPage.jsx` (pairing code) |
| MQTT                  | `mqtt/device-page`                              | `mqtt/discovery-page`                          |
| Bluetooth             | `bluetooth/device-page`                         | `bluetooth/setup-page`                         |
| Airplay               | `airplay/device-page`                           | `airplay/discover-page`                        |
| LAN Manager           | `lan-manager/device-page`                       | `lan-manager/discover-page`                    |
| Enedis                | `enedis-gateway/UsagePoints.jsx` ("My meters")  | —                                              |
| Thermostat            | `thermostat/device-page`                        | —                                              |
| External integrations | `external-integration/device-page`              | `external-integration/discover-page`           |
| RTSP cameras          | `rtsp-camera/RtspCamera.jsx` (one page, no tab) | —                                              |
| Zigbee2MQTT           | `zigbee2mqtt/device-page`                       | `zigbee2mqtt/discover-page` (pair a device)    |

## B. The pattern (< 768 px)

These are **list pages** (README C.1): they keep the app's top bar, the title of the integration
and its tabs. Only the content of the tab changes: **one row per device, opening a sheet that
holds what the desktop card of the device holds** (README C.2 and C.5).

The shared components are in `front/src/components/integration/mobile/`:

- `MobileIntegrationTab`: the content of a tab. It owns the toast of the tab (a row that just
  deleted or added its device is gone from the list when its request is over) and the floating
  "+" of an integration whose devices are created by hand (MQTT, Thermostat, cameras).
- `MobileListToolbar`: the search, the sort order as one button that flips it, and the actions
  of the list. They call the handlers of the desktop header with the same event: a phone list has
  no request of its own.
- `MobileDeviceItem`: the row of a device and its sheet (C and D).
- `MobileListLoader`, `MobileWaitingNotice`, `MobileTextNotice`, `MobileProgress`, `BatteryPill`:
  the small pieces a tab needs (a list loading, a scan running, an explanation of the desktop
  card, a progress, a battery).

**One logic, two layouts** (README B). The container of each tab is unchanged; the component that
rendered the card of a device (`MatterDeviceBox`, `BluetoothDevice`, `DiscoveredBox`…) keeps its
state and its handlers and renders a `MobileDeviceItem` instead of its card when it gets
`isMobile`. Nothing is requested, validated or posted differently. The only changes to that logic
are what the sheet needs to tell how a request ended and to undo a change:

- the handlers that save, add or delete **resolve to `false` when the request failed**, and when
  nothing was requested (a discovered device that a live update removed from the list meanwhile);
- a device with too many states to delete at once is told apart from an error by every card, and
  passed to the sheet as `deleteScheduled` (D);
- a Matter replacement that fails leaves the paired device as it was published;
- a handler that changes a field of a device kept in the state of a component builds it from the
  previous state: two changes in a row must not overwrite each other.

**Order of a tab**: what blocks or warns about a state first (the integration is disabled, an
error), then the action of the page or the toolbar, then the list. A permanent explanation of the
desktop card comes after the list: the devices are what one comes for. An empty list says so and
leads to the next step when there is one (the discovery tab, the pairing form).

## C. The row

An icon, the **name** of the device, then one line: its room on a "Devices" tab, what identifies
it on a "Discovery" tab (model, manufacturer, address). Under them, **what the desktop card shows
as badges, as pills with their word** — never the color alone: already in Gladys, to update, not
supported, disconnected, the battery level, the transport of a device of an external
integration. The whole row is the target.

## D. The sheet of a device

Titled with the name of the device, it holds what the desktop card holds:

- the pills of the row, and **what a badge says in a tooltip on the desktop card, written out**
  (a touch screen has no tooltip);
- **Name** and **Room**, where the desktop card has them, and what the integration adds to the
  card (the "keep the history" switches of an external integration, the progress of an Enedis
  synchronization);
- its features and its technical details (external id, model, addresses, parameters), read-only;
- **the buttons**, one under the other: **Save** on a "Devices" tab (disabled while nothing
  changed), the action of a discovered device (add, update, connect — a device that cannot be
  added says why on a disabled button), **Edit** when the integration has an edit page for the
  device, another request of the card (a connection test), and **Delete**, always last. An action
  that needs a confirmation (`primaryAction.confirm`) asks first in a sheet over this one;
- what the integration offers besides the action (`footer`: reporting a Zigbee2MQTT device),
  after the buttons.

While a request runs, the other buttons **and the fields of the sheet** are disabled: what would
be typed after "Save" is not in the request. A success closes the sheet and shows a toast, unless
its result shows in the sheet (the image of a connection test).

**A failure stays where the thumb is**: the sheet stays open and the error shows right above the
buttons — the sentence of the desktop card when it has one, a generic one otherwise. A save that
fails is always said.

**Nothing is deleted on a single tap.** "Delete" opens a confirmation naming the device and what
goes with it (its history; the scenes and the dashboards that use it). A refusal shows in the
confirmation, which stays open.

**A device with too many states to delete at once is not a refusal**: Gladys purges its history
in the background, then deletes the device on its own, in one "Device deletion" job
(`device.destroyAfterStatesPurge`). The sheet says so, with the link to the jobs, and its fields
and buttons are disabled — nothing is saved or deleted again on a device that is going away. The
deletion is bound to the device as it was when asked (a device paired again in place meanwhile is
kept) and is kept in memory: a restart of Gladys drops it.

**On a wider screen too, and in every integration.** The "Delete" button of a device card is a
`DeleteDeviceButton` (`front/src/components/device/DeleteDeviceButton.jsx`) — in the integrations
of A and in the ones that keep their desktop grid on a phone: it opens the same confirmation, as
a centered dialog. Confirming calls the delete handler of the card, which **says the outcome
itself, on the card**: a deletion that goes on in the background, or one that failed — after a
confirmation, a deletion that fails never looks like nothing happened. A card whose device was
never saved (no `created_at`) holds no history: it is removed without a question. Thermostat
keeps the inline question of its card.

The question is about one device, and one confirmation is one deletion:

- every list of device cards gives its cards a **stable key** (the `id`, the `external_id` or the
  `selector` of the device), so a card, its dialog and its messages stay with their device when
  the list changes;
- a dialog left open while its device leaves the list closes instead of confirming for another
  device;
- a second click while the handler runs does nothing;
- a deleted device is removed from its list by its identity, in the list as it is when the
  request ends, not by the index it had when the request left.

**Nothing is lost silently.** The changes made in the sheet live in the state of the card, as on
a wider screen. Closing a "Devices" sheet with unsaved changes — by any way, the system "back"
included — asks: save and close, close without saving (the fields go back to what they were), or
keep editing. "Edit" asks the same question before it leads to the edit page. A discovery sheet
does not ask: what was typed stays with the device in the list, as on the card, until it is
added.

**Leaving for another page from a sheet** ("Edit", "Connect in Gladys") replaces the history
entry of the sheet: one "back" from that page returns to the list.

## E. Per integration

Only what differs from B, C and D.

### Matter

- **Devices.** The paired devices not added to Gladys come first, as on the card; the sheet of
  each says why it is there and holds the matching action: add, update, or replace the existing
  device. An update is titled with the name of the Gladys device it updates
  (`energy-hierarchy.md`, F, Matter). A disconnected node shows on its devices.
- **Add a device.** The pairing form of the desktop page: the pairing code and its button. A
  pairing can take minutes: the page says it is waiting.

### MQTT

- **Devices.** Grouped by room, as on the list. A device has no field in its sheet: **Edit**
  leads to the MQTT device editor, which keeps its desktop layout (`device-edit.md` D). The
  creation is the floating "+".
- **Discovery.** The devices are pushed live. A device that exposes nothing Gladys handles is
  "Not supported": its sheet says so and has no action.

### Bluetooth

- **Devices.** "Edit" leads to the device page (`device-edit.md`).
- **Discovery.** The scan is the button of the page, and says that it stops the scan while one
  runs. The sheet of a peripheral leads to its configuration page; a peripheral managed by
  another service says which one.

### Airplay

- **Discovery.** The scan is the button of the page; a device found is added from its sheet, as
  on the card.

### LAN Manager

- **Discovery.** The scan is the button of the page. A device needs a name to be added, as on
  the card.

### Enedis — "My meters"

The synchronization with Gladys Plus is the button of the page. One row per meter, with the
progress of its synchronization; its sheet holds the save, the update of a meter that misses its
features, and the deletion — confirmed, on every screen size.

### Thermostat

One row per thermostat, with what it is set to in the words of the card. Its sheet holds "Edit"
(the thermostat form) and "Delete", whose confirmation is the sheet of D instead of the inline
question of the card. The creation is the floating "+".

### RTSP cameras

The integration has one page and no "Discovery": a camera is created by hand, in the list.

- **The sheet** holds the fields of the card: name, room, refresh frequency, URL of the stream
  and rotation of the image, all counted in the unsaved changes. **A camera needs a name to be
  saved.**
- **Test connection** is a button of the sheet. It posts the camera as the sheet shows it, saved
  or not, and the sheet stays open on the image the camera answered — or on the reason the server
  gave (the `message` of the API error).
- **"+"** adds a camera to the list **and opens its sheet**. That camera only exists in the page
  until it is saved: closing its sheet without saving takes it out of the list.
- **A search or another sort order keeps the cameras that were never saved**, on every screen
  size. They are not kept when the page is opened again.

### External integrations

- **Devices.** The devices per transport as pills, above the list. The sheet adds one **"keep
  the history" switch per feature** that can be historized, counted in the unsaved changes.
- **Discovery.** The scan is the button of the page. "Hide devices already added" is a switch
  row, the same preference as the switch of the card (on by default, remembered by the browser);
  the empty states are the card's: everything hidden, a search matching only hidden devices, or
  nothing matching. The error of a device that could not be created is the one of the card, with
  the rejected fields.

### Zigbee2MQTT

- **Both tabs.** The state of Zigbee2MQTT comes first, in the words of the desktop banner: it
  does not answer, Gladys does not reach the broker, or it is **not installed** — then the way
  to install it is the only thing shown. The notice that the address of the Zigbee2MQTT interface
  is not set comes after the list: it blocks nothing on the tab.
- **Devices.** The sheet links to the device in the Zigbee2MQTT interface when its address is
  known. "Edit" leads to the device page (`device-edit.md`).
- **Discover.** **"Pair a device" is the button of the page**: it opens the pairing window on a
  screen of its own (`server/services/zigbee2mqtt/docs/pairing.md`, D.1). It is disabled when
  Zigbee2MQTT does not answer, Gladys does not reach the broker, or it is not installed. The tab
  itself lists the devices of the network not in Gladys yet and those to update. A device Zigbee2MQTT supports of
  which Gladys only uses the battery or the signal is added all the same, and its sheet offers to
  suggest the device on the Gladys forum; with nothing but a battery it is "Not supported". The
  devices Zigbee2MQTT does not support are in a section of their own after the list
  (`server/services/zigbee2mqtt/docs/pairing.md`, E): one with generic features is added after a
  confirmation, the others only offer to report them.

## F. What does not change

- From 768 px (a tablet, a desktop): the cards, as before — except that their "Delete" asks
  first (D).
- The containers, the requests and their payloads, the websocket updates.
- The pages these tabs lead to: the MQTT device editor, the Bluetooth peripheral configuration
  and the thermostat form keep their layout; the Bluetooth and Zigbee2MQTT device pages are the
  phone page of `device-edit.md`.
- The other tabs of these integrations (settings, setup, debug, schedules…).

A window resized across the breakpoint swaps the rows and the cards without a new request
(README C.8), and what was typed in a sheet is in the card: the lists and their unsaved changes
live in the container of the tab. Matter and Airplay are the exception — the name and the room
being typed live in the card of the device itself: an unsaved change there does not survive the
swap.
