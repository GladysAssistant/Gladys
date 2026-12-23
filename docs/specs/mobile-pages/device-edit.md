# Editing a device on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

`components/device/UpdateDevice.jsx` is the page of a device for the integrations that have one
(Zigbee2mqtt, Tasmota, Tuya, eWeLink, MELCloud, Xiaomi, Bluetooth, Broadlink). On a phone it was
one card per feature, with "Save" at the very end.

What people come to do there: **rename** the device or one of its features, **move it to another
room**, and **choose which features keep their history**.

## B. The page (< 768 px)

- **A focus page** (README C.1), titled with the device name. The chrome of the integration page
  around it gives way while a focus page is shown on a phone, for every integration.
- **Where "back" leads.** The devices list links to the device with `?from=devices`: the page
  then goes back to **the devices list**, otherwise to the page of its integration. This holds
  from 768 px too.
- **The device**: its name, its room, and its refresh frequency when the device is polled.
- **"Add to a dashboard"**, for a device already saved: it opens "Where to add it?"
  (`dashboard-flexible-layout-and-widgets.md` A.3.2) and adds the device's main features to a
  "devices" widget of the chosen dashboard, saved at once. The desktop card carries the same
  action. It is not part of the device's own save.
- **The features**: one row per feature — its name, its type and unit, and whether its history is
  kept. A tap opens its sheet (C).
- **Bottom bar and leave guard** (README C.4): unsaved changes and **Save**, a failed save shown
  in the bar, the guard on the back control and on the system "back". A link of the page (the
  footnotes link to the System page) leaves through the same guard.
- A device that does not exist (or belongs to another integration) says so; the back control
  still works.
- **The saved version outlives a change of layout** (README C.8): it is kept by `UpdateDevice`,
  which stays mounted when the phone layout and the card are swapped, so edits made meanwhile are
  still unsaved changes.

## C. The sheet of a feature

Tapping a row opens the feature in a sheet closed with **OK** (the changes are kept in the page,
saved with the device):

- its **name**;
- its **category**, only where the desktop card offers it (the integration allows it, and the
  current category is one of the compatible ones: light / switch, shutter / curtain);
- its **unit**, when its category and type have several;
- **Keep the history**: a switch, with the size of the history. Not shown for a music feature (the
  core never keeps its history);
- its **external id**: a value to read and select, not a disabled field.

When an integration lets features be edited (`allowModifyFeatures`), the sheet also holds the
minimum and maximum, an editable external id and "Delete the feature", and the page an
"Add a feature" button.

## D. What does not change

- From 768 px: the card and its feature cards, as before.
- The container (`components/device/index.js`), the Broadlink page that renders `UpdateDevice`
  itself, the payload of the save and the rules on the external id: the phone layout calls the
  same `updateDeviceProperty` / `updateFeatureProperty` / `saveDevice`.
- **MQTT is not covered.** The MQTT integration has its own device editor
  (`routes/integration/all/mqtt/device-page/setup/`) and does not render `UpdateDevice`: on a
  phone it keeps its desktop layout for now.
