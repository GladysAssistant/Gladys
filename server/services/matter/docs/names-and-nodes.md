# Matter: readable names, node sheet and unavailable devices

> **Design document of the Matter integration — source of truth.** It specifies the readable
> default names Gladys gives to Matter devices (A), the status of the Matter nodes and the
> unavailable devices (B), the node API (C) and the settings tab of the integration (D). **Rule: a
> PR that changes the design or a contract described here modifies this file in the same diff; a
> bug fix or a small adjustment that changes neither leaves it alone.** It lives in the folder of
> the integration, open to the core team like its code (see "What belongs to an internal
> integration stays in its folder" in `AGENTS.md`).

## Context

The native Matter integration is one of the foundations of Gladys. An audit (Gladys 5.3.1,
matter.js 0.17.9, compared with Home Assistant) found three gaps in daily use:

- **Technical names.** A device was named `Vendor (Product) 1` and its features `OnOff - 1`: these
  names reached the dashboard and could only be fixed widget by widget.
- **A node list made for debugging.** A raw, untranslated tree of clusters, with no status,
  firmware, network or controllers.
- **No unavailable state.** An offline node, or a bridged device its bridge could not reach, kept
  showing its last value.

Out of scope: pairing over Bluetooth or by QR code, OTA updates, new device families, and an
unavailable state on the dashboard (B.5).

## A. Readable default names

### A.1 Naming hints

The server has no i18n: it gives hints, and the front builds the name in the language of the user,
like the Zigbee2mqtt pairing (`server/services/zigbee2mqtt/docs/pairing.md`, D.4). Every paired
device of `GET /api/v1/service/matter/paired-device` carries:

```json
"matter_naming": { "product": "Living room plug", "role": "outlet", "index": 2, "count": 2, "alone": false }
```

- **`product`**: the first filled label of the product the endpoint belongs to (`nodeLabel`,
  `productLabel`, `productName`, `vendorName`), or `null`. A bridged device is a product of its
  own, named after its own labels, for itself and its children; a bridged device without any label
  is named after the bridge, within the bridge.
- **`role`**: what the device is: the role of the first of its endpoints which has one, read from
  its Matter device types (an On/Off Plug-in Unit is an `outlet`, a Temperature Sensor is
  `temperature`). Utility device types (root node, bridged node, aggregator, power source) carry
  none; the electrical sensor only names an endpoint which declares nothing more specific.
- **`alone`**: the device is the only one named after its product. A device is a product (A.4), so
  it is alone unless bridged devices without any label of their own are named after the bridge.
- **`index` / `count`**: the rank of the device among the devices named after the same product
  sharing its role (without a role: the category of its first feature, which the front shows in its
  place), and how many share it.

The `name` of the paired device stays `Vendor (Product) number`: the fallback of a client that does
not read the hints.

### A.2 The name

| Case | Name |
| --- | --- |
| `alone` | the product: `Living room plug` |
| role known, `count > 1` | `Living room plug – Outlet 2` |
| role known, `count = 1` | `Office sensor – Humidity` |
| no role | the category of the first feature stands for the role; without one, the product and the index |
| no hints | the `name` of the server |

A feature is named after its type in the language of the user, else its category, else the name of
the server; two features of a device with the same name are numbered. Adding the device to Gladys
saves these names, never the hints.

### A.3 Updates keep the names

Updating a device already in Gladys, or replacing it with a re-paired one
(`docs/specs/energy-hierarchy.md`, F, Matter), keeps the name of the device and the names of its
features already in Gladys. A feature matches by `external_id`, or by the replaced `external_id`
on a replacement; only a feature new to Gladys gets a suggested name. Devices created before this
change are never renamed.

### A.4 One device per product

A Gladys device is a product, not a Matter endpoint: the node with all its endpoints outside its
bridged devices, or a bridged device with its own endpoints. A sensor measuring the temperature and
the humidity on two endpoints, or a remote with one endpoint per button, is one device; a bridge
stays one device per bridged device. A bridged device is an endpoint carrying
`BridgedDeviceBasicInformation`, or any child of an aggregator.

- The device is `matter:<nodeId>:<path>`: the path of the bridged device, or for the node the path
  of its first endpoint with features, so that a product with a single endpoint keeps the device it
  always had.
- A feature keeps the path of its endpoint (`matter:<nodeId>:<endpoint path>:<cluster>…`): its
  states are read, and its commands sent, on that endpoint.
- A product is published only when all its endpoints could be read. When an endpoint fails, the
  ones after it are not read: the product of the failing endpoint, and the product the endpoints not
  read belong to, are left out until the next refresh, since an update with part of its features
  would delete the others from its device. The products read in full are published (a bridged device
  that fails does not hide the bridged devices read before it), and the error goes up.
- The devices added before, one per endpoint, keep working as they are. The paired device of their
  product offers to regroup them. Once the user confirms, `POST /api/v1/service/matter/regroup`
  moves all their features to one of them, then the paired device is saved on it (A.3). The device
  kept is the one the paired device updates or replaces, else any of them; it keeps its name.
  - A feature moves with its id: its history, its selector (the scenes and the dashboards using it
    still work), its name and its settings follow. So do the energy contracts of its device.
  - The devices left empty are deleted. A scene acting on one of them as a whole, not on a feature,
    is not rewritten: it would act on the first switch or light of the product, like the scenes
    acting on the device kept. The confirmation asks to check these scenes.
  - A link between the energy features of two of these devices would become a derived link
    (`docs/specs/energy-hierarchy.md`, B): the feature hangs under the meter above them instead.
  - All or nothing, in one transaction. Nothing changes when a device is not the one the user
    confirmed anymore (`id` and `external_id`), is being deleted or migrated, when two of them hold
    the same feature (a device paired again, then added a second time), or when their energy
    contracts overlap.

## B. Node status and unavailable devices

### B.1 Status of a node

Gladys follows every node it knows, for as long as it knows it, from the events of matter.js: the
connection state gives the status, the data received gives the last contact. When matter.js gives
a new object for the same node (controller restarted by the nightly backup, node re-paired), the
former one is no longer followed. Stopping the controller, a reset or a decommission end it.

| matter.js `NodeStates` | `status` | Available |
| --- | --- | --- |
| 0 Connected | `connected` | yes |
| 2 Reconnecting | `reconnecting` | right after `connected`: yes for 30 s (`MATTER_NODE_UNAVAILABLE_GRACE_MS`), then no; otherwise no |
| 1 Disconnected | `disconnected` | no |
| 3 WaitingForDeviceDiscovery | `waiting-for-discovery` | right after `reconnecting` during the grace delay: yes until the delay ends; otherwise no |

The grace delay keeps a renewed subscription, or a short glitch, from making the devices blink
unavailable. It keeps running, without starting again, when matter.js stops reconnecting to wait for
the address of the node (its mDNS record expired during a reboot or a Wi-Fi roaming). It is only for
a node that was connected: matter.js creates every node reconnecting,
so a node unplugged for days is unavailable as soon as the controller starts, and a node coming back
from an outage stays unavailable until it answers.

`last_contact` is the last time the node was heard of while connected: it became connected, or sent
data. The values matter.js replays from its cache while the node is offline are no contact
(matter.js 0.17.9 declares `onlineAt` / `offlineAt` but never fills them).

The last contacts survive a restart of the controller (kept in memory) and of Gladys: they are
saved in the service variable `MATTER_LAST_CONTACTS` (`{ "<nodeId>": "<ISO date>" }`), read when the
controller starts, keeping only the nodes still commissioned. The variable is written when a node
is lost (connected → any other status), when a node is decommissioned, when the controller stops,
and every 5 minutes when a contact moved — never on each contact. A stop of Gladys does not stop
the services, so at most the last minutes of contact are lost. A decommission forgets the last
contact of the node; a reset deletes the variable.

### B.2 Bridged devices

The reachability of a bridged device is its `BridgedDeviceBasicInformation.reachable`, read when the
node is handled, then followed. A bridged device its bridge reports unreachable (`false`) is
unavailable, with its children; a missing value counts as reachable.

### B.3 Availability of a device

A Gladys device (`matter:<nodeId>:<devicePath>`) is unavailable:

- with reason `node-offline` when its node is not available;
- with reason `bridged-unreachable` when its path is, or is under, the path of an unreachable
  bridged device.

A command to a device its bridge reports unreachable is refused at once with an "unreachable"
error, which the command-failure toast of the dashboard shows
(`docs/specs/dashboard-flexible-layout-and-widgets.md`). A command to an offline node still tries to
reconnect it for a bounded time.

### B.4 WebSocket

Every change of status, of availability (end of the grace delay) or of reachability of a bridged
device sends to all the users:

```json
{
  "type": "matter.node-status-changed",
  "payload": {
    "node_id": "1",
    "status": "reconnecting",
    "available": false,
    "last_contact": "2026-11-24T10:00:00.000Z",
    "unreachable_device_paths": ["1:child_endpoint:3"]
  }
}
```

A contact alone (`last_contact` moving) sends nothing.

### B.5 What this does not cover

Gladys core has no notion of device availability. The dashboard keeps showing the last value of an
unavailable Matter device; only the Matter pages show it unavailable. A core contract (a runtime
flag on devices, a WebSocket message, a row of the devices widget) would need its own spec.

## C. API

All the routes are authenticated. `:node_id` must be digits (`400` otherwise).

| Route | Admin | Answer |
| --- | --- | --- |
| `GET /api/v1/service/matter/node` | no | The nodes (C.1). `with_gladys_devices=true` adds `gladys_devices` (`{ name, selector, external_id }`); `with_clusters=true` adds `devices`, the endpoint and cluster tree. Both flags accept the boolean of Gladys Plus too. |
| `GET /api/v1/service/matter/node/:node_id` | no | The sheet of a node (C.2); `404` for an unknown node. |
| `POST /api/v1/service/matter/node/:node_id/identify` | no | `{ success, identified_endpoints }`: every endpoint with an `Identify` cluster identifies itself for 15 s, except the bridged devices the bridge reports unreachable; an endpoint that does not answer does not stop the others, and `identified_endpoints` counts the ones which answered. `400` when the node has no `Identify` endpoint, an error when none answered. On a bridge, every reachable bridged device identifies itself. |
| `POST /api/v1/service/matter/node/:node_id/share` | yes | `{ success, manual_pairing_code, qr_pairing_code, expires_at, duration_seconds }`: an enhanced commissioning window of 15 minutes. A client counts down from `duration_seconds`, from the moment it receives the answer: its clock may differ from the one of Gladys. |
| `POST /api/v1/service/matter/node/:node_id/decommission` | yes | Unchanged. |

An error that is not a `400` / `404` is sent as an `Error500` with its message, so that it reaches
the user through Gladys Plus too.

### C.1 Node of the list

```json
{
  "node_id": "1",
  "name": "Living room plug",
  "is_connected": true,
  "status": "connected",
  "available": true,
  "last_contact": "…",
  "unreachable_device_paths": [],
  "network_type": "wifi",
  "node_information": {
    "vendor_name": "…",
    "product_name": "…",
    "product_id": 32768,
    "product_label": "…",
    "vendor_id": 65521,
    "node_label": "…",
    "software_version": "2.4.1"
  }
}
```

- `name` is `null` when the node publishes no label.
- `network_type` is `wifi`, `thread`, `ethernet` or `null`: the active interface first, then the
  operational one, then the supported one.
- The basic information is the one matter.js keeps up to date (a firmware updated since the
  pairing), over the one stored at the pairing.

### C.2 Sheet of a node

`status`, `available`, `since`, `last_contact`, plus:

- `live`: whether the node was asked. Live values are only read while the node is connected, all at
  once, each read bounded to 5 s; otherwise the sheet holds what matter.js keeps in cache. A client
  refreshing what it shows reads `GET /node`, which asks nothing to the nodes.
- `information`: vendor and product (names and ids), label, serial number, unique id, hardware and
  firmware versions.
- `network`: `type`, `power_source` (`battery`, `mains`, `null`), `rssi` (Wi-Fi: the RSSI of the
  node; Thread: its best link, the parent first) and `signal_quality` (`excellent`, `good`, `fair`,
  `weak`), `thread_role`, `thread_channel`, and the `ip_addresses` of the
  operational interfaces. `rssi` and `signal_quality` are `null` while the node is offline: matter.js
  keeps the last signal in its cache without its date, and it would pass for the current one.
- `controllers`: the fabrics of the node, read without fabric filtering, as `{ fabric_index, label,
  vendor_id, vendor_name, is_gladys }`; `vendor_name` names the main ecosystems by their vendor id.
  `null` while the node is offline: the fabrics are always read from the node.
- `gladys_devices`: `{ name, selector, device_path, available, unavailable_reason }`;
  `bridged_devices`: `{ path, name, reachable }`.
- `capabilities`: `identify` (an endpoint has `Identify`) and `share` (the root endpoint has
  `AdministratorCommissioning`).

## D. Front

- **Devices tab.** A device made unavailable by its node or its bridge says so, live, with the
  reason. The status of the nodes comes from `GET /node`, then follows `matter.node-status-changed`;
  a message received while the list loads wins over its answer. On a phone:
  `docs/specs/mobile-pages/integration-devices.md`, E.
- **Settings tab.** One row per node, with its status. A row opens the sheet of the node, live, with
  the actions: identify, share with another app (admin) and remove (admin: the decommission, the
  Gladys devices of the node deleted too if the user asks).
- **Expert mode.** The endpoint and cluster tree and its JSON export, behind a switch the browser
  remembers.
