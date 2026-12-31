# Two scripts spent the day's Worker requests, and every SEO check stayed green

## What

An SEO sweep found the site down for downloads. From 2026-12-30 15:39 UTC to 00:00 UTC
Cloudflare answered every API call with error 1027: the free plan's 100,000 Worker requests a
day were spent. PostHog holds 729 failures from 142 people that day. The pages stayed up,
because they are static assets.

- Worker requests a day: about 18,000 normally, 82,000 on 29 Dec, 124,000 on 30 Dec.
- Two scripts made about 120,000 of the 130,000 API calls. Each sends one fixed user agent
  from a few VPN or Tor addresses. `floodExpression` blocks those two whole agents on `/api/`.
- `pnpm cf:quota` reads today's count, names who spent it and exits 1 when the day is on
  course to run out. `worker-quota.yml` runs it; a failed scheduled run mails the owner.
- A visitor who meets error 1027 now reads that our own limit is reached and when it lifts on
  their own clock, in five languages, on a link and on a save. It is filed as `server`, so
  `posthog-watch` counts it.
- `rankTrackerQueries` counts clicks on desktop rows only. One phone click had put 3,024 bot
  impressions back on the list. Fixed here, in Reely and in Hadeed.

## Mistakes

- **Nothing alerted on a day-long outage.** The count had already grown fourfold on 29 Dec and
  no check read it. `seo:verify --live` passed 105 of 105 while nobody could download.
- **I called the edge healthy while its report listed 915 rate-limit blocks from 5 addresses.**
  That was the flood. I read the crawler line and skipped the rest.
- **The visitor was told the platform was slowing us down and to retry in a few minutes.** A 429
  was assumed to be a rate limit that passes. The code `rate_limited` is on the list the
  watch ignores, so the wrong words also hid the outage.
- **The first fix covered only the paste box.** Eight people met the limit while saving, and a
  gallery told two of them "the links may have expired". The review found it, and a second
  and third review found the batch rows, the batch ZIP and the gallery loop, each with its own
  `HTTP ${status}`. I had fixed the callers I could see, not listed every fetch first.
  `okOrThrow` (`mediaFetch.ts`) reads a refusal and `endsTheRun` (`imageSaves.ts`) says which
  ones end a gallery run (a batch asks `isDailyLimit` alone); `pnpm batch:flow --part limit` shows it in Chrome.
- **The first sentence said "00:00 UTC".** That is 07:00 in Jakarta and 21:00 in São Paulo, and
  few visitors know UTC. A time shown to a visitor is on their clock.
- **The first draft of the schedule trusted "hourly".** Reely's hourly quota watch really ran
  every 4 to 8 hours. Read `gh run list -e schedule` before counting on a cron.
- **Hadeed never got the 23 Dec tracker fix**, though the rule says every repo the same day.

## What worked

- Counting API calls by exact user agent, then asking PostHog how many real visitors use that
  agent in 28 days: one for the first, none for the second. That made a block safe.
- Testing the alarm on the real hourly counts of 30 Dec, which it would have caught at 08:00.
- Matching the message to the real error page saved from production, not to a guess.

## Rules

- An SEO sweep makes one real download call. Pages passing says nothing about the product.
- The free rate-limit rule (30 calls in 10 s per address) does not protect a daily budget: one
  address may still make 259,000 calls a day. Only `cf:quota` looks at the budget.
- A script can change its user agent, so `cf:quota --guard` blocks by address since later that day
  ([the warning that never ran](2026-12-31-the-warning-that-never-ran.md)). Its rule uses the last
  free custom-rule slot.

## Queued

- 2027-01-14, with the other Threads copy: the page leads with `threads.net`, but all 377
  Threads links pasted in 60 days were `threads.com` (`src/lib/platforms.ts` and four locales).
