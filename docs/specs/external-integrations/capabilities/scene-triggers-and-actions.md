> Part of the [external integrations living spec](../README.md) — the layout, the editing rules and the cross-repo map are there.

# Scene triggers and scene actions declared by external integrations

Community request (topic 10870): external integrations should be able to declare their own scene triggers and scene actions, so that Gladys can be extended without a core update.

## 1. The problem

Every trigger and every action of the scene editor is a **core enum** (`EVENTS.*` / `ACTIONS.*` in `server/utils/constants.js`, a checker, a handler, a closed Joi shape, a component per type). An internal service that needs one gets it by editing the core. An external integration has no such path, and the generic surfaces it does have do not cover the need:

- **A device feature is a state, not an event.** `POST /state` + the `device.new-state` trigger cover everything that *is* a value (a temperature, a switch, a presence). They do not cover what *happens*: a licence plate recognized, an object detected on a camera, a doorbell pressed, an NFC tag scanned. Bending a feature into that role loses the event's data, races on two events in a row and pollutes the state history.
- **A `device.set-value` is a value, not an operation.** "Take a snapshot of this camera", "clean these three rooms", "announce this text on that speaker" are operations with several parameters and a result. The manifest `actions` (C.1) model them, but only as buttons on the Configuration screen, unreachable from a scene.

## 2. Design principles and decisions

**Declared in the manifest, rendered by the core.** The integration declares its triggers and actions with the **same flat field format as the `config_schema`** (C.1). The core validates the declaration at install, renders the cards in the scene editor with the existing form engine, matches the events and relays the actions. No code injected, no custom component, no core update.

**The core matches, the integration knows nothing about scenes.** The integration fires a **typed event with data** and the core compares it with the triggers the user configured. The integration never learns which scenes exist (nothing to leak, nothing to resynchronize on reconnection), the matching is deterministic and testable in the core, and the user's configuration stays in Gladys. The price is a matching model deliberately kept **simple**: equality and membership on declared fields (§4.2). Thresholds, operators and durations stay on device features, through the `device.new-state` trigger.

**"Trigger, not data"**, the doctrine of the webhooks and of the weather nudge (B.17, B.18). An event says *"this happened, with these details"*; it triggers a scene, it never sets a state. Whatever is a state goes through `POST /state`. The two paths are complementary, never interchangeable.

**At most once, no queue, no retry**: the reliability rules of C.4 apply as-is. An event is evaluated once by the core; an event fired while Gladys is unreachable is a failed HTTP call the integration sees and handles. A scene action is emitted once to the integration; a timeout or a `success: false` fails that action, and only that action.

**No new authority class.** An integration already triggers scenes through the `device.new-state` trigger fed by its `POST /state`. A scene event only reaches the scenes whose author bound *that* trigger of *that* integration, and a scene action only runs where a scene author placed it. The install screen therefore **informs** ("adds N triggers and N actions to the scene editor") and enforces nothing new. Event spam is bounded by a rate limit (§5).

**Nothing hardcoded in the core.** The scene engine gains **one** trigger type and **one** action type, both generic, carrying the integration selector and the declared key. The integration is reached through its proxy service in the stateManager (`service.getService(selector)`), extended with a `scene` capability object like `message.*` and `weather.*` before it.

## 3. Declaration in the manifest

Two optional top-level fields, declarable by **every** integration type (`device`, `communication`, `weather`, `provider`…).

`scene_triggers` and `scene_actions` are **capability fields** in the sense of `capabilities/provider-type.md`: any type may declare them on top of its primary contract, and an integration whose whole contract is its declarations (an events-only bridge) is a `provider` — the two fields count for the "at least one capability field" rule of that type (`CAPABILITY_MANIFEST_FIELDS`).

```json
"scene_triggers": [
  {
    "key": "object_detected",
    "label": { "en": "Object detected", "fr": "Objet détecté" },
    "description": { "en": "Frigate detected an object on a camera.", "fr": "Frigate a détecté un objet sur une caméra." },
    "fields": [
      { "key": "camera", "type": "select", "source": "devices", "label": { "en": "Camera", "fr": "Caméra" }, "required": true },
      { "key": "label", "type": "multi_select", "label": { "en": "Object types", "fr": "Types d'objet" },
        "options": [
          { "value": "person", "label": { "en": "Person", "fr": "Personne" } },
          { "value": "car", "label": { "en": "Car", "fr": "Voiture" } },
          { "value": "dog", "label": { "en": "Dog", "fr": "Chien" } }
        ] },
      { "key": "zone", "type": "string", "label": { "en": "Zone (optional)", "fr": "Zone (optionnel)" },
        "placeholder": { "en": "driveway" } }
    ],
    "variables": [
      { "key": "label", "type": "string", "label": { "en": "Object type", "fr": "Type d'objet" } },
      { "key": "zone", "type": "string", "label": { "en": "Zone", "fr": "Zone" } },
      { "key": "score", "type": "number", "label": { "en": "Confidence", "fr": "Confiance" } }
    ]
  }
],
"scene_actions": [
  {
    "key": "create_snapshot",
    "label": { "en": "Take a snapshot", "fr": "Prendre un instantané" },
    "timeout_seconds": 20,
    "fields": [
      { "key": "camera", "type": "select", "source": "devices", "label": { "en": "Camera", "fr": "Caméra" }, "required": true },
      { "key": "caption", "type": "string", "label": { "en": "Caption", "fr": "Légende" } }
    ],
    "outputs": [
      { "key": "clip_id", "type": "string", "label": { "en": "Clip identifier", "fr": "Identifiant du clip" } }
    ]
  }
]
```

**`scene_triggers`** (1–20 entries, validated by the indexer **and** the server, per entry):
- `key` (required): `^[a-z0-9_]+$`, ≤ 40 characters, unique among the triggers of the manifest — the identifier the integration fires (§5) and the one stored in the scenes (§4). **Never renamed** once published: a renamed key is a removed key for every scene that uses it. Removing a key is supported, as a **breaking update** whose consequences are defined in §8;
- `label` (required, multi-language, `en` required), `description` (optional, multi-language);
- `fields` (optional, ≤ 10): the **filters** the scene author fills in, same format as the `config_schema` (C.1) with a restricted type list (below). Each field is compared with the event's value of the same key (§4.2). A field left empty by the user is a wildcard; `required: true` denies the wildcard in the editor. `default` is honored by the editor, and the dynamic sources are resolved as everywhere else (`source: "devices"` to the integration's devices, `source: "houses"` to the houses of Gladys — C.1). A `multi_select` field is a **filter UI** ("match any of these"), never a shape of the event: the event carries **one** value per key. A field may declare `visible_if` (C.1): a **hidden filter is a wildcard** whatever the scene stored (§4.2), and is never required in the editor;
- `variables` (optional, ≤ 20): **the only data the event exposes** to the scene's actions (`{{triggerEvent.data.<key>}}`, §4.3). Per entry: `key` (`^[a-z0-9_]+$`, unique among the variables), `type` (`string` | `number` | `boolean`), `label` (multi-language, `en` required), `description` (optional). **This list is a whitelist**: an event key declared nowhere in it never reaches an action, and a key declared only in `fields` is used for matching and nothing else. A key may be declared in both lists (`label` and `zone` above are filterable **and** readable; `camera` is left out of `variables` on purpose to make the rule visible).

**`scene_actions`** (1–20 entries, per entry):
- `key`, `label`, `description`: same rules as the triggers (`key` unique among the actions — triggers and actions are two namespaces);
- `fields` (optional, ≤ 10): the parameters of the action, same format as the trigger fields (type list below). `required` and `default` follow the `config_schema` semantics; `source: "devices"` passes the chosen `external_id` and `source: "houses"` the chosen house `selector`, like a manifest action (C.1). **`string` fields accept scene variables** (`{{…}}`), resolved by the core before the action is sent (§4.4). Adding a `required` field **without a `default`** to an already-published action is a **breaking change** for every scene using it (§8);
- `timeout_seconds` (5–120, default 30): the ack delay granted to the command, the same exception to the 5 s rule as the manifest `actions`;
- `outputs` (optional, ≤ 20): the values the action returns to the scene, exposed to the following actions as `{{<column>.<row>.<key>}}` (§4.4). Same entry format as `variables`, same whitelist rule. **Scalars only** — an identifier, a count, a short text —, never an image or a file (§13).

**Field types allowed in `fields`**: `string`, `number`, `select`, `multi_select`, `section` for both; **`boolean` for actions only** — a boolean toggle has no empty state, so a boolean trigger filter could never express "any" (a `select` with the two values gives the three states). **Refused at validation**: `secret` (a scene's JSON is readable by every user through `GET /api/v1/scene`), `oauth2` and `account_link` (linking an account is integration-scoped, it happens on the Configuration screen). A `section` keeps its primer role and may use `{{gladys_host}}`; **`{{port:<name>}}` is refused** in these sections, for the reason the `contact_schema` refuses it (C.1): the scene editor never loads the container detail that resolves it. Fields are validated by the `config_schema` field validator with the type restriction on top — no second engine.

**Indexer and compatibility**: the canonical `manifest.schema.json` (repo `GladysAssistant/integration-store`) carries two definitions (`sceneTrigger`, `sceneAction`, both `additionalProperties: false`) and the two top-level array fields; the vendored copy and the code mirror (`MANIFEST_FIELDS`, `validateManifest`) follow in the same diff. Like `categories` (C.1), declaring either field requires `gladys_version` ≥ the first release whose validator accepts it: older cores reject unknown manifest fields.

## 4. Core side: the scene engine

### 4.1 One generic trigger type, one generic action type

Two constants — the scene model validates `type` against the flattened `EVENTS` and `ACTIONS` trees, so a per-integration `type` string is not an option; the integration and the key are carried as fields:

- `EVENTS.EXTERNAL_INTEGRATION.SCENE_EVENT = 'external-integration.scene-event'` (the trigger);
- `ACTIONS.EXTERNAL_INTEGRATION.SCENE_ACTION = 'external-integration.scene-action'` (the action).

Stored shapes (the `t_scene.triggers` / `t_scene.actions` JSON, validated by the Joi schemas of `models/scene.js`):

```json
{ "type": "external-integration.scene-event", "integration": "ext-frigate", "trigger_key": "object_detected",
  "fields": { "camera": "ext:frigate:front", "label": ["person", "car"], "zone": null } }
```
```json
{ "type": "external-integration.scene-action", "integration": "ext-frigate", "action_key": "create_snapshot",
  "fields": { "camera": "ext:frigate:front", "caption": "Visitor: {{triggerEvent.data.label}} in {{triggerEvent.data.zone}}" } }
```

- `integration`: the integration's **selector** (`ext-…`, the identifier its proxy service is registered under in the stateManager);
- `trigger_key` / `action_key`: the declared key. **Not `key`**: the scene engine stamps a runtime `key` on every trigger in memory, which would overwrite a persisted one;
- `fields`: an object of the user's values, validated by Joi for its **shape only** — values are strings, finite numbers, booleans, `null`, or arrays of strings/numbers (`multi_select`); ≤ 10 keys, each `^[a-z0-9_]+$`. The values are nested under `fields` to stay out of the flat trigger/action namespace.

**The manifest is consulted at execution time, never at save time.** The scene model has no access to manifests and must not get any: a scene must load, save and display even when its integration is uninstalled or stopped, exactly like a scene referencing a deleted device. The value-level validation (required fields, enum membership, dynamic `source` values) is the editor's job on the way in, and the proxy service's job on the way out (§4.4).

### 4.2 Trigger matching

The integration fires an event (§5); the supervisor emits it on the scene pipeline:

```js
this.event.emit(EVENTS.TRIGGERS.CHECK, {
  type: EVENTS.EXTERNAL_INTEGRATION.SCENE_EVENT,
  integration: service.selector,
  trigger_key: 'object_detected',
  filters: { camera: 'ext:frigate:front', label: 'person', zone: 'driveway' }, // the declared fields, for matching (§5)
  data: { label: 'person', zone: 'driveway', score: 0.92 },                   // the declared variables, for the actions (§5)
  // only when a declared field has a visible_if (C.1): the display conditions, for matching
  filter_fields: [{ key: 'camera', default: undefined, visible_if: undefined }, /* … */],
});
```

The event carries **two objects built by the supervisor from the declaration** (§5): `filters`, keyed by the trigger's `fields`, read by the matcher and by nothing else; `data`, keyed by the trigger's `variables`, read by the actions and by nothing else. Both are complete — every declared key is present, `null` when the integration did not send it. When at least one declared field has a `visible_if`, the event also carries **`filter_fields`**: the declared fields (sections excluded: they hold no filter value and are never referenced by a condition) reduced to `{ key, default, visible_if }` — what the matcher needs to know which filters the editor showed, without a manifest lookup (§4.1). It is absent otherwise, and the matching is then exactly the one below without its visibility rule; like `filters`, it never enters the scope.

The checker of this type matches the event against every active scene's triggers of that type:

1. `event.integration === trigger.integration && event.trigger_key === trigger.trigger_key`, else no match;
2. for each key of the **stored** `trigger.fields`, with `expected = trigger.fields[key]` and `actual = event.filters[key]`:
   - `actual === undefined` → the key is **not on the current declaration** (a filter removed by an update, §8): the stored value is stale, the key is **skipped** — no manifest lookup needed, `filters` is complete by construction;
   - `expected` is `null`, `''` or `[]` → **wildcard**, the key is skipped;
   - `event.filter_fields` is present and the key is **hidden** for the stored values (the rule the editor renders with: a referenced value that is not set falls back to its `default`, and a chain of conditions hides a whole branch) → **wildcard**, the key is skipped — a stale value left by an earlier choice (an IR protocol kept after switching the source to RF) never filters what the editor no longer shows;
   - `actual === null` (declared, but absent from this event) while `expected` is set → **no match**;
   - `expected` is an array (`multi_select`) → match iff `actual` is one of its values (`===`);
   - otherwise → match iff `actual === expected` (strict: a `number` field is compared as a number, a `select` value as the string it is; the editor stores the typed value and §5 coerces the event side to the same type);
3. every key matched → the scene runs, with a **reduced** `triggerEvent`: `{ type, integration, trigger_key, data }` — **`filters` never enters the scope** (§4.3). For this, a trigger checker may return an object, which then becomes the `triggerEvent`; a checker returning `true` keeps the raw event, so the existing checkers are unchanged.

A field **added** by an update is simply absent from the stored `fields` of older scenes: nothing to iterate, hence a wildcard, `required` or not — `required` is an editor rule, honored the next time the scene is opened.

Nothing else is evaluated: no operator, no threshold, no duration, no regex. That is the whole matching model, and it is deliberate (§2): a need for `>` on an event value is a sign that the value is a state and belongs to a device feature.

The integration is told nothing about the scenes: no subscription when a scene is added or removed, it fires unconditionally and the core filters. The other listeners of `EVENTS.TRIGGERS.CHECK` (Google Home / Alexa forwarders, HomeKit) ignore the new type.

### 4.3 What the actions see

The scope carries the event under `triggerEvent`, so a declared variable is `{{triggerEvent.data.<key>}}`, rendered by the same Handlebars rendering (`noEscape`) as every templated action field. `triggerEvent.data` holds **exactly the declared `variables`** (§5), and `triggerEvent` holds nothing else than `type`, `integration`, `trigger_key` and `data`: `{{triggerEvent.filters.camera}}` renders empty like any unknown path, and an integration that wants a filter readable declares it as a variable too (§3). Several triggers of this type in one scene all resolve to the single `triggerEvent` that fired: the variable picker of the editor shows each `triggerEvent.data.<key>` once, whichever triggers declare it.

### 4.4 Action execution

The scene engine resolves the integration, and the supervisor does the rest:

1. **Resolution**: `service.getService(action.integration)` → the proxy service. Absent (uninstalled), or without a declared `scene_actions` → the action fails with a clear error (`EXTERNAL_INTEGRATION_NOT_FOUND` / `SCENE_ACTION_NOT_DECLARED`).
2. **Relay**: `proxy.scene.runAction(action.action_key, action.fields, { render })` — the **stored** fields, untouched, plus a `render(string)` callback built from the scope. The supervisor (`runSceneAction`) then works **in this order**, the declaration being consulted once and driving every step. It differs from `runAction` (the Configuration-screen path) **because the stored values can be older than the declaration** (§4.1, §8):
   1. finds the declaration in the manifest's `scene_actions` (`404`-class error if absent — a key removed by an update, §8);
   2. **strips** every stored key that is not on the current declaration (never rendered, never an error) and **omits** every optional value that is `null` or `''` — `runAction` answers `422` on both, because on the Configuration screen the form and the declaration are always the same version;
   3. applies the declared `default` of every absent field;
   3b. **keeps only the visible fields** (`visible_if`, C.1, evaluated on the values of step 3): a hidden field is dropped — never rendered, validated, required or relayed — so a stale value of an earlier choice never fails the action;
   4. **renders, through `render`, only the fields whose declared type is `string`**. A `select` value is an enum member, not a template: it is passed through untouched, like every `number`, `boolean` and `multi_select` value;
   5. **validates the result** against the declared `fields` with the existing engine (`required`, dynamic `source` values resolved like everywhere else) — nothing unvalidated reaches the container, and a genuinely stale scene (a required field added without a default, §8) fails loudly in the logs instead of sending garbage;
   6. **reserves an in-flight slot, before any wait**: at most **10 pending scene actions per integration**, counted from this reservation to the terminal outcome — an 11th fails immediately (`EXTERNAL_INTEGRATION_BUSY`), before the connection wait. The slot is released on **every** terminal outcome (ack, `success: false`, timeout, connection wait expired);
   7. **one deadline for the whole relay**: `deadline = entry + timeout_seconds`, started **when the scene reaches the action**, before step 1. The wait for the integration's connection (the message relay's window, C.4, capped at 15 s) and the command itself (`SCENE_ACTION_RUN`, `{ key, fields }`) both run against it — a disconnected integration never holds the action longer than `timeout_seconds`.
3. **Result**: the ack's `data.outputs` (§6) is **whitelisted** against the declared `outputs` (undeclared keys dropped, every value coerced to its declared type with the rules of §5 — a value that cannot be coerced is dropped —, strings capped at 10 000 characters) and written into the scope at the action's path — **replaced, never merged**, so an action running again at the same path (a `condition.while` loop) leaves no output of a previous run behind. The next actions read `{{<column>.<row>.<key>}}`. A missing or non-object `data.outputs` is an empty object. Outputs are **scalars**: the core never fetches an integration-supplied URL (the B.18 doctrine, an SSRF otherwise). A picture produced by an action is published on a camera device with `POST /camera/image` and consumed by the core's `message.send-camera` (§13).
4. **Failure**: timeout, `success: false`, integration disconnected, validation error → the action throws. It is treated like any non-abort error: **logged, the scene continues** — the behavior of a `device.set-value` on an unreachable device. A following action reading an output of the failed one gets an empty value. A scene action is **never a condition**: it cannot abort the scene by itself. An integration whose answer should gate the rest of the scene declares an output, and the scene author follows it with the core's `condition.only-continue-if` on that variable.

Within a parallel group, a scene action holds the group for at most its `timeout_seconds`, connection wait included.

## 5. Host API: firing an event

**`POST /api/integration/v1/scene/event`** — body `{ "key": "object_detected", "data": { "camera": "ext:frigate:front", "label": "person", "zone": "driveway", "score": 0.92 } }` → `200 { "success": true }`.

The identity comes from the JWT like everywhere on the host API (no selector in the URL). Rules:
- `key` must be a declared `scene_triggers[].key` of **this** integration's stored manifest, `404 NOT_FOUND` otherwise;
- `data` is optional and **flat, one primitive per key**: ≤ 30 keys, values `string` (≤ 1000 characters), finite `number`, `boolean` or `null`; any nested object or array → `400 BAD_REQUEST`. The event carries *details*, never a payload to interpret — a snapshot goes through `POST /camera/image`, a state through `POST /state`;
- **two whitelists, one per consumer** (the payload is never trusted). The core builds `filters` from the trigger's declared `fields` (every declared key except `section`s) and `data` from its declared `variables`; every other key of the payload is dropped silently, and a declared key absent from the payload is stamped `null` in the object(s) that declare it. A key declared in both lists is copied into both;
- **coercion, by the declared type of the target**: in `data`, the variable's `type`; in `filters`, the field's type mapped as `string` / `select` / `multi_select` → string, `number` → number. A value already of that type is kept; a mismatch is **coerced when unambiguous** (numeric string → number, number → its decimal string, `"true"`/`"false"` → boolean) and dropped to `null` otherwise — a filter set on that key then does not match, which is the safe outcome. A key in both lists is coerced independently for each;
- **rate limit: 300 events per minute per integration**, `429 TOO_MANY_REQUESTS` beyond — a **separate counter** from the states' (`POST /state` and `POST /scene/event` never compete), with the same value and the same one-minute window as `MAX_STATES_PER_MINUTE`. The doctrine: **one event per transition** ("object entered", not "object still there" every frame); an integration emitting continuously is publishing a state, not an event;
- `200` means **accepted and evaluated once**, not "a scene ran": the response carries no scene information (§2). Debugging goes through the core logs and the scene's own execution feedback in the UI.

**Why REST and not a fire-and-forget WebSocket message**: an event carries data and a key, both of which can be wrong — the integration must get a `400`/`404`/`429` back, in every language, with or without the SDK. `POST /state` and `POST /message` set the precedent.

## 6. WebSocket: running an action

| Direction | `type` | `payload` |
|---|---|---|
| core → integration | `external-integration.scene-action.run` | `{ "message_id": "uuid", "key": "create_snapshot", "fields": { "camera": "ext:frigate:front", "caption": "Visitor: person in driveway" } }` — a scene reached one of the integration's declared actions; `fields` are the **resolved** values (variables substituted, stale keys stripped, empty optionals omitted, defaults applied, validated, §4.4); respond via `command-result` with `data: { "outputs": { "clip_id": "1726646400.123-abc" } }` (only declared `outputs` keys are read); ack expected within the action's **declared `timeout_seconds`** (not 5 s) — a deadline that starts when the scene reaches the action, connection wait included (§4.4) |

Follows the `<domain>.<action>` convention of C.4 and the standard `command-result` ack. It is **not** `action.run`: the two namespaces (`actions` vs `scene_actions`) and the two result conventions (`data.message` displayed under a button vs `data.outputs` fed to the scene) differ, and an integration must be able to serve both without a `key` collision. Nothing goes integration → core over the WS for this capability (§5).

## 7. Frontend: the scene editor

**Where the editor learns the declarations**: the management route **`GET /api/v1/external_integration/scene`** → `{ "integrations": [ { "selector": "ext-frigate", "name": "Frigate", "status": "RUNNING", "scene_triggers": [ … ], "scene_actions": [ … ] } ] }` — the installed integrations that declare at least one of the two, with `name` the manifest display name and the two arrays as stored. **Open to every authenticated user** (the `GET /api/v1/weather/provider` precedent): the scene editor is reachable by every role, and the payload carries nothing operational (no image, no containers, no webhooks). A **literal route declared before `:selector`** (C.5).

**Type pickers**: the trigger picker and the action picker gain a dynamic **"Integrations"** category, shown only when at least one declaration exists, with one entry per (integration, declaration): the localized `label`, the integration name (two integrations may both declare "Take a snapshot") and the localized `description`. Selecting one sets `type`, `integration` and `trigger_key` / `action_key` at once, with `fields` initialized from the declared `default`s. Labels come from the manifest through the language fallback of C.1; only the core's own strings go in the i18n files.

**Trigger card**: the declared `fields` rendered by the form engine of the Configuration screen. A non-required field left empty is shown as "any" (the wildcard, §4.2); a required one **blocks the save** of the scene until filled (a required field hidden by its `visible_if` never does) — the matcher never consults the manifest (§4.1), so the editor is the only place a required filter can be enforced. The card names the declared `variables` **by label only** and offers them in the variable picker: the user never sees a `{{triggerEvent.data.<key>}}` path.

**Action card**: same form engine, with two differences: **`string` fields are rendered by the variables-aware text input**, so the user inserts `{{…}}` from the picker; and `boolean` fields are allowed (§3). The card declares its `outputs` as variables of its path and names them by label only. Variable references inside the string values of `fields` are rewritten when the action is moved, like those of every other action.

**Unavailable declarations, rendered honestly and never edited behind the user's back**: a card whose `integration` is not installed or whose key is no longer declared (§8) renders a warning, the stored `fields` read-only, and stays deletable. A card whose integration is `STOPPED`, `ERROR` or `DISABLED` renders a softer warning. The scene saves as-is in every case: the stale entry is inert (trigger) or fails at execution (action, §4.4), and the user decides. The editor keeps the **three states of the catalog** apart: unknown (the request is pending or failed), loaded and empty, loaded. While unknown, a card shows a loading line instead of posing as an orphan, and the save of a scene holding such a card retries the request once and is refused when it still fails: the required-filter guard can only run against a *successfully* loaded catalog.

**Install screen** (B.8): one informational line when either field is declared — "adds N triggers and N actions to the scene editor". Not a permission (§2).

**MCP service**: the two types are accepted by the AI's scene schemas (`integration`, `trigger_key` / `action_key`, `fields` as a permissive record), so a scene containing them can be read and rewritten by the assistant. In the tool definitions sent to the Gladys Plus AI chat, the key constraint of that record (`propertyNames`) is dropped, because the provider's tool-call grammar rejects it; the key format is still enforced when the tool call is parsed and by the scene model. Exposing the catalog of declarations to the assistant is a later, additive improvement.

## 8. Lifecycle: update, stop, uninstall

- **Update** replaces the stored manifest wholesale, and the new declarations are live at once, without a restart: both the host API and the action relay read the **current** `t_service` row on every call. A trigger or action key that disappears leaves the scenes untouched (§7): the trigger no longer matches anything (the event key is `404` for the integration too), the action fails at execution with `SCENE_ACTION_NOT_DECLARED`. Fields evolve under **two different rules**, because a trigger filter and an action parameter fail differently:
  - **trigger fields**: a field **added** is absent from older scenes' stored `fields` → a wildcard, `required` or not (§4.2); a field **removed** is a stale stored key → skipped by the matcher (§4.2). Existing scenes keep matching in both cases;
  - **action fields**: a field **removed** is stripped before validation (§4.4), never an error; a field **added with a `default`** takes that default at execution; a field **added as `required` without a `default`** makes the action of every existing scene fail at execution until the user edits it — a **breaking change** the developer owns (§3), the one evolution this design does not absorb.
  Hence the rules of §3: a published key is **never renamed**; a declaration **grows** in the normal case; **removing** a key or adding a required action field without a default is a **breaking update** — supported, with the consequences above, never silent.
- **Stopped / errored integration**: no events (the container is down), and a scene action fails after the connection window like any command to a disconnected integration.
- **Uninstall** deletes the integration, its devices, its config, its `t_service` row — and **nothing in `t_scene`**: a scene is the user's document, and the framework never modifies one on its own. The editor flags the orphan cards (§7).
- **Reinstall** under the same selector (same `store_slug` → the same `ext-<slug>`) makes the orphan cards live again without a gesture — a deliberate consequence of referencing by selector.

## 9. Security and limits, stated plainly

- **Trust**: an event only reaches scenes whose author bound this integration's trigger; an action only runs where a scene author placed it. Equivalent to the authority the integration already holds through device states.
- **Payloads are never trusted**: event data whitelisted and bounded (§5), action outputs whitelisted and bounded (§4.4), every free-form text (labels, descriptions, output values) rendered as escaped plain text like every integration-published text (C.1).
- **Rate, stated exactly**: the 300 events/min limit bounds **admissions**, not executions. A scene started by an event goes through the scene manager's queue like every trigger, and that queue runs with **unbounded concurrency**: a burst is a burst of concurrent executions. The accepted ceiling is "up to 300 events per minute admitted from one integration", each starting every scene bound to it, the same order as what its device states can already start. What this design bounds on top is the **return path**: the in-flight cap of §4.4 (10 pending `scene-action.run` per integration) keeps a slow or hostile container from accumulating tens of 120 s commands pending on the core side.
- **Loops** (accepted risk, documented): a scene action that makes the integration fire an event bound by the same scene loops through the integration — the core's guard against re-executed scenes cannot see it (a new event is a new execution). The two bounds above cap the damage, they do not stop it: the developer documentation names the pattern to avoid (fire events from *external* causes, never as a consequence of a received action).
- **Secrets**: refused in `fields` (§3). A scene's JSON is readable by every user.

## 10. SDK and documentation

**SDK** (`@gladysassistant/integration-sdk`, C.8), two additions:

| Member | Contract |
|---|---|
| `publishSceneEvent(key, data?)` | `POST /scene/event` — fires a declared trigger; `data` flat, primitives only (§5); throws `GladysApiError` on `400`/`404`/`429` |
| `onSceneAction(key, cb)` | `(fields) => Promise<object \| void>` — handler of a declared scene action, registered by `key`; the resolved object goes into `data.outputs` (only declared keys are read), `undefined` = no outputs; the ack delay is the action's `timeout_seconds`. Same auto-ack rules as `onAction` (throw → `success: false` with the message; absent handler → `"not implemented"`) |

**Template** (`integration-template-js`): declares one demo trigger (`demo_event`, fired by a manifest action so the journey is testable without hardware) and one demo action (`echo`, one `string` field, one `string` output returning it).

**Developer documentation** (B.12, website): a page "Scene triggers and actions" with the doctrines a developer needs — *state vs event* (a value is a feature, a happening is a trigger), *trigger, not data*, *one event per transition* (the 300/min budget is for a fleet, not for a stream), *keys are never renamed, removing one is a breaking update, and a new required action field ships with a default* (§8), *outputs are scalars, pictures take the camera path* (§4.4) — and the loop pattern to avoid (§9).

## 13. Out of scope, stated openly

- **Operators, thresholds and durations on event data** (§2, §4.2) — by design; a value is a device feature.
- **Conditions declared by integrations** (an action that aborts the scene) — `outputs` + `condition.only-continue-if` cover the need without a third concept.
- **Binary and image outputs** (a snapshot returned by an action, a typed `image` output, a URL the core would fetch) — by design (§4.4): a picture is published on a camera device through `POST /camera/image` and consumed by the core's `message.send-camera` or the camera field of `ai.ask`.
- **The integration learning which triggers are configured** (to subscribe upstream only to what is needed) — a later additive message (`scene.triggers-updated`, fire-and-forget) if a real case demands it; nothing in this design prevents it.
- **Pushing the declarations to the assistant** (MCP) so it can author integration steps — additive (§7).
- **Consent surviving updates** for new declarations — the cross-cutting question left open in C.3 for every declarative contract; this one adds no permission, so it is the least affected.
