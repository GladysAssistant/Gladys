# Integration catalog categories & filters

> **Status: living spec.** Phases A, B and D (§8) are implemented in the monorepo — core contracts and catalog UI — and the manifest/index contract additions are reflected in `docs/specs/external-integrations/` (§C.1, §C.5, §C.6), which remains the source of truth for those formats. The `GladysAssistant/integration-store` side (canonical schema, fallback mappings, `first_seen_at` persistence and backfill) and phase C ship separately. This document specifies the navigation of the integration catalog (the categories in the left menu of the Integrations page), its facet filters, its search and its country filter. Usual rule: a PR that changes the design of the catalog's categorization or one of the contracts below modifies this file in the same diff; a bug fix or a small adjustment that changes neither leaves it alone (see "Feature specs" in `AGENTS.md`).

Related community topics: [Intégrations : revoir découpage des catégories + mettre des filtres (topic 10419)](https://community.gladysassistant.com/t/integrations-revoir-decoupage-des-categories-mettre-des-filtres/10419) and [Filtrer la page des intégrations externes (topic 11228)](https://community.gladysassistant.com/t/filtrer-la-page-des-integrations-externes/11228). One rule governs every filter of this page: a filter earns its place when it answers a question a user actually asks while looking for an integration **and** clearly reduces the number of results. Every option added to the interface is paid by everyone, including those who never use it.

## 1. Problem

Two independent pieces of feedback pointed at the same structural problem:

1. **The "Devices" category was read as "my devices".** An entry named "Devices" in a sidebar is a strong affordance for a device inventory, and since Gladys has no global device list, users opened it expecting the devices of their installation.
2. **The categories no longer segmented the catalog** (topic 10419): the `device` type held about 77% of it, and every store entry that was not `communication` / `weather` fell into it by default. Users asked for filters (native / community, local / cloud, Gladys Plus) and for domain-oriented categories (cameras, energy, vacuums…).

The manifest `type` cannot be repaired into a browsing taxonomy: community integrations such as *Pollens*, *VigiEau* or *Prix carburants* are typed `device` not because they are devices, but because they **create devices** (sensors) in Gladys and therefore need the Devices / Discovery / Configuration screens. Authors correctly use `type` as a technical mechanism (which screens, which host-API surface), not as a domain. This spec keeps it that way.

## 2. Design principles

1. **Two orthogonal axes, never mixed again.**
   - *Browse categories* describe the **domain of use** (heating, cameras, energy…). They live in the sidebar.
   - *Facets* describe **technical attributes** (native / community, local / cloud, Gladys Plus, update available). Any integration of any category can carry any of them; they are cumulative filters (chips), never sidebar entries.
2. **`type` stays a technical key.** It keeps driving routing (`/dashboard/integration/{type}/{key}`), the screen set, the host-API surface and the non-admin visibility rules (`HIDDEN_CATEGORIES_FOR_NON_ADMIN_USERS` remains expressed on `type`). Seven technical types: `device`, `communication`, `weather`, `calendar` (`external-integrations/capabilities/calendar-type.md`), `provider` (`external-integrations/capabilities/provider-type.md`, which owns the rule: a new capability is a manifest field usable by every type, never a new type), `ai` (`external-integrations/capabilities/ai-type.md`) and `tts` (`external-integrations/capabilities/tts-type.md`). `provider`, `ai` and `tts` are hidden from non-admins like `device` and `weather`; an installed `calendar` integration is shown to them like a `communication` one, since each user enables their own account on it. Browse categories are **display metadata**, decoupled from URLs and behavior — which makes the redesign free of any data migration.
3. **The vocabulary is derived from the actual catalog, and the store is first-class.** The community side is the majority and grows without any core release: the taxonomy must be assignable from third-party manifests, with a validated controlled vocabulary and a fallback so the existing store is categorized without waiting for every author to republish.
4. **Multi-membership.** One integration can belong to several categories (Shelly is lighting *and* energy; Netatmo is climate *and* security *and* environment).
5. **No category named "Devices".** No sidebar entry may reuse a word that names a core Gladys object (device, scene, dashboard…): that word reads as "list of my X", not as a catalog section.

## 3. Controlled vocabulary

Sixteen category keys. Keys are stable English identifiers (they appear in manifests, in the store index and in URLs); labels are core-owned i18n (`integration.root.menu.<key>`), so community manifests never carry display labels.

| Key | Label (en / fr) | Definition — what the integration connects |
|---|---|---|
| `climate` | Heating & cooling / Chauffage & climatisation | Heaters, boilers, AC, thermostats, HVAC zones |
| `lighting` | Lighting, plugs & covers / Éclairage, prises & volets | Lights, smart plugs, wall switches, relays, and covers: shutters, blinds, awnings, garage doors |
| `energy` | Energy / Énergie | Meters (electricity, gas, water), solar & batteries, tariffs, consumption tracking. EV chargers and cars live under `vehicles`, which they combine with `energy` when the charger matters for the house balance |
| `security` | Cameras & security / Caméras & sécurité | Cameras, doorbells, locks, alarm-related sensors |
| `multimedia` | Multimedia / Multimédia | Speakers, TVs, streaming, casting, media remotes |
| `appliances` | Appliances & garden / Électroménager & jardin | Vacuums, kitchen & laundry appliances, mowers, watering |
| `environment` | Weather & environment / Météo & environnement | Weather providers, air quality, pollens, UV, drought, open-data daily-life feeds |
| `protocols` | Protocols & hubs / Protocoles & passerelles | Bridges and hubs that bring a whole ecosystem of third-party devices in at once: Zigbee, Z-Wave, Matter, MQTT, Bluetooth, vendor hubs. Narrow exception to the "no mechanism" rule below |
| `network` | Network & presence / Réseau & présence | LAN equipment & monitoring, presence detection, printers, home-network tools |
| `notifications` | Messaging & notifications / Messages & notifications | Messaging channels and notification providers |
| `assistants` | Voice assistants & AI / Assistants vocaux & IA | Voice-assistant bridges (Alexa, Google Home, HomeKit) and AI providers |
| `services` | Services / Services | Productivity & personal services: calendars, tasks, mail, inventories, home management, generic HTTP/JSON sensors |
| `transport` | Transport & mobility / Transports & mobilité | Public transit departures, bike sharing, parking, traffic, flights, fuel prices, parcel tracking |
| `vehicles` | Vehicles & EV charging / Véhicules & recharge | Connected cars and EV chargers (wallboxes, charge points). A charger that also matters for the home energy balance declares `energy` too |
| `servers` | Servers & self-hosting / Serveurs & auto-hébergement | NAS, hypervisors, backups, self-hosted services and their monitoring, UPS, printers' server side |
| `leisure` | Leisure, sport & games / Loisirs, sport & jeux | Gaming platforms and game servers, sports results, cinema programmes, culture and hobby feeds |

The last four keys (`transport`, `vehicles`, `servers`, `leisure`) were added when the store passed 750 integrations (topic 11228), by the two-question rule above: each answers a question a user asks and takes a few dozen integrations out of a shelf that had outgrown the screen. The list stays **flat**: nested sub-categories would only move the problem into the menu. The shelves the country filter (§4) already slims down — national weather providers under `environment`, regional boiler brands under `climate` — are deliberately **not** split. `health` is the next key to consider, once the threshold-and-question rule is met.

The `weather` type is absorbed by `environment` as a browse category (the `weather` *type* remains, unchanged, as the technical contract for weather providers).

### Vocabulary governance

Mirroring the rules of `device-feature-categories.md`:

- **A category describes a domain of use, never a brand, a protocol name used as marketing, or a mechanism.** Litmus test: would a user who does not know the brand look for it under this word?
- **`protocols` is the single, narrow exception**, because "which hub do I need to talk to my Zigbee / Z-Wave / Matter devices?" *is* how users shop for that shelf. It is gated by three assignment rules:
  1. `protocols` is reserved for integrations **whose purpose is to bring in third-party devices the integration does not own** (Zigbee2mqtt, Z-Wave JS UI, Matter, MQTT, SmartThings, vendor hubs). An integration that talks a protocol to reach *its own* products belongs to its domain (Philips Hue speaks Zigbee and is `lighting`).
  2. When such a bridge has a dominant domain of its own, it declares that domain **in addition** to `protocols` (Broadlink → `protocols`, `multimedia`).
  3. Transport or radio alone never justifies `protocols`. A presence sensor that happens to use Bluetooth is `network` (presence) first — see §7. No other category may claim a comparable exception; adding one requires amending this paragraph.
- **Adding a key** requires ≥3 concrete candidate integrations (the same threshold that gates sidebar visibility, §5) and is done by a PR that modifies, in the same diff: this spec, the core enum (validation + i18n labels), and the canonical schema in `GladysAssistant/integration-store`. Renaming or removing a key follows the same path plus a redirect entry (§5).
- **An integration declares 1 to 3 categories.** More than 3 means the assignment is lazy, not the vocabulary too narrow.

## 4. Facets and sorting

Facets are cumulative filter chips displayed above the grid, combinable with the category, the search field and each other. All facet state is carried in the URL query string, so that "back" restores the exact view.

| Facet | Values | Data source |
|---|---|---|
| Origin | Native / Community | `external` flag computed by the front |
| Transport | Local / Cloud | `local` / `cloud` fields (native JSONs) and `manifest.transports`, normalized as below |
| Gladys Plus | Requires Gladys Plus | `gladysPlus` field (native JSONs only; extending it to the manifest is an open question, §9) |
| Updates | Update available | `updateAvailable`, also shown as the conditional "Updates" sidebar entry (`external-integrations/core/frontend.md`, B.8) |

**Transport normalization.** Native JSONs carry two independent booleans (`"local": true`, `"cloud": true`), manifests carry an array (`"transports": ["local", "cloud"]`, 1..2 unique values, §C.1 of `external-integrations/contracts/manifest.md`). The front normalizes both into the same set before filtering:

| Source shape | Normalized set | Local chip | Cloud chip |
|---|---|---|---|
| native `local: true` only / manifest `["local"]` | `{local}` | matches | — |
| native `cloud: true` only / manifest `["cloud"]` | `{cloud}` | — | matches |
| native both booleans true / manifest `["local", "cloud"]` | `{local, cloud}` | matches | matches |
| native neither key present / manifest without `transports` | `{}` (unspecified) | — | — |

Rules: only `true` sets a transport; an integration supporting both transports matches **both** chips, so selecting Local and Cloud together is a union; values outside the `local` / `cloud` enum are ignored. `{}` is never guessed from the integration `type`: an entry without the data matches neither chip.

**Scaling to a thousand integrations (topic 11228).** Three mechanisms keep the catalog usable as it grows, and none of them adds a control the user has to understand first:

- **The search is the first filter** (`front/src/routes/integration/catalog-search.js`). It reads more than the card shows: the name; **every language** of the description; the search-only **`keywords`** of the manifest (§6.2, never displayed); the **repository owner** (`store_slug`), which answers "what else did this author publish?" without an author filter; and the **names of the countries** the integration is declared for, in the user's language and in English. Several words are all required, in any order; accents and case are folded. Results are **ranked**: name starting with the search, then name containing every word, then keywords or author, then the rest — the chosen sort orders each group. **A search looks through the whole catalog**: typing on a browse category leaves the shelf for "All integrations", and the country filter is lifted, so a search never says "no result" about something the catalog has. The inventories (Favorites, Installed, To update) keep their scope. The server-side `search` parameter of `GET .../store` matches the same manifest fields (name, descriptions, keywords, `store_slug`).
- **The country filter is the one filter nobody sets.** Regional specificities are the largest source of noise in the catalog (national weather providers, transit networks, utilities…). Each integration may declare the **`countries`** it is usable in (§6.2, ISO 3166-1 alpha-2); an integration without the field is worldwide. The **country of the instance** is derived, with no setting, from the time zone Gladys is configured with (`TIMEZONE` system variable; the browser's time zone as a fallback) through a static table generated from the IANA database (`front/src/config/timezoneCountries.js`). The **browse views** (All and the categories) show the worldwide integrations and the ones declared for that country. The filter is **invisible until it hides something**: a line above the grid then names the country, says how many integrations are hidden and offers to show all countries (`?country=all` in the URL, carried like the other filters). It is never applied to the inventories, never to a search, **never to an installed integration** (it is the user's whatever country it was published for), and nothing is hidden when the country cannot be derived. The sidebar threshold (§5) is counted on the same country-visible set the grid shows. An installed card reads its keywords and countries from the **union** of its running image's manifest and its lite index entry. The data follows the same fallback chain as `categories` (§6.3): the front reads the entry-level `countries` of the index first, then the manifests. A wrong assignment only hides an integration from the browse views of one country, never from the search, which is the safety net.
- **Small things that count.** An **"Installed" badge** on the cards of the browse views. A **"Last updated" sort**, from the `github.pushed_at` the lite index carries (the natives sink as an undated block, like under "Newest first"). The **count compared to the whole catalog** visible to the user as soon as a shelf, a facet or a search narrows it (the country scope alone is not a filter the user chose: it shows the bare count of what is displayed), followed by a single **"Clear filters"** link that releases shelf, facets and search at once. And **coming back to the same place**: a card click remembers the catalog URL, the pages of cards rendered and the scroll position, restored when the catalog is opened again on that URL (in memory only).

Deliberately **not** done, by the same rule: a "without Gladys Plus" filter (a handful of integrations need Plus), a "not installed" filter (the badge answers it), an author filter (the author is searchable), a minimum Gladys version filter (the compatibility check at install time already gates it), a "tested / untested" status (self-declared, hence not reliable), an install counter (most recent integrations would read "0") and nested sub-categories (§3).

**Sorting.** The A→Z / Z→A selector has a **"Newest first"** option, answering the original need of topic 10419 (discovering what is new without rescrolling the whole catalog), from the per-entry `first_seen_at` of the store index (§6.3). A "New" badge marks the cards first seen less than 30 days ago.

Ordering rules, so that the sort is stable across catalog refreshes:

- **Normalization**: `first_seen_at` is a UTC ISO-8601 timestamp, compared as an instant (never as a raw string across mixed offsets).
- **Missing values sort last**, after every dated entry, in both directions of the selector: an unknown date is not "very old", it is unknown.
- **Deterministic tie-breaker**: equal timestamps (and the whole undated block, notably every native integration) fall back to A→Z on the display name, then on the stable identifier (§7).

Two consequences:

- **Backfill.** The indexer seeds `first_seen_at` of the entries it already knew once, in this order: the GitHub repo `created_at`, else the date of the repo's first commit, else the `generated_at` of the oldest index that contains the `store_slug`. The C.6 `github.pushed_at` is explicitly **not** usable: a documentation commit would reshuffle the catalog.
- **Native integrations** have no `first_seen_at` and sit in the undated block: a core integration shipped in a recent release never surfaces under "Newest first" (§9.5).

## 5. Frontend behavior

- **Sidebar** = `All`, `Favorites`, `Installed`, conditional `Updates`, then the categories of §3 in the table's fixed order (stable, not count-ordered). Flat: no nesting, no per-category counts.
- **Visibility threshold**: a category appears in the sidebar only when it contains **≥3 integrations** visible to the current user (counted after the role filter and after the country filter of §4 when it applies, so the menu never offers an empty shelf). Below-threshold categories stay routable by URL and their integrations remain reachable through `All`, search and favorites. This lets the vocabulary contain forward-looking keys without cluttering the menu.
- **Category views** live at `/dashboard/integration/{categoryKey}`. Legacy paths redirect, and a legacy bucket that is *split* across several new shelves goes to the catalog root rather than to one of them — redirecting to a single shelf would hide the other half from anyone arriving with a bookmark:
  - `device` → catalog root (split across nearly every new category);
  - `communication` → catalog root (split between `notifications` and `assistants`);
  - `calendar` → `services`, `weather` → `environment` and `tts` → `assistants` (1:1, no split);
  - `music`, `health` and `navigation` → catalog root (routes that no integration type carries any more).
- Category keys are reserved words: they must never collide with `favorites`, `updates`, nor with any legacy type path listed above.
- **Integration page URLs are unchanged** (`/dashboard/integration/{type}/{key}`): `type` is technical (§2.2), so no external doc link or bookmark breaks.
- **Uncategorized integrations** (store entries with no declared or fallback categories) appear under `All` and in search only — visible, but not promoted. The indexer warns their author (§6.3).
- A card can appear under several categories (multi-membership); counts are per-view and may sum to more than the catalog size.
- **Counts are only shown once the catalog is complete**: while the community integrations load, the page says so rather than counting the native integrations alone. The loading, paging and lazy-cover rules of the grid are owned by `external-integrations/core/frontend.md` (B.8); the catalog is fed by the lite store index (`external-integrations/contracts/indexer-formats.md`, C.6).

## 6. Data contracts

### 6.1 Native catalog (`front/src/config/integrations/*.json`)

Each entry carries a `categories` array (1..3 keys from §3). The four per-type JSON files remain as they are (they encode `type`, still needed); `config/integrations/index.js` additionally exposes the category → integrations mapping used by the sidebar. Labels come from `integration.root.menu.<key>` in the i18n files.

### 6.2 Manifest (`gladys-assistant-integration.json`)

**Optional** fields:

```json
"categories": ["climate", "energy"],
"keywords": ["WiiM", "Arylic", "Audio Pro"],
"countries": ["FR", "BE"]
```

`keywords` (1..10 unique strings of 2–30 characters, compared once trimmed and lowercased) and `countries` (1..20 unique upper-case ISO 3166-1 alpha-2 codes) are **shape-validated only** — rejecting when malformed, like `transports` — and read by the catalog search and the country filter (§4). Neither is ever displayed on a card. Both travel in the lite index (`external-integrations/contracts/indexer-formats.md`, C.6) and are subject to the same `gladys_version` gate as `categories` below.

The validation of `categories` runs in **two ordered stages**: a strict `enum` on the items would reject a manifest published with a newer vocabulary, the opposite of the forward compatibility this field needs.

1. **Shape — rejecting.** `categories` must be an array of 1 to 3 unique, non-empty strings. Anything else is a **validation error**, like any other bad field. This is what `manifest.schema.json` carries — deliberately **without** an `enum` on the items.
2. **Vocabulary — filtering.** Each item is then matched against the §3 enum *in code* (`externalIntegration.validateManifest.js`): unknown keys are **dropped with a warning**, known keys are kept. An integration is never rejected because it declares a category the instance has not heard of.

If every declared key is unknown, the integration is treated as uncategorized (§5), **not** as a validation error; the core then **removes** the field from the validated manifest rather than storing an empty array, which would fail the shape stage on a second validation. The store index applies the same fallback chain as any other uncategorized entry (§6.3).

The core and the canonical schema owned by `GladysAssistant/integration-store` implement both stages identically and are kept in lockstep. The only permitted asymmetry: the store indexer, which always knows the current vocabulary, surfaces the stage-2 drop as an author-facing warning, while an instance running an older core drops silently.

**Compatibility rule**: the core validates manifests with a strict field allowlist (`additionalProperties: false`), so an older Gladys **rejects** a manifest carrying an unknown *top-level* field at install / update time. Therefore, enforced by the indexer as a validation error: *a manifest declaring `categories`, `keywords` or `countries` must set `gladys_version` to at least the first release whose validator accepts the field*. This turns a cryptic install failure on old instances into the standard "requires Gladys ≥ X" gate.

### 6.3 Store index (`index.json`)

The indexer computes and exposes, per entry:

- `categories`: the manifest's `categories` if present and valid, otherwise the entry from a **fallback mapping file** maintained in the `GladysAssistant/integration-store` repo (keyed by `store_slug`, amendable by simple PR, including by the integration's author), otherwise `[]` (uncategorized, with a validation warning surfaced to the author).
- `first_seen_at`: first indexing date of the `store_slug` (for the entries the indexer already knew, the date of the backfill rule of §4), persisted across rebuilds (powers "Newest first", §4).
- `countries`: the manifest's `countries` if present, otherwise the entry from a `countries` fallback mapping, otherwise `[]` (worldwide) — the fallback chain and the format are the contract of `docs/specs/external-integrations/contracts/indexer-formats.md` (C.6), not repeated here.

Placing the data at the **index level** is what makes the redesign work without republishing: the front reads the index entry's `categories`, never `manifest.categories` alone. The core projects these entry-level fields into its catalog (`store.getCatalog.js` copies an explicit list of top-level index fields: `categories`, `first_seen_at` and `countries` are part of it; malformed country codes are dropped, an index predating a field reads as uncategorized / worldwide).

**Compatibility matrix.** "Backward compatible" is only true field by field:

| | Old core (validator without `categories`) | New core |
|---|---|---|
| Manifest **without** `categories` | Unchanged: installs, no categories, index fallback still applies for browsing | Installs; categories come from the fallback mapping, else `[]` |
| Manifest **with** `categories` | **Install/update fails** (unknown top-level field) — which is why the indexer requires a `gladys_version` gate (§6.2) | Installs; manifest categories win over the fallback mapping |
| Index entry with `categories` / `first_seen_at` / `countries` | Ignored by the `getCatalog` projection: browsing and installing are unaffected | Read |

So: **browsing is backward compatible in both directions, installing a `categories`-declaring manifest is not** — it is gated, by design, on `gladys_version`. The fallback file is expected to shrink over time as authors adopt the manifest field, which always wins over it.

§6.2 and §6.3 describe additions to the manifest and the indexer formats, whose source of truth is `docs/specs/external-integrations/` (§C.1, §C.5 payload, §C.6): a change to one of them lands there in the same diff.

### 6.4 What does not change

`type` (values, semantics, screens, host-API surface, non-admin hiding), the device-feature taxonomy (`device-feature-categories.md`), install flows, and every integration-page URL.

## 7. Proposed assignment of the current catalog

The assignment itself is no longer listed here: it lives in the artefacts it seeded, keyed by **immutable identifiers only**:

- native entries → the `categories` field of each entry of `front/src/config/integrations/*.json`, keyed by the integration `key` (§6.1);
- community entries → the manifest's `categories`, else the fallback mapping file of `GladysAssistant/integration-store`, keyed by `store_slug` (§6.3), never by the manifest `name`.

Display names are not identifiers: several appear twice in the catalog, once native and once community (*Netatmo*, *Philips Hue*, *Telegram*, *Tuya*… — migrations in progress, which naturally receive the same categories), and an author may rename their integration.

Assignments that illustrate the governance rules of §3: *Bluetooth Presence* is `network` first (presence detection that happens to use a radio), with `protocols` as a secondary membership; the native *Xiaomi Home* is a gateway (`protocols`) while the community one drives appliances (`appliances`) — same name, different products; *Overkiz* is primarily a covers hub, hence `lighting` (which carries covers, §3) alongside `protocols` and `climate` (§9.6). The native *Matter Bridge* (key `matter-bridge`) goes the opposite way from its near namesakes: *Matter* and *Matterbridge* bring third-party devices **into** Gladys (`protocols`, rule 1 of §3), whereas *Matter Bridge* exposes the Gladys devices **to** the Matter ecosystems (Apple Home, Google Home, Alexa…), the job of the voice-assistant bridges, hence `assistants` and a `communication` type, like HomeKit and Google Home. The names stay as they are: the two shelves and the card descriptions tell them apart.

## 8. Rollout

Phases, each independently shippable:

- **Phase A — contracts (implemented in the monorepo).** Core: the optional `categories` manifest field (two-stage validation, §6.2), `categories` and `first_seen_at` in the `getCatalog` projection, `docs/specs/external-integrations/` (§C.1, §C.5, §C.6) updated. Store repo, shipped separately: canonical schema, fallback mapping keyed by `store_slug`, `first_seen_at` persistence and backfill (§4), author-facing validation warnings.
- **Phase B — catalog UI (implemented).** Sidebar driven by categories (§5) with the redirects, facet chips with the transport normalization (§4), "Newest first" sort and "New" badge, i18n labels.
- **Phase C — ecosystem adoption.** Website developer docs, SDK template and example manifests declare `categories`; the fallback mapping shrinks as authors adopt the field.
- **Phase D — scaling to a thousand (topic 11228, §4; implemented in the monorepo).** The four new keys of §3, the ranked search, the "Installed" badge, the "Last updated" sort, the count against the whole catalog with "Clear filters", the position restore, the `keywords` / `countries` manifest fields, the entry-level `countries` in the `getCatalog` projection (§6.3, C.6) and the country filter. Store repo, shipped separately: canonical schema with the two fields, `countries` fallback mapping, reassignment of the existing entries to the four new keys. Until the store ships its side, the new keys hold the natives and the manifests that declare them, and the country filter hides nothing (no `countries` anywhere = everything worldwide).

**Cross-repository release order.** "Same diff" cannot span repositories: the monorepo side ships together (the front only reads what its own core projects), and the `GladysAssistant/integration-store` side may ship before or after — index entries with the new fields are ignored by cores that predate the projection (§6.3 matrix), and a core that reads the fields from an index that does not carry them yet shows community integrations as uncategorized until the indexer ships.

**Explicitly out of scope**: a global "My devices" inventory page. It is the other half of the original feedback (users looking for their devices), it deserves its own spec, and nothing here blocks it — but no catalog re-labeling replaces it.

## 9. Open questions

1. **Gladys Plus facet for community integrations**: `gladysPlus` exists only in the native JSONs. Manifests using Plus-relayed webhooks (`webhooks` field) could be detected mechanically; a declarative manifest flag is the alternative.
2. **Counts in the sidebar**: show per-category counts next to labels, or keep the menu quiet?
3. **`services` seeding**: the category was born below the sidebar threshold; candidates (calendar / task / photo services) validate the key.
4. **Category order**: fixed editorial order (§3 table) vs alphabetical-by-label (locale-dependent). This spec uses the fixed order, so that related shelves stay adjacent in every language.
5. **A `released_at` for native integrations** (§4): without it, "Newest first" can only ever rank community integrations. Adding the field to the native JSONs is cheap; deriving it from the Gladys version that introduced the entry avoids hand-maintained dates.
6. **A dedicated `covers` key**: covers (shutters, blinds, awnings, garage doors) are carried by `lighting`. Promoting them to their own key needs ≥3 concrete covers-first candidates per the governance rule; today only *Overkiz* is one.
