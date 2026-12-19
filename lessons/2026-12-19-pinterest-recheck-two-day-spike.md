# 2026-12-19: the Pinterest re-check was a two-day spike

## What

- The 2026-12-18 re-check of the deeper landing pages ([2026-12-04](2026-12-04-landing-depth.md)),
  12 days to 2026-12-18 against the 28 days to 2026-12-03:

| Page                      | Before   | After            | Clicks |
| ------------------------- | -------- | ---------------- | ------ |
| `/pinterest-downloader`   | pos 33.5 | 8.5 (430 imp)    | 0      |
| `/es/pinterest-downloader`| pos 52.5 | 18.7 (77 imp)    | 3      |
| `/es/facebook-downloader` | pos 65.3 | 6.6 (16 imp)     | 0      |

- Not proof that depth works. `/pinterest-downloader` had 1-5 impressions a day until 12-15, then
  181 and 221 on 12-16 and 12-17: 98% desktop, nearly all the one query "pinterest downloader",
  0 clicks. That fits a rank tracker. The site was also recovering from the core update.
- No title changed, no more depth added.
- "social video download" (2,436 impressions, 2% CTR, position 4) is served by the home page and
  its title, the same as "social media video downloader" (14% CTR). The gap is search intent, not
  the title. The main query went from 6.1 to about 3.6 in the month.
- `video/`: semver 7.5.3 to 7.8.6 by a scoped override (Dependabot alert 14, ReDoS).
- #69 (Facebook `/share/v/` landing on a group post) stays open: it still needs a real public group
  video link.
- Green: 2174 tests, lint, typecheck, `seo:verify` 95/95, PostHog 0 open, CI 15/15.

## Mistakes

- Read the 8.5 average as a win before splitting it by date. Two days held most of the impressions.
- The sweep looked at issues and CI only. The Dependabot alert showed up by luck, in a push message.

## Rules

- Split a position change by date and device before crediting a content change.
- 2026-12-23: the six-page re-check uses that split. Recheck `/pinterest-downloader` with it: still
  about 200 impressions a day with 0 clicks means a tracker, so leave the page alone.
- A sweep also lists `gh api repos/<repo>/dependabot/alerts?state=open`.
