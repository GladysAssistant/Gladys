# Energy monitoring on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.** What these pages do — the contracts, the tariff, the preview, the
> hierarchy of the meters — is owned by [`energy-contracts.md`](../energy-contracts.md) (section 8)
> and [`energy-hierarchy.md`](../energy-hierarchy.md) (section E): this file only owns how they are
> presented on a phone.

## A. Context

The energy monitoring integration (`front/src/routes/integration/all/energy-monitoring/`) has four
screens: "My devices", the contracts, the contract wizard and the settings (recalculations and
tariff calendars). On a phone they were the desktop cards, wrapped: the wizard — the largest form
of the app — was one long card with a preview table scrolling sideways and a grid of 48 small
buttons for the off-peak hours, the calendars were a table, and the recalculations, which reprice
the whole history, started on a single tap.

A contract is configured rarely, but it is configured by someone standing in front of the meter
or holding the bill: on a phone.

## B. "My devices" (`MobileMyDevices.jsx`)

A consultation page: it keeps the app's top bar and the tabs of the integration.

- **One group per meter**: the meter first, then one row per device it prices. The devices that
  are on no meter come in a group of their own, which says they are not priced.
- **The meter of a device is chosen in a sheet**: the meters as radio rows, the current one
  checked. Tapping a meter attaches the device (`PATCH /device/:selector/electric_meter`, the
  request of the desktop select) and closes the sheet; a refusal shows under the row of the
  device. One attachment at a time: while a device is being attached, the other rows do not open
  their sheet.
- No meter: the notice of the desktop page, and a button opening the wizard to create a contract.

## C. Contracts (`contracts/MobileContracts.jsx`)

A consultation page, with the tabs.

- **One section per meter, one row per contract**: its name, its period, its status as a pill
  (active, scheduled, expired, orphaned), its currency and its provider. An orphaned contract and
  a migrated one carry their notice.
- **Tapping the row opens the contract** in the wizard. A second target beside the row — never
  inside it — opens the actions of the contract in a sheet: edit, delete.
- **Deleting is confirmed in a sheet** (README C.5) naming the contract and saying what happens
  to its costs. The desktop list keeps its dialog.
- A floating "+" creates a contract.

## D. The contract wizard (`contracts/MobileContractWizard.jsx`)

### D.1 One container, two presentations

`ContractWizard.jsx` is the container: the state, the requests (`loadTemplates`,
`selectTemplate`, `runPreview`, `save`…), the payload. It renders one of two presentations from
the same view (`getView()`: the state and the actions): `ContractWizardDesktop.jsx`, the card of
the desktop wizard as it was, and `MobileContractWizard.jsx`. Nothing is computed twice, and
crossing the breakpoint in the middle of a contract swaps the presentation and keeps what was
typed.

### D.2 The flow

- **A focus page** (README C.1), with the way back to the contracts; **one step per screen**,
  with where the user is among the four.
- **The way forward is in the bottom bar** (README C.4):

  | Step | Bottom bar |
  | --- | --- |
  | 1. Meter | **Next**, disabled until a meter is chosen |
  | 2. Template | **Back** — choosing a template is what moves forward |
  | 3. Parameters | **Back** (not when editing) · **Preview**, disabled until the name, the start date and the currency are filled and the JSON is valid. A delegated contract shows **Save** instead (it cannot be previewed) |
  | 4. Preview | **Back** · **Save**, disabled until the preview is there |

- **Errors show in the bar**: the templates that could not be loaded, a preview or a save the
  server refuses (a period that overlaps another contract). "Back" returns to the parameters with
  everything that was typed.
- **Leave guard** (README C.4), on the back control and on the system "back", once there is work
  to lose — a new contract whose template (or manual entry) was chosen, an edited contract that
  differs from what was loaded: leave without saving, or keep editing. There is no "Save and
  leave": a contract is saved from its preview.
- A saved contract goes back to the list.

### D.3 The steps

1. **Meter.** The devices carrying an energy feature as radio rows (the list of the desktop
   select), and a row that creates a new MQTT meter and selects it.
2. **Template.** A search, the countries as chips when the templates cover several, then one row
   per template; tapping it loads the template and opens the parameters. Under the list: create a
   contract manually (the JSON mode of step 3), or propose a template to the community.
3. **Parameters.** The name, the start and end dates; the currency, the timezone, the billing day
   and the subscribed power summed up in one row that opens them in a sheet (they are set once
   and come filled from the template); the inputs of the template, among which the time ranges of
   D.4; and, under "Advanced", the tariff edited as JSON and the export as a template.
4. **Preview.** The total as a headline, the components and the sample intervals as rows — no
   table, no box scrolling inside the page. The usual components (energy, subscription) are named
   in the language of the user; another key is shown as the tariff writes it.

An **edited contract** opens on step 3 in JSON mode, as on the desktop wizard, and has no way
back to the meter and the template.

### D.4 Time ranges (`contracts/MobileHourRanges.jsx`)

A `time_intervals` input (off-peak hours) is a list of ranges, and that is how it is shown on a
phone instead of the 48 buttons of `HourSlotGrid`: the day as a bar, one row per range, and a
sheet to add or change a range with its two ends, by half hours. A range ending before it starts
ends the next day.

The value is unchanged — a list of `["HH:MM", "HH:MM"]` — and goes through the same half-hour
slots as the grid (`intervalsToSlots` / `slotsToIntervals`), so ranges that touch or overlap
merge exactly as two neighboring buttons do. The whole day is a range ("00:00 → 24:00", what the
grid stores when every slot is on); only two identical ends are an empty range, which cannot be
validated.

## E. Settings (`MobileEnergySettings.jsx`, `contracts/MobileCalendars.jsx`)

- **Recalculations**: "Recalculate consumption" and "Calculate cost from the beginning" are two
  rows, each **confirmed in a sheet** holding its explanation. Started, it leaves for the
  background jobs as on desktop; refused, the error shows above the rows.
- **Tariff calendars**: one row per calendar (its key, its provider, its granularity, its
  coverage), opening its last values in a sheet.
- **Recalculate the costs** from a date: the date, then the button, as on the desktop page.

## F. What does not change

- From 768 px: every page as before. The desktop wizard renders the same markup from
  `ContractWizardDesktop.jsx`.
- No request and no payload: the phone pages call the handlers of their containers
  (`MyDevices.jsx`, `Contracts.jsx`, `ContractWizard.jsx`, `Calendars.jsx`,
  `EnergyMonitoring.jsx`).
- The meter picker of the price widget and of the price scenes
  (`components/energy-contract/ElectricMeterSelect.jsx`) is a field of other forms — the
  dashboard editor and the scene sheets dress it.
