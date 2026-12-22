# The hover ring was the desktop layout shift

## What

- Desktop CLS over 28 days was 0.108 on Windows and 0.116 on Mac, past the 0.1 limit.
  `pnpm posthog:query --cls` blamed `.glow-ring-spin` for 83 of about 103 poor readings.
- The ring was centred with `top/left: 50%` plus `transform`. With the pointer on the
  card and the ring turned, a result that grows the card moves the corner of the rotated
  square. Chrome scores about 0.085 each time, though nothing visible moves.
- It is now `top: 0; left: 0` with `translate` in container units, and the animation
  turns `rotate`. The ring looks the same in 12 pairs of screenshots.
- `cls-flow` on the home page, desktop: 0.1083 before, 0.0060 after. It now parks the
  pointer on the card with the ring at half a turn, and the deploy gate runs it.

## Mistakes

- Two wrong theories first: that the ring shifts by itself, then that hovering is enough.
  Both gave 0 in the lab. It takes the hover and a turned ring.
- The gate had run on every deploy and passed. Its pointer never touched the page, and
  Chrome ignores a shift at `opacity: 0`.
- A 4-core CI runner counts as a weak device and hides the ring, so the first version of
  the check would have passed there whatever the ring did.
- The next version stopped the deploy: a runner has no mouse, so `(hover: none)` removed
  the ring. It had only ever run on a PC with a mouse. `launchChrome` now always reports
  one, phone runs turn touch on, and the error names what hid the ring.
- I called that deploy a success. The wait ended with a second command, and I read that
  one's exit code.

## What worked

- Asking the field data which element, before guessing at the page.

## Rules

- A decoration that rotates is placed with `translate`, never with `top/left` in percent.
- A layout check hovers what a desktop visitor hovers, and fails if the effect it is
  there to test is not running.
- A check for CI is first run the way CI runs: no mouse, few cores.
- After a deploy, read the deploy job's own conclusion before testing the live site.
- Re-check the field value from 2026-12-30 with `pnpm posthog:query --cls`.
