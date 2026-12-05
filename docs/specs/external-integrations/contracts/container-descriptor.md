> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# C.7 The integration container: Docker descriptor and environment

Complete `createContainer` descriptor of the main container (same format as the internal services' descriptors):

```json
{
  "name": "gladys-ext-john-gladys-open-meteo-demo",
  "Image": "ghcr.io/john/gladys-open-meteo-demo:1.2.0",
  "Labels": {
    "io.gladysassistant.external-integration": "ext-john-gladys-open-meteo-demo"
  },
  "Env": [
    "GLADYS_HOST_API_URL=http://172.30.0.1:80",
    "GLADYS_INTEGRATION_TOKEN=<JWT>",
    "GLADYS_INTEGRATION_SELECTOR=ext-john-gladys-open-meteo-demo",
    "TZ=Europe/Paris"
  ],
  "HostConfig": {
    "NetworkMode": "gladys-integrations",
    "RestartPolicy": { "Name": "no" },
    "ReadonlyRootfs": true,
    "CapDrop": ["ALL"],
    "SecurityOpt": ["no-new-privileges"],
    "Memory": 268435456,
    "MemorySwap": 268435456,
    "NanoCpus": 500000000,
    "PidsLimit": 100,
    "Binds": ["/var/lib/gladysassistant/external-integrations/ext-john-gladys-open-meteo-demo:/data"],
    "Tmpfs": { "/tmp": "rw,noexec,nosuid,size=64m" },
    "LogConfig": { "Type": "json-file", "Config": { "max-size": "10m", "max-file": "2" } }
  },
  "AttachStdin": false,
  "AttachStdout": false,
  "AttachStderr": false,
  "Tty": false
}
```

Field-by-field justification:

| Field | Value | Why |
|---|---|---|
| `name` | `gladys-<selector>` | findable/debuggable in `docker ps`; uniqueness guaranteed by the selector |
| `Labels` | selector as the value | **reconciliation key** at boot and after backup/restore (B.2); also lets us find orphan containers of uninstalled integrations |
| `NetworkMode` | `gladys-integrations` | dedicated bridge, `enable_icc=false` (B.2 networking) |
| `RestartPolicy` | `no` | it is the **supervisor** that restarts (backoff + state machine); a Docker `always` policy would bypass it |
| `ReadonlyRootfs` | `true` | only `/data` and `/tmp` are writable |
| `CapDrop` | `ALL` | no Linux capabilities |
| `SecurityOpt` | `no-new-privileges` | no escalation via setuid binaries |
| `Memory`/`MemorySwap` | 256 MB (same values) | swap = memory ⇒ **no swap**; OOM kill → supervised restart |
| `NanoCpus` | `500000000` (0.5 CPU) | an integration cannot starve Gladys on a Raspberry Pi; **omitted** when the Docker `/info` API reports `CpuCfsQuota: false` or `CpuCfsPeriod: false` (e.g. Synology DSM kernels without the CFS scheduler), otherwise the daemon rejects the creation and every later start. The detection cannot catch everything (some kernels report CFS support and only fail at **start**; a kernel can lose it after the container was created): a creation rejected for its CPU limit is retried once without it, and a container whose CPU limit is rejected at start is **recreated without the limit**, main container and sub-containers alike. A machine found without CFS support is remembered for the later descriptors |
| `PidsLimit` | 100 | anti fork-bomb |
| `Binds` | a single one: `<basePath>/external-integrations/<selector>:/data` | the integration's local persistence; survives container recreations, removed at uninstall; **precreated and handed to uid/gid 1000 by the supervisor** before every creation (non-recursive, best-effort — see B.2): Docker would create a missing source `root:root`, unwritable for `USER node` |
| `Tmpfs /tmp` | `noexec,nosuid,64m` | scratch in RAM, no execution of dropped binaries |
| `LogConfig` | json-file 10 MB × 2 | bounds the disk (logs are read via `docker logs`, see B.2); same values as Gladys's `docker run` |
| `User` | *(not forced)* | the image chooses its user; the template sets `USER node` — forcing an arbitrary uid would break legitimate images; the `/data` ownership convention (uid/gid 1000, see `Binds`) follows that template convention, an image running as another non-root uid must manage `/data` permissions itself |

**What is never granted, to any container**: no `Privileged`, no mounting of the Docker socket (additional containers go through the `containers` declaration + the `/container` API), no `NetworkMode: host`. The **main** container additionally has neither published ports nor devices (empty `ExposedPorts`/`PortBindings`/`Devices` — its inbound channel is the outbound WS): ports and hardware only exist on **sub-containers**, only as declared in the manifest and approved at install.

**Sub-containers: descriptor.** Each `containers[]` entry of the manifest (C.1) produces a container `gladys-<selector>-<name>` with the **same lockdown** as the main one (`CapDrop ALL`, `no-new-privileges`, `RestartPolicy no`, `PidsLimit 100`, bounded `LogConfig`, `/tmp` tmpfs), with these differences:

| Aspect | Sub-container |
|---|---|
| Network | **only** the private bridge `gladys-int-<selector>` (icc enabled, DNS alias = `name`); never `gladys-integrations` → no host API access |
| Env | the manifest's static `env`, overridden by the `env` of `POST /container/:name/start` (C.3), + `TZ`; **no** `GLADYS_*` variable (no token — a sub-container has no Gladys identity) |
| Volumes | each `volumes[]` entry → bind `<basePath>/external-integrations/<selector>/containers/<name><path>` — host path **derived by the supervisor**, never provided by the manifest; the main container sees them under its `/data/containers/<name>/...`; bind sources **precreated by the supervisor** (created folders owned by uid/gid 1000, root-owned existing folders repaired, other uids preserved — see B.2) |
| Ports | `PortBindings` only for the declared `ports[]` — host port **chosen by Gladys** (free at first start, then persisted), bound to `0.0.0.0` (LAN access assumed and displayed at install, see B.14.8) |
| Devices | `Devices` = intersection **requested (manifest) ∩ granted (`granted_devices`, UI toggles) ∩ present (detection)** — classes resolved by the supervisor: `coral-usb` → `/dev/bus/usb`, `coral-pcie` → `/dev/apex_*`, `gpu` → `/dev/dri`, `video` → `/dev/video*`; recomputed at every container creation |
| Rootfs | `ReadonlyRootfs` per the manifest's `read_only` (default `true`) |
| Limits | `Memory`/`MemorySwap` = `memory_mb` (default 256), `NanoCpus` = `cpu` (default 0.5, omitted or dropped like on the main container when the kernel has no CFS scheduler), `ShmSize` = `shm_mb` (default 64) — manifest values, displayed at install |
| Labels | `io.gladysassistant.external-integration: <selector>` (same reconciliation key as the main one — a single filter catches the whole group) + `io.gladysassistant.container: <name>` |

The private network `gladys-int-<selector>` is created at install and carries the same label — uninstall and boot-time reconciliation remove containers **and** network through the same filter.

**Injected environment variables** (complete contract — nothing else is passed):

| Variable | Example | Role |
|---|---|---|
| `GLADYS_HOST_API_URL` | `http://172.30.0.1:80` | base of the host API (C.2), no trailing slash; the WS URL derives from it (`http→ws`, same host/port). **Nominal value: `http://172.30.0.1:80`** — bridge gateway pinned via IPAM + `SERVER_PORT` (80 on the standard install). Degraded cases: subnet taken → auto-assigned gateway read via `inspectNetwork`; Gladys in bridge mode → DNS alias `http://gladys:<port>` (B.2 networking). **The integration must always read the variable**, never hardcode the URL — the variable is the contract |
| `GLADYS_INTEGRATION_TOKEN` | JWT | REST auth (`Authorization: Bearer`) and WS auth (`authenticate.integration-request`); regenerated on **every recreation** of the container (`token_version++`, B.3) |
| `GLADYS_INTEGRATION_SELECTOR` | `ext-john-gladys-open-meteo-demo` | the integration's selector, to build the `external_id`s (`ext:<selector>:...`) |
| `TZ` | `Europe/Paris` | timezone configured in Gladys (system variable `TIMEZONE`), for consistent logs and crons |

Container recreation (update, token regeneration, descriptor change) = destroy + create with the same `Binds`: `/data` is the container's only persistent memory, everything else is disposable by design.
