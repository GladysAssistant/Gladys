# Gladys Assistant: product vision

What we are building, and for whom. Read this before designing anything. When a
spec, an issue or a request leaves a choice open, this page decides.

## What Gladys is

A smart home that stays yours: open-source, self-hosted, running on the user's
own hardware, working with the devices they already own, and simple enough for
someone who has never opened a terminal.

## Who it is for

Mainstream users, not tinkerers: the person who buys a Matter bulb at IKEA, or a
starter kit with Gladys pre-installed, and has never used SSH. A regression is a
home that stops responding, with nobody around able to diagnose it.

## Principles

1. **Local first.** The home runs without internet and without us. Open local
   standards (Matter, Zigbee) are the reference. Cloud integrations are welcome
   when that is the device the user owns.
2. **Everything in the interface.** No configuration file, no YAML, no command
   line. When something fails, the interface says what happened and what to do.
   Logs are a last resort for support.
3. **Strong defaults over settings.** Make the design decision instead of
   exposing it as an option. A setting 95% of users never open is paid by
   everyone: interface, translations, migrations, edge cases. Behind a request
   for an option, find the real problem and fix the default for everyone.
4. **One way to do a thing.** Simple, consistent behaviors, the same for
   everyone, even if they do not suit each user 100%.
5. **Beautiful by default, phone included.** Design first, then code. The user
   picks the content, Gladys guarantees the rendering. Every page works on a
   phone like a native app.
6. **Stable, built to last.** Automatic updates, backward compatibility,
   lossless migrations. An existing installation never breaks.
7. **Capabilities, not brands.** Every device maps onto one protocol-agnostic
   model, so scenes, dashboards and charts work the same whatever the brand.
8. **A small core, an open ecosystem.** Anyone can publish an integration, a
   widget, a scene trigger or action as an external integration: no review, one
   click to install, sandboxed. It never crashes Gladys and never injects code
   in the interface. As little as possible goes through the core, and the
   project must not depend on one person.
9. **Open source first.** Gladys is free, forever. Gladys Plus (remote access,
   backups, hosted AI) is a convenience: the home keeps running without it. No
   investors, no ads, no data resale. What goes through Gladys Plus is
   end-to-end encrypted.

## What Gladys is not

- A toolbox for power users where every choice is a setting.
- A cloud product, or a hub tied to one brand.
- A core that grows with every new brand: that is what external integrations are for.

## When in doubt

Would a non-technical user get it right without reading documentation? Does the
home still work offline? If an answer is no, rethink the design. Could this live
outside the core? If yes, put it there.
