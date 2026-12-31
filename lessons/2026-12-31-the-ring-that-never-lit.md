# The paste box ring that never lit

## What

A second check of everything after the daily-limit outage. Production was healthy: 105 of 105 pages, 2,780 of
100,000 requests by 04:46 UTC, 0 open errors after two were explained and closed.

- **The paste box showed no focus and no error colour from 2026-07-31 to 2026-12-31.** `.surface` set
  `--surface-line` itself, in a rule outside Tailwind's layers, so that line beat the
  `focus-within:[--surface-line:…]` utility on the same element. The field has `outline-none`, so a keyboard user had
  no mark at all. The batch list and the playlist field had the same fault. The resting colour now comes from the
  `@property` initial value alone.
- **The ring no longer fades.** Working, its 200 ms fade cost 27 paints and 18 commits in the 450 ms after a tap on the
  box; without it, 3 and 4 (lab, 4x CPU). That tap is the slowest one on Android.
- **`inp:flow` failed on a request that was not in the way.** It opened its window 500 ms before the finger. It now
  opens at the finger. The download request leaves about 36 ms after the finger lifts.
- **Four high Dependabot alerts** (`ws` in both lockfiles, `js-yaml` in `video/`). Dependabot could not update `ws` in
  the root because miniflare pins it exactly, so an override does. `pnpm audit` is clean in both.

## Field speed on Android (75th percentile, PostHog)

| Tap | 26 to 30 Dec | after the 30 Dec tap fix |
| --- | --- | --- |
| Download button | 256 ms (1,333 taps) | 218 ms (284 taps) |
| Link box | 352 ms (268) | 360 ms (85) |

- What is left on the link box is the phone opening its keyboard: our own work in that tap is about 15 ms.
- **Safari's ~700 ms "slow" Paste taps are the visitor reading the system Paste bubble.** WebKit's `readText()` makes a
  synchronous call (`requestDOMPasteAccess`) that holds the page until they answer. Nothing to fix, and Google's
  field data comes from Chrome only. Do not chase it again.

## Mistakes

- The first trace said the ring cost nothing, and it was dark in that trace. I blamed the headless page for having no
  focus. With `Emulation.setFocusEmulationEnabled` it was still dark, and that was the bug. Only reading back the colour
  the tap should have changed showed it.
- Without a second trace after the fix, the repaired ring would have shipped its fade into the slowest tap.
- The first version of the CSS test failed for the wrong reason: its pattern matched one rule of two.
- A command that included one `adb` line was blocked whole, with the queries beside it.

## What worked

- Scanning five pages for every utility whose property an unlayered rule also sets on the same element. It found no
  other lost focus or error colour, only decorative overlaps (`.btn-press` over `transition-colors`).

## Rules

- A default that a utility must override never goes in an unlayered rule, whatever the specificity. Use the
  `@property` initial value, or an `@layer`.
- A style that depends on a state is checked by reading the computed value in that state. `pnpm inp:flow` now does it
  for this ring; the unit tests read source text and would miss a renamed class.
- Re-measure the tap after fixing something the tap draws.

## Re-check

- 2027-01-07: Android link box and Download taps again, with a week of data on this build.
