# TikTok short links fail unlogged; Instagram's 302 has no Location at all

## What

- TikTok, 3 days to 2026-12-04: 20 failures, 14 of them `vt|/*` and `www|/t/*` short codes, all
  "inconclusive" after ~6-8 s, and zero "unavailable" verdicts since 12-01. The control post is
  live (no `preview verdict` line ever fired), so the gone-check works; it just never runs for a
  short code, because `tiktokPostGone` needs a post id and `expandTikTokShortLink` came back
  empty without saying why. Every quiet return of the expansion now logs
  `tiktok short link not expanded: <code> hop N answered <status> at <url>` (or `threw`, or
  `3 hops ended at`). Read it with the Workers Logs query on 2026-12-05 and fix from the shape.
- Instagram: the direct crawler view's 302 carries **no Location header**. Workers `fetch`
  cannot follow a redirect with nowhere to go and hands the 302 back, so `redirect: "manual"`
  would show nothing new. The page relay's 302 does go to `/accounts/login`. Neither reaches
  most people: PostHog, last 10 h after #114, 67 Instagram successes for 18 people and 7
  failures for 2 (2 of them story links). Daily failure rate 6.5% today against 9-33% (mostly
  18-29%) over the 8 days before. Re-check 2026-12-11.

## Mistakes

- Tallied Instagram 302 lines as "half with a login Location, half empty" and nearly read it
  as two kinds of direct answer. The "login" half was the relay's own line, which also
  contains "answered 302". Group a log needle by the full line shape before counting.
- Expected the "(second try)" label on Instagram 302 lines and read its absence as the second
  try not reaching the server. It is only printed when that run also fails, and failures are
  down to a handful a day. Absence of a failure label is not absence of the path.

## What worked

- Checking the people-level outcome (PostHog) before engineering against a log count: 825
  crawler 302s a day looked like an outage and turned out to be one rung of a chain that
  mostly succeeds.
- PostHog `shape` on `resolve_failed` named the short-code gap in one query.

## Rules

- A link check that needs an id must log when the id could not be found, or the whole class
  of links fails silently behind it.
- Count log lines by full message shape; two code paths can share a needle.
