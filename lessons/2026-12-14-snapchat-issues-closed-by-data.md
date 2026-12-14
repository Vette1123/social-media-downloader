# Sweep: both Snapchat issues closed by the data they were waiting for

## What

- Sweep green: test 2166/2166, lint clean, `seo:verify` 95/95, PostHog 0 open,
  Cloudflare 0 kills and 0 5xx, CI green.
- #143 (Spotlight `inconclusive`): PostHog snapchat `resolve_failed` by day,
  inconclusive 7 on 12-12, 0 on 12-13 and 12-14 after f7a632e (#142). The same
  shape now ends `unavailable` (404, post gone). Closed completed.
- #133 (`/t/*` `unsupported`): the `landed` property from cb08376 (#138) shows
  every unsupported `/t/` code (11 events, 6 people since 12-12 14:00) lands on
  `www|/@*/*?invite_id&locale&share_id&sid`, the Snap-share profile page that
  f7a632e refuses on purpose. Closed not planned.
- "social video download": 626 imp, 3.4% CTR at position 3.3 (7 days), while
  "social media downloader" on the same home page gets 32% at 2.7. A
  near-identical query with a tenth of the CTR is a navigational search for
  another site, not a weak title. No title changed.

## Mistakes

- First queried `properties.url_shape`/`landing_shape`: the real names are
  `shape` and `landed` (see `src/lib/analytics.ts`). Read the event's props
  type before writing HogQL against it.

## What worked

- The posthog-watch issue's window (3 days) straddled the fix; a per-day split
  of `code` showed the cut-over exactly.

## Rules

- A watch issue whose window starts before a fix is judged on the days after
  the deploy only.
