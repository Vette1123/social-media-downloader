# A pin.it link that is not a pin said "may be private"

## What

- Issue #134 (`pnpm posthog:watch`): `pinterest fails for pin.it |/* (inconclusive)`.
  Last 5 days, Pinterest: 152 `resolve_succeeded`, 5 `resolve_failed` (4 people), all
  host `pin.it`, shape `|/*`, code `inconclusive`, no `landed` on the event.
- Reproduced with `pnpm link:probe` on 7 real pin.it links from public repos: 4 of 4
  that land on `/pin/<id>/sent/` resolve. The failures land on a profile share
  (`/<user>/?invite_code=`) or on the bare home page with `?show_error=true` (a dead
  code). Neither is a pin, so the widget API was never asked; Cobalt and the page
  scrape then burned 20-50 s and the visitor got "may be private" (`inconclusive`).
- `tryPinterestPin` now walks the short link with `followRedirect`, and when Pinterest
  answered and the landing is not a `/pin/` path, `pinterestShortVerdict` throws an
  `EmptyPost` with an honest sentence: a dead code is `unavailable`, a profile or
  board share is `unsupported`. The chain stops there, so the answer also comes in
  about 1-2 s instead of 20-50 s.
- Pinned in `downloaderPlatforms.test.ts` (5 tests; red on origin/main, green now).

## Mistakes

- `resolveRedirect` threw away `answered`, so a Pinterest that answered "this is a
  profile" looked the same as one that never answered. The distinction already
  existed one function over (`followRedirect`).
- The `landed` shape was never attached for Pinterest, so 3 days of events could not
  say where the links ended. The fix was found by following real links, not by the data.
- Not run through the live probe from the worktree (no `node_modules` there); the
  unit tests cover the verdicts, the probe covered the diagnosis on main.

## Rules

- A short-link follower that gets an answer must say what it landed on; "failed to
  extract" is only for a host that never answered.
