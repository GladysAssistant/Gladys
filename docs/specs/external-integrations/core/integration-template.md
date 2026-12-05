> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.11 Integration template: dedicated repo `GladysAssistant/integration-template-js`

Public repo marked as a **GitHub "Template repository"**: "Use this template" + edit the manifest + tag the topic = being in the store. It is both the **official starting point** for a third-party dev and the **PoC** used in the e2e journey (`../verification.md`) — it is published in the store exactly as a third-party dev would (topic + image on a public registry), which validates the "zero approval" path end to end.

**Content = a complete, working integration**, testable without hardware and covering the whole cycle including the 3 screens: it publishes two discovered devices — an Open-Meteo temperature sensor (public API, no key) and a virtual switch — then publishes the temperature periodically and responds to the switch's commands. Its manifest embeds a `config_schema` (latitude/longitude + refresh interval) to exercise the generated Configuration form and `onConfigUpdated`.

What the repo provides:
- the demo integration, built on `@gladysassistant/integration-sdk` (C.8);
- `gladys-assistant-integration.json` at the root (manifest compliant with C.1) + a compliant cover (800×534, ≤ 150 KB);
- `docs/en.md` + `docs/fr.md` pre-filled: **the official template for the store's mandatory documentation** (B.9) — Overview / Prerequisites / Configuration / Troubleshooting sections, to adapt;
- a `Dockerfile` running as `USER node`, compatible with a read-only rootfs (C.7), which copies the manifest into the `io.gladysassistant.manifest` LABEL at build time;
- a ready-to-use GitHub Actions workflow: **multi-arch `linux/amd64` + `linux/arm64` build** (see B.14.7), push to GHCR on git tag — a third-party dev publishes without writing a line of CI;
- a short `README` pointing to the website's developer docs (B.12).
