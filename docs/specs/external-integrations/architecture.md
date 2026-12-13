> Part of the [external integrations living spec](README.md) — the layout, the editing rules and the cross-repo map are there.

# A. Overall architecture

```
┌───────────────────── Gladys core (host network) ─────────────────────┐
│  gladys.externalIntegration (supervisor)    gladys.system (dockerode) │
│   • state machine + backoff + health   ──►  • pull/create/stop/logs   │
│   • integration WS connection registry      • + createNetwork         │
│   • proxy service in the stateManager                                 │
│      ▲ REST /api/integration/v1/*    ▲ WS (JWT auth, commands)        │
└──────┼───────────────────────────────┼────────────────────────────────┘
       │   dedicated bridge network `gladys-integrations` (icc disabled) │
  ┌── integration container A ──┐  ┌── integration container B ──┐
  │  Node SDK (or any language) │  │  ...                        │
  └─────────────────────────────┘  └─────────────────────────────┘
```

- **Supervisor** (`server/lib/external-integration/`, B.2): full lifecycle — `Installed → Starting → Running → Degraded → Broken → Stopped` — persisted in DB and pushed to the frontend in real time.
- **REST host API** (`/api/integration/v1/*`, B.4): the only integration→core surface, delegating to the existing libs, with strict "tenant" isolation via the integration JWT (B.3). **The integration never creates or deletes a device**: it publishes *discovered devices*, and the user creates/edits/deletes them from the interface (same pattern as the "Discovery" tab of internal integrations).
- **Integration WS** (B.5): the core→integration channel on the existing WebSocket server, authenticated by the integration JWT — device commands, scan requests, device lifecycle notifications, ping/pong, config.
- **Manifest** (C.1): file **`gladys-assistant-integration.json` at the root of the GitHub repo** — the one the store robot scrapes, source of truth for the index — duplicated in the Docker image (LABEL `io.gladysassistant.manifest`, for the "dev" install by image name without a repo). It carries the name, the version, the compatible Gladys versions and the **`config_schema`** describing the Configuration screen's form (B.8). `manifest_version: 1` frozen from v1. No permission system in v1 (not technically enforceable, see B.14).
- **An external integration is a service** (B.1): a `t_service` row with `type: 'external'`, devices attached normally, and a *proxy service* in the stateManager (start/stop/setValue) that inserts it into the existing lifecycle **without modifying the core device or the core service** (B.6).
- **Sub-containers: declaration + lifecycle API**: the manifest declares the allowed additional containers (`containers` field, C.1), and the `/container` host API (C.3) lets the integration drive their lifecycle **within those bounds**. The supervisor executes everything: private network per integration, same sandbox, volumes derived under the integration's folder, full deletion at uninstall (B.2, C.7).
- **Decentralized store** (B.9): publishing an integration = a public GitHub repo with the `gladys-assistant-integration` topic and a manifest at the root. An automatic indexer (repo `GladysAssistant/integration-store`) crawls the topic, validates by script and publishes static files on GitHub Pages: a lite index (`index-lite.json`) and one file per integration with its complete manifest (the full `index.json` is published for tooling, Gladys never downloads it). Gladys caches the lite index → catalog and update detection, and reads the per-integration file → one-click install.

## Deliverable phases

| Phase | Content | Observable deliverable |
|---|---|---|
| **1** *(shipped)* | Host API + WS, supervisor, auth, admin API, **decentralized store** (indexer + catalog + 1-click install + updates), frontend on par with internal integrations (catalog entry with the "external" badge + generic 3-screen page Devices / Discovery / Configuration), Node SDK and template/PoC in dedicated repos, public documentation on the website. "Dev" install by Docker image kept. | Any dev tags their repo → their integration appears in the catalog of every Gladys with no approval → a user installs it in one click, creates its discovered devices from the UI, configures it via the generated form; the integration survives a kill (auto restart) and goes "Broken" with logs after repeated failures. |
| **2** | Mediated network discovery *(shipped, B.16)*, inbound webhooks via Gladys Plus *(shipped, B.17)*, integration types other than "Devices": "communication" *(shipped, B.15)*, "weather" *(shipped, B.18)*, "calendar" *(milestone 1 shipped, `capabilities/calendar-type.md`)*, "ai" *(shipped, `capabilities/ai-type.md`)*. Still leads: advanced config widgets, device-scoped actions (`scope: "device"`, a button on the device card — in v1 the `source: "devices"` select covers the need, see C.1). | An integration detects its hardware without manual config; a messaging channel, a weather provider, a calendar provider or an AI provider installs from the store and feeds the matching core feature. |
| **3** | Ecosystem: community SDKs in other languages, store ranking/stats, supply-chain hardening (digest pinning, image signing?). | Self-sufficient ecosystem, with no maintainer intervention. |
