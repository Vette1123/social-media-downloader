# The returning-visitor flow gate caught the unsaved bar

## What

The layout-shift gate only measured a fresh visitor, so the Recent-row fix
(0.0921/0.0519 at resolve) had to be found with a throwaway probe. Now
`pnpm cls:flow --history N` seeds N saved links, boots once, stores the height
the app measures for Recent, and boots again with that reserve: a returning
visitor's list is already on screen. `scripts/cls-flow.mjs` also documents the
tighter gate; `.github/workflows/deploy-cloudflare.yml` runs
`node scripts/cls-flow.mjs --routes / --history 1 --max 0.03` after the layout
refresh check on layout-relevant pushes, and `scripts/layout-changed.mjs` now
treats `cls-flow` as an audit (changing it runs the checks).

Running the new gate on the just-shipped Recent fix failed both viewports:
phone **0.0693** (0.0607 of it at the download) and desktop **0.0311**
(0.0253 at the download). Saving the resolved link dropped the unsaved count
from two to one, the `unsavedLinks.length > 1` bar unmounted, Recent shrank by
42 px and pulled the result section up from `y 96` to `y 54` on both viewports.

- `unsavedBarState` in `src/lib/appReducer.ts` latches the bar while a result
  is on screen: once it is up beside a result, a save that leaves one unsaved
  link keeps it mounted ("1 not saved yet") until the result clears, then the
  >1 rule resumes. Without a result it is still only shown for two or more.
- Unit tests in `src/lib/appReducer.test.ts` pin the transitions (hidden with
  one, kept from two to one beside a result, reset when result clears or list
  empties).
- After the fix, `node scripts/cls-flow.mjs --routes / --history 1 --max 0.03`
  from the rebuilt export: phone **0.0095**, desktop **0.0061**; both under the
  0.03 limit. Remaining shifts are tiny progress/preview repaints.

## Mistakes

- The resolve-only probe looked done because it stopped after the result
  appeared. A real visitor continues: taps Download, waits for the save, opens
  the preview. The next shift happened at 11.5 s, after save.
- The first gate threshold (`--max 0.1`, inherited from the flow default) would
  have passed the old 0.0921 resolve shift and 0.0693 unsaved-bar shift. The
  returning gate runs at 0.03; normal runs are 0.001–0.01.
- Seeding history without letting the app boot once leaves out `smd:recent:h`;
  the probe then scores the refresh shift and blames the wrong thing. Two boots
  (seed -> measure reserve -> reload) reproduce the real returning visitor.
- The first commit of this fix left `src/components/DownloaderApp.tsx` out
  (the latch wiring), so `a8796c8f` shipped only the helper and tests. Check
  `git show --stat` against the edited files before pushing a gate-driven fix;
  the rebuilt export had the wiring locally, which hid the miss from the probe.

## What worked

- Turning the throwaway seeded-history probe into the gate itself, then running
  it red before the next fix and green after.
- A pure state-transition function for the bar latch, instead of a render-only
  condition that is hard to test without firing a full React flow.

## Rules

- A layout gate must seed a returning visitor (history and stored height
  reserve) and drive through download and preview, not stop at resolve.
- Any bar, banner or list row above the result that can mount or unmount as a
  side effect of saving needs a latch or a reserved slot while the result is on
  screen.
- New layout checks get a `--max` tight enough to fail on the measured old
  value, not the generic 0.1 threshold.
