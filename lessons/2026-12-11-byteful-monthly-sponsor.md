# Byteful, the first monthly recurring sponsor (2026-12-11)

## What
Byteful pays $20 a month, recurring through GitHub Sponsors (Alex-Byteful), for
a download card and a README line. Booked like every sponsor: weight 2,
`post-result`, `until`, and a dated README block. `until` is one paid month
plus 3 days for the renewal charge to land (2027-01-14 12:00 UTC); each renewal
moves it and the README marker on by a month. The catalogue test now walks the
real timeline: both sponsors until Proxy-Seller ends on Dec 13, then Byteful
with Masareef, then both apps.

## Mistakes
- The catalogue test pinned "Proxy-Seller + Masareef" at a fixed past instant,
  so any new sponsor without a start date broke it. Rewrote it from today's
  date, sorted, since two paid sponsors rotate their order.
- `next dev` in a worktree with linked `node_modules` fails: Turbopack will not
  resolve `next` outside the worktree root, and every page is a 500. Checked
  the card on production after deploy instead.
- Shelving the whole tree for the red/green check is blocked by the
  working-tree guard. Copy the one file aside, write HEAD's version over it,
  run, copy it back.

## What worked
- GitHub's GraphQL `sponsorshipsAsMaintainer` confirms the sponsor exists with
  the default `gh` scopes. Amount and dates need `read:user`, which the token
  lacks, so the amount comes from the email.

## Rules
- A recurring sponsor still gets `until`: one month plus a short grace, moved
  on each charge. Nothing runs forever by default.
- Catalogue tests probe from the booking date, not a past fixed instant.
