# Energy contracts: open energy cost tracking

> **Living specification — source of truth.** This document specifies how Gladys models an energy contract, the rule-based pricing engine that turns a 30-minute consumption interval into a cost, the tariff calendars that feed it, and the migration from the price-row model. **Rule: a PR that changes the design of energy contracts or one of their contracts modifies this file in the same diff — spec first, code second; a bug fix or a small adjustment that changes neither leaves it alone** (see "Feature specs" in `AGENTS.md`).
>
> The external-integration side of the design (the `energy_contracts` capability: manifest field, host API endpoints, WebSocket messages, SDK surface) lives in `docs/specs/external-integrations/capabilities/energy-contracts.md`, as the external-integrations spec layout requires. This file owns the core: data model, tariff definition, engine, jobs, REST API, frontend and migration.

## 1. Context and problem

Gladys energy tracking used to compute the cost of consumption with three contract types hardcoded in the core (`base`, `peak-off-peak`, `edf-tempo`), stored as price rows in `t_energy_price`. A contract was modelled by its prices, never by its logic: anything that did not fit "price × kWh by time slot and colour" was impossible (weekends, public holidays, seasons, consumption tiers, dynamic prices), contracts outside France were out of reach, the only dynamic calendar (Tempo colours) was wired to an internal service, and any new contract type needed a PR on the monorepo, a migration of the SQLite enum and a Gladys release.

**What this spec proposes**: make the contract a first-class object, with a rule-based pricing engine able to cover the vast majority of contracts worldwide without code, and an `energy_contracts` capability for external integrations that can declare contracts, feed tariff calendars (day colours, public holidays, spot prices) and, for the cases the rules cannot express, compute the cost of a 30-minute interval themselves.

## 2. Goals and non-goals

The goal is that an electricity contract from any country can be declared without touching the Gladys core, by the community (JSON catalogue) or by an external integration (manifest + code in its container).

**Goals**

1. **A contract becomes an object** (`t_energy_contract`) attached to a meter, with a validity period, a currency, a timezone and a **declarative tariff definition** (JSON).
2. **A rule-based pricing engine** in the core, independent of any supplier, covering without code: time slots, weekdays / weekends, public holidays, vacations, seasons, day colours (Tempo and equivalents), progressive consumption tiers, imported hourly prices (spot), daily or monthly fixed fees, percentage taxes, and demand charges on peak power.
3. **An `energy_contracts` capability for external integrations**: declare contract templates in the manifest, publish tariff calendars through the host API, and when needed **compute the cost in code** (`external-integration.energy-contract.price`), under the same trust model as weather: bounded, normalized payload, never executed in the core. A contract can thus be published **entirely** as an external integration.
4. **A community catalogue in the new format**, backward compatible: the `GladysAssistant/energy-contracts` repository publishes complete tariff definitions for every contract that needs no code, imported in one click.
5. **Calculation and display stay generic**: the 30-minute cost job, the widgets and the aggregation API know no supplier by name. An exotic contract needs no specific UI.
6. **Transparent migration**: existing prices are converted automatically into contracts of the new shape, with no loss of the computed cost history.

**Non-goals (v1 of this spec)**

- Gas, water and production contracts (solar surplus buy-back): the model provides for them (`energy_type`, `direction`) but only consumed electricity is computed and displayed in v1.
- Exact billing to the cent: Gladys gives a faithful estimate, not a duplicate of the invoice.
- Net metering with cross-compensation of consumption / production: a later spec, on top of `direction`.
- Price-driven optimisation: the spec exposes the current price and the next tariff change through the API and a minimal scene trigger, but load steering is out of scope.
- Removing the internal `edf-tempo` and `ecowatt` services: they stay and become one calendar provider among others.

## 3. Concepts

Four concepts replace the "contract type + price rows" pair: the **contract**, its **tariff definition**, the **tariff calendars** that feed it, and the **contract provider**.

| Concept | Definition | Example |
| --- | --- | --- |
| **Contract** (`energy_contract`) | A meter's subscription over a period: name, root meter, currency, timezone, `valid_from` / `valid_to`, subscribed power, and a tariff definition. A meter has at most one active contract on a given date; contract changes are successive contracts. | "EDF Tempo 9 kVA" from 1 February 2025 to today |
| **Tariff definition** (`tariff`) | A versioned JSON document (`tariff_version: 1`) describing how to go from a 30-minute interval to a cost: components (consumption, fixed, tax, demand), ordered rules with conditions (time, day, season, calendar, tier), and required calendars. Interpreted by the core **rule engine**, never executed. | `{ "components": [ { "kind": "consumption", "rules": [ { "when": { "calendar": { "tempo": "red" }, "time": [["06:00","22:00"]] }, "price": 0.7562 } ] } ] }` |
| **Tariff calendar** (`tariff_calendar`) | A dated series of values external to the contract, indexed by day, by 30-minute slot or by 15-minute slot: day colour, public holiday, spot price, critical peak period. Stored in the core, fed by a provider. A tariff definition references it by key (`tempo`, `holidays-fr`, `spot-fr`). | The `tempo` calendar is `red` on 12 January 2026 |
| **Contract provider** (`contract_provider`) | The source of a tariff definition or a calendar: `community` (`energy-contracts` repository), `integration` (external integration, by its `service_id`), `internal` (internal service such as `edf-tempo`), `user` (manual entry). An `integration` provider can additionally offer a **delegated pricing mode**: the core sends it the intervals to price and receives the costs. | The "Hydro-Québec" integration provides the `hydro-quebec-d` template and the `hq-critical-peaks` calendar |

**Three levels of openness, from simplest to most powerful**

```mermaid
flowchart LR
  A[Level 1<br/>Community JSON] --> E[Core rule engine]
  B[Level 2<br/>Integration: template + calendars] --> E
  C[Level 3<br/>Integration: delegated pricing] --> F[Cost per interval<br/>normalized and bounded]
  E --> F
  F --> G[30-min cost states<br/>t_device_feature_state]
```

Levels 1 and 2 go through the same engine: the difference is the source of the definition and of the calendars. Level 3 is reserved for contracts the engine cannot express; it produces exactly the same output and is subject to the same bounds.

**What a rule can test** (the engine conditions, all combinable with AND; the rules of a component are evaluated in order and the first match wins)

| Condition | Shape | Covers |
| --- | --- | --- |
| `time` | List of `["HH:MM","HH:MM"]` intervals in the contract timezone, start inclusive, end exclusive; an end at or before the start crosses midnight (an end equal to the start therefore covers the whole day); `24:00` accepted as an end, never `24:xx` | Peak / off-peak, TOU |
| `weekdays` | List `["mon","tue",…,"sun"]` | Weekends, weekday rates |
| `months` or `season` | List of months (1–12), or a `{ "from": "MM-DD", "to": "MM-DD" }` range repeated every year, inclusive, crossing 1 January allowed | US summer / winter, Asian seasons |
| `dates` | `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }` absolute range, inclusive, `to` optional | Promotions, transition periods |
| `calendar` | `{ "<key>": <value or list> }` on a daily, 30-minute or 15-minute calendar; true only when the calendar has a value for the interval and it is in the list. A miss is an ordinary condition miss: the next rules and the `fallback` apply, **no warning** | Tempo, public holidays, school holidays, critical peak days |
| `not_calendar` | Same, negated: true when the calendar has no value for the interval or its value is not in the list. Absence counts as "not in the list" by design: the calendars this condition is written for are sparse, so an absent day **is** the ordinary day | "Business day = not a holiday" |
| `tier` | `{ "cumulative": "day" \| "month" \| "billing_period", "from_kwh": 0, "to_kwh": 40 }` (`to_kwh` optional = open-ended); the rule prices the part of the interval's energy that falls in the tier and the following rules price the rest. The bounds may instead be **per day of the accumulation period**: `"from_kwh_per_day": 0, "to_kwh_per_day": 40` (exclusive with `from_kwh` / `to_kwh`), multiplied by the number of local days of the current day (1), month or billing period, intersected with the contract validity. An optional `"counts_when": { … }` (the same conditions as `when`, minus `tier` and `power_threshold`) restricts what feeds the rule's accumulation: the kWh of an interval are added to it only when these conditions match. The rules with the same `cumulative` and `counts_when` share one counter (§7.1) | Progressive tiers (Hydro-Québec, Japan, Korea, California baseline); allowances per day of the period; tiers excluding critical-peak energy (Hydro-Québec Flex D) |
| `power_threshold` | `{ "above_kw": N }`: the interval's peak power is strictly above N kW | Power-threshold tariffs |

**What a component can produce**: `consumption` (price × kWh, or `price_from_calendar` for an imported hourly, half-hourly or quarter-hourly price, with `multiplier` and `offset` for Tibber / Octopus Agile style formulas), `fixed` (amount per day or per month, pro-rated over the intervals), `tax` (percentage on the previous components), `demand` (amount per kW of peak power over the billing period, computed at period end and spread over its intervals).

## 4. Data model

Three tables (`t_energy_contract`, `t_tariff_calendar`, `t_tariff_calendar_entry`) and a `t_energy_price` table kept read-only during the migration window, then dropped in a later release.

**`t_energy_contract`** (one row per contract, replaces the implicit grouping of `t_energy_price`)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | UUID | primary key |
| `selector` | STRING unique | generated from `name` |
| `name` | STRING | user label ("EDF Tempo 9 kVA") |
| `electric_meter_device_id` | UUID → `t_device` | root meter, `ON DELETE CASCADE`; indexed |
| `energy_type` | STRING | `electricity` in v1; `gas`, `water` reserved: refused by the API (`400`) |
| `direction` | STRING | `consumption` in v1; `production` reserved: refused by the API (`400`) |
| `valid_from` | DATEONLY | inclusive, in the contract timezone |
| `valid_to` | DATEONLY nullable | inclusive; `NULL` = ongoing. Application constraint: no overlap for the same meter and direction |
| `currency` | STRING | ISO 4217 code (`EUR`, `USD`, `CAD`, `JPY`…) |
| `timezone` | STRING | IANA; defaults to the Gladys system timezone, editable (a Tempo contract follows `Europe/Paris` even if the instance is elsewhere) |
| `billing_period_start_day` | INTEGER 1-31 | billing period start day, used by tiers and demand charges |
| `subscribed_power` | DECIMAL nullable | in kVA or kW depending on `power_unit` |
| `power_unit` | STRING nullable | `kVA` or `kW` |
| `provider_kind` | STRING | `community`, `integration`, `internal`, `user` |
| `provider_service_id` | UUID nullable → `t_service` | the source integration or internal service; `ON DELETE SET NULL` (the contract survives uninstall, see the capability file) |
| `template_key` | STRING nullable | key of the source template (`edf-tempo`, `hydro-quebec-d`, `pge-e-tou-c`) to offer updates |
| `template_version` | STRING nullable | version of the imported template |
| `pricing_mode` | STRING | `rules` (core engine) or `delegated` (computed by the integration) |
| `tariff` | TEXT (JSON) | the tariff definition (§3), schema-validated on write, at least one component in `rules` mode; in `delegated` mode only `fixed` components are allowed and the tariff may be omitted (stored as `{ "tariff_version": 1, "components": [] }`, the integration prices everything) |
| `created_at`, `updated_at` | DATE | |

**`t_tariff_calendar`** (the durable declaration of a calendar: what the engine needs to read its entries, kept whatever happens to its provider)

| Column | Type | Rules |
| --- | --- | --- |
| `key` | STRING primary key | `^[a-z0-9][a-z0-9-]{0,63}$`; **global**: one calendar per key across the instance |
| `provider_service_id` | UUID nullable → `t_service` | the integration or internal service that owns the key: the first installed integration declaring it (capability file, §1); `ON DELETE SET NULL`: the row, its metadata and its entries survive the uninstall, the calendar is `orphaned` until an integration declaring the same key with the same granularity is installed and claims it |
| `granularity` | STRING | `day`, `thirty_minutes` or `fifteen_minutes`, fixed for the life of the key (a redeclaration with another granularity is refused) |
| `timezone` | STRING | IANA timezone of a daily calendar (the day boundaries), copied from the declaration; the contract timezone when the declaration has none |
| `day_starts_at` | STRING | `HH:MM`, `00:00` by default (`06:00` for Tempo): the local time a daily value starts applying |
| `values` | TEXT (JSON) nullable | the enum of accepted string values declared by the provider, `NULL` for a price calendar |
| `currency` | STRING nullable | currency of a price calendar |
| `first_at`, `last_at` | DATE nullable | coverage, maintained on every write for the diagnostic UI |
| `updated_at` | DATE | |

**`t_tariff_calendar_entry`** (the dated values of the calendars, one row per day, per 30-minute slot or per 15-minute slot)

| Column | Type | Rules |
| --- | --- | --- |
| `id` | UUID | primary key |
| `calendar_key` | STRING | `tempo`, `holidays-fr`, `spot-fr`, `hq-critical-peaks`…; `^[a-z0-9][a-z0-9-]{0,63}$` |
| `starts_at` | DATE (UTC) | start of the period the value covers |
| `value_string` | STRING nullable | `red`, `holiday`, `critical-peak`… (≤ 64 characters, within the declared `values`) |
| `value_number` | DECIMAL nullable | price per kWh in the calendar currency (`price_from_calendar`); **may be negative** (a fuel-cost adjustment is a credit some months), so a component priced from a calendar, and an interval cost, can be negative |
| `updated_at` | DATE | |

Unique index `(calendar_key, starts_at)`, `calendar_key` → `t_tariff_calendar.key`; index `(calendar_key, starts_at DESC)`. A daily calendar stores `starts_at` at local midnight of the calendar timezone converted to UTC, a 30-minute or 15-minute calendar at the start of its slot on the calendar's local clock (a `:15` / `:45` zone is not aligned on UTC for 30 minutes); the engine reads the entries through the metadata of `t_tariff_calendar` (timezone, `day_starts_at`) and evaluates the contract's own conditions in the contract timezone. A calendar only keeps the useful window in the database: the core purges everything older than the oldest consumption state of the instance minus 1 day.

**What does not change**

- Costs stay states of the `thirty-minutes-consumption-cost` feature (and `daily-consumption-cost`) in `t_device_feature_state` / DuckDB: no history migration, the widgets and the aggregation API keep reading the same thing.
- The `energy_parent_id` hierarchy (index → 30-min consumption → cost) and the root meter resolution (`getRootElectricMeterDevice`). Who maintains that hierarchy is specified in `docs/specs/energy-hierarchy.md`.
- Prices are stored as decimals in the `tariff` JSON (`0.2516`), no longer as ×10,000 integers: the conversion is done once by the migration.

**JSON schema of `tariff` (summary, version 1)**

```json
{
  "tariff_version": 1,
  "calendars": ["tempo"],
  "components": [
    {
      "key": "energy",
      "kind": "consumption",
      "rules": [
        { "when": { "calendar": { "tempo": "red" }, "time": [["06:00", "22:00"]] }, "price": 0.7562 },
        { "when": { "calendar": { "tempo": "red" } }, "price": 0.1568 },
        { "when": { "calendar": { "tempo": "white" }, "time": [["06:00", "22:00"]] }, "price": 0.1894 },
        { "when": { "calendar": { "tempo": "white" } }, "price": 0.1486 },
        { "when": { "calendar": { "tempo": "blue" }, "time": [["06:00", "22:00"]] }, "price": 0.1609 },
        { "when": { "calendar": { "tempo": "blue" } }, "price": 0.1296 }
      ],
      "fallback": { "price": 0.2516 }
    },
    { "key": "subscription", "kind": "fixed", "amount": 17.11, "per": "month" }
  ]
}
```

Validation rules: at most 16 components, 64 rules per component, 8 referenced calendars, any unknown key rejected (`400`), finite amounts ≥ 0 in the tariff itself except `offset` (calendar numeric values, and therefore the amount of a component priced from a calendar, may be negative), a `consumption` component must have a `fallback` or a last rule without `when` (no interval is ever left without a price), a `tier` carries either `from_kwh` or `from_kwh_per_day` (never both, an upper bound only with the lower bound of its kind, a `counts_when` with at least one condition and neither `tier` nor `power_threshold`), `tier.to_kwh` greater than `tier.from_kwh` (and `to_kwh_per_day` than `from_kwh_per_day`), unique component keys, a tax applying to components declared before it, every referenced calendar (a `counts_when` included) listed in `calendars`.

**Price history outside the contract validity.** Before validating a contract's tariff (creation, update, preview), the core drops the parts whose `dates` condition does not overlap the contract's validity: the consumption rules, and the `fixed` and `demand` components, dated entirely before `valid_from` or after `valid_to`; a `tax` loses the dropped components from its `applies_to` and is dropped with them when none is left. They could never match an interval the contract prices, so the costs are unchanged; it lets a template carrying years of price history fit the limits above. The stored tariff is the pruned one: moving `valid_from` earlier later on does not bring the dropped history back, the template has to be picked again. The preview keeps the history overlapping the contract's validity or its own window, so a preview that passes guarantees the save does. A malformed `dates` condition is never dropped, the validation reports it; a contract still exceeding a limit is refused and is modelled as successive contracts.

The schema lives in `server/lib/energy-contract/tariff.schema.json` (the JSON Schema the ecosystem validates against: the `energy-contracts` catalogue tests, the store indexer, the SDK) and its canonical owner is the `energy-contracts` repository (same doctrine as `manifest.schema.json`). **It is the syntactic contract**: JSON Schema cannot express the semantic rules above (the fallback, the order of the tier bounds, the unique keys, the tax order and the declared calendars), so the core validates with the Joi mirror in `tariff.validate.js` plus its semantic checks, and the catalogue and the indexer must run the core validator (a JS helper shipped with the SDK, other repository) on top of the schema. **The schema and its Joi mirror move together**: a test keeps them in sync on every enumerated value, pattern and limit, and on a shared fixture pack (valid tariffs accepted by both, invalid ones rejected by both, and the semantic-only tariffs that the schema accepts and the core rejects).

**Inputs.** A template may carry `{{input:<key>}}` placeholders: a string that is exactly a placeholder is replaced by the input value whatever its JSON type (a number for a power, an array of time intervals for off-peak slots), a placeholder inside a longer string is replaced by its text. Substitution happens at compile time, before validation; a missing input is a validation error naming the key. An input is declared with a `key` (`[a-z0-9_]{1,64}`), a `type` among `number`, `select` (with `options`), `string` and `time_intervals` (a list of `["HH:MM", "HH:MM"]` slots picked on the 30-minute grid: the off-peak hours), optional `label` / `description` (multi-language), `unit`, `default` and `required`. The contract stores the values in its `inputs` column and the substituted tariff in `tariff`.

## 5. The `energy_contracts` capability

Owned by `docs/specs/external-integrations/capabilities/energy-contracts.md`: manifest field, host API endpoints, WebSocket messages, trust boundary of the delegated mode, provider discovery and lifecycle, SDK surface, and the two publishing paths (catalogue for code-free contracts, integration for everything else).

## 6. Use cases: what the engine must cover

The rule engine is validated against the contract families below; each row is an engine test case with a real JSON definition and expected intervals (`server/test/lib/energy-contract/tariffs/`). The amounts in the examples are illustrative, never official tariffs.

| Country | Contract | Structure | Conditions used | Level |
| --- | --- | --- | --- | --- |
| France | EDF Base | Single price + monthly subscription | none, `fixed` | 1 |
| France | Peak / off-peak | 2 prices, slots specific to each meter (the slots are an `input`) | `time` | 1 |
| France | EDF Tempo | 6 prices, day colour from 6 am to 6 am | `calendar: { tempo }` + `time`; the `tempo` calendar is fed by the internal `edf-tempo` service (Gladys Plus), an `internal` provider | 1 + calendar |
| France | Weekend off-peak (Ohm, TotalEnergies) | Off-peak on weekdays + the whole weekend | `time` + `weekdays` | 1 |
| France | Spot-price offers (Ohm Spot, Urban Solar) | Day-ahead market price (15-minute products) + coefficient and margin | `price_from_calendar: "spot-fr"` with `multiplier` / `offset`; 15-minute calendar published by an integration | 2 |
| Belgium | Capacity tariff (Flanders) | kWh price + component on the monthly peak power | `demand` per kW, over `billing_period` | 1 |
| United Kingdom | Octopus Agile | Half-hourly price published the day before, capped | 30-min calendar published by the integration, or `delegated` mode | 2 or 3 |
| United Kingdom | Economy 7 | Reduced night price, 7 hours per region, GMT all year | `time` with `timezone: "Etc/GMT"` on the contract (the slots do not follow daylight saving) | 1 |
| United States | PG&E E-TOU-C (California) | Peak 4 pm - 9 pm, summer / winter season, baseline credit on the first kWh | `time` + `season` + `tier` (`cumulative: billing_period`) | 1 |
| United States | ConEd TOU (New York) | Peak on weekdays only, holidays excluded, summer / winter | `time` + `weekdays` + `not_calendar: { "holidays-us": "holiday" }` + `season`; the holiday calendar is published by an integration or shipped by the catalogue | 2 |
| United States | Residential rate with demand charge (Arizona SRP, Georgia Power) | kWh price + $ per kW of the highest 30-minute demand of the month | `demand` over `billing_period`; the engine aggregates the `max_power_kw` of the intervals (§7), a 15-minute window is not modelled | 1 |
| United States | Critical Peak Pricing (SDG&E, OG&E) | Event days announced the day before, very high price over a window | `calendar: { "cpp-events": "event" }` + `time`; daily calendar published by the integration | 2 |
| Canada | Hydro-Québec Rate D | Two price tiers judged on the total of the billing period: the first 40 kWh × the days of the period, then the rest; daily access fee | `tier` with `cumulative: "billing_period"` and `to_kwh_per_day: 40` + `fixed` `per: "day"` | 1 |
| Canada | Hydro-Québec Flex D | Rate D + winter critical peak events: the first 40 kWh × days **outside** the events, the rest outside the events, the energy **during** the events at the peak price | a peak rule first (`calendar: { "hq-critical-peaks": "critical-peak" }`, a 30-minute calendar published by the integration), then the winter tier rules with `season` + `to_kwh_per_day: 40` + `counts_when: { "not_calendar": { "hq-critical-peaks": "critical-peak" } }`, then the summer tier rules | 2 |
| Canada | Ontario TOU / ULO | Peak / mid-peak / off-peak, summer-winter inversion of the windows, weekends and holidays off-peak | `time` + `season` + `weekdays` + `not_calendar: { "holidays-ca-on": "holiday" }` | 2 |
| Japan | TEPCO tiered (従量電灯 B) | Three monthly progressive tiers + base fee by amperage + fuel surcharge + renewable levy | `tier` `cumulative: billing_period` + `fixed` depending on `{{input:amperage}}` + additional `consumption` for the surcharge (monthly `tepco-fuel-adjustment` calendar) | 1 + calendar |
| South Korea | KEPCO residential | Progressive tiers with different thresholds in summer | `tier` + `season` (two sets of tiers) | 1 |
| Australia | TOU tariff + solar feed-in | Peak / shoulder / off-peak, daily supply charge | `time` + `weekdays` + `fixed` `per: "day"`; the solar feed-in is `direction: production`, out of v1 | 1 |
| Germany | Tibber / aWATTar | Day-ahead spot price (15-minute products) + taxes and fixed grid fees per kWh | `price_from_calendar: "spot-de"` (15-minute calendar) + `offset` + percentage `tax` | 2 |
| Norway / Sweden | Spot + capacity-based *nettleie* | Day-ahead spot price + grid tariff by peak-power steps (average of the 3 highest hours of the month) | `price_from_calendar` on a 15-minute calendar + `demand` with `aggregation: "top3_average"` | 2 |
| Finland | Spot contract (*pörssisähkö*) | Day-ahead price every 15 minutes + supplier margin, VAT, monthly fee | `price_from_calendar: "spot-fi"` on a `fifteen_minutes` calendar + `offset` + percentage `tax` + `fixed`; each 30-minute interval is priced as its two quarters (7.1) | 2 |
| India | Telescopic tariff (BESCOM, MSEDCL) | Monthly progressive tiers | `tier` | 1 |

**Three cases deliberately in delegated mode (level 3)**, to prove that level 3 is necessary and sufficient: a contract whose price depends on a proprietary signal that cannot be published in advance (Octopus Agile with retroactive capping), a contract with a conditional discount on the month's total consumption decided by the supplier, and an energy community contract where the price depends on the shared production. The engine does not try to express them.

**Lessons for the engine** (what follows directly from the table)

- The `season` condition accepts a range crossing 1 January (`"11-01"` to `"03-31"`).
- `tier` knows three accumulations: `day`, `billing_period` and `month`.
- An allowance expressed **per day of the period** is a bound the engine scales by the days of the period, never a rule per month length.
- A tier can be scoped to a **category of energy** (Flex D's off-peak allowance): the accumulation of a rule is fed only by the intervals matching its `counts_when`. The accumulations are therefore counters keyed by scope and conditions rather than one shared counter per scope (§7.1).
- The European day-ahead market uses **15-minute products** since October 2025: a spot calendar needs a `fifteen_minutes` granularity, while the meter data stays at 30 minutes, so the engine prices a 30-minute interval as its two quarters (7.1). The granularity of a key being fixed for its life, it is in v1.
- `demand` requires the peak power per interval: the engine derives it from `kwh × 2` (30-min average) when no historized `power` feature is available. This is an approximation documented in the UI.
- **National calendars stay out of the core**: the core ships no holiday dataset and reserves no `holidays-*` key. A holiday calendar (and school holidays or any other regional calendar) is either published by an integration declaring `energy_contracts.calendars` or shipped as dated entries by the catalogue v2. Its key is a convention (`holidays-<country>[-<region>]`) that templates reference; the wizard shows which provider supplies it.
- No second energy contract model in parallel: a day-type calendar provider (the `energy-calendar` type of PR #3099) is the calendar publication of the `energy_contracts` capability, and a `day-type` contract is a `calendar` condition of this grammar.

## 7. Cost calculation: engine, timezones, recalculations

The calculation is a job of the `energy-monitoring` service every 30 minutes, priced by a core module, `server/lib/energy-contract/`, which exposes `priceIntervals(compiledTariff, contract, intervals, options)` and knows neither supplier nor integration.

```mermaid
flowchart TD
  J[30-min job<br/>calculateCostFrom] --> R[Resolve the active contract<br/>by root meter and date]
  R --> M{pricing_mode}
  M -->|rules| E[Rule engine<br/>priceIntervals]
  M -->|delegated| W[WS energy-contract.price<br/>normalizeEnergyCosts]
  E --> C[Calendars loaded<br/>in memory by key]
  E --> S[30-min cost states]
  W --> S
  S --> A[DuckDB aggregation<br/>getConsumptionByDates]
```

A consumption interval is priced by the active contract of the root meter at the interval start date. The mode decides the calculation, the output is identical. The window of a run never starts at zero for a `delegated` contract: the core hands the integration the real accumulation of the priced feature before the first interval (`getFeatureCumulative`), whereas a tiered `rules` contract either receives it the same way or widens the window to the accumulation boundary (7.4). An `orphaned` delegated contract is skipped by the cost job and the intervals a delegated integration cannot price keep their previous cost state, if any: an outage or a recalculation never wipes what the integration already priced.

**7.1 Evaluation context of an interval**

| Field | Source | Note |
| --- | --- | --- |
| `starts_at`, `duration_minutes` | `thirty-minutes-consumption` state (`created_at` − 30 min); `duration_minutes` defaults to 30 and is 1440 for a daily feature | UTC instants. A daily state is not shifted: the `daily-consumption` states are stamped at the **start** of their day (Enedis-style), so the interval starts at the state's instant and keeps that day's local date |
| `local` | `starts_at` converted into `contract.timezone` | date, hour, weekday, month; this is where `time`, `weekdays`, `season` are evaluated |
| `kwh` | value converted to kWh | |
| `max_power_kw` | meter `power` feature if historized (max over the interval, per 30-minute slot of the contract's local clock), otherwise `kwh × 60 / duration_minutes` | required by `demand` and `power_threshold`; read only when a covering `rules` contract needs it |
| `calendars[key]` | calendar value for the interval: `day` entry covering the local date (with `day_starts_at`, declared by the calendar), or the entry of the `thirty_minutes` / `fifteen_minutes` slot containing the evaluated instant | two distinct misses: a **condition** on an absent value is simply false (no warning, §3); a **price** (`price_from_calendar`) with no numeric value sends the energy to the component `fallback` **with a warning** |
| `cumulative[scope]` | kWh accumulated since the start of the day / month / billing period, **before** this interval | required by `tier`; computed in one ordered pass over the intervals given, starting from the caller's `cumulative_before`. Zero is only correct when the run starts at the accumulation boundary: every caller of a tiered contract either starts its window at the boundary or passes the real `cumulative_before`, computed from the stored consumption states (`getFeatureCumulative`). **Nothing before the contract's `valid_from` is ever counted**: the kWh before belong to the previous contract of the meter, if any; the delegated `cumulative_before` follows the same rule |
| `cumulative.counters[id]` | the **filtered** accumulations of the `counts_when` tiers: one counter per (scope, `counts_when`), `{ scope, kwh }`, fed only by the intervals whose conditions match, reset with its scope | a tier rule with `counts_when` reads its counter instead of `cumulative[scope]`. The counter id is the scope and the canonical form of the conditions, so two rules stating the same conditions share it. The engine returns the counters with `cumulative` and accepts them back in `cumulative_before`; the preview and `/current` compute them by replaying the engine over the stored states from the accumulation boundary. They stay internal to the core: `/current` does not expose them and a delegated integration keeps its own state (capability spec §3) |

**Quarter evaluation (15-minute calendars).** When the tariff reads a `fifteen_minutes` calendar (in a rule, a `fallback` or a `counts_when`), the energy of a 30-minute interval is evaluated as **two 15-minute quarters of `kwh / 2` each**: consumption is assumed uniform within the half-hour. Each quarter has its own instant, local context, calendar values and periods, so a price calendar yields the mean of the two quarter prices, a value calendar (a critical-peak event starting at :15) prices each quarter with its own rule, the tiers and the `counts_when` counters see the quarters in order, and a missing quarter price sends that quarter alone to the `fallback` with a warning. A 30-minute calendar read by the same tariff gives its slot value to both quarters. The stored cost stays **one sum per 30-minute interval**; `max_power_kw` is the interval's for both quarters, and `fixed` and `demand` are computed on the interval. An interval without energy is never split, nor is a daily interval (1440 minutes, priced at its start as with a 30-minute calendar). A tariff reading only daily or 30-minute calendars is evaluated per interval.

**7.2 Evaluating a component**: `consumption`: first rule whose conditions are all true, otherwise `fallback`; price × kWh (for `tier`, the interval may straddle two tiers: it is split pro rata of the kWh, the rule prices its share and the following rules price the remainder; the bounds of a per-day tier are `from_kwh_per_day` / `to_kwh_per_day` × the days of the interval's accumulation period intersected with the contract validity; a `counts_when` never decides whether the rule applies, only what feeds its accumulation). When the matching rule's calendar price is missing, the energy it should have priced goes to the `fallback` with a warning, **never to a later rule**. `fixed`: amount spread over the intervals of the local day (`per: day`) or of the calendar month (`per: month`): `amount × duration / period duration` (the real duration, a clock-change day or month included). The fixed components are **never stored in the cost states**: the display computes them from the contract (§8.1), so a widget can show the energy alone and a sub-meter never carries the subscription of its meter. `tax`: percentage applied to the components listed in `applies_to`. `demand`: computed only over a closed period (see 7.4): the aggregate peak power of the period (`max`, or `top3_average` = mean of the three highest interval peaks on distinct days) × the price per kW, spread over the period's intervals pro rata of their duration, never estimated mid-period. Its period conditions (`when`: months, season, dates, weekdays) are evaluated **per interval**: the component applies to the intervals of the period that satisfy them, the peak is taken among those only and the charge is spread over those only.

The engine prices every component, and its caller chooses what it keeps through `exclude_kinds` (component kinds left out of the costs; a `tax` only applies to what is priced): the cost job stores, per interval, the sum of the **energy** components (`consumption`, and the taxes on them) rounded to 6 decimals; on the root meter's own features it also stores the `demand` charges of a closed period (7.4), never on a child device (the demand charge is the meter's peak, not the plug's); the `fixed` components are excluded everywhere and added at display time (§8.1). Components are not stored individually in v1 (one state per interval) but the engine returns them, for the preview and a possible per-component breakdown later.

**7.3 Timezones and daylight saving**

- All time conditions are evaluated in `contract.timezone`, never in the instance timezone nor the Node process one. A contract may set a timezone without daylight saving (`Etc/GMT` for Economy 7).
- A `time` interval `["22:00", "06:00"]` crosses midnight; on a clock-change day the local day has 46 or 50 intervals and the `fixed per: day` spreading accounts for it (division by the real duration of the day).
- A daily calendar with `day_starts_at` shifts the reference date: an interval at 03:00 on 13 January reads the value of 12 January when `day_starts_at` is `06:00`.

**7.4 Job scheduling** (`energy-monitoring` service)

| Job | Frequency | Window | Rules |
| --- | --- | --- | --- |
| 30-min cost | `0,30 * * * *` | last interval | The costs of the window are priced first and only then replaced, in one DuckDB transaction (`replaceHistoricalStatesFrom`): a pricing failure, a write failure or a crash leaves the previous costs in place; the job reports the devices whose costs failed instead of throwing. For a `tier` contract, a window over 30-minute states carries the feature's real accumulation into its first interval as `cumulative_before` (the `counts_when` counters included), a window over daily states recomputes from the start of the relevant accumulation. For a contract with `demand` charges, the window is widened to the start of the billing period of its first interval when that period has ended: an elapsed period is always priced whole. Only the contracts **covering the run window** widen it, and never before the contract's local `valid_from` midnight (the days before belong to another contract, or to none). A 30-minute state is stamped at the **end** of its interval, a daily state at the **start** of its day: the 30-minute interval ending at the boundary of a widened window belongs to the previous day or period and is never repriced alone. The window is priced per billing period (a closed period gets its `demand` charges); when the billing day is not the 1st, the `month` accumulation of the previous period is carried into the next one as `cumulative_before`, the billing-period accumulation restarts; a skipped period or a new calendar month restarts the month accumulation |
| Cost from yesterday | 11:10 and 16:10 local | 24 h | late Enedis data |
| Recalculation on calendar change | on demand, bounded 1 / 10 min / calendar | from `changed_from`, never before the earliest `valid_from` of the contracts referencing the calendar | capability file, host API |
| Recalculation on published consumption | on demand, bounded 1 / 10 min / root meter (`requestMeterRecalculation`, the same merging scheduler as the calendars) | from the creation instant of the earliest consumption state an integration wrote or corrected after the fact (`POST /energy/consumption`, `contracts/host-api-endpoints.md`), never before the earliest `valid_from` of the meter's contracts, nothing for a meter without a contract | for the suppliers whose data arrives late and who feed a 30-minute or daily consumption feature instead of an index |
| Billing period end | once a day at 02:00 local, acts when a period ended in the last 3 days | the elapsed period, repriced as closed | `demand` applied (every run prices an elapsed billing period as closed and the current one as open); the same run purges the calendar entries older than the oldest consumption state minus one day |
| Price-changed check at the quarter hours | `0 15,45 * * * *` | the current instant | `checkPriceChanges({ calendar_granularity: "fifteen_minutes" })`, for the contracts whose tariff reads a 15-minute calendar only; computes no cost. The check at :00 / :30 stays at the end of the 30-minute job, after the costs are written (§8.2) |
| `delegated` catch-up | every 30 min with the main job | oldest 30-minute interval without a cost state that a delegated contract covers, ≤ 31 days back, for the meters whose active contract is delegated; a job is created only when there is an interval to recompute | |
| Full recalculation | manual | from the beginning | runs in 31-day chunks for delegated mode |

**7.5 Performance**: the engine precompiles each contract once per run (`compileTariff`: inputs substituted, rules validated, calendars loaded into a lookup by key for the run window). Target: 1 year of 30-min data (17,520 intervals) priced in under 2 s for a 6-rule `rules` contract on a Raspberry Pi 4; a tariff reading a 15-minute calendar evaluates two quarters per interval, with no more database reads. The in-memory calendar cache is invalidated by `changed_from` on every publication.

**7.6 Errors**: an invalid definition is rejected on write, never discovered by the job. At run time, the only possible errors are "calendar **price** without a value" (`price_from_calendar` unresolved: fallback + warning counted in the job, logged and attached to the job as `fallback_prices_count`, shown on the Jobs page; a calendar *condition* on an absent value is not an error, §3) and "delegated integration unreachable or invalid payload" (intervals left without a cost, error visible on the Jobs page and on the contract page). A meter without an active contract on a date produces no cost state.

**7.7 Current price** (`getCurrentPrice`, behind `/current`, the widget and the scene trigger): the unit price at an instant is the sum of the consumption components' matching rule prices plus the taxes applying to them; its label is the rule label of the **first consumption component that has one** (the energy price, declared first: a per-kWh levy declared after it never hides it). A tier rule matches when the next kWh falls in its tier, from the `cumulative` the caller passes. Fixed and demand components are not per-kWh and are left out. `power_threshold` rules are evaluated on the `max_power_kw` the caller passes (the peak of the meter's last interval), 0 when unknown. The instant is first snapped to the **start of its slot on the contract's local clock**: a 15-minute slot when the tariff reads a `fifteen_minutes` calendar, a 30-minute one otherwise. A matching rule whose calendar price is missing yields the `fallback`, as in 7.2; when the fallback itself has no value the price is `null` ("unknown") rather than a guess. The next change is found by scanning the following slot boundaries over a 48-hour horizon, comparing price and rule label; a scanned slot in another day, month or billing period reads the accumulations **reset for the periods that changed**, as the engine resets them at that boundary.

## 8. REST API and user interface

The `energy_price` API is replaced by an object-oriented `energy_contract` API, and the "Energy Rates" tab becomes a "Contracts" tab where the user picks a template, fills in its parameters and sees a preview before saving.

**8.1 Routes (admin, `server/api/routes.js`)**

| Route | Role |
| --- | --- |
| `GET /api/v1/energy_contract?electric_meter_device_id=` | List of contracts, with a computed `status`: `active`, `scheduled`, `expired`, `orphaned`, and their meter (`electric_meter_device`: `id`, `selector`, `name`, also on `GET /:selector`) |
| `POST /api/v1/energy_contract` | Creation; rejects a date overlap on the same meter (`409`); validates `tariff` against the schema (`400` detailed: JSON path of the error) |
| `PATCH /api/v1/energy_contract/:selector` | Update; the dates of a partial update are checked against the stored ones (`valid_to` on or after `valid_from`, `400`) before the overlap check; a change of `tariff` or `valid_from` triggers a recalculation from the contract `valid_from` (bounded to the start of the data) |
| `DELETE /api/v1/energy_contract/:selector` | Deletion; the cost states of the period are removed on the next recalculation |
| `POST /api/v1/energy_contract/preview` | Body `{ tariff, inputs, timezone, currency, from, to, electric_meter_device_id, billing_period_start_day, valid_from, valid_to }` (window ≤ 31 days, last 7 days by default; `billing_period_start_day` an integer from 1 to 31, 1 when absent, `400` otherwise; the validity dates bound the per-day tiers and the accumulation exactly as the saved contract will, so the preview matches the costs the job writes after save): prices the meter's real intervals over the period without writing anything, returns the total per component, the warnings count and up to 48 sample intervals (`kwh`, `unit_price`, `cost`, `label`; `unit_price` is the **energy** price of the interval, with the `fixed` and `demand` kinds excluded, while `cost` is the full cost); the dated parts of the tariff overlapping neither the validity nor the window are dropped like on save (section 4); a meter without stored consumption is priced on a flat synthetic profile of 0.5 kWh per interval (`synthetic: true`); a `delegated` tariff cannot be previewed. For a tiered tariff the core computes `cumulative_before` from the meter's stored consumption states, so a mid-period window is priced in the right tier. |
| `GET /api/v1/energy_contract/template` | Available templates, merged (internal services, installed integrations, community catalogue, the catalogue being optional when unreachable): `key`, `name`, `country`, `currency`, `pricing_mode`, `provider` (`kind`, `name`, `service_id`, `running`), `inputs`, `version`, and for a v1 catalogue entry a `variant` (the subscribed power, one template per power) |
| `POST /api/v1/energy_contract/recalculate` | Body `{ from }`: recompute the costs of every meter carrying a contract from that instant; a date alone (`YYYY-MM-DD`) is its local midnight in the Gladys timezone, never UTC midnight |
| `GET /api/v1/energy_contract/:selector` | One contract |
| `GET /api/v1/energy_contract/template/:provider/:key?variant=&service_id=` | The full template (`tariff`) to instantiate it |
| `GET /api/v1/energy_contract/current?electric_meter=` | Current price, current tier and next change **of a meter** (`{ price, currency, valid_until, next_price, label, contract, electric_meter }`) for the widget, the scene condition and the assistant (`getMeterCurrent`). `electric_meter` is the device selector of the meter (unknown: `404`); absent, it is the **main meter**, the meter of the most recently created consumption contract (9.4). The price is the one of the meter's contract **active at the instant**, each contract's validity judged on the local date of its own timezone: a tariff change is a new, successive contract (§3), so nothing bound to the meter needs reconfiguring. When the meter has no active contract at that instant or there is no meter at all, the answer is `200` with `contract: null` and `price: null`, never the price of an expired or scheduled contract. `contract` (`id`, `selector`, `name`) names the contract that priced the answer and `electric_meter` (`id`, `selector`, `name`) the meter, `null` when there is none. Declared before `/:selector`, like `template` |
| `GET /api/v1/energy_contract/:selector/current` | Kept for the widgets and scripts that name a contract: the selector is read as **the meter of this contract**, and the answer is the one of `/current` for that meter, so an expired contract never prices "now" (`contract` then names its successor, or is `null`); `404` when the contract no longer exists. Both routes compute the current price the same way (`getCurrent`), with the real accumulations of the day / month / billing period and the peak of the last interval read from the stored states (7.7); in delegated mode relays `energy-contract.current` with the same state and a 5-min cache; in rules mode a live call (no `at`) is cached per contract until the end of its 15-minute slot on the contract's local clock, and the cache is cleared by every cost run and every calendar publication that changes a value |
| `GET /api/v1/energy_calendar` and `GET /api/v1/energy_calendar/:key?from=&to=` | Known calendars (key, provider, granularity, `first_at` / `last_at` coverage) and their values, for the diagnostic UI |
| `GET /api/v1/energy_price*` | **Kept read-only** for 2 releases, answering from the migrated contracts so user scripts do not break; `POST` / `PATCH` / `DELETE` return `410` with a message pointing to the new API |
| `GET /api/v1/service/energy-monitoring/contracts` | Kept: still serves the catalogue, now preferring `contracts-v2.json` (§9.4); `energy_contract/template` merges it with the integration templates |
| `GET /api/v1/device_feature/energy_consumption` | Unchanged shape: in currency mode the aggregation still prepends one **subscription series** (`deviceFeature.is_subscription: true`, named after the contract) to the energy series, and the `energy-consumption` widget still shows it only when its `show_subscription_prices` option is on. The series is computed by `computeFixedCharges` from the contracts of the **root meter of the first selector**, once per request: each display period (hour, day, week, month, year, or the billing period when `period_start_day` is not the 1st) is cut at every local midnight of the contract active at that instant and priced by the engine with the `consumption` and `demand` kinds excluded, so the pro rata, the period conditions of a `fixed` component, the taxes on it and a contract change inside the period are the engine's; an instant no contract covers costs nothing, a meter whose contracts carry no `fixed` component gets no series, and the series is trimmed to the range of the energy data |

The `period_start_day` parameter of the aggregation is still accepted and still defaults to 1: the billing day of the energy-consumption widget stays a per-widget setting (deriving it from the meter's active contract is a follow-up).

**8.2 Interface (`energy-monitoring` page, Contracts tab)**

1. **Contract list** per meter: name, provider, period, mode (`rules` / `delegated`), status. An `orphaned` contract or one with a calculation error carries a call to action.
2. **4-step creation wizard** (`front/src/routes/integration/all/energy-monitoring/contracts/`): (a) meter; (b) template, filtered by country and by a text search, with its source visible (catalogue or integration name, stopped integration flagged) and an invitation to propose a missing contract to the community or publish it as an integration; (c) template parameters (`inputs`), name, dates, currency, timezone, billing period start day; (d) **preview** over the last 7 days of real consumption through `preview` (total per component, sample intervals), then save. A `delegated` template skips the preview. Editing a contract opens the wizard on step (c) in JSON mode.
3. **Advanced editor**: a "JSON" mode on step (c) to type or paste a complete tariff definition, with live schema validation and the same preview; an "export as template" action produces the `templates[]` entry ready for a catalogue PR or an integration manifest. No graphical rule editor in v1.
4. **Calendars section** (Settings tab of the energy-monitoring page): for each calendar, its provider (or "no provider" when orphaned), granularity, coverage and last values; a "recalculate the costs from" date action (`POST /energy_contract/recalculate`).
5. **Dashboard widgets**: the `energy-consumption` widget is unchanged, its "show the subscription" option included (off by default). A small "electricity price" widget (`energy-price` box, config `{ electric_meter?, name? }`) shows the current price, the current tier, the next change and today's kWh (`/current`, refreshed every 5 minutes), for every contract without specific code. The box targets **a meter, not a contract**: `electric_meter` is the device selector of the meter, the main meter when absent, and the price is the one of the meter's contract active at each call (8.1), so a tariff change needs no reconfiguration. A meter without an active contract, and an instance without any contract, are said as such instead of a price. `electric_meter` is a device-referencing field: a device migration rewrites it (`device-migration.md` B.3). **A box saved before the meter targeting** stores `energy_contract` (a contract selector) instead: it is read as the meter of that contract (`/:selector/current`, lazy normalization, no data migration), and the editor replaces it with that meter's `electric_meter` the next time the box is edited and saved. The editor lists the meters that carry a consumption contract after a "main meter" choice (the default, empty value); it never lists the contracts themselves.
6. **Scenes**: an `energy-contract.price-changed` trigger (the meter moves to another tier / price) and an `energy-contract.current-price` condition (current price compared to a threshold), fed by the core from the **active contract of a meter**, with no additional integration contract. Like the widget, both target a meter, never a contract. The trigger is fired by `energyContract.checkPriceChanges()`, called at the end of the 30-minute job and, for the contracts whose tariff reads a `fifteen_minutes` calendar, by the quarter-hour job (7.4): for every `active` contract it compares the `price` and `label` of `getCurrent` with the last values observed **for its meter** (kept in memory per meter: when a contract ends and its successor starts, the successor's first price is compared with the last price of the previous one) and emits `{ electric_meter, contract, meter_contracts, price, previous_price, label, previous_label, currency }` on a change, where `electric_meter` is the meter's device selector, `contract` the selector of the active contract and `meter_contracts` the selectors of every contract of that meter; the first observation of a meter after a start only records the values, so a restart never fires the trigger. The trigger stores the meter's device selector in `electric_meter` (empty = any meter); the condition stores `electric_meter` (empty = the main meter, 8.1), `operator` (`=`, `!=`, `>`, `>=`, `<`, `<=`) and `value` (per kWh, in the contract currency), and aborts the scene when the meter has no active contract at that instant (`NO_ACTIVE_ENERGY_CONTRACT`), when the price is unknown (`null`, §7.7) or when it does not satisfy the comparison. `electric_meter` is a device-referencing field of both: a device migration rewrites it (`device-migration.md` B.3). **A trigger or a condition saved before the meter targeting** stores `energy_contract` (a contract selector) instead: it is read as the meter of that contract (the trigger matches when the selector is one of the event's `meter_contracts`; the condition prices that meter, and aborts with `ENERGY_CONTRACT_NOT_FOUND` once the contract is deleted), and its editor replaces it with that meter's `electric_meter` when the scene is next edited and saved (lazy normalization, no data migration).
7. **On a phone** (below 768 px, or a phone in landscape), items 1 to 4 are presented otherwise — the same contracts, the same requests, the same payloads; the presentation is owned by [`mobile-pages/energy.md`](mobile-pages/energy.md). To serve both presentations the wizard is split into a container (state, requests, payload) and two presentations.

**8.3 AI assistant and weekly digest**: the digest resolves the main meter through `getDefaultElectricMeterFeatureId`, backed by the most recent contract; the chat tool keeps reading the aggregated costs (`getConsumptionByDates`): the energy series and the separate subscription series (`is_subscription`).

**8.4 Translations**: every string in `front/src/config/i18n/*.json` (`integration.energyMonitoring.contracts.*` keys); template names come from the manifests or the catalogue (multi-language, `en` required), never from the core.

## 9. Migration and compatibility

The migration converts each group of `t_energy_price` rows into an equivalent `rules` contract, without touching the cost history, and verifies itself by comparing the old and new calculation over the last 7 days.

**9.1 Grouping**: one contract row per `(electric_meter_device_id, contract_name, contract, subscribed_power, start_date)`; the group `end_date` = the largest `end_date` (or `NULL`); `currency` `euro` → `EUR`; `timezone` = system timezone; `billing_period_start_day` = 1; `provider_kind` = `community` and `template_key` = `contract_name` when the name matches a catalogue template key, otherwise `user`; Tempo contracts get the `Europe/Paris` timezone; several validity periods of one contract share its name and get unique selectors.

**9.2 Translation of the three types**

| Old `contract` | Generated `tariff` |
| --- | --- |
| `base` | one `consumption` component with `fallback: { price: price / 10000 }` |
| `peak-off-peak` | one rule per row: `hour_slots` (`"22:00,22:30,…"`) converted into merged `time` intervals; the row covering the most slots becomes the `fallback`. A row without slots (empty or unreadable `hour_slots`) matched no slot in the old calculation: it becomes the `fallback` (like a `TO_REPLACE_PEAK` row) and never a rule of its own |
| `edf-tempo` | `calendars: ["tempo"]`, six `calendar: { tempo } + time` rules, `fallback` = blue off-peak price; the rows without a colour (`day_type` empty or `any`) matched no day in the old calculation and are left out, and a group without any coloured consumption row cannot be converted (a failed group, 9.3); the `tempo` calendar is declared with `day_starts_at: "06:00"`, `timezone: "Europe/Paris"`, provider `internal` = `edf-tempo` service, which fills it from `gateway.getEdfTempoHistorical` |
| `subscription` row | one `fixed` component `{ amount: price / 10000, per: "month" }` |

**9.3 Verification built into the migration**: after conversion, the core prices the last 7 days of each meter with the old code (kept in a `legacy/` module removed two releases later) and with the new engine; a gap above 0.5% is logged as a warning and shown on the Contracts page ("check this migrated contract"). Each group is converted and its tariff validated before the contract is created: a group that does not make a valid tariff fails alone, with its reason logged, and never stops the next groups. The migration runs at the start of Gladys, after the devices are loaded, until every group is converted: a system variable marks it done only when no group failed, a failed group is retried at the next start and the groups already converted are found again by `(meter, valid_from, name)` and never duplicated. A created contract is kept whatever its verification does; a Tempo contract is not verified (the `tempo` calendar is declared by the `edf-tempo` service, which starts after the migration). The migration recomputes **no** stored cost: the legacy code and the engine both store the energy only (the subscription is added at display time, §8.1), so the history stays as it was.

**9.4 Compatibility kept**

- `GET /api/v1/energy_price` still answers, projected from the contracts (one synthetic row per `consumption` rule and per `fixed` component), for 2 releases; writes return `410`.
- `getDefaultElectricMeterFeatureId` (used by external integrations, `getDiscoveredDevices`, and the digest) now reads the most recent contract; unchanged signature, exposed by an `energyContract` manager replacing `energyPrice` in `server/lib/index.js` (the old name stays as an alias for one release).
- The `contracts.json` file of the `energy-contracts` repository keeps its current format; Gladys converts it at import through the same translation table as 9.2, `TO_REPLACE_*` slots becoming an `input`, one template per contract and subscribed power: the latest validity range gives the undated rules, fallback and `fixed` components, every older range becomes rules and `fixed` components scoped by a `dates` condition, placed first; the history outside a contract's validity is dropped when the contract is saved (section 4). The repository also publishes a `contracts-v2.json` in the `templates` format of the capability file; new contracts are contributed directly in v2 as a `template.json` validated by `tariff.schema.json`. Gladys prefers v2 when the release includes it. Template keys keep the v1 identifiers (`edf-tempo`, `edf-base`…) so migrated contracts link to them through `template_key`.
- The `ENERGY_CONTRACT_TYPES`, `ENERGY_PRICE_TYPES`, `ENERGY_PRICE_DAY_TYPES` constants are kept for the compatibility window, then removed with the table.
- Existing external integrations are not affected: the core derivation of energy features (C.3) does not change, and an integration without an `energy_contracts` field sees no difference.

**9.5 Rollback**: the `down` migration drops the three tables (`t_energy_contract`, `t_tariff_calendar`, `t_tariff_calendar_entry`); since `t_energy_price` is not modified before its deferred removal, going back to the previous version finds the prices untouched.

## 10. Delivery and open questions

Implemented in the Gladys repository ([#3130](https://github.com/GladysAssistant/Gladys/pull/3130)): the engine, the model and the migration, the interface, the integration capability and the import of the catalogue (v2 preferred, v1 converted). Left to other repositories: the JS SDK, the Node.js template example and the store indexer checks (capability file, section 5), and the `contracts-v2.json` publication by `energy-contracts` (§9.4). A pilot external "Octopus Energy" integration (`rules` Economy 7 template + 30-min Agile calendar), published in the store as a contributor would, is the proof that a contract can ship entirely outside the Gladys repositories.

**Decisions and open questions**

- **Subscription at display time**, not in the cost states (8.1): stored in the states, it made it impossible to show the energy alone and counted the subscription on every sub-meter of the meter.
- **15-minute prices in v1**: the granularity of a calendar key is fixed for its life, so adding it after integrations publish 30-minute spot calendars would have meant new keys, new templates and recreated contracts. The meter data stays at 30 minutes (7.1); the delegated mode is unchanged.
- **Timezone per contract**, not per instance (Economy 7, Tempo outside France): a wizard field, defaulting to the template's timezone, then the system one.
- **`max_price_per_kwh` bound of the delegated mode**: 10 units / kWh, raised per currency (`MAX_ENERGY_PRICE_PER_KWH_BY_CURRENCY`, capability file §3) for the currencies whose unit is small.
- **`demand` in v1**: every run prices an elapsed billing period as closed, and the 02:00 job reprices the period that just ended (7.4).
- **Where contracts get published**: both paths, split by need. Code-free contracts stay in the `energy-contracts` catalogue; anything needing code or live calendars is an external integration, which may also carry its own static templates.
- **No holiday calendar in the core**: holidays are calendars published by an integration or shipped by the catalogue v2 (section 6).
- Open: **consent on a manifest update** that adds `energy_contracts` — same known limit as `location` and `webhooks` (C.3), to be handled globally, not here.
