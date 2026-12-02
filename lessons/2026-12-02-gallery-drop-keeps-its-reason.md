# A gallery run that lost its connection kept its reason, 2026-12-02

## What

- Sweep (Reely + this repo): test 2102, lint, typecheck, `seo:verify` 95/95, `cf:health` clean,
  0 GitHub issues. One open PostHog issue: `[download:images] all 4 gallery files failed`,
  1 person, iOS Safari, an X carousel of 4.
- The session: `Load failed` on file 1, the loop stopped (as designed), then the synthetic
  `new Error('all 4 gallery files failed')` replaced it. `failureCode` could no longer see a
  network failure, so it went to Error Tracking, and the banner said "the links may have
  expired". `$pageleave` 9 ms later and a `$pageview` 6 s later: a reload, same pattern as
  2026-11-30. The repaste worked.
- `galleryFailure(total, drop)` in `lib/imageSaves.ts` throws the drop itself when there was
  one; both the ZIP and the one-by-one paths use it. `isConnectionDrop` is now a type guard, and
  the catch shows `failureLine` ("Network hiccup") for a drop.
- Core-update re-check (due 12-01): home position 6.6 at the 11-17..20 trough, 4.8 on 11-30;
  "social media downloader" 5.0 -> 2.7; "social video download" 6.3 -> 3.2; home CTR ~15%.
  Recovering, so no title touched. **Re-check 2026-12-09** with the same per-date series.

## Mistakes

- Nearly filed it as a CDN-expiry one-off from the message alone. The per-item `api_error`
  ("Load failed") in the same session was the real cause; read the session before classifying.

## What worked

- A HogQL query for every event in the session that raised the exception.

## Rules

- A summary error must not replace a classifiable cause: rethrow the cause when there is one.
