# Houses and rooms on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

`/dashboard/settings/house` lists the houses and edits each of them: its name, where it is, its
rooms, its alarm code. From 768 px it is an accordion (`HouseCard`) opening the form
`components/house/EditHouse.jsx`. On a phone that form was a desktop form that wraps: an
interactive map in the middle of the page that takes the scroll of the finger, the rooms as a
column of small fields each removed on a tap, "Save" and "Delete" side by side at the very end —
and nothing used what a phone knows: **where it is**.

The location pieces are shared with the house step of the onboarding
([`onboarding.md`](onboarding.md), C.4).

## B. The list (< 768 px)

- A list page (README C.1): it keeps the app's top bar and the settings menu. A search field (the
  same store action as the desktop one), then **one row per house** with what it holds (rooms,
  location, alarm code) and whether it has unsaved changes or was never saved. A floating **"+"**
  creates a house (the store action of the desktop button) and opens it.
- Only the answer of the last list request is shown: houses loading while the user types neither
  erase what was typed nor bring back the houses the search hides.
- Tapping a row opens the house **in a focus view that takes the place of the list** (C). There
  is no route per house — a house that was never saved has no selector yet — so the view is a
  state of the page. **To the system it still behaves like a page**: opening the editor adds one
  history entry of the same URL, and the system "back" closes the editor instead of leaving the
  settings — through the leave guard when there are unsaved changes. The list comes back where it
  was scrolled.
- A toast confirms what happened to the house that was open (saved, deleted). It belongs to the
  page, so it is still there when the editor closes (README C.6).

## C. Editing a house (< 768 px)

A focus page (README C.1): the way back to the houses, the name of the house as the title, the
save in the bottom bar. It is rendered by the container of the desktop form
(`EditHouseComponent`, `mobile` prop): the validation, the store actions (`actions/house.js`) and
the requests are the same.

### C.1 Name

A text field, with its error next to it when it is empty.

### C.2 Location (`MobileLocationField`)

The position is optional, and the page says what it is for (weather, sunrise and sunset,
presence). Three ways to set it, from the fastest on a phone to the most precise:

- **Use my current location** (`LocateMeButton`): asks the browser for the position
  (`navigator.geolocation`). When the browser cannot answer, the reason is said under the button:
  the page is not served over a secure connection (browsers only share the position over HTTPS —
  the message points to the two other ways), the permission was refused, or the position is not
  available.
- **Address search** (`AddressSearch`, `mobile` prop): the same Nominatim request, on an explicit
  action only; tapping a result sets the position. The notice about the third-party service
  stays.
- **The map.** The map of the page is a **preview that takes no gesture** — the page scrolls
  under the finger. A button over it opens the **map in a full-height sheet**, where a tap moves
  the pin and the map pans and zooms freely. The position is part of the unsaved changes like
  every other field.

`components/house/Map.jsx` serves the three maps (desktop form, preview, sheet). It treats
latitude 0 and longitude 0 as coordinates, at every width.

### C.3 Rooms

- Each room is a **row**; tapping it opens its sheet: its name, and "Delete the room". **Add**
  opens a sheet that stays open while several rooms are added: a field, and the **common rooms**
  as toggles (`RoomSuggestions`, in the language of the user,
  `housesSettings.mobile.roomSuggestions`).
- **Deleting a room is local until the house is saved** (as on desktop: a saved room is flagged,
  a new one is dropped), so it needs no confirmation: a toast offers **Undo**, which ends when a
  save starts. The sheet says what the deletion does to the devices of the room.
- **A room deleted since the last save and added again comes back**: adding a room of that name
  lifts the flag — the same room, with its devices — instead of deleting one room and creating
  another.

The names are checked next to the field, before the save, so that the save of the house does not
fail with a conflict:

- **The name of a room is unique in the whole instance**, not only in its house (the room model
  on the server). An empty name, the name of another room of the house and the name of a room of
  **another house** are refused, ignoring case and surrounding spaces, and never suggested.
- **The names of the other houses are known whatever the list shows**: when the list is the
  result of a search, opening a house asks for every house with its rooms
  (`GET /api/v1/house?expand=rooms`).
- **A room keeps its selector when it is renamed**, and a new room asks for the selector made
  from its own name: a room named like the *first* name of a room that still exists is refused by
  the server, so the editor refuses it too.
- **The rooms are saved in three passes** — deletions, then renames, then creations (`saveHouse`,
  `actions/house.js`, at every width): the name a deletion or a rename frees is free when another
  room asks for it.

### C.4 Alarm

The **alarm code** (4 to 8 digits, typed on a numeric keypad, hidden like a password with a
reveal button) and the **delay before arming**, each with a footnote saying what it is for.

### C.5 Saving, leaving, deleting

- **Bottom bar** (README C.4): whether the house has unsaved changes or was never saved, and
  **Save**, disabled while nothing changed or while a field is invalid. A failed save (validation,
  a house or a room of the same name, any other failure) shows its message in the bar.
- **Leave guard** (README C.4) on the back control and on the system "back": save and leave
  (leaves once the save went through), leave without saving, or keep editing. Leaving without
  saving drops the local edits: the houses are loaded again from the server (a house that was
  never saved disappears). `beforeunload` is registered while the house has unsaved changes.
- **Delete house** opens a confirmation sheet naming the house (README C.5). A deletion that
  failed shows its error in the bottom bar.
- **One save at a time.** "Save and leave" pressed while a save is in flight waits for that save
  instead of starting another one (two saves would each create the new rooms).

## D. What does not change

- From 768 px: the accordion and the form, as before.
- The containers (`routes/settings/settings-house/index.js`, `EditHouseComponent`), the store
  actions and every request and payload. The phone layout adds no request: the address search
  and the geolocation run in the browser.
- The existing translations of the form are reused; the new ones are under
  `housesSettings.mobile`.
