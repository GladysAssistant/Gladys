> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# Dashboard widgets declared by integrations (design)

Goal: that an integration — external first, through the SDK — can put its own data on the dashboard **without a dedicated box type in the core**, by describing *what* to show in a declarative JSON vocabulary that the core renders. Community request, [topic 10641](https://community.gladysassistant.com/t/permettre-aux-integrations-de-declarer-leurs-propres-widgets-de-dashboard-schema-json/10641): solar production tracking, the state of a robot vacuum, an EV charging plan, upcoming cinema releases.

**Why this spec exists**: a "cinema releases" widget proposed as a core feature (PR #3061) was closed on scope — a core lib, a native service, a box type, a scene trigger, a job, routes and a new integration type for one domain that is not Gladys' mission. Accepting it would have set the precedent of **one integration type per domain** (recipes, transport schedules, sport results…), the bottleneck the external-integration system was built to remove. With this capability, the poster grid is a `card-list` component declared by an external integration: zero cinema code in the core, and the same mechanism serves the solar panel, the vacuum and the car.

**What this is, and what it is not.** The spec targets the **domain widgets** Gladys lacks (a vacuum, a charging plan, upcoming releases, next departures), not the **generic control widgets** (thermostat, media player, map, energy distribution), which remain core widgets (`dashboard-flexible-layout-and-widgets.md`). A widget at rest is **read and tap**: it displays data and offers buttons, with no slider, select or text input on the card — the standard controls of an integration's devices come from device features through the core widgets. Typed input exists only behind a tap: a button may open a short form whose fields the integration declares and the core validates (section 7, action fields). Custom integration *pages* ([topic 10760](https://community.gladysassistant.com/t/integrations-externes-ecrans-personnalises/10760)) are out of scope; the widget is the first, bounded step of that road.

## Design principles (decided with the maintainer, topic 10641 and PR #3061)

1. **The integration describes *what*, Gladys decides *how*.** No HTML, no iframe, no script, no CSS, no free colors or sizes. By staying declarative, the core guarantees for every widget, third-party ones included: visual consistency, dark mode, mobile/tablet responsiveness, translations, performance, and non-regression when the interface evolves. It is RFC requirement (3): *consistent UI, no code injected by integrations* (`../README.md`).
2. **The content is produced at runtime, the widget is declared in the manifest.** A static layout in the manifest bound to data through path expressions would need a binding language (paths, then conditionals, then formatting…), a template engine to maintain forever on the indexer and the core. With a content tree produced by the integration on demand, an integration that wants a different layout while the vacuum is cleaning simply returns a different tree, and the core stays **a validator and a renderer**. The manifest declares the widget's *identity* — key, label, icon, per-instance settings — which the indexer validates at publish time, the install screen shows, and the dashboard editor lists even when the integration is stopped. The content vocabulary is itself a published JSON schema.
3. **A widget cannot be ugly by construction.** The vocabulary constrains the *style* (semantic colors, curated icons, fixed image frames, no rich text) **and the composition**, through a **content budget** per widget (section 5) and a **canonical order imposed by the core**. The integration chooses the components; the core arranges them.
4. **The payload is never trusted** (B.18 doctrine): the core normalizes and bounds every content tree before it enters the frontend — a whitelist of component types and fields, bounded strings and arrays, finite numbers, validated dates, `https` links, images served from Gladys' own origin — and renders every text as escaped plain text (C.1, "rendering of every free-form text an integration publishes").
5. **Trigger, not data** (B.17 doctrine, transposed as in B.18): data enters the core through one audited pull path; the integration can only nudge "re-pull me now". The push channel carries zero state.
6. **A capability, not a type.** `widgets` is a manifest field any integration may declare on top of its primary contract (`device`, `weather`, `communication`…). An integration whose contract is *only* made of capabilities declares the technical type **`provider`** (`capabilities/provider-type.md`, which owns the type). The rule this fixes for good: **a new contract that the core does not consume through a dedicated interface is a capability field, never a type.**
7. **Vocabulary earns its place** (the B.18 condition-enum doctrine): a component type enters the vocabulary only when the core renders it well in both themes and both densities, and the vocabulary only ever grows **additively** — an old Gladys drops the components it does not know and renders the rest, an integration states the minimum core it needs through `gladys_version`. Nothing is ever renamed or removed.

## 1. Manifest: the `widgets` field

Optional, **max 5** entries, validated by the indexer **and** the server (`validateManifest`, mirrored in the canonical `manifest.schema.json` — a new manifest field lands in the JS validator, the vendored schema and this file in the same diff). Displayed on the install screen as a dedicated disclosure line, like the other declared contracts.

```json
"widgets": [
  {
    "key": "upcoming_releases",
    "label": { "en": "Upcoming releases", "fr": "Prochaines sorties" },
    "description": { "en": "Movies coming to theaters in your region.", "fr": "Les films bientôt en salle dans votre région." },
    "icon": "film",
    "settings": [
      {
        "key": "period_days",
        "type": "select",
        "label": { "en": "Period", "fr": "Période" },
        "default": "30",
        "options": [
          { "value": "15", "label": { "en": "15 days", "fr": "15 jours" } },
          { "value": "30", "label": { "en": "1 month", "fr": "1 mois" } }
        ]
      },
      { "key": "region", "type": "string", "label": { "en": "Country code", "fr": "Code pays" }, "placeholder": { "en": "FR" } }
    ],
    "action_timeout_seconds": 30
  }
]
```

| Field | Rules |
|---|---|
| `key` | required, `^[a-z0-9_]{2,32}$`, unique within the manifest — the identifier in the dashboard box, the API and the WS messages |
| `label` | required, multi-language (`en` required), each value 3–30 characters — the picker tile's name and the default card title |
| `description` | optional, multi-language, each value ≤ 100 characters — shown in the picker and on the install screen |
| `icon` | optional, `^[a-z0-9-]{1,40}$`, the name of a Feather icon; an unknown name renders the generic widget icon, never an error — a cosmetic field never rejects a manifest |
| `settings` | optional, ≤ 10 fields, **the `config_schema` grammar** (C.1) rendered and validated by the same engine, with three restrictions: types limited to `string` \| `number` \| `boolean` \| `select` \| `multi_select` \| `section` — `secret`, `oauth2` and `account_link` are **rejected** (settings live in the dashboard's JSON, readable by every user of a public dashboard); `{{port:<name>}}` placeholders are **rejected** (the editor is reachable by non-admins, whose reduced view carries no container state; `{{gladys_host}}` stays allowed); `source: "devices"` is **allowed** and is the intended way to bind a widget instance to one of the integration's devices — the user picks a device by name, the integration receives its `external_id`; `source: "houses"` is allowed the same way — the integration receives the house `selector` |
| `action_timeout_seconds` | optional, integer 5–120, default 30 — the ack delay granted to `widget.action` (section 7), the same exception to the 5 s rule as manifest `actions` |

Any structural error rejects the manifest (indexer and server), like every other field. Declaring `widgets` requires `gladys_version` ≥ the first release whose validator accepts it — older cores reject unknown manifest fields (the `categories` note, C.1).

**Widget-only integrations** declare the technical type **`provider`** (`capabilities/provider-type.md`): `widgets` is the first field of its capability list, and declaring it satisfies the type's "at least one capability field" rule. Nothing else in this file depends on the type.

## 2. Dashboard side: the `external-widget` box

One core box type serves every integration widget: `DASHBOARD_BOX_TYPE.EXTERNAL_WIDGET = 'external-widget'`. Box config, additive fields on the shared Joi box schema of `server/models/dashboard.js`:

```json
{ "type": "external-widget", "integration": "ext-tmdb", "widget": "upcoming_releases", "name": "Cinéma", "settings": { "period_days": "30", "region": "FR" } }
```

- `integration` (required): the `t_service` selector of the installed integration; `widget` (required): the declared `key` (same regex); `name` (optional, ≤ 40): the card title, defaulting to the widget's localized `label`; `settings` (optional): an object of `key → value` for the declared `settings`, **bounded in size** — ≤ 10 keys, string values ≤ 100 characters, **≤ 1 KB serialized** (it travels URL-encoded in the query string of the content route) — but **not validated against the manifest by the dashboard model**: a manifest can change under a saved box on every integration update, so a stale setting has to degrade at render time whatever happens at save time. The validation is the render-time one (section 3: `422` → the widget's "check the widget settings" state); the core applies the declared `default`s to missing keys before validating, exactly like the config form.
- **Not a device-referencing field** in the sense of `device-migration.md` B.3: a `source: "devices"` setting holds an external integration's `external_id` (always a *destination*-side device of a migration, never a source), and a `source: "houses"` setting a house selector, so B.3 and `device.migrate` are unchanged.
- **Uninstall does not rewrite dashboards**: the box stays and renders the "integration not installed" state; reinstalling the same integration (same selector) brings the widget back untouched.

**Picker.** The widget picker of the dashboard editor lists, after the core tiles, **one tile per widget of every installed integration**. The list comes from **`GET /api/v1/external_integration/widget`**, open to every authenticated user (dashboards are per-user): it returns, for each widget of each installed integration, `{ integration_selector, integration_name, integration_status, key, label, description, icon, settings }` — the declaration, plus **one operational field, on purpose: `integration_status`**. This is a **deliberate exception to C.5**: a non-admin cannot list device integrations anywhere else, yet the dashboard cannot honor RFC requirement (2) — a stopped integration visible *as stopped*, never as a spinner — without knowing the status. Nothing else operational travels (no version, no update flag, no containers, no config). This route must not be "fixed" by filtering device integrations out for non-admins. A literal route declared before `:selector`, like `store` and `hardware`.

**Edit form.** Title + the `settings` form rendered by the shared `config_schema` engine, `source: "devices"` options loaded from the standard `GET /api/v1/service/:selector/device` and `source: "houses"` options from the standard `GET /api/v1/house` (both authenticated, not admin). If the integration is not `RUNNING`, the form shows its status and stays editable.

## 3. The data path: pull, normalize, cache, nudge

**Route (front → core)**: `GET /api/v1/external_integration/:selector/widget/:key/content?settings=<url-encoded JSON>`, standard user auth, any authenticated user. The core:

1. resolves the integration (`404` unknown selector or key not declared in its manifest);
2. **validates the settings** against the declared `settings` schema with the shared validation engine — defaults applied to missing keys, `source: "devices"` resolved dynamically against the integration's own devices and `source: "houses"` against the houses of Gladys (the C.1 dynamic-value rule), unknown key or invalid value → `422` naming the key;
3. looks up the **content cache** by `(service.id, key, canonical JSON of the validated settings, language, units)` — canonical JSON = keys sorted lexicographically at every depth, arrays kept in order, no whitespace; `language` is the requesting user's ISO 639-1 language, `units` their preference (`metric` \| `us`, as in `weather.get`), both **server-derived from the session, never taken from the query**, and both part of the key because the integration is expected to localize from them; a hit is returned as-is;
4. on a miss, sends **`external-integration.widget.get`** `{ message_id, key, settings, language, units }` with a **15 s** ack deadline (the same exception to the 5 s rule as `camera.get-image` and `weather.get`). Concurrent requests for the same cache key while a command is in flight **share that command**. **Pulls are bounded**: at most **2 `widget.get` commands in flight per integration** (further misses queue), and **30 cache-miss commands per minute per integration**, beyond which the route answers `429` (`TooManyRequests`);
5. runs the ack's `data.content` through **`normalizeWidgetContent`** (sections 4 and 5), **resolves the device references** within the tenant (section 8), stores the result with its TTL, returns it.

**Response (`200`)** — the normalized content, never the raw payload:

```json
{
  "expires_at": "2026-09-18T09:12:30.000Z",
  "content": {
    "version": 1,
    "components": [
      { "type": "value", "label": { "en": "Battery", "fr": "Batterie" }, "device_feature": "ext:ext-roborock:s7:battery", "device_feature_selector": "roborock-s7-battery" },
      { "type": "status", "items": [ { "label": { "en": "State", "fr": "État" }, "value": { "en": "Docked", "fr": "Sur la base" }, "color": "success" } ] },
      { "type": "image", "key": "cleaning-map-3f9a2c", "alt": { "en": "Last cleaning map", "fr": "Carte du dernier nettoyage" } },
      { "type": "button", "label": { "en": "Start", "fr": "Démarrer" }, "style": "primary", "action": { "key": "start", "params": { "mode": "full" } } },
      { "type": "button", "label": { "en": "Dock", "fr": "Base" }, "device_feature": "ext:ext-roborock:s7:dock", "value": 1, "device_feature_selector": "roborock-s7-dock" }
    ]
  }
}
```

- `expires_at` replaces the content's relative `ttl_seconds` with the absolute instant (ISO 8601, UTC) after which the frontend refetches; the cached entry and every response served from it carry the same value.
- `content` is exactly what the frontend renders: the components that survived normalization and the budget, **in the order the integration sent them** (the canonical order of section 5 is applied at render time); every field is already bounded, every text still in its multi-language or string form (the frontend picks the language), every date still ISO (the frontend formats).
- Every accepted device reference is **kept as sent and completed with its resolution**: `device_feature` → `device_feature_selector` (string) on `value`, `gauge` and `button`; `device_features` → `device_feature_selectors` (array, same order) on `chart`. The frontend only ever uses the selectors and never sees a reference the tenant check refused — that component is simply absent.
- Image keys and action keys come back as sent: the frontend requests images through the image route (section 6) and posts actions through the action route (section 7) with those keys, and the core checks both against this very content.

**Errors**: integration not connected, ack timeout, `success: false`, invalid payload → `400 REQUEST_TO_THIRD_PARTY_FAILED`, with the integration's own `error` string, when present, bounded to 200 characters and returned alongside (displayed as escaped plain text). One invalid payload is told apart: a content `version` higher than the core supports → `400` with the dedicated code **`WIDGET_CONTENT_VERSION_UNSUPPORTED`** (an `ERROR_MESSAGES` entry), which the frontend maps to its "needs a newer Gladys" state. The frontend never fetches while it knows the integration is `STOPPED`, `ERROR` or `DISABLED` (section 12): those are statuses, not failed requests. `DEGRADED` is **not** one of them — a degraded integration is a live container that missed pongs (B.1) and still answers commands.

**Cache.** The content carries its own freshness, `ttl_seconds` (integer, clamped to **10–3600**, default 60 when absent), chosen by the one who knows how fast the data moves. The cache is in memory, **≤ 50 entries per integration** in LRU order (language and unit variants count as entries), and is dropped in full for an integration when it stops, restarts, updates or is uninstalled. The frontend refreshes on `expires_at`, so a widget self-refreshes with one command per TTL whatever the number of open dashboards.

**The freshness nudge** — `external-integration.widget.refresh` `{ key }` (integration → core, no `message_id`, no ack, fire-and-forget) means only "re-pull me now": the core drops the cached contents of `(service, key)` and broadcasts **`external-integration.widget-updated`** `{ selector, key }` on the user WebSocket; every open instance of that widget refetches (coalesced). Rate-limited to **1 per 10 s per `(integration, key)`**, silently dropped beyond.

**A nudge landing during an in-flight pull** must not let the pre-nudge tree outlive the nudge: each `(service, key)` carries a **generation counter**, incremented by every invalidation (nudge, successful action, lifecycle change). A result that arrives under a **newer generation is served to the callers already waiting on it but never written to the cache**, and a request arriving after the invalidation never coalesces onto a stale in-flight command. A lifecycle change (stop, update, uninstall) moves the generation of every widget the same way and drops the in-flight commands. **Images follow the same rule** under one integration-scoped generation: a `widget.get-image` started before the stop is served to its callers but never cached.

Documented limitation (accepted): 10 s is the floor of nudge-driven freshness; the live values that need to move every second are device features, which section 8 binds to the core's own real-time path.

## 4. The content vocabulary

What `widget.get` resolves with — `data.content`:

```json
{
  "version": 1,
  "ttl_seconds": 1800,
  "components": [
    { "type": "text", "variant": "caption", "text": { "en": "Next 30 days · France", "fr": "30 prochains jours · France" } },
    {
      "type": "card-list",
      "display": "grid",
      "items": [
        {
          "title": "L'Odyssée",
          "date": "2026-10-07",
          "image": "poster-20637522",
          "badge": { "text": { "en": "New", "fr": "Nouveau" }, "color": "info" },
          "description": "Après la mort de son père, …",
          "links": [
            { "url": "https://www.youtube.com/watch?v=…", "label": { "en": "Trailer", "fr": "Bande-annonce" } },
            { "url": "https://www.themoviedb.org/movie/20637522", "label": "TMDB" }
          ]
        }
      ]
    }
  ]
}
```

**Envelope**: `version` (integer **≥ 1**, optional, default `1`; `0`, a negative or a non-integer value is an **invalid payload**, `400 REQUEST_TO_THIRD_PARTY_FAILED`; a version **higher than the core supports** is refused as a whole with `WIDGET_CONTENT_VERSION_UNSUPPORTED`, section 3 — version 1 stays forward-compatible by the drop rules below, so a bump only ever happens for a breaking change), `ttl_seconds` (section 3), `components` (array, bounded by the content budget of section 5; an empty array renders the translated empty state — a valid state, not an error). A raw `content` above **256 KB** is treated as an invalid payload.

**Normalization rules** (`normalizeWidgetContent`, the `normalizeWeather` pattern): whitelist per component type — **unknown fields are dropped**; a component of **unknown `type` is dropped** with a warning log (forward compatibility: a newer integration on an older core renders partially rather than not at all); a component **missing a required field is dropped**, never the whole content; the same applies item by item inside `items`, `series` and `links`. Numbers must be finite; strings are trimmed, stripped of control characters and **truncated to their bound with an ellipsis**; every text field accepts a plain string **or** a multi-language object (`en` required for the fallback, C.1 language rule); `date` fields are ISO 8601 strings parsed by the core, formatted in the **user's locale and timezone** at render time, dropped when invalid (the integration sends raw values, the core formats — same for numbers); `url` fields are `https` only, ≤ 2048 characters, **without credentials** (`user:pass@` is dropped) and served in their **normalized form**, opened in a new tab with `noopener noreferrer` and the **target domain displayed** next to the label (the C.1 section-links rule); `icon` is a Feather icon name (`^[a-z0-9-]{1,40}$`, unknown → no icon); `color` is a **semantic enum** — `neutral` \| `primary` \| `success` \| `warning` \| `danger` \| `info` — mapped by the core to theme colors in both modes, never a hex value.

**Components** — every text bound is in characters, per language value; the counts per widget are those of the content budget (section 5). The live-binding forms (`device_feature`, `device_features`) are specified in section 8:

| `type` | Fields | Renders as |
|---|---|---|
| `text` | `text` (required), `variant` (`heading` \| `body` \| `caption`, default `body`) | escaped plain text. `heading` (≤ 40) and `caption` (≤ 80) are **single-line** (line breaks removed, ellipsis on overflow). `body` (≤ 300) honors line breaks (C.1) with at most one blank line in a row |
| `value` | `value` (required: number, or string ≤ 12), `label` (≤ 24), `unit` (≤ 6), `icon`, `color` — **or** `device_feature` in place of `value`/`unit` (section 8) | a **tile**: one short value, one unit, one label |
| `gauge` | `value` (required, number), `min`, `max` (required, finite, `min < max`), `label` (≤ 24), `unit` (≤ 6), `color` — **or** `device_feature` in place of `value`/`unit` (`min`/`max` default to the feature's) | a tile-sized radial arc (no per-widget thresholds: `color` is the whole styling) |
| `status` | `items` (required, 1–10 of `{ label (required, ≤ 40), value (required: number or string ≤ 40), icon, color }`) | a list of label / value rows with a colored dot — the "list of states" |
| `chart` | `series` (required, 1–4 of `{ name (≤ 24), points (required, 1–300 of { t: ISO date, v: number }) }`) **or** `device_features` (1–4) + `interval` (the chart box's interval enum: `last-hour` \| `last-twelve-hours` \| `last-day` \| `last-three-days` \| `last-week` \| `last-month` \| `last-three-months` \| `last-year`; absent or unknown → `last-day`; section 8) + optional **`series_names`** (the legend names, section 8), `chart_type` (`line` \| `area` \| `bar` \| `stepline`, default `line`), `title` (≤ 40), `unit` (≤ 6), **`annotations`** (optional, ≤ 8 of `{ t (required, ISO date), value (number), label (≤ 16), color }`, on either form), **`now_marker`** (boolean, default `false`) | the chart rendering shared with the chart box, series colors from its default palette, fixed height — **zero styling** from the integration. Inline series carry data the core has no history of (a forecast, a charging plan, hourly prices). An annotation with a `value` is drawn as a **dot on the curve** at `(t, value)`, one without as a **vertical line** at `t`, each with its short label in its semantic color; `now_marker` draws a line at the current time, labelled by the core, only when the plotted series span that instant. An annotation whose `t` is invalid is dropped, the 9th is dropped; the core never invents an axis range for them |
| `card-list` | `display` (`grid` \| `list`, default `list`), `items` (required, 1–12 in `grid`, 1–8 in `list`, of `{ title (required, ≤ 60), subtitle (≤ 60), date (ISO), image (image key, section 6), badge ({ text ≤ 16, color }), description (≤ 2000), links (≤ 3 of { url, label ≤ 24 }) }`) | `grid`: a responsive poster grid (2:3 image frame, title, date); `list`: rows (square thumbnail, title, subtitle or date, badge). Tapping an item with a `description` or `links` opens the core's **detail panel** (title, date, description as plain text, links with their domain). Beyond the cap, the integration sorts by relevance and sends the first items |
| `image` | `key` (required, image key, section 6), `alt` (≤ 100), `fit` (`cover` \| `contain`, default `cover`) | an image in a **fixed 16:9 frame** at the card width, served through the core |
| `button` | `label` (required, ≤ 24), `icon`, `style` (`primary` \| `secondary` \| `danger`, default `secondary`), and exactly one of `action` (object), `device_feature` (`external_id`, with a sibling `value`) or `link` (object) — section 7 | a pill button |

**One shape for every device reference**: wherever a component points at one of the integration's features — `value.device_feature`, `gauge.device_feature`, `button.device_feature`, each entry of `chart.device_features` — the field is the feature's **`external_id` as a plain string**, exactly as the integration published it (`gladys.externalId(...)` in the SDK), and the core answers with the sibling `device_feature_selector` / `device_feature_selectors` (section 3, response). A `button` adds the `value` to send next to it. No `{ external_id }` object anywhere: one field name, one type, one resolution rule.

**Versioning of the vocabulary**: the vocabulary is published as **`widget-content.schema.json`** next to `manifest.schema.json` (canonical owner `GladysAssistant/integration-store`, vendored copy in the monorepo, the core's `normalizeWidgetContent` being the enforcement that mirrors it — the manifest pattern). Evolutions are **additive only**: a new component type, a new optional field, a new enum value — each shipped when the core renders it, each harmless to an older core (dropped) and to an older integration (absent). The envelope `version` exists for the breaking change the doctrine intends never to make.

## 5. The content budget: what a widget may contain, and in which order

The budget below is enforced by `normalizeWidgetContent` **after** the per-component rules of section 4: components beyond a cap are **dropped in content order** with a warning log (the first ones win — the integration puts what matters first), never rejected as a whole. The SDK's dev-mode validator (section 11) reports the same violations to the developer.

| Rule | Bound | Why |
|---|---|---|
| **Components per widget** | **8** | a card is read at a glance; beyond, it is a page |
| **Focal component** — `chart`, `card-list`, `image` | **at most one** | one card, one subject: a chart *and* a poster grid are two widgets (an integration may declare five). Two `status` lists count as one focal component too: the second is dropped |
| **Tiles** — `value`, `gauge` | **≤ 6**, rendered as a grid whose column count the core picks from the tile count and the card width. No field in the content: the integration does not know the screen width | a stats banner, a battery next to a state |
| `text` | **≤ 2**, of which at most one `body` | a heading or caption sets the context, a body explains an empty or degraded state; a widget is not prose |
| `status` | **≤ 1** (10 rows, section 4) | one list of states per card |
| `button` | **≤ 4**, rendered as one wrapping row | one tap = one action |
| Lists and grids | `status` 10 rows, `card-list` 12 in `grid` / 8 in `list`, no internal scrolling | content is trimmed, never scrolled |
| Text | single-line `heading`/`caption`, `body` ≤ 300 with collapsed blank lines, tile value ≤ 12, tile label ≤ 24 | no paragraph in a tile, no layout drawn with line breaks |
| Images | `image` in a 16:9 frame, `grid` thumbnails 2:3, `list` thumbnails square, `fit` cover/contain | an image can never distort a card |

**Canonical order — imposed by the core, not chosen by the integration.** Whatever the order of `components`, the card renders its content in five fixed slots, each optional: (1) **header text** — a `heading` and/or a `caption`; (2) **tiles** — the `value`/`gauge` row; (3) **focal component** — the `chart`, `card-list` or `image`; (4) **status** — the `status` list, preceded by the `body` text if any; (5) **buttons** — the `button` row. Within a slot, content order is preserved. Two integrations that show "a value, a curve and two buttons" produce two cards with the same silhouette, and no integration can produce a disordered one.

## 6. Images

Images never come from a third-party URL loaded by the browser: the user's IP would reach the third party on every dashboard render (the catalog cover doctrine, C.1). And the core does not fetch third-party URLs on the integration's behalf either: the core sits on the host network while the integration is sandboxed, so that would be a server-side request forgery by construction. So the **integration serves the bytes on demand**, the B.18 point 6 mechanism generalized:

- the content only ever declares **keys** (`image` fields: `^[a-z0-9][a-z0-9-]{0,63}$`); the bytes travel over **`external-integration.widget.get-image`** `{ message_id, image_key }` → `command-result` `data.image` (raw base64, no data-URI prefix; **15 s** ack), and the core validates the **decoded bytes**: PNG, JPEG or WebP by magic numbers, **≤ 300 KB**, and a **pixel size read from the header** of **at most 4096 × 4096**, enforced before the bytes are cached or served; an unreadable header fails closed. **Each refusal names its rule**: `EXTERNAL_INTEGRATION_WIDGET_IMAGE_TOO_LARGE`, `EXTERNAL_INTEGRATION_WIDGET_IMAGE_UNSUPPORTED_FORMAT`, `EXTERNAL_INTEGRATION_WIDGET_IMAGE_DIMENSIONS_EXCEEDED` (an unreadable header included), `EXTERNAL_INTEGRATION_INVALID_WIDGET_IMAGE` for a missing or empty payload — each with a core-authored detail stating the measured value against the bound, **logged at warn level with the integration selector and the image key**, and echoed as the `error` of the image route's `400 REQUEST_TO_THIRD_PARTY_FAILED`;
- **the integration resizes, the core never recompresses.** The core **validates and refuses, it never repairs**: recompressing would put third-party-triggered CPU and memory on the host, and a bound the core silently works around is no longer a bound. The integration resizes to the display width in its `onWidgetGetImage` handler; the SDK documentation and the template show the step, and the SDK dev mode (section 11) checks the image before it leaves the integration;
- **image keys are integration-scoped**, not widget-scoped: two widgets of one integration showing the same poster share one key, one download, one cache entry. The allowlist is the union of the keys declared in the integration's currently cached contents: a key declared nowhere `404`s **without a single byte sent to the integration**; the route shape-checks the key against the regex before consulting anything;
- **a key is immutable for the life of the cache**: the core caches by key alone, so **when the bytes change, the key changes** — a content-addressed suffix (`cleaning-map-3f9a2c`) or a timestamp — and the old key leaves the content, hence the allowlist, on the next pull;
- served to the frontend from Gladys' own origin — **`GET /api/v1/external_integration/:selector/image/:image_key`** (standard user auth, the `content-type;base64,data` shape of the weather image route), cached **1 h** per `(integration, image_key)`, ≤ 100 entries per integration in LRU order. The route sits **directly under `:selector`, not under `widget/`**, because images are integration-scoped and because a nested `widget/image/:image_key` would share its shape with `widget/:key/content` (`image` is a valid widget key, `content` a valid image key). No widget key needs to be reserved;
- **at most 4 image commands in flight per integration**, the others queued core-side, and concurrent requests for one key share one command. The frontend lazy-loads images, so the first paint of a card never waits on them.

## 7. Actions: the `button` component

Three kinds, exactly one per button; buttons render as the last slot of the card (section 5).

| Kind | Fields | Tap does |
|---|---|---|
| widget action | `action` `{ key (required, ^[a-z0-9_]{2,32}$, unique within the content), params (optional object, ≤ 1 KB), confirm (boolean, default false) }` | `POST /api/v1/external_integration/:selector/widget/:key/action/:action_key` `{ settings }` → the core resolves the content **through the content path of section 3** — the same settings validation and defaults, the requesting user's session `(language, units)` variant, the same coalescing and the same 2-in-flight / 30-miss-per-minute bounds — so the allowlist is the content the acting user's dashboard shows (re-pulled when nothing is cached), then relays **`external-integration.widget.action`** `{ message_id, key, action_key, params, settings }` with the declared `action_timeout_seconds`, and shows the optional `data.message` (string or multi-language, ≤ 200 characters) as a toast. The `params` sent are **the ones declared in the last normalized content**, never taken from the request: an action key absent from that content `404`s without reaching the integration. `confirm: true` makes the frontend ask before sending. **Response**: `200 { "message": <string \| multi-language object \| null> }`; `404` undeclared action, `429` rate limit, `400 REQUEST_TO_THIRD_PARTY_FAILED` on timeout, `success: false` (with the bounded `error` alongside, as for content) or disconnected integration. After a successful action the core drops the cached contents of `(service, key)` and broadcasts `widget-updated`. Rate limit **30 actions per minute per integration** → `429` |
| device feature | `device_feature` (required, the feature's `external_id`) + `value` (required, number) | the core resolves the feature **within the tenant** (a feature of a device of this integration's `t_service`, not `read_only`, value within `min`/`max`; anything else drops the button) and returns `device_feature_selector`; the frontend sends the standard `POST /api/v1/device_feature/:selector/value { value }`, which comes back to the integration as `device.set-value`. Active state (when `last_value` equals `value`) and live updates for free |
| link | `link` `{ url (required, https), label }` | opens in a new tab, domain displayed (section 4 `url` rule) |

A dashboard is editable by any authenticated user and can hang on a public wall panel: a widget action carries what the *integration author* declared — its `params`, and the values of the `fields` it declared, validated by the core against that declaration (below) —, never free input: the same trust level as the `actions` manifest buttons. The acting user's identity is **not** sent (lead: a `user` block, additive).

**Action fields: a form behind the button** ([topic 10952](https://community.gladysassistant.com/t/amelioration-integration-externes/10952): recording a pellet delivery means entering its price, from the wall panel). A widget action may declare **`fields`**: at most **4** entries of the `config_schema` grammar (C.1) restricted to `string` \| `number` \| `boolean` \| `select` — no `section`, no `multi_select`, no `secret`/`oauth2`/`account_link` (a dashboard is readable by every user), and **no `source`**: the content is produced at runtime, so an integration writes its devices as static `options` when it builds the content. For the same reason the `default`s are runtime values. Normalization validates the declaration with the manifest's own field validator (`validateConfigField`: key regex and uniqueness within the action, multi-language `label`, `min`/`max`, `options`, a `default` valid for its field); an invalid declaration **drops the button** with a warning. Its texts go through the same normalizer as every widget string — field `label` 40 characters, `description` 200, `placeholder` 40, option `label` 40.

```json
{ "type": "button", "label": { "en": "Pallet delivered", "fr": "Palette livrée" }, "icon": "truck",
  "action": { "key": "delivery", "fields": [
    { "key": "bags", "type": "number", "required": true, "min": 1, "max": 200, "default": 72, "label": { "en": "Bags delivered", "fr": "Sacs livrés" } },
    { "key": "price_per_bag", "type": "number", "required": true, "min": 0, "max": 50, "default": 7.3, "label": { "en": "Price per bag", "fr": "Prix par sac" } }
  ] } }
```

- **Rendering**: the card at rest is unchanged. A tap on a button declaring `fields` opens a form **inside the card**, rendered by the shared config field engine and pre-filled with the declared defaults. `confirm` is ignored on such a button: the form already is the confirmation. A `422` naming one of the declared fields (`values.<key>`) marks that field with a message translated by the core — the server's technical wording is never shown to the user.
- **Validation**: the route body takes **`values`** next to `settings` (`{ settings, values }`), and the core validates them **against the `fields` of the action found in the content**: `values` not an object → `422`; an unknown key → `422 values.<key>: unknown field`; each value through `validateConfigValue` (`422 values.<key>: …`); an absent key takes its declared `default`; a `required` field still missing → `422 values.<key>: required`; a non-empty `values` on an action declaring no `fields` → `422`; a `string` value over **1000 characters** → `422` (a `string` `default` over that bound is an invalid declaration). Nothing reaches the integration before that validation passed.
- **Relay**: the validated object travels as **`values`** in `widget.action`, **next to** the author-declared `params`, never merged into them. The key is absent from the payload of an action without `fields`: an integration written before this addition sees no change.
- **Who types**: the route stays open to every authenticated user, like every widget action. A value typed on a wall panel is a user **event** (a delivery happened, at this price), and the integration treats it as such — never as a write to its configuration, which stays admin-only on the Configuration screen.
- **Compatibility**: additive. An older core drops the unknown `fields` key at normalization and runs the action without `values`, so an integration relying on them declares a `gladys_version` ≥ the first release carrying it, or refuses an action received without `values`.

## 8. Live device bindings

For the integration's own devices, with zero data transfer: `value` and `gauge` accept **`device_feature`** (`external_id`) instead of an inline `value`, `chart` accepts **`device_features`** (1–4 `external_id`s) plus `interval` (the chart box's interval enum) instead of inline `series`. The core resolves each reference **within the tenant** (a feature of one of this integration's devices, else the component is dropped with a warning — a widget never displays another integration's or the core's data, the user has core widgets for that) and returns the feature selector; the frontend then reuses the exact paths of the chips bar and the chart box: one `GET /api/v1/device?device_feature_selectors=` batch, live `DEVICE.NEW_STATE` updates over the user WebSocket (the sub-second path, without any nudge), `GET /api/v1/device_feature/aggregated_states` for the history with the chart box's own defaults for the declared `interval` (no per-widget aggregation knobs), the feature's real unit converted to the user's preferences, the category icon by default.

**Legend names of a device-bound chart** (field feedback, the MELCloud Home heat pump widget): by default the legend shows each feature's own name, one string the integration chose in a single language when it published the device, that the user cannot rename. A widget answers in the user's language and knows its context ("Temp. salon", "Consigne"), so `chart` accepts an optional **`series_names`** next to `device_features`: an array of texts (plain string or multi-language object, ≤ 24 characters per language value, like an inline series name), **in the order of `device_features`**. The core keeps at most one entry per kept feature; an entry that is not a valid text becomes `null`, and the field is absent when no entry is valid. The frontend names each series with its entry in the user's language, else with the feature's name — a missing entry, a shorter array or a core that predates the field all fall back to the feature names. Ignored on the inline form, whose series carry their own `name`.

## 9. Management API (front → core)

All standard user auth, every authenticated user (the dashboard's audience), `404` for an unknown integration, widget or undeclared key:

| Route | Section |
|---|---|
| `GET /api/v1/external_integration/widget` | 2 — declared widgets of every installed integration (literal route before `:selector`) |
| `GET /api/v1/external_integration/:selector/widget/:key/content?settings=` | 3 |
| `GET /api/v1/external_integration/:selector/image/:image_key` | 6 — directly under `:selector`, never under `widget/` (route-shape collision, section 6) |
| `POST /api/v1/external_integration/:selector/widget/:key/action/:action_key` | 7 |

No new host API endpoint: the nudge travels over the integration WebSocket like `weather.refresh`.

## 10. Integration WebSocket messages

Following the C.4 convention (`external-integration.<domain>.<action>`, one type per action, `message_id` + `command-result` ack unless documented):

| Direction | `type` | `payload` |
|---|---|---|
| core → integration | `external-integration.widget.get` | `{ message_id, key, settings, language, units }` — `settings` the validated `key → value` object with defaults applied, `language` ISO 639-1, `units` `"metric"` \| `"us"` → `command-result` `data.content` (section 4); ack within **15 s** |
| core → integration | `external-integration.widget.get-image` | `{ message_id, image_key }` → `command-result` `data.image` (raw base64; PNG/JPEG/WebP ≤ 300 KB decoded, ≤ 4096 px per side read from the header); ack within **15 s** |
| core → integration | `external-integration.widget.action` | `{ message_id, key, action_key, params, settings, values }` — `values` only when the action declares `fields` (section 7), validated, defaults applied → `command-result` with optional `data.message`; ack within the widget's `action_timeout_seconds` |
| integration → core | `external-integration.widget.refresh` | `{ key }` — freshness nudge, no `message_id`, no ack; accepted only for a `key` declared in the manifest; rate-limited 1 per 10 s per `(integration, key)`, silently dropped beyond |
| core → frontend (user WS) | `external-integration.widget-updated` | `{ selector, key }` — open instances refetch |

Constants: `WEBSOCKET_MESSAGE_TYPES.EXTERNAL_INTEGRATION.WIDGET_GET` / `WIDGET_GET_IMAGE` / `WIDGET_ACTION` / `WIDGET_REFRESH` / `WIDGET_UPDATED`; `WIDGET_GET_TIMEOUT_MS = 15 s` in `server/lib/external-integration/constants.js`. An integration on an older SDK ignores the new types silently (C.4 forward compatibility).

## 11. SDK (`@gladysassistant/integration-sdk`, C.8)

| Surface | Contract |
|---|---|
| `onWidgetGet(key, cb)` | `({ settings, language, units }) => Promise<content>` — registered **by widget key** like `onAction`; the resolved content goes into `data.content` (15 s) |
| `onWidgetGetImage(cb)` | `(imageKey) => Promise<string>` — resolve the raw base64 of a declared image key (PNG/JPEG/WebP, ≤ 300 KB decoded); integration-scoped, one handler; a key is immutable for an hour core-side, so a changing image needs a changing key (section 6) |
| `onWidgetAction(key, cb)` | `(actionKey, params, { settings, values }) => Promise<string \| { message } \| undefined>` — the resolved message goes into `data.message` |
| `requestWidgetRefresh(key)` | fire-and-forget nudge (section 3); rate-limited core-side |

Dev mode: with `DEBUG=gladys-integration-sdk`, the SDK validates every content it returns against the vendored `widget-content.schema.json` **and the content budget** (section 5), and every image `onWidgetGetImage` returns against the section 6 bounds (format, decoded size, pixel size), and logs the violations — the developer reads them in the integration's own logs instead of getting a silently trimmed card. The official template (B.11) ships a **demo widget** (a `status` list, a live `value` tile bound to the demo virtual switch and a `button` toggling it).

## 12. Frontend rendering

- **One component**, `front/src/components/boxs/external-widget/`, renders every integration widget as a standard card (title = box `name` or the widget label), in the Horizon glass theme like every widget. Inside, the five slots of the canonical order (section 5) and nothing else: no layout logic reads the content.
- **States**, each translated by the core in every language, driven first by the integration status (from the widget list, live via `STATUS_CHANGED`) and only then by the content request:

  | Integration status | The card |
  |---|---|
  | `STOPPED`, `ERROR`, `DISABLED` | **stopped**: no fetch; the status, and for an admin a link to the integration page — RFC requirement (2), no zombie state: a stopped integration is visible on the dashboard as stopped, never as a spinner |
  | `LOADING`, `UNKNOWN` | *loading*, no fetch yet; the first `STATUS_CHANGED` to a serving status triggers the pull |
  | `RUNNING`, `DEGRADED` | serving: the content is pulled; `DEGRADED` shows its badge but still renders content |
  | absent from the widget list | **not installed**: hint to remove the box |

  Then, from the content request: **unavailable** (`400 REQUEST_TO_THIRD_PARTY_FAILED` → retry button, the integration's bounded message underneath); **check settings** (`422`, the failing key named); **needs a newer Gladys** (`400 WIDGET_CONTENT_VERSION_UNSUPPORTED`); **empty** (zero components); `429` → the card keeps its last content and retries after the TTL.
- **Refresh**: on mount, on `expires_at`, on `widget-updated` for its `(selector, key)`, on `websocket.connected`, and on `STATUS_CHANGED` to `RUNNING` or `DEGRADED`; every fetch coalesced core-side. Device-bound tiles and charts additionally follow `DEVICE.NEW_STATE` like the chips bar.
- **Text**: every integration string goes through the language fallback and is rendered as escaped plain text (C.1) — no Markdown, no HTML, anywhere in a widget. Dates and numbers are formatted by the core in the user's locale.
- **Action forms**: a button with `fields` toggles a form under the button row (section 7), one open at a time; a content refresh keeps it bound to the button carrying the same action key (typed values kept) or closes it when that button is gone.
- **Editor**: the picker tiles and the edit form of section 2.
- i18n in **all** languages: the box title and the state strings; everything else comes from the manifest and the content.

## 13. Security and accepted risks

- **No code path from the integration to the browser**: the vocabulary is a closed whitelist, every text is escaped, links are `https` with their domain shown, images are validated bytes served from Gladys' origin, colors and icons are enums. The XSS surface of a third-party widget is that of a device name.
- **Tenant isolation holds**: device references resolve only inside the integration's `t_service`; an integration cannot display, chart or actuate anything it does not own.
- **Everything user-triggered is bounded**: content pulls coalesced, cached, capped in flight and rate-limited on misses, images capped in size, count and concurrency, actions rate-limited and allowlisted from the integration's own content, nudges rate-limited, settings capped at 1 KB. A misbehaving widget costs its integration's own commands, never the core's stability — a slow or crashed integration yields "unavailable" tiles, RFC requirement (1).
- **Accepted**: a widget is content chosen by an unaudited third-party author and shown to every user who adds it (the trust level of the manifest description, already accepted); a `params` object is opaque to the core and echoed as declared (bounded, never user-supplied); action `values` are user-supplied by any authenticated user, but only ever for the `fields` the integration declared, each validated before the relay (section 7); the acting user is anonymous to the integration; the in-memory caches are lost on restart (a cold dashboard costs one pull per widget); an integration may misuse semantic colors — mitigated by the fact that colors only ever tint a dot, a badge or a tile accent, never a surface.

## Later leads

Each is its own capability file when it comes, additive to this one:

- a generic **integration event scene trigger** (`external-integration.event` with declared event keys — "new release", "vacuum stuck", "charge complete");
- **chip-sized widgets** (`size: "chip"` in the declaration, rendered in the chips bar);
- two more focal components — a **`map`** (tiles served without leaking the user's IP is the design question) and a **`schedule`** (a heating program or charging plan by hour);
- the acting **`user`** in `widget.action`;
- custom integration **pages** (topic 10760) reusing the same vocabulary outside the dashboard;
- AI-assisted dashboard composition on top of the published schema.

## Alternatives considered

- **Custom HTML / iframe / JS widgets**: rejected, the RFC's requirement (3) — the core could guarantee none of theme, dark mode, responsiveness, translations or security.
- **One integration type per domain** (`movies`, then recipes, transport, sports…): rejected on PR #3061 — each type is a core surface maintained forever for one domain.
- **A `widget` type for widget-only integrations**: rejected (principle 6) — a type named after one capability breaks on the first integration combining two. `provider` names the shape, capabilities name the contract.
- **`type: "device"` with empty Devices/Discovery screens for widget-only integrations**: rejected — a declaration that lies to the user and a device host-API surface the integration has no business with.
- **Static layout in the manifest + data-binding expressions**: rejected (principle 2) — a template language to maintain on two repos, for less expressiveness than a runtime tree.
- **Free composition** (dozens of components in integration-chosen order, lists with internal scrolling): rejected (principle 3, section 5) — the clutter failure mode.
- **Fixed widget sizes** (small / medium / large declared in the manifest): rejected — a Gladys box fills its column and has a natural height; the budget constrains the content directly.
- **Push (`POST /widget/content`) instead of pull**: rejected — per-instance settings make a pushed payload ambiguous, memory would hold every variant, and "trigger, not data" already gives fast freshness with a stateless nudge.
- **Core-side fetch of third-party image URLs**: rejected — an SSRF into the host network from a sandboxed container (section 6).
- **Layout containers (`row`, `columns`, nesting)**: rejected — the canonical slots and the auto-flow of tiles and buttons cover the needs with zero layout language.
- **Free colors, sizes, fonts**: rejected — semantic `color` enum only.
- **Widget data bent into device features** (a "movie" sensor): rejected, the B.18 doctrine — a device feature is a controllable or measurable thing, not a transport for structured content.
- **Validating `settings` at dashboard save time**: rejected (section 2) — the render-time validation must exist anyway.

## Out of scope

- **Input controls on the card** (sliders, selects, text fields displayed at rest): a widget at rest is read-and-tap. Setpoints, volumes and levels are device features, controlled through the core device widgets; typed input exists only behind a tap, as the action `fields` of section 7; multi-step wizards (topic 10760) are a different surface.
- Per-user widgets (content depending on who looks): a widget instance is per dashboard, and the acting user is not transmitted.
- Widgets from **internal** services: an internal service keeps writing a core box; nothing prevents a later internal adapter exposing the same `widget.get` interface, as `weather.get` is duck-typed today.
- Rich text of any kind (Markdown, HTML) inside a widget — line breaks in `body` are the formatting (C.1).
- Any change to the chips / quick-actions / house-view boxes: an integration widget is its own card.
- Generic control widgets (map, calendar, media control, thermostat card): core widget matters, tracked in `dashboard-flexible-layout-and-widgets.md`.
