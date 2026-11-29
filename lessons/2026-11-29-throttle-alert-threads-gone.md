# A throttle alert, and the Threads link that is gone

## What

`posthog:watch` ignored `rate_limited`, so the 28 Nov Instagram throttle (41 of 185 resolves,
9 people) raised nothing. A new rule files one issue per platform when at least 20% of a day's
resolves are throttled for 6 or more people. Over 30 Oct - 29 Nov it fires on 2, 9 and 28 Nov.

Its dry run showed Threads `/share/` failing as `inconclusive` (32 events, 8 people, 5 days). A
dead code answers the crawler 200 with no redirect, and the chain ran on to a guess. It now gets
`THREADS_SHARE_GONE` after two requests, only while a known live share link still redirects:
1.5 s against 11.7 s from this PC.

TikTok `vt` links were over the bar too; every event predates 2468ba7, so nothing changed.
Facebook `/share/r/` (#67): the last inconclusive event was 27 Nov 21:30 UTC.

## Mistakes

- The first control tests let the real chain run and timed out, so they failed on the old code
  for a reason unrelated to the verdict. Stub what sits behind the line under test.
- Planned to request 13 pages in Search Console; the account quota allowed one. Check what the
  other properties spent that day first.

## What worked

- The share codes already in `downloaderPlatforms.test.ts` are real: live fixtures at no cost.
- A mutant without the control check, to see the control test fail.

## Rules

- A verdict that blames the post needs a known-good request beside it.
- Thresholds come from a month of real days, replayed.
