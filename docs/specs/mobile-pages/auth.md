# Signing in and recovering an account on a phone

> Part of [`mobile-pages`](README.md) — principles and kit there. **A PR that changes the design
> described here modifies this file in the same diff; a bug fix or a small adjustment that does not
> change it leaves it alone.**

## A. Context

The logged-out pages are the first thing a phone shows of Gladys: the sign-in, the password that
was forgotten, the keypad of an armed house, and on Gladys Plus (`config.gatewayMode`) the
sign-in in two steps, the two-factor setup, the links received by e-mail and the account
creation. Opening Gladys from a phone, away from home, is what Gladys Plus is for — and a link
received by e-mail is opened on the phone that received it.

They were the desktop card (`AuthLayout`), which fits a phone but is not made for it: fields iOS
zooms into, no hint for the keyboard nor the autofill, actions that are a line of small text, the
refusal of a request at the top of a card the user is at the bottom of, and a **QR code to scan
with the phone that shows it** — the two-factor app is on that same phone.

## B. The shell and the forms (< 768 px, or a phone in landscape)

Below the phone breakpoint (README B) each page renders, instead of the card, the shell
`MobileAuthLayout` (`components/auth/MobileAuthLayout.jsx`), which the onboarding also uses
(`onboarding.md` B):

- the Horizon wallpaper of the logged-out pages and the **glass variant of the kit** (README
  C.9): the fields of a form sit on one glass card, the card of the desktop page;
- the **navigation bar** of the kit, with the product as its title, and a way back only where
  there is a page to go back to (the sign-in and the keypad have none);
- **one primary action per screen, in the bottom bar** (README C.4), with a spinner while its
  request is in flight;
- a page made of several screens (the steps of a flow, a form then its answer) starts each new
  screen at the top, like a new page.

These pages have no app top bar to hide: they do not need `FocusPage`.

What the forms share (`components/auth/mobile.jsx`):

- **Each page keeps its container.** The presentational component picks its layout with
  `withMobileViewport` and gives the phone layout the props and the handlers of the card: the
  validation, the requests and their payloads are the ones of the desktop page (README B).
- The form is a real `<form>`: the key of the keyboard submits it, and the first refused field is
  brought into view and focused — also for what the server refuses (a wrong one-time code).
- **The error of a field is next to it; the refusal of a request is in the bottom bar**, above
  the button.
- **What was typed stays on screen**: the fields are controlled.
- **Each field asks for the right keyboard and autofill**: the e-mail as the saved username, the
  current password or a new one (the phone proposes and keeps a strong one) with a reveal button
  (README C.3), the code of the two-factor app as a numeric one-time code.
- A link that is an action of its own ("I forgot my password", "Send a new code") is a full
  touch target under the field it relates to; a link inside a sentence stays a footnote.

## C. The pages of an instance

### C.1 Sign-in (`/login`, `routes/login`)

The e-mail, the password, "I forgot my password", and **Log in** in the bottom bar. Same store
actions as the card: the same `POST /api/v1/login`, the same redirection to `return_url`.

An address that is not an e-mail is refused next to the field, before anything is sent. **The
refusal of the sign-in says what happened, on every screen size** (`actions/login/login.js`,
`utils/connectionError.js`):

- wrong credentials, only when **Gladys** refused them: a 4xx other than 429 whose body is an
  error of Gladys (a JSON object with a `code`);
- Gladys unreachable, when the request got no answer, on a 502 / 503 / 504, and on any error
  status whose body Gladys did not write (the page of a reverse proxy or of a tunnel whose origin
  is down);
- too many attempts, on the 429 of the rate limit;
- an error of Gladys, on any other 5xx.

A failure of the network must never read as a wrong password: the user would retype a password
that was right while Gladys is restarting.

### C.2 Password recovery (`/forgot-password`, `routes/forgot-password`)

Two screens of the same page: the e-mail address, then — once the request is accepted — where
the link or the code was sent (Telegram, Nextcloud Talk, or the logs) and the one-time code
field. A valid code leads to the new password (C.3).

- Asking for a new code keeps the code screen and the code already typed. A new code cannot be
  asked for while one is being checked (the code is single use), on every screen size.
- A code the instance refuses is its 401 — or the 400 the http client gets when, without a
  session, it answers that 401 by refreshing a token it does not have: both read as an invalid or
  expired code, on every screen size.

### C.3 New password (`/reset-password`, `routes/reset-password`)

The password twice, each with its error next to it. Then either the password is changed and the
bottom bar leads to the sign-in, or the request is refused (a dead link, network, too many
attempts): the fields are gone — there is nothing left to type — and the bottom bar leads back
to C.2 for a new link.

### C.4 Keypad of an armed house (`/locked`, `routes/locked`)

A session in tablet mode is sent here when its house is armed. Tablet mode cannot be turned on
below 768 px, so this layout is the one of **a phone held in landscape and of a small wall
panel** (a touch screen at most 500 px high), and of a narrow tablet in portrait.

- The keypad of the page is the keyboard: the one of the phone stays closed. The code shows as
  dots while it is typed, with a correction key.
- **The code field is not a password field**: a password manager would offer to save or fill the
  code of the alarm. It only ever holds one dot per digit typed; the code itself stays in the
  state of the page.
- **The keypad never needs to be scrolled**, from a 320 × 568 screen up; in landscape the title
  and the code sit beside it.
- **Validate** is in the bottom bar. A wrong code shows next to the code field, which is emptied;
  a blocked keypad and an unexpected error show in the bottom bar.
- Same container: the same `POST /api/v1/house/:selector/disarm_with_code`, the same redirection
  to the dashboard when the house is disarmed.

## D. The pages of Gladys Plus (`config.gatewayMode`)

These pages only exist in a build made with `GATEWAY_MODE=true`, which the Cypress run does not
make: they are checked in a phone emulation, with the Gateway client faked in the page.

### D.1 Sign-in (`/login`, `routes/login-gateway`)

`MobileGatewayLoginForm` (`components/gateway/`), fed by the props of `GatewayLoginForm` — one
question per screen:

1. **the account**: e-mail, password, "I forgot my password";
2. **the second factor**: the code of the two-factor app, sent as soon as its six digits are
   typed (as on desktop); while a code is checked the field cannot be edited — a second code
   would start a second request. Under the field, the ways out of a lost two-factor app are rows:
   **use a recovery code** (which swaps the field), and **reset by email**, only when the page
   offers the reset (`gladys-plus-recovery-codes-from-instance.md` E.5) and until its e-mail is
   sent;
3. **the recovery codes**, when two-factor was just enabled (D.2).

The refusals of the sign-in and of the reset request show in the bottom bar. On the second step
the way back starts the login again (the `init` action — as a reload does).

The same form is the first screen of the backup restore of the onboarding (`onboarding.md` D),
with the props of that page: no reset by e-mail there, and the password recovery opens on Gladys
Plus.

### D.2 Recovery codes (`components/gateway/GatewayRecoveryCodes.jsx`, `mobile`)

The component keeps its logic (copy, download, retry); with `mobile` it renders the phone layout:
what the codes are for, the warning that they are shown once, the codes, **Download** and
**Copy**, and **Continue** in the bottom bar. When the generation failed: the reason, the field
for a fresh code of the two-factor app when the caller collects one, and **Try again**. The
settings pages keep the card.

### D.3 Two-factor setup (`/gateway-configure-two-factor`)

Two screens: why and with which app (on an iPhone or an Android phone, a recommended app opens
**in the store of that phone**), then adding the account and confirming it.

**The two-factor app is on the phone the page is opened on**, so the first way to add the
account is **Open my two-factor app**: a link to the `otpauth://` address the Gateway returned
(`otpauthUrl`, kept by the container next to the secret). The secret to copy and the QR code
stay, for an app installed on another device; the QR code stays black on white in dark mode.
Then the code field and the button that enables two-factor authentication.

Same container: the same `configureTwoFactor` and `enableTwoFactor` calls, the same silent
login afterwards.

### D.4 E-mail confirmation (`/confirm-email`)

A status screen: the confirmation in progress, then its success with the way to the sign-in (the
confirmed address is given to it, as on desktop), or its refusal.

### D.5 Forgotten password (`/forgot-password`, `routes/gateway-forgot-password`)

The e-mail address, then the same neutral answer as on desktop (it does not tell whether the
account exists) with the way to the sign-in. The container has no validation of its own: as on
the desktop form, the browser refuses an address that is not one before any request.

### D.6 New password (`/reset-password`, `routes/gateway-reset-password`)

The password twice, then — when the account has two-factor authentication — the code of the app
or a recovery code, with the rows of D.1 under it (the reset by e-mail goes through the reset
password token here). Whether the code is asked is known when the page opens: the button waits
for it. A refused code shows next to its field; a dead link (with the way to a new one), too
many wrong codes, Gladys Plus out of reach and a refused reset request show in the bottom bar.
Back on the page once the two-factor authentication was reset from the e-mail, the code field
goes away and a notice says to choose the new password.

### D.7 Two-factor reset (`/reset-two-factor`)

The landing page of the reset e-mail: what the reset does, and the button that does it —
**nothing is reset before that button is tapped**, as on desktop (an e-mail client prefetching
the link must not do it). Then the success, leading to the sign-in — or back to the new password
page (D.6) when the reset was asked from it in this browser — or the refusal (dead link, instance
connected again, unknown). A link without a token only shows the refusal and the way to the
sign-in.

### D.8 Account creation (`/signup-gateway`)

The name, the e-mail address of the invitation (shown, it cannot be changed) and the password;
each refusal of the validation next to its field, the refusal of the server (address already
used, no subscription, unknown) in the bottom bar. While the keys are generated in the browser
the screen only waits. An invitation that cannot be read, or a browser without WebCrypto, shows
its reason and no form.

On every screen size:

- the invitation lookup (`GET /invitations/:token` of the Gateway) tells two reasons apart by the
  HTTP status: only a `404` says the invitation is dead (unknown, cancelled or already accepted —
  an invitation does not expire); no answer, a `5xx` or the rate limit (`429`) say nothing about
  it, and the page says the invitation may still be valid;
- a new attempt starts from a clean form: the container forgets what the previous one was
  refused for.

### D.9 Linking a Gladys user (`/link-gateway-user`, `routes/gateway-setup`)

One of the three screens of the desktop card, each with its action in the bottom bar: the
instance is not connected yet (the steps to follow at home, and a retry); the user is not
authorized on the instance (who can authorize it, the fingerprints of the keys to compare, and a
retry); the Gladys user to link, and **Save** — what Save sends is the selection the container
holds, on both layouts. Under each of them, the rows of the Gladys Plus account: the
subscription, and the log out.

## E. What does not change

- From 768 px (a phone in landscape excepted): the card of each page, as before.
- The requests and their payloads, the routes, the store actions and the containers. The
  containers only gained display state (`validating` for the keypad, `otpauthUrl` /
  `previousStep` for the two-factor setup, `codeSent` for the password recovery, `selectedUser`
  for the user link), the clean start of an attempt (D.8) and the guard against a resend while a
  code is checked (C.2).
- The existing translations are reused; the new ones are under the `mobile` key of their page
  (`login.mobile`, `locked.mobile`, `gatewayLogin.mobile`, `gatewayTwoFactorAuth.mobile`,
  `gatewaySignUp.mobile`, `gatewayLinkUser.mobile`).
