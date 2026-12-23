> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# B.3 Integration auth: stateless JWT, outside `t_session`

`t_session` stays reserved for **user** sessions (it is used to see connections from an unknown browser) — an integration is tied to no user, the two notions are not mixed.

- **One integration JWT per container**: signed HS256 with the existing `jwtSecret`, payload `{ service_id, token_version }`, `issuer: 'gladys'`, **`audience: 'integration'`** (a user access token can therefore never pass as an integration token, and vice versa), **without expiration** (no `exp` claim): revocation via `token_version` is the only end-of-life mechanism — an expiration would add a failure mode ("the integration dies after N months") with no security benefit.
- **Rotation/revocation via `t_service.token_version`**: the token embeds the current version; the middleware compares it with the column. On every **container recreation**, `token_version` is incremented and a new JWT injected as Env → all old tokens are immediately invalid, without storing any token anywhere. Uninstall = destroy of the row → the token dies with it.
- **Middleware of the host API** (`externalIntegrationAuth: true` on its routes): verifies signature + audience + `type: 'external'` + `token_version`, and loads the `t_service` row as the tenant context of the request.
- **Tenant isolation (absolute rule)**: the JWT's `service_id` is authoritative, `external_id` forced to the `ext:<selector>:` prefix, ownership checked on every read, variables scoped by `service_id`.
- The token is injected as Env, never displayed again; the "regenerate token" admin action = increment `token_version` + recreate the container.
