> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.13 Tests (100% patch coverage required in CI)

Every line added to the server by an external-integration change is covered by a test, like the rest of the server (Codecov patch coverage, 100%). The supervisor is tested with Docker mocked; the host API is tested with an **integration JWT**, never a user token.

Two kinds of tests are **mandatory**, because they guard a rule of the design rather than a behavior:
- **tenant isolation** (B.3): one integration's token never reaches another's devices or sub-containers; an `external_id` outside the `ext:<selector>:` prefix is rejected; a user access token is refused on the host API (wrong audience), and so is a token of a stale `token_version`;
- **route collision** (C.5): `GET /api/v1/external_integration/store` returns the catalog, not the `:selector` handler — it breaks CI if someone reorders the routes.

The ecosystem repos carry their own CI, outside the monorepo: the indexer (`integration-store`: validation of valid/invalid manifests, covers and documentation, deterministic generation of the published files on fixtures), the SDK (`integration-sdk-js`: tests against a local fake server implementing C.3/C.4), the template (`integration-template-js`: its manifest validated against the canonical `manifest.schema.json` — the template must never itself be rejected by the indexer — and a passing Docker build) and the website (`v4-website`: green build, the pages present in both languages).
