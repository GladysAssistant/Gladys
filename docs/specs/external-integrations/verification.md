> Part of the [external integrations living spec](README.md) — the layout, the editing rules and the cross-repo map are there.

# Verification

What the verification of the framework must cover.

1. **Automated checks**: the server tests with 100% patch coverage (B.13), `compare-translations` on the frontend side, lint of both workspaces.
2. **Manual e2e journey** (environment with the Docker socket), with the `integration-template-js` template (B.11) published as a third-party dev would publish it: it appears in the catalog with no approval, installs in one click, goes `Starting → Running` in real time, is configured through the generated form (`CONFIG_UPDATED` received), its discovered devices are created from the UI (`DEVICE_CREATED` received), publish states and take commands; a killed container goes `Degraded` then restarts, five crashes end in `Broken` with logs and a restart button; a `version` bump shows "update available" and updates in one click (old JWT invalidated); uninstall leaves nothing (container, `t_service` row, token).
3. **Isolation**: the host API refuses one integration's token on another's devices (403/404), a user access token (401, wrong audience) and a token of an old `token_version` (401).
4. **Unicast LAN access** (B.2 guarantee): from an integration's container, a LAN IP is reachable in unicast through the bridge NAT.
5. **Multi-container**: a manifest declaring a `manual` sub-container with a published port and a hardware class — the install screen discloses them, the private network `gladys-int-<selector>` is created, the sub-container starts only on `POST /container/:name/start`, is reachable by its DNS alias, is restarted by the supervisor when killed and left stopped after `POST /container/:name/stop`; a hardware grant changed from the Configuration screen recreates it and sends `hardware-updated`; uninstall removes containers, network, port and data folder.
