# Settings sub-pages on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

The settings navigation is already a row of chips (`SettingsLayout`), but the content of six
sub-pages was a desktop table or a grid of cards: on a phone the sessions, the services, the
jobs, the backups and the API keys scrolled sideways or wrapped until they were unreadable, and
a small icon revoked a session or rebooted the host on a single tap.

These are **list and consultation pages**: they keep the app's mobile top bar, the "Settings"
title and the chips (README C.1); only their content changes. On a phone it is **the same
stacked-rows pattern everywhere** (README C.2) — one row per session, service, job, backup,
container or key (`routes/settings/mobileSettings.css` holds what the kit does not carry). Each
page keeps its container: the phone layout is picked with `withMobileViewport` and receives the
same props and callbacks as the table.

**From 768 px nothing changes**, except the two confirmations of B and J.

## B. Sessions (`settings-session`)

- One row per session, named from what its user agent tells (browser and device), in three
  groups: **this device** (the session whose id is the `session_id` of the signed-in user), the
  **other devices**, and the **API keys**.
- **Revoking is confirmed**, in a sheet naming the session and saying what will happen: the
  device is signed out; for the session of this device, the user is; for an API key, what uses it
  no longer reaches Gladys. Confirming calls the same `revokeSession` action. A failure says so
  in the sheet and keeps the row.
- **On a wider screen too**: the revoke button of a row of the table opens the same confirmation
  as a centered dialog, with the same texts and the same action.

## C. Services (`settings-service`)

- A search field and the states as chips with their count (running, in error, stopped), which
  combine. One row per service, its state as a pill with its word.
- **A service is started and stopped from its sheet, not from the list**: stopping Zigbee2mqtt
  must not be one stray tap in a list of forty rows. The sheet of a service holds the sentence
  explaining its state (the tooltip of the desktop table, which a touch screen cannot show), the
  switch that runs it — not offered for a service that is disabled or not loaded, as in the
  table — and the link to its integration when it has a page. The switch calls the same
  `actionOnService`; a failure says so in the sheet.

## D. Background jobs (`settings-background-jobs`)

- One row per job: its status (its progress while it runs), its type, when it started, and what
  it did — the same `JobData` renderers as the table.
- **Errors are readable where they are**: wrapped, never wider than the row. An error Gladys
  knows is shown as its sentence; an unknown one as it was thrown, folded when it is long.
- The pagination of the table, as two buttons.

## E. Backups (`settings-backup`)

- The alert when the backups are failing (`GatewayBackupHealth`, unchanged) and the error of the
  last restoration first; then **"Backup now" as the primary button** (the page then leads to the
  jobs, as before); then one row per backup.
- **A restoration is confirmed**, in a sheet saying that Gladys goes back to its state of that
  date and restarts, and that everything changed since then is lost. Confirming calls the same
  `restoreBackup` action; a restoration that does not start says so in the sheet. The error of a
  restoration belongs to the confirmation that started it.
- Without Gladys Plus, or with a plan without backups, the page is the same card as on a wider
  screen.

## F. System (`settings-system`)

One column, in this order: the **status** as one row per figure (connection, disk, host IP, CPU
temperature, uptime, version); the **updates** (the version, "Check for updates", or the update
available with its warnings; while the update runs, the Watchtower messages in full); the
**containers** as rows; then the **Preferences** and **Maintenance** cards of the desktop page —
**the same components**, dressed for a thumb by their wrapper — with the power of the host last.

- **Nothing restarts or stops on a single tap.** The update, the cleaning of the database (Gladys
  is unavailable meanwhile) and rebooting or shutting down the host are confirmed in a sheet; the
  DuckDB migration and purge keep their inline confirmation.
- **A confirmation sends one request**, however many taps it gets before its sheet closes. A
  database cleaning that could not start says so and gives its button back, at every width.

## G. Open API keys (`settings-gateway-open-api`, Gladys Plus)

- **"Create an API key" as the primary button**, then one row per key (its name, when it was
  created and last used) with its revoke button.
- **A key is created in a sheet**: its name (required), then the same sheet shows **the key,
  once**, under the warning that it will not be shown again, with a button that copies it. Until
  the page is left, the key also stays readable in its row, as in the table.
- **Revoking is confirmed** in a sheet naming the key; a failure says so in the sheet.

This page only exists in a Gladys Plus build (its route is compiled out otherwise, and its
requests go through the end-to-end encrypted gateway client).

## H. What does not change

- From 768 px: every page as before, except that revoking a session (B) and disconnecting
  Gladys Plus (J) are confirmed.
- The containers, the store actions and the requests: `revokeSession`, `actionOnService`,
  `getJobs`, `createBackup` / `restoreBackup`, the system requests, the gateway client calls. The
  only additions are read-only: the sessions page also reads the session and the status of a
  revocation from the store, the backups page the status of its requests.

## J. Gladys Plus account (`settings-gateway`)

The page keeps its cards on every screen size. One of them cannot be taken back with a tap:
**"Disconnect" is confirmed.** It deletes from the instance the keys that link it to the Gladys
Plus account (remote access, backups and everything that goes through Gladys Plus stop, and
coming back means signing in to the account again), so the button opens a confirmation — a sheet
on a phone, a centered dialog on a wider screen — that says so.

**The confirmation names the one loss that cannot be made up for: the backup key.**
`gateway.disconnect` deletes `GLADYS_GATEWAY_BACKUP_KEY` with the other keys, and the next sign-in
generates a new, random one: a user who never copied the key shown on this page can no longer
restore the backups already stored on Gladys Plus. The dialog says it in a sentence of its own.

Confirming calls the same `disconnect` action, once. **A disconnection that fails says so on the
card**, for the attempt just made only.
