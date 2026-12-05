# TikTok short links were never the gap: the preview title was retitled

## What

- #70's plan was to read #119's `tiktok short link not expanded` lines on 2026-12-05. Workers
  Logs, 7 days since the deploy: **0** such lines. The expansion was succeeding; the issue's
  diagnosis (empty expansion, no post id) was wrong. The `vt|/*` and `/t/*` failures were
  expanded posts failing in `tiktokPostGone`.
- The same logs held the real shape: `preview verdict: control not live` fired 6 times in 2 days
  with control title `Watch the full video now! TikTok · Scout, Suki & Stella` and target
  `Visit TikTok to discover videos!` (or Vietnamese, `Truy cập TikTok để khám phá video!`).
  `tiktokPreviewIsLive` anchored on `<title>TikTok ·`, so the retitled live control read as dead
  and every gone verdict was silenced (none since 2026-11-30). The match is now
  `<title>[^<]*TikTok ·`. The generic title is localized per visitor, so only the live shape is
  matched.
- PostHog, 3 days: 15 TikTok `resolve_failed` for 6 people at the time of the check.

## Mistakes

- Wrote down "short code expansion returns empty" as the cause from a failure count by URL shape
  (`vt|/*`), without checking that the expansion was the step that failed. The shape is the input
  URL, not the failing step.
- Looked for the Workers Logs token in the Reely repo first: wrong Cloudflare account. This
  repo's `.env` holds its own `CLOUDFLARE_API_TOKEN` and account id.

## What worked

- Searching the logs for the broad needle (`tiktok`, `preview verdict`) after the narrow one
  returned nothing: the quiet line from the previous lesson already named both titles.
- A fixture recorded from the real log line, in the test beside the old titles.

## Rules

- A zero-count log needle is a finding: the step it watches is not the failing one. Move one
  step down the chain before building.
- Match the live shape of a scraped title, never the absence of it, and never anchor on its
  first characters.
