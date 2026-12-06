# Zigbee2mqtt installation in the background

> **Living specification — source of truth.** This document specifies how Gladys installs and updates
> the Zigbee2mqtt and MQTT broker containers: the `installation` and `prefetch` of the status, the
> `zigbee2mqtt.install-progress` WebSocket message, the setup and prefetch routes and their 409, the
> installation job, the image downloads, the update at start-up, the USB dongle (K), the setup wizard
> of a first installation (M) and the dashboard of a configured one (N). **Rule: a PR that changes
> the design or a contract described here modifies this file in the same diff; a bug fix or a small
> adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`). One
> exception: a route or a WebSocket message of the integration that only its own pages read. A PR
> that adds or changes one leaves this file alone and says what moved in its description (see "What
> belongs to an internal integration stays in its folder" in `AGENTS.md`).
>
> Status: **implemented** (PR #3351; USB dongle, K: PR #3395; setup wizard, M, stop / start /
> restart, E.4, and dashboard, N: PR #3402).

## A. Context

`POST /api/v1/service/zigbee2mqtt/setup` used to run the whole installation inside the request:
through Gladys Plus, a first installation on a Raspberry Pi outlasted the gateway timeout, and the
user got an error while the installation went on, with no progress shown. An image update at
start-up removed the running containers before downloading the new images: no Zigbee during the
download, and none until the next start when the download failed.

The design (from the
[Zigbee2mqtt audit](https://community.gladysassistant.com/t/zigbee2mqtt-un-audit-pour-devenir-plus-simple-que-home-assistant/11498)):

- the setup answers at once and the installation runs in a job, followed through the status and a
  WebSocket message;
- both images download in parallel, possibly before the setup is saved (prefetch);
- the broker starts once, already configured;
- an update downloads before it removes anything, and keeps the running containers when the
  download fails;
- the USB dongle is stored by a path that survives a change of port, checked when saved and watched
  afterwards;
- a first installation goes through a wizard, a configured one shows a dashboard: the user never
  needs the logs or the Zigbee2mqtt interface to know what happens and what to do.

## B. `status.installation`

`GET /api/v1/service/zigbee2mqtt/status` and the `zigbee2mqtt.status-change` message carry
`installation` and `prefetch` (C). An installation follows one init up to the first answer of
Zigbee2mqtt. It lives in memory only: `idle` after a restart of Gladys.

| Field        | Type                                                 | Meaning                                                  |
| ------------ | ---------------------------------------------------- | -------------------------------------------------------- |
| `state`      | `idle` \| `running` \| `done` \| `failed`            | `INSTALLATION_STATE`                                     |
| `kind`       | `install` \| `switch` \| `update` \| `start` \| null | `INSTALLATION_KIND`, `null` when idle (B.1)              |
| `phases`     | `[{ key, state, progress }]`                         | the five phases, in order (B.2); `[]` when idle          |
| `progress`   | integer 0–100                                        | weighted progress of the phases (B.2)                    |
| `error`      | `{ code, message }` \| null                          | why it failed (B.4)                                      |
| `durationMs` | number \| null                                       | from its start to its outcome; `null` while idle/running |

### B.1 Kinds

| Kind      | Launched by                                                                                          | When                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `switch`  | `POST /setup`                                                                                        | a coordinator is stored and the setup saves another one. The coordinator is the URL in network mode, the USB dongle otherwise (its port and its link are the same dongle, K.2): a change of mode is a switch |
| `install` | `POST /setup`                                                                                        | any other setup: first one, the same coordinator saved again after a failure, another setting changed                                                                                |
| `update`  | an init outside an installation (start of the service, `POST /connect`, the watch of the dongle K.3) | a container of ours exists whose stored version (`DOCKER_MQTT_VERSION`, `DOCKER_Z2M_VERSION`) is set and differs from `DEFAULT` (G)                                                  |
| `start`   | `POST /run/start`                                                                                    | the user starts Zigbee2mqtt again after a stop (E.4): an init as at the start of Gladys; an update waiting for its images (G) runs then                                              |

Only `install`, `switch` and `start` run in a job (E.2).

### B.2 Phases and progress

| Key (`INSTALLATION_PHASE`) | Weight | `running`                                          | `done`                                          | `skipped`                                 |
| -------------------------- | ------ | -------------------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| `pull_z2m`                 | 50     | the Zigbee2mqtt image downloads (phase `progress`) | downloaded                                      | image on the machine, or container kept   |
| `pull_mqtt`                | 10     | the broker image downloads (phase `progress`)      | downloaded                                      | image on the machine, or container kept   |
| `start_mqtt`               | 10     | the broker container is created or started         | the broker answers (H)                          | the broker already runs                   |
| `start_z2m`                | 10     | the Zigbee2mqtt container is created or restarted  | Docker restarted it                             | it runs and its configuration is the same |
| `connect_adapter`          | 20     | waiting for Zigbee2mqtt to answer the health check | it answered (external broker: Gladys connected) | —                                         |

Phase states (`INSTALLATION_PHASE_STATE`): `pending`, `running`, `done`, `skipped`, `failed`.

- Only the downloads move a phase `progress` between 0 and 100 (each layer counts for its size, half
  for its download, half for its extraction). `done` and `skipped` set it to 100. It never goes
  backwards.
- `installation.progress = floor(Σ weight × phase.progress / 100)`, never lower than its last value.
- `skipped` only applies to a `pending` phase: a phase run again (ezsp fallback) keeps its state.
- Success: `pending` phases become `skipped`, `running` ones `done`, `progress` 100.
- Failure: the `running` phases become `failed`, unless a download already failed on its own (F):
  the other running phases then go back to `pending`.

### B.3 Lifecycle

Starting an installation sets `running` with every phase `pending`, and is refused (`ConflictError`)
when one already runs. Its end sets `done` or `failed` and `durationMs`; the stop of the service
waits for it (I).

| Event                                        | `done`         | `failed`       |
| -------------------------------------------- | -------------- | -------------- |
| next installation                            | replaced       | replaced       |
| Zigbee2mqtt answers the health check         | kept           | cleared → idle |
| integration disabled (`disconnect`) or reset | cleared → idle | cleared → idle |
| restart of Gladys                            | idle           | idle           |

A failure stops describing Zigbee2mqtt once it answers.

### B.4 Error

`error` is `{ code, message }`: a known `code` with `message: null`, or `code: null` with the raw
message. The setup page translates the code.

| `code`                                                                                         | When                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NO_ANSWER`                                                                                    | Zigbee2mqtt did not answer within its startup window (2 min) and its logs told nothing. An ezsp fallback restarts it and opens a new window                      |
| `DONGLE_NOT_FOUND`                                                                             | local broker and no usable coordinator (the configured USB dongle is not plugged in): nothing is started. `POST /setup` refuses such a dongle before (K.2)       |
| `NOT_ENOUGH_DISK_SPACE`                                                                        | a missing image does not fit in the free disk space (F)                                                                                                          |
| `EZSP_PROTOCOL_VERSION`, `ADAPTER_UNREACHABLE`, `ADAPTER_NO_RESPONSE`, `INVALID_CONFIGURATION` | the logs of the new run of Zigbee2mqtt tell why it does not start; `code: null` with the last logged error otherwise                                             |
| `BAD_CREDENTIALS`, `NOT_AUTHORIZED`, `BROKER_UNREACHABLE`                                      | `MQTT_CONNECTION_ERROR`: the broker refuses Gladys; with an external broker, also out of reach, or Gladys not connected to it by the end of the window          |
| `SYSTEM_NOT_RUNNING_DOCKER`, `DOCKER_BAD_NETWORK`                                              | local broker, Gladys not in Docker or not on the host network (`PlatformNotCompatible`)                                                                          |
| `null`                                                                                         | anything else, with its message: Docker error, a container name taken by a container that is not ours, broker silent for 30 s (H), stalled download (F), failed save |

`INSTALLATION_ERROR` holds the first three, the codes without a source of their own.

## C. `status.prefetch`

The download of the missing images before the setup is saved, so that the installation does not wait
for them. In memory only.

| Field         | Type                                      | Meaning                                                                                                       |
| ------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `state`       | `idle` \| `running` \| `done` \| `failed` | same values as the installation                                                                               |
| `progress`    | integer 0–100                             | the downloads of the missing images, each weighted by `IMAGE_SIZE_IN_BYTES`; never backwards                  |
| `freeBytes`   | number \| null                            | available bytes of `/` in the Gladys container (`df`); `null` before the check or without `df`                |
| `neededBytes` | number \| null                            | sizes of the missing images + `DISK_SPACE_MARGIN_IN_BYTES`; `0` when none is missing; `null` before the check |
| `error`       | `{ code, message }` \| null               | as in B.4: `NOT_ENOUGH_DISK_SPACE`, or the error of a download                                                |

- A `running` or `done` prefetch is returned as is; an `idle` or `failed` one starts again.
- No image missing: `done`. Free space known and below `neededBytes`: `failed` with
  `NOT_ENOUGH_DISK_SPACE`, nothing downloaded. Otherwise the downloads run in the background, then
  set `done` or `failed`.
- The request is answered once the disk space is checked, without waiting for the downloads.
- A reset sets a `done` or `failed` prefetch back to `idle`; a running one goes on.

## D. WebSocket message `zigbee2mqtt.install-progress`

`WEBSOCKET_MESSAGE_TYPES.ZIGBEE2MQTT.INSTALL_PROGRESS`, sent to every connected user, and through
Gladys Plus. Payload `{ installation, prefetch }`, as in B and C.

- At most one message every 500 ms; the last state is always sent.
- Only when `{ installation, prefetch }` changed since the last message sent.
- Disconnect and reset send a waiting message at once: no timer outlives the integration.
- The installation job follows `installation.progress` at the same pace (E.2).

`zigbee2mqtt.status-change` carries both fields too, as part of the status. A client that reads the
status over HTTP keeps the `installation` and `prefetch` of a message received during the request.

## E. Routes and job

### E.1 Routes

Under `/api/v1/service/zigbee2mqtt/`. A refusal while busy (I) answers 409 with the generic body of
Gladys, `{ status: 409, code: 'CONFLICT', error }`, whose message is
`cannot <action> while an installation is running` or
`cannot <action> while the integration is busy`.

| Route               | Access        | Behavior                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /setup`       | admin         | validates (400), 409 when busy, 400 `DONGLE_NOT_FOUND` when its USB dongle is not plugged in (K.2); starts the installation (`install` or `switch`), saves the variables (the dongle by its stable path, K.1), launches the job without waiting and answers the saved setup (as `GET /setup`). A variable missing from the setup keeps its stored value. A failed save fails the installation and the request. A switch between the local broker and an external one erases the settings of the other mode that the setup does not send (limits in L) |
| `POST /prefetch`    | admin         | starts the prefetch (C) and answers it once the disk space is checked. Never refused; its downloads are shared with an installation                                                                                                                                                                                                                                                                  |
| `POST /connect`     | authenticated | 409 when busy, then runs init inside the request (L); may start an `update` (G)                                                                                                                                                                                                                                                                                                                      |
| `POST /disconnect`  | authenticated | 409 when busy, then disables the integration                                                                                                                                                                                                                                                                                                                                                         |
| `POST /run/stop`    | admin         | 409 when busy; stops Zigbee2mqtt until it is started again (E.4). Under `run/` because `POST /start` and `POST /stop` are the routes of the core that start and stop the service (Settings > Services)                                                                                                                                                                                               |
| `POST /run/start`   | admin         | 409 when busy (an init running included), 400 when nothing is set up (`configured` false); forgets the stop and launches a `start` installation without waiting (E.4)                                                                                                                                                                                                                               |
| `POST /run/restart` | admin         | 409 when busy, 400 when stopped; restarts Zigbee2mqtt, or starts it again (`start`) when a restart cannot bring it back (E.4)                                                                                                                                                                                                                                                                        |
| `POST /reset`       | admin         | 409 when busy, then resets the integration                                                                                                                                                                                                                                                                                                                                                           |
| `POST /mqtt/start`  | authenticated | 409 when busy; 400 while stopped by the user (E.4), or when the MQTT accounts were never generated (no setup saved)                                                                                                                                                                                                                                                                                  |
| `POST /z2m/start`   | authenticated | 409 when busy; 400 while stopped by the user (E.4), or when no coordinator of the adapter mode is configured                                                                                                                                                                                                                                                                                         |
| `GET /status`       | authenticated | carries `installation`, `prefetch` and the fields of E.3                                                                                                                                                                                                                                                                                                                                             |
| `GET /adapter`      | authenticated | the coordinator models, each with how the wizard shows it (E.3)                                                                                                                                                                                                                                                                                                                                      |
| `POST /permit_join` | authenticated | body `{ value }` (boolean, optional): `true` allows new devices to join for 254 s, `false` forbids it, no value toggles; another value → 400; without a connection to the broker → 400 `SERVICE_NOT_CONFIGURED`; Zigbee2mqtt not answering the health check → 400 `ZIGBEE2MQTT_NOT_ANSWERING`. It only publishes the request: what Zigbee2mqtt answers is broadcast as `zigbee2mqtt.permit-join` ([zigbee2mqtt-pairing.md](./zigbee2mqtt-pairing.md), B), never the request itself |

### E.2 Job

`service-zigbee2mqtt-install` (`JOB_TYPES.SERVICE_ZIGBEE2MQTT_INSTALL`, in Settings > Tasks): an init,
then the wait for Zigbee2mqtt. Its progress is `installation.progress`. It succeeds when Zigbee2mqtt
answers, or with an external broker as soon as Gladys is connected to it, and fails with the error
of the installation. A job that fails to start fails the installation with its error. An `update`
has no job.

### E.3 For the wizard and the dashboard

Fields of the status:

| Field                    | Meaning                                                                                                                                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setupPending`           | a first setup is not finished (M.1): set by a `POST /setup` saved while nothing was configured (variable `Z2M_SETUP_PENDING`), cleared once Zigbee2mqtt answers the health check and by `reset`                                                                                                       |
| `stopped`, `stoppedAt`   | the user stopped Zigbee2mqtt (E.4), and when                                                                                                                                                                                                                                                         |
| `updatePending`          | an update waits for its images (G)                                                                                                                                                                                                                                                                   |
| `serviceStarted`         | the service is started: false while Gladys has not started it yet and once it is stopped in Settings > Services, the only place that starts it. Until it is true, `POST /setup`, `/connect`, `/mqtt/start`, `/z2m/start`, `/run/start` and `/run/restart` are refused (400): the wizard and the dashboard send the user to Settings > Services |
| `configured`             | a USB dongle or a network coordinator is saved, or the broker of a Zigbee2mqtt that runs elsewhere: set by init from the saved configuration and by `POST /setup` once saved, false after `reset`, kept by `disconnect`; `null` (unknown) until init checked Docker and read the configuration. The other tabs tell "not installed" (M.4) only when it is `false` |
| `z2mVersion`             | the `version` of the last `bridge/info` when it has the form Zigbee2mqtt publishes (`2.6.1`, `2.6.1-dev`), `null` otherwise: anyone who can publish on the broker writes it, so it is validated and only ever shown as text                                                                           |
| `deviceCount`            | the number of devices of the last `bridge/devices` (unsupported ones included, the coordinator excluded); `null` until Zigbee2mqtt tells them, and again after init, `disconnect` or `reset`. A change sends a status                                                                                  |
| `networkModeValid`       | true only once init checked the host network of Docker, with an external broker too                                                                                                                                                                                                                 |

`bridge/info` also tells whether joining is permitted: a change sends `zigbee2mqtt.permit-join`
(`{ allowed, remainingSeconds }`, [zigbee2mqtt-pairing.md](./zigbee2mqtt-pairing.md), B).

**Coordinator models.** `GET /adapter` gives each model of the list (`{ label, configKey }`, the
label being what the setup stores) its `brand`, `displayName` (commercial name, the label when there
is none), `modelCode` (printed on the dongle), `image` (name of its photo on
`https://www.zigbee2mqtt.io/images/devices/<image>.png`, or `null`) and `aliases` (searched words).
Each label is listed once. A `(legacy ezsp)` model is shown as its base model. `GET /usb/port` does
not change: the front finds the recognized `adapter` of a port in this list by its label.

### E.4 Stop, start and restart (dashboard)

- **Stop.** Remembered in the variable `Z2M_STOPPED` (its date, `stoppedAt`), saved first. Gladys
  disconnects from the broker (backup, watch of the dongle, health check and last installation
  stopped too, as `disconnect` does); our containers get the restart policy `no` (Docker would
  start a container of policy `always` again when the machine restarts) and are stopped, Zigbee2mqtt
  first, and **kept**. From then on Gladys tells neither Zigbee2mqtt answering nor starting, and
  joining is told closed. With an external broker, Gladys only disconnects. While `Z2M_STOPPED`
  exists, an init (start of Gladys, Settings > Services) starts and watches nothing; `POST
  /z2m/start` and `POST /mqtt/start` are refused (400), and a command to a device is refused (400
  `SERVICE_NOT_CONFIGURED`).
- **Start.** Refused while busy, then when nothing is set up. It forgets the stop (variable
  destroyed, restart policy `always` again) and runs a `start` installation (B.1), followed on the
  page. A setup saved while stopped forgets the stop too. Reset destroys the variable.
- **Restart.** Restarts the Zigbee2mqtt container the way an installation does (startup window of
  2 min, logs of the new run read for its error); the broker is restarted first when Gladys is not
  connected to it. Once Docker restarted it, the failure it retried is forgotten. A restart that
  Docker refuses changes nothing. When a restart cannot bring Zigbee2mqtt back (Gladys has no client
  of the broker, or a container of ours is missing), it is a `start` installation instead.
- **Runs.** The error read from the logs of a run that was replaced or stopped never shows on the
  new run or on a stopped Zigbee2mqtt.
- **Without Docker** (an external broker only): there is no container of ours, so a stop only
  disconnects, a start or a reset go on without containers, and a restart is a start.

## F. Image downloads

`IMAGES` lists the image of each container descriptor (`koenkk/zigbee2mqtt:2.14.2`,
`eclipse-mosquitto:2.0.15`). `IMAGE_SIZE_IN_BYTES` gives the size on disk of each one, measured
again when a descriptor changes its image.

- **Present: nothing to do.** Checked first, so that no registry is needed: an installation whose
  images are there works offline.
- **One download per image**, in parallel. The installation and the prefetch wait for the same
  download, and both follow its progress.
- **Disk check before each download**: refused with `NOT_ENOUGH_DISK_SPACE` when the available space
  is below `IMAGE_SIZE_IN_BYTES[image]` + `DISK_SPACE_MARGIN_IN_BYTES` (500 MB kept for the
  databases of Gladys). Downloaded anyway when the free space is unknown. A download that fails on
  Docker's `no space left on device` fails with the same code.
- **Other versions removed when the space lacks.** Before refusing, the other tags of the same
  repository (`koenkk/zigbee2mqtt:*`, `eclipse-mosquitto:*`) are removed, never forced, then the
  space is measured again. An image that a container uses stays. Best effort. The prefetch only
  measures: the installation removes them as it downloads.
- **Stall timeout.** A download is given up after 5 min without progress.
- **First failure wins.** The downloads reject at the first failure, the other one going on. During
  the init that saw it fail, a container to create fails at once on that error instead of
  downloading again; a later init downloads again.

## G. Update at start-up

An init with a usable coordinator runs, in order:

1. **Update or not.** When no installation runs, an `update` starts if a container of ours exists
   whose stored version is set and differs from `DEFAULT`. A container without a stored version was
   left by a first installation that failed: recreated, but not shown as an update.
2. **Download first**, the running containers keeping on meanwhile.
3. **Failed download.** Nothing is replaced: the stored versions stay the old ones, the update is
   tried again on the next start, and `updatePending` tells it (E.3). An `update` ends `failed` at
   once, the containers in place are kept and Gladys connects to them. In an installation launched
   by the setup, the failed pull phases go back to `pending` and the installation goes on: a
   container to create fails on the kept error, a container in place is kept. The
   `configuration.yaml` written by the new code must therefore stay compatible with the previous
   image (to decide again at a bump that changes both the image and the configuration format).
4. **Replace.** The outdated containers are removed (the broker with its anonymous volumes) and the
   new versions stored.
5. **Install.** Broker then Zigbee2mqtt (H); Gladys connects once the broker runs. Then the images
   of the replaced containers are removed, never forced, best effort.
6. **Outcome.** An `update` is followed without blocking the start of the service: `done` when
   Zigbee2mqtt answers, `failed` otherwise.

A container recreated for another reason (a new coordinator, a changed adapter type) gets its image
before the old container is stopped and removed: a missing image fails the installation with the old
container still in place. The same USB dongle under a new path is not a new coordinator (K.1).

## H. MQTT broker

- **Accounts saved first.** In local mode, init generates the missing accounts (`gladys` and `z2m`,
  20 random characters) and the default URL, and saves them before the broker is created: an
  installation that fails after the broker was created never loses them.
- **Written hashed before the first start.** On creation only, `mosquitto.conf` and
  `mosquitto.passwd` are written in `<base path>/zigbee2mqtt/mqtt`, both accounts hashed by Gladys
  in the Mosquitto 2 format (`$7$101$<salt>$<hash>`, PBKDF2-SHA512). The container is created, then
  started once: no `mosquitto_passwd` exec, no restart, no fixed wait. An existing broker is neither
  recreated nor given a new password file. `mosquitto.passwd` is readable by its owner only (`0600`).
- **Ready when it answers.** Gladys tries an MQTT connection for up to 30 s; any answer, even a
  refusal of the credentials, means ready. Without one, an `install` or a `switch` fails on
  `start_mqtt`; at start-up or during an update, Gladys goes on and its MQTT client connects later.
- Removing the broker container (disable, reset, update) also removes its anonymous volumes: the
  broker persists in its configuration folder.

## I. Concurrency

The integration is busy while an installation is `running` or an operation runs: an init, a
disconnect, a reset or an ezsp fallback.

| Caller                                                                                                                     | While an installation runs                        | While an operation runs               |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------- |
| `POST /setup`, `/connect`, `/disconnect`, `/reset`, `/mqtt/start`, `/z2m/start`, `/run/stop`, `/run/start`, `/run/restart` | 409                                               | 409                                   |
| `POST /prefetch`                                                                                                           | accepted                                          | accepted                              |
| start of the service (Gladys start, Settings > Services)                                                                   | does nothing: the installation starts Zigbee2mqtt | runs init (shared route, not refused) |
| stop of the service (Settings > Services)                                                                                  | waits for its end                                 | waits for their end                   |
| update at start-up                                                                                                         | not started: the installation follows this init   | —                                     |

- The refusal message ends with `while an installation is running` or `while the integration is
  busy`: the setup page reads these endings (J).
- Two requests cannot both pass the check: it is made with nothing awaited between the check and
  what it guards, and a second running installation is refused as a last guard.
- The stop of the service waits for the installation and the operations to end, then disconnects.
- The logs of a replaced installation (another coordinator saved meanwhile) are ignored: they
  neither fail the running installation nor trigger an ezsp fallback.

## J. Setup page (consumer)

`front/src/routes/integration/all/zigbee2mqtt/setup-page/` reads the status, then the
configuration, and shows the wizard of M when nothing is configured, else the dashboard of N. What
both screens share:

- **Freshness.** A status or a progress message received while a request runs is more recent than
  its answer. The configuration is read after the status, and read again at the end of an
  installation (port of the interface, generated MQTT accounts).
- **End of an installation.** An installation that the page followed until `done` ends with a
  success message by kind and its `durationMs`; one already ended when the page opened is not told.
- **Refusals.** A 409 whose message has one of the endings of I says that an installation runs or
  that the integration is busy, to try again once it ends; another 409 (a container of the user
  carrying our name) shows the generic error. A status that cannot be read shows an error instead of
  the page.
- **Prefetch trigger** (wizard only: a configured installation never prefetches). `POST /prefetch`
  is sent once a local coordinator is chosen (a USB dongle selected, a detected one preselected, or
  a network coordinator URL entered), only while nothing is configured yet, the server can install
  (`dockerBased`, `networkModeValid`) and no installation runs. The external broker mode never
  prefetches. Its progress, its end or the disk space warning are shown until an installation
  starts.
- **ezsp fallback.** A status that turns `ezspFallback` on reads the configuration again: Gladys
  saved the `(legacy ezsp)` model.

## K. USB dongle

USB mode only; a network coordinator is neither checked nor watched.

### K.1 Stable path

- `GET /usb/port` gives each serial port its `stablePath`: its `/dev/serial/by-id/<pnpId>` link when
  the link is on the disk of Gladys and no other port carries the same `pnpId` (identical adapters
  without serial number share one name), its `path` otherwise (serial port of the machine, GPIO or
  HAT dongle, `/dev` not shared). `path` is unchanged.
- The dongle is stored by its `stablePath`. Docker resolves the link each time it starts the
  container: a dongle that moves to another port is found again. Inside the container the dongle
  stays `/dev/ttyACM0`.
- The stored dongle is found among the listed ports by its path, by the `pnpId` its link names, or
  else by the only port with the same serial number and the same interface (a link renamed).
- **Migration, at each init.** A dongle stored by its port moves to its link when its USB
  fingerprint is the only dongle plugged in of the configured driver family (ember and ezsp count
  as one); a dongle found by its serial number moves to its new link. The variable is saved and the
  container created again on the new path, data kept (a short downtime, once). A dongle not
  recognized, of another family, or next to a second dongle of the same family stays on its port.
- The same dongle under a new path is not a new coordinator (G): without the image to create the
  container again (an update postponed), the container in place keeps running, and a later init
  creates it again.
- A version of Gladys older than this section does not know the link and sees the dongle as
  detached; saving the dongle again on its setup page fixes it.

### K.2 Check on save

`POST /setup` in USB mode with the local broker: the dongle given by the setup, or the stored one
when the setup gives none, must be plugged in, else
`400 { status: 400, code: 'BAD_REQUEST', message: 'DONGLE_NOT_FOUND' }`: nothing is saved nor
started, a configuration that works stays in place. A dongle chosen by its port is saved by its
`stablePath`; the stored dongle saved again under its link is not a `switch` (B.1). Without the
`usb` service (its native module failed to load): 400 `SERVICE_NOT_CONFIGURED`. The
`DONGLE_NOT_FOUND` of the installation (B.4) is left to an init.

### K.3 Watch

Zigbee2mqtt stops when its dongle is unplugged. Docker starts a crashed container again by itself
(restart policy `always`), but not when the start itself fails because the device of the dongle is
missing: the container stays `exited`, even once the dongle is plugged back. Gladys therefore
watches the dongle.

- **Lifecycle.** Armed by each init once it checked the dongle (USB mode, broker not external),
  found or not; replaced by the next init; stopped by disconnect, reset and a stop of the user
  (E.4). It checks every 10 s, and does nothing while an installation or an operation runs (I) or
  while Zigbee2mqtt answers.
- **`status.dongleMissing`**, also in `zigbee2mqtt.status-change`: true only when an init or the
  watch did not find the dongle, never with an external broker; the status is sent when it changes.
- **When the watch starts Zigbee2mqtt again** (an init, which may start an `update`, G): the dongle
  is found and the container failed to start (`exited` / `dead` with Docker's `State.Error`), or is
  missing or never started because the dongle was lost.
- **When it does not**: the container runs or restarts (left to Docker and the health check); it was
  stopped by hand (`State.Error` empty: left stopped, a start of Gladys starts it all the same); it
  is a container of the user carrying our name (left to init, which tells about it); it is missing
  after an installation that failed for another reason (left as it is).
- **Same dongle.** Stored by its link, any device at the stored path is the dongle. On a stored
  port (`/dev/ttyUSBx`), which another USB-serial adapter may take once the dongle is unplugged, the
  dongle is the device init found there; when init did not recognize that device as a dongle of the
  configured driver family, a device recognized as such is the dongle too. A second dongle of the
  same family that takes the port of a dongle init recognized is not.
- **Spacing.** The first start is at once, then 30 s, 1, 2 and 5 min after the end of the previous
  one, then none until the starts are forgotten (dongle not found, Zigbee2mqtt answers, disable):
  an unplugged dongle plugged back starts Zigbee2mqtt at once.

## L. Out of scope / follow-ups

- **`POST /connect`** (enable switch of the API, no longer used by the page) still runs init inside
  the request; the page starts Zigbee2mqtt with `POST /run/start` (E.4).
- **Gladys connects to the broker only once the containers are in place**: during the download of an
  update, the Zigbee network runs but Gladys does not receive its messages yet.
- **A switch between the local broker and an external one** (`POST /setup`) erases the settings of
  the other mode, but leaves the containers: back to the local broker, a broker container created by
  an earlier local installation keeps its former accounts and refuses the ones init generates
  (`BAD_CREDENTIALS` until a reset); switched to an external broker, the local containers keep
  running.

## M. Setup wizard (first installation)

`setup-page/wizard/`. One container, two presentations (as `docs/specs/mobile-pages/README.md` B):
the container holds the state, the requests and the decisions, the desktop and phone components only
show them. Crossing the phone breakpoint keeps what was chosen.

### M.1 When

- The page shows the wizard when its configuration has no USB dongle, no network coordinator and no
  external broker. The wizard saves the configuration on its second step and stays until the user
  leaves it ("Later", "Finish") for the dashboard (N). A reset shows the wizard again.
- A first installation not finished (`setupPending`, E.3) opens the wizard again when the page
  loads, even with a configuration: on step ② when the status follows an installation, on step ①
  with the saved choice filled in otherwise. Not once the user stopped it (`stopped`): the dashboard
  tells it stopped.
- An installation set up before the wizard existed keeps the dashboard: only a setup saved while
  nothing was configured sets `setupPending`.
- The dashboard reuses step ① to change the dongle (N.3).

### M.2 Steps

Four steps: ① the dongle, ② the installation, ③ the network ready, ④ the first device (with an
external broker: connection, check, network, first device).

- **① Coordinator.** The wizard lists the USB ports (`GET /usb/port`) and decides for the user when
  it can: one recognized dongle is proposed as is; among several, the user picks one; a USB device
  that is not recognized needs its model; with no USB device, the ports are listed again
  periodically until a dongle is plugged in. The other choices stay reachable: port and model by
  hand, a network coordinator (URL and type by chip: `ember`, `zstack`, `deconz`), a Zigbee2mqtt that
  runs elsewhere (broker URL, user, password, optional interface URL).
- **Models.** The list of `GET /adapter` (E.3) without the `(legacy ezsp)` ones, grouped by brand,
  each with its commercial name, model code and photo, searchable by name, model code and alias.
- **What blocks ①.** Where Gladys cannot install Zigbee2mqtt (`dockerBased` or `networkModeValid`
  false), only the external Zigbee2mqtt is offered. While the service is not started
  (`serviceStarted` false, E.3), the wizard sends the user to Settings > Services. While the status
  is unknown (not read yet, or `configured` `null`), it waits.
- **Install** saves the configuration (`POST /setup`, the USB dongle by its `stablePath`, no port of
  the interface: the installation chooses it). Refused (400 `DONGLE_NOT_FOUND`, 409 busy, another
  400): the wizard stays on ①, says why, nothing is saved.
- **Prefetch** (C, J): asked once a coordinator is chosen; its progress and the disk space warning
  show above Install, which stays enabled.
- **② Installation.** The installation of the status with its phases (B.2); the user may leave the
  page, the installation goes on. A failure shows a title and an explanation by error code (B.4),
  the raw message at hand, and two ways out: **Retry** (same configuration, with the
  `(legacy ezsp)` model or the `ezsp` type Gladys switched to) and **Change the dongle or model**
  (back to ①). Until a new installation shows up in the status, the one it holds is the previous
  one: the wizard does not show it as the outcome of the new attempt.
- **② with an external broker.** Once Gladys is connected to the broker, the wizard waits for
  Zigbee2mqtt to answer and tells what to check (it runs, its base topic is `zigbee2mqtt`, its
  version is 1.21 or later — older ones have no health check); the connection can be changed.
- **③ Ready.** Shown when the installation is `done` (local) or Zigbee2mqtt answers. It sums up the
  driver, the coordinator firmware and the duration; with an external broker, the broker,
  `z2mVersion` and `deviceCount`. The user pairs a first device or leaves ("Later").
- **④ First device.** The pairing window
  ([zigbee2mqtt-pairing.md](./zigbee2mqtt-pairing.md), D), which asks for joining as the step opens.

### M.3 On a phone

A focus page of the mobile kit (`docs/specs/mobile-pages/README.md` C.1): one decision per screen,
the way forward in the bottom bar, where a refused setup is told; the secondary choices (by hand,
network coordinator, existing Zigbee2mqtt) open in a sheet. No leave guard: nothing is lost, the
installation goes on without the page.

### M.4 Not installed, elsewhere

The Devices and Discover tabs tell "Zigbee2mqtt is not installed", with a button to the setup tab,
when the status says `configured: false` (E.3), instead of the messages of a Zigbee2mqtt that does
not answer; "Pair a device" is disabled. Stopped by the user (`stopped`, E.4), they tell that
Zigbee2mqtt is stopped, with the link to the setup tab where it is started.

## N. Dashboard (configured installation)

`setup-page/dashboard/`: the state of Zigbee2mqtt and the action to take, its coordinator, the
actions, and the rare settings on a screen of their own. The state is decided from the status and
the configuration only.

### N.1 State

The dashboard shows the first state that applies:

| State           | When                                                                                                                          | Primary action                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `installing`    | `installation.state` is `running`: kind (B.1), progress, current phase (B.2)                                                  | —                                                                    |
| `inactive`      | `serviceStarted` false (E.3)                                                                                                  | Open Settings > Services, the only place that starts it              |
| `pending`       | started, but `configured` null: init has not read the configuration yet, or failed before                                    | —                                                                    |
| `stopping`      | the request of a stop runs                                                                                                    | —                                                                    |
| `stopped`       | `stopped` (E.4), since `stoppedAt`; with an external broker, disconnected from a Zigbee2mqtt that keeps running               | Start (with an external broker: Connect)                             |
| `dongleMissing` | `dongleMissing` (K.3): Zigbee2mqtt starts again once it is plugged back, on any port                                          | —                                                                    |
| `failed`        | the error of the last installation if it failed, else `z2mContainerError`; none once Zigbee2mqtt answers                      | Restart and "Change the dongle or model" (N.3); none with an external broker |
| `mqttError`     | Gladys not connected to the broker, with `mqttConnectionError`; with an external broker, whenever Gladys is not connected to it | Restart; with an external broker, "Change the connection" (N.4)      |
| `online`        | `zigbee2mqttConnected`: the number of devices (`deviceCount`)                                                                 | Pair a device                                                        |
| `starting`      | `zigbee2mqttStarting` (2 min after a start or a restart)                                                                      | —                                                                    |
| `notAnswering`  | none of the above: Gladys gets no answer from Zigbee2mqtt                                                                     | Restart (none with an external broker, which tells what to check)    |

- **Devices to add.** Online, a link to the Discover tab counts the devices of the network not added
  to Gladys (`GET /discovered` with `filter_existing: false`, those without `id`; the `native` ones
  only, [zigbee2mqtt-pairing.md](./zigbee2mqtt-pairing.md) E.5), kept up to date by the
  `zigbee2mqtt.discover` messages.
- **Pair** opens the pairing window on a screen of its own
  ([zigbee2mqtt-pairing.md](./zigbee2mqtt-pairing.md), D), which asks for joining as it opens.
- **A status that cannot be read** shows an error instead of a state guessed from an empty status.
- **Alerts.** An update waiting for its images (`updatePending`, G), the ezsp driver note (after a
  fallback), the success of an installation followed (J).

### N.2 Actions

- **Restart, Stop, and the Zigbee2mqtt interface** once its URL is known. They are not offered while
  an installation runs, during a stop, once stopped, or while the service is not started or its
  configuration not read yet. In local mode, the interface is hidden until its port is saved: the
  first installation that succeeds chooses it.
- **Stop** asks for a confirmation (Zigbee2mqtt stays stopped, Gladys restart included, until it is
  started again), then sends `POST /run/stop`. With an external broker it is "Disconnect": only
  Gladys disconnects, and the words say that Zigbee2mqtt keeps running. **Start** sends
  `POST /run/start`, **Restart** `POST /run/restart` (E.4). The status sent by the server tells the
  outcome: the page does not guess it.
- **Refusals.** A 409 (I) tells that an installation runs or the integration is busy; another error
  says that Gladys could not do it.

### N.3 Coordinator and change of dongle

- **The coordinator**: the dongle by its photo, commercial name and model code (E.3), or the network
  coordinator by its URL; its driver, the coordinator firmware and `z2mVersion`. With an external
  broker: the broker URL, `z2mVersion` and `deviceCount`, no change.
- **Change** (disabled while an installation runs, while the configuration is not read and while the
  service is not started) opens step ① of the wizard (M.2) in change mode: the saved dongle marked
  as the current one, and a warning when the chosen coordinator runs another driver family (Silicon
  Labs `ember` / `ezsp`, Texas Instruments `zstack`, `deconz`): a new network, devices to pair
  again. Saving works as in the wizard (`POST /setup`, without the port of the interface, which
  keeps its stored value); the dashboard then follows the installation (`switch` for another
  coordinator, `install` for another model of the same dongle). From an external broker, a local
  installation is reached through the reset (N.4), which opens the wizard again.

### N.4 Advanced settings

A screen of its own, reached from the dashboard:

- **Interface port** (local mode): a number from 1 to 65535, saved alone (`POST /setup` with
  `Z2M_TCP_PORT` only), which installs again with the new port (Zigbee2mqtt restarted, its container
  kept). A setup writes the port of Gladys over the one of the Zigbee2mqtt configuration file; a
  start of Gladys keeps the port of the file. The interface is enabled when the file does not say
  (`frontend.enabled: true`); an `enabled: false` set by hand is kept, and the other settings of
  `frontend` too.
- **Interface password** (local mode, always on). An init that installs Zigbee2mqtt generates it
  when Gladys has none (20 characters), writes it as `frontend.auth_token` and saves it in
  `Z2M_FRONTEND_AUTH_TOKEN`; an installation without one gets it at the next start of Gladys,
  Zigbee2mqtt restarted once. A password written by hand in the file wins and Gladys keeps it; a
  reference to another file (`'!secret.yaml auth_token'`) is left as is, and Gladys knows no
  password then. `GET /setup` gives it (never saved by `POST /setup`); the links from Gladys to the
  interface carry it as `?token=`, which the interface of Zigbee2mqtt 2 reads (not the first time it
  opens in a browser: the page says to reload it, or to copy the password). The password in the
  address of the links is accepted for an interface of the local network, the only one Gladys links
  with its password. The screen shows the password, revealed on demand and copied in one click. An
  external Zigbee2mqtt is not touched. Erased by the reset.
- **External broker**: its form (URL, user and password, interface URL), saved with the payload of
  the wizard (URL trimmed; an empty user, password or interface URL sent `null`, which erases it).
- **MQTT access** for other applications (local mode), and the state of each component (Gladys
  connected to the broker, the broker, Zigbee2mqtt answering).
- **Reset** of the integration, once confirmed; the wizard follows. With an external broker, its
  words say that it forgets the connection, not the Zigbee2mqtt that runs elsewhere nor its network.
- Leaving with a port or a broker not saved asks first. A save refused here is told here (409, 400
  `DONGLE_NOT_FOUND`, another error).

### N.5 On a phone

Below 768 px (the phone breakpoint of `docs/specs/mobile-pages/README.md`, B) the dashboard is a list
page of the mobile kit, with the same state and actions as the large screen layout: the state and
its primary action first, then the coordinator, the actions and "Advanced settings" as rows. Stop
and Restart are confirmed in a sheet (mobile-pages C.5). The advanced settings are a focus page
saved from the bottom bar, with a leave guard; the change of dongle is the focus page of the wizard
(M.3).
