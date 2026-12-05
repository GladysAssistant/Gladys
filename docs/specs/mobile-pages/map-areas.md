# Zones of the map on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

A zone is a circle on the map — a center and a radius — that scenes use to know when a user
enters or leaves a place. The position of the users comes from Owntracks, **an app that runs on
their phone**: the natural moment to create the "Work" zone is standing at work, phone in hand.

`routes/map/NewArea.jsx` was a desktop form: the name, the radius typed as a number, a color
select, then a small map under the fold where a click places the center. On a phone, panning the
map scrolled the page, the radius could only be typed blind (no idea of what 150 m covers until
the circle is drawn), and "Delete zone" deleted on a single tap.

## B. The page (< 768 px)

`/dashboard/maps/area/new` and `/dashboard/maps/area/edit/:areaSelector`, rendered by
`MobileNewArea.jsx` from the state of the same container (`NewArea.jsx`).

- **A focus page** (README C.1), with the way back to the map and, for an existing zone, a
  delete button (E).
- **The map fills the screen** above a panel: the page is exactly as high as the screen and
  never scrolls, so a finger on the map only ever moves the map or the zone. In landscape the
  panel goes beside the map.
- **The panel** holds the name and the color of the zone (opening the sheet of D), the radius
  (D), what is missing to save the zone (C), and the primary button — create or update —
  disabled while something is missing or, for an existing zone, while nothing changed. The
  primary action lives in the panel, not in a bottom bar (README C.4 does not apply as such).
  Saving goes back to the map.
- **While a request is pending the page takes no input**: an existing zone that loads, a zone
  being saved or deleted. Nothing typed or placed is overwritten by the zone that arrives, and a
  save is never started twice.

## C. Drawing the zone with a finger (`MobileAreaMap.jsx`)

- **A tap** on the map places the center under the finger; the map comes closer when the zone
  would be too small to be seen.
- **The circle, or the handle of its center, is dragged to move the zone**; the map does not pan
  under it.
- **The handle on the edge is dragged to resize the zone**: the radius follows the finger,
  rounded to a sensible step (D) and kept within the bounds, and is written next to the handle
  and in the panel, live.
- **Anywhere else**, one finger pans the map and two fingers zoom it, as on any map.
- **The view follows the zone, not the other way round**: a change made from the panel or by "my
  position" / "my house" fits the map to the whole zone; a gesture on the map leaves the view to
  the user, unless the zone has left it.
- The houses that have a position show their pin.
- The longitude stored is the one of the main copy of the world, whichever copy was touched.
- **The handles are built with the DOM, never as HTML strings**: the color of a zone is a free
  string of the API, set as a style property (a value that is not a color is ignored).

**What is missing.** A zone needs a center, a radius and a name. The panel says which one is
missing, the most basic first, and the primary button stays disabled until none is: nothing is
sent that the server would refuse for a missing field.

**Every gesture has an equivalent without it:**

| Gesture | Equivalent |
| --- | --- |
| Tap, drag of the circle or of its center | **My position** and **My house**, two buttons over the map |
| Drag of the handle on the edge | The radius controls of the panel (D) |
| Pinch | The zoom buttons of the map |

- **My position** asks the browser for the position (`navigator.geolocation`) and places the
  zone there. When the position is refused — or the page is not served over HTTPS, where browsers
  refuse it — a message says so and what to do instead; another one when it cannot be found.
- **My house** places the zone on the house; with several located houses it asks which one. It
  is not shown when no house has a position.
- Both offer **Undo** when the zone already had a center.

## D. Name, color and radius

- **Name and color** are edited in a sheet (README C.5): the name, and the color as swatches —
  the six colors of the desktop select (`areaColors.js`, shared with `ColorPicker.jsx`).
- **The radius** has three controls, which all write the same value: a numeric field, a
  **logarithmic slider** — a zone is as often a house as a town, a linear slider would give the
  houses a few pixels — and − / + buttons.
- The radius goes **from 10 m to 50 km**. The slider, the buttons and the handle of the map stop
  on round values: every 5 m below 100 m, 10 m below 500 m, 50 m below 2 km, 100 m below 10 km,
  500 m above (`areaRadius.js`). The field accepts any whole number of meters within the bounds.
  The radius of an existing zone outside these bounds is shown as it is and only changes when a
  control is used.

## E. Leaving and deleting

- **Leave guard** (README C.4), on the back control and on the system "back": save and leave (not
  offered while the zone cannot be saved), leave without saving, or keep editing; the page
  registers `beforeunload` meanwhile. "Changed" compares the name, the color, the radius and the
  center with the zone as loaded (or with an empty new zone).
- **Deleting** an existing zone is confirmed in a sheet (README C.5) that names it and says that
  the scenes it triggers will no longer run; then the page goes back to the map. A failed
  deletion shows in the panel.

## F. The map page on a phone (`routes/map/Map.jsx`)

- "Create new zone" comes down to the bottom of the map, where a thumb reaches it (it stays at
  the top from 768 px).
- A zone is opened by a tap on its handle, which gets a full touch target, or on its name.

## G. What does not change

- From 768 px: the card form (`NewArea.jsx`, `NewAreaMap.jsx`), as before.
- The requests and their payload: `POST /api/v1/area` and `PATCH /api/v1/area/:selector` with
  `name`, `color`, `radius`, `latitude`, `longitude`; `DELETE /api/v1/area/:selector`. The phone
  layout sends the radius as a number.
- The container keeps the state and the requests; the phone layout calls `setName`, `setColor`,
  `setLatLong`, `setRadiusValue`, `saveArea` and `removeArea`.

The finger gestures need a touch screen: Cypress does not cover them, they are checked in a phone
emulation with real touch events.
