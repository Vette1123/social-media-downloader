# Sponsor slots are unlimited (2026-12-03)

## What
The owner's rule: there is no queue for sponsors. The README, PRODUCT.md and the
privacy copy in all five languages said "one sponsor card", and the code backed
that up. `selectOffers` took the two heaviest cards, so a third sponsor at the
same weight would never show. `shareTie` in `src/lib/promo.ts` now rotates a
tie between paid offers by a per-mount seed. Two sponsors get both cards on
every download. Three or more each get the same share. A catalogue test holds
every paid offer at one weight, so rotation is the only thing deciding shares.

## Mistakes
- A sponsor email (Byteful) said "the slot is booked until December 13", taken
  from the README's "one sponsor holds the card for a calendar month". The
  owner had to send a correction. The README was selling a limit the owner
  never set.
- The first README edit matched LF strings against a CRLF file and threw on
  the first multi-line swap. Edits now normalise line endings, then restore
  them.
- `node scripts/expire-sponsors.mjs --help` has no help flag, so it ran for
  real (0 removed, harmless). Read a script before passing it a flag.

## What worked
- Seeing the two rotation tests fail on the old selector first. The equal-share
  counts (200/200/200 over 300 seeds, 2 each over 5) prove fairness exactly.
  A sample would not.
- Rotating only paid ties left the own-app order alone: Proxy-Seller + Masareef
  stays exactly as before.

## Rules
- Book every sponsor at weight 2, `post-result`, with `until`. Never quote a
  wait or a "booked" slot to a sponsor.
- Sponsor copy says "cards", never "the card" or "one card".
