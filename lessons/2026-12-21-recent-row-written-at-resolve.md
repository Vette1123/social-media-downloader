# A Recent row written after the snapshot pushed the result down

## What

Returning visitors who resolved a link got 0.09 CLS on a phone. Their Recent
list was already visible; `rememberInHistory` awaited `captureThumbnail`
(a canvas snapshot that can take seconds) before calling `addHistory`. The
result rendered and scrolled into view first, then the new Recent row arrived
below it and pushed the result down: +98 px with one saved link (the row plus
the "Unsaved" bar), +39 px with five (the "View all" button), measured **0.0921**
and **0.0519** on a seeded-history probe.

- `rememberInHistory` now writes the row synchronously with its fallback
  thumbnail, records the resolve, and only then awaits the snapshot. A new
  `setHistoryThumbnail(url, thumbnail)` in `src/lib/history.ts` swaps the image
  in place, keeping order, `ts`, `savedAt` and the one notification, and is a
  no-op if the row was cleared meanwhile.
- `processBatch` calls `void rememberInHistory(...)` instead of awaiting it, so
  the next link no longer waits out the previous link's snapshot.
- Regression tests: `src/lib/historySaved.test.ts` pins the in-place update
  (order/ts/saved mark kept, cleared row ignored); `src/components/recentOrder.test.ts`
  pins the source order (`addHistory` before `await captureThumbnail`, no
  `await rememberInHistory`).
- Same seeded-history probe after the fix: **0.0085** (one saved) and
  **0.0022** (five saved), a ~10× and ~24× cut. `pnpm cls:flow --routes /`
  stayed green (0.0007 / 0.0002). Full `pnpm verify`: 170 files, 2222 tests,
  typecheck and lint clean.

## Mistakes

- The two existing CLS gates both start with empty history: `cls-audit` only
  reloads and `cls-flow` clears storage. `mayRevealRecent` hides the empty
  Recent list while a result is on screen, so the growth never appeared. A
  returning-visitor list had to be seeded by hand.
- Nearly trusted a residual 0.0077 / 0.0296 early shift in the new probe. It
  happens at ~2.35 s, before resolve, because the probe seeds `smd:history:v1`
  without `smd:recent:h`; a real returning visitor has the height reserve and it
  is not part of this fix.
- `captureThumbnail` looked harmless because the row was saved eventually.
  The bug was the order of two async steps, not the saved value.

## What worked

- Reading the field number by session type (resolved/downloaded CLS p75 vs not)
  and then measuring the exact shift with a seeded-history probe before editing.
- Making the visible state synchronous and pushing only the slow decoration
  into an in-place update; the row's position and saved mark never change.

## Rules

- Layout tests must seed the state a returning visitor has (history plus the
  stored Recent height reserve). Empty-storage flows miss every second-visit shift.
- When a slow decoration is awaited before visible state, write the visible state
  first and patch the decoration in place; never reorder or re-insert a list row.
- Do not await optional per-item work in a loop; fire it and let the row settle.
