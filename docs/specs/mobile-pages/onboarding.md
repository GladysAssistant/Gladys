# Onboarding on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

`routes/signup` is the first contact with Gladys: five short steps (welcome, account,
preferences, house, success) and, from the first one, the restore of a Gladys Plus backup. A box
is often installed with a phone in the hand — the box is in a cupboard, the computer in another
room — so the whole flow must be done from a phone, end to end. On a phone it was the desktop
card that wraps: a third of the first screen taken before the first word, fields iOS zooms into
with no hint for the keyboard nor the autofill, the button of each step under the keyboard, and
in the house step a map that takes the scroll of the page and rooms typed one by one.

## B. The shell (< 768 px)

`routes/signup/layout.jsx` renders, below the phone breakpoint, `MobileSignupLayout` instead of
the card. It is the shell of every logged-out page (`components/auth/MobileAuthLayout.jsx`,
[`auth.md`](auth.md) B) — the glass variant of the kit (README C.9), the fields of a step on
glass cards — with the progress of the flow above the content:

- the **navigation bar** of the kit, with a way back only where going back makes sense (the
  account step goes back to the welcome; once the account exists, a step has no back control);
- **where the user is** among the five steps;
- the content of the step, each step starting at the top of the page;
- **one primary action per step, in the bottom bar** (README C.4), with a spinner while its
  request is in flight and its error above it.

Each step file exports a component that picks its layout with `withMobileViewport`; the
containers (`index.js` of each step) and the store actions (`actions/signup/*`) are the ones of
the desktop flow: **the phone flow sends the same requests, in the same order**.

## C. The steps

### C.1 Welcome (`/signup`)

What Gladys is, how long the setup takes, and that the data stays local. **Create local account**
is the primary action; **the restore of a Gladys Plus backup** is a row under the text (section
D).

### C.2 Account (`/signup/create-account-local`)

`MobileCreateAccount` is built on the handlers of the desktop tab (the validation and the
`POST /api/v1/signup` stay in the container); `components/user/profile.jsx`, shared with the
profile and user pages, is not touched.

- First name, last name, e-mail, language, and the password twice. **Each field asks for the
  right keyboard and autofill**: the names, the e-mail, and a new password — the phone proposes
  and keeps a strong one — with a reveal button (README C.3).
- The validation is the one of the container (first name, last name, a valid e-mail, 8
  characters, the same password twice). **The error of a field is next to it**, and submitting
  brings the first refused field into view: it may be a screen above the button.
- A refusal of the server (network, instance already configured, e-mail taken, unknown) shows in
  the bottom bar.

### C.3 Preferences (`/signup/preference`)

The temperature unit and the distance unit as a choice between two (the same values as the
desktop selects: `celsius` / `fahrenheit`, `metric` / `us`), and how long the device state
history is kept, said to be changeable later.

### C.4 House (`/signup/configure-house`)

Built with the pieces of the house settings ([`house-and-rooms.md`](house-and-rooms.md)):

- its **name**;
- its **location** (`MobileLocationField`, house-and-rooms C.2): the position of the phone, the
  address search, the preview map and the map sheet. Optional, and said to be;
- its **rooms**: the common rooms as toggles (`RoomSuggestions`, house-and-rooms C.3) — nothing
  is saved before the end of the step, so a tap adds a room and another tap removes it — and a
  field to add a room by its name.

The house then its rooms are created by the store action of the desktop step (`saveHouse`).

The desktop step keeps its map, created by a store action on an element of the desktop layout
(`initLeafletMap`); the container only creates it when that layout is the one shown, and rebuilds
it from the stored position when the layout comes back from the phone one. The phone step has its
own map component, and sets the same store fields through two actions that send nothing:
`setHouseLocation` and `addRoomNamed` (`actions/signup/signupConfigureHouse.js`).

### C.5 Success (`/signup/success`)

The three panels of the desktop step (integrations, scenes, open source), and the way to the
dashboard in the bottom bar.

## D. Restoring a Gladys Plus backup (`/signup/create-account-gladys-gateway`)

The same four screens as on desktop, in the shell of section B (without the five-step progress,
with the way back to the welcome):

1. the **Gladys Plus sign-in** — its phone form (`MobileGatewayLoginForm`, [`auth.md`](auth.md)
   D.1): the account, then the code of the two-factor app or a recovery code. The page gives it
   the state of the recovery code (`gatewayLoginUseRecoveryCode`, `gatewayLoginRecoveryCode`), on
   every screen size;
2. the **backup key**;
3. the **backups** as rows. **Tapping a backup opens a confirmation** naming it: the restore
   replaces the instance, it never starts on a single tap;
4. the **restore in progress**, or its failure with the two ways out.

On screens 2 and 3, a row leads to the creation of a local account instead.

## E. What does not change

- From 768 px: the card, the pills and every step, as before.
- The requests and their payloads, the route of each step.
- The existing translations are reused; the new ones are under `signup.mobile` (and
  `housesSettings.mobile` for the pieces shared with the house settings).

The real onboarding only exists on a fresh instance, where the desktop Cypress spec creates the
account every other spec logs in with: the phone spec runs with the API stubbed, and checks what
the phone layout shows and sends.
