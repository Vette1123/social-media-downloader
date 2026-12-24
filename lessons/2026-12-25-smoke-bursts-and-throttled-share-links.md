# Smoke bursts, and Instagram share links that were only throttled (2026-12-25)

## What

- **`cf:smoke` failed twice on a healthy deploy** with Cloudflare's HTML 429. The pacer
  kept 24 calls in any real 10 s, under the zone's 30. The block fits a window estimated
  from the last 10 s block's count: 23 calls late in one block and 7 at the start of the next
  made 30, and the next was blocked. `EXTRACTOR_PACE` now sends one call per 420 ms.
  `cf:health` showed 7 blocks from one IP, agent `node`: this PC, no visitor.
- **Instagram share links**: 18 of 36 asked for on 24 Dec got a 429 as the link crawler, and
  the visitor read "the post may be private". They now read the rate-limit message, code
  `rate_limited`. The page relay does not take `/share/` links (`page.ts` in
  `reely-resolver-relay` allows `/p/`, `/reel/`, `/reels/`, `/tv/`).
- **`youtube.com/post/<id>`** (a community post) took the generic chain and failed as
  "generic". `linkAdvice` now says what it is before any request, in five languages.

## Mistakes

- The first scripted edit of the pacer matched nothing: the files have CRLF endings and the
  search text had LF. The import and the constant went in, the call did not, and a 3-pass
  smoke then passed on the OLD pace. The missing fourth test in the count gave it away.
- The old pace passing 3 passes shows this failure is random. A green smoke does not prove
  the fix; the test that models the two-block estimate does (48 before, at most 26 now).
- I wrote "15 of 36" into a test comment from memory. The log count was 18.
- 2026-11-11 fixed the same 429 by counting real windows only, so it came back.

## What worked

- `cf:logs --at` grouped by second: the burst sizes were there to read.

## Rules

- A scripted edit normalises line endings and throws when an anchor does not match exactly once.
- A client of a rate-limited endpoint spaces its calls evenly. Bursts under the limit can
  still be counted together.
- An upstream 429 is never reported as something about the post.

## Re-check

- `pnpm cf:logs "instagram share link"`: the landing words now name `accounts` and `login`.
  If the 429s stay at half after 2027-01-08 and reach more than a few people a day, teach the
  relay's `page.ts` the `/share/` path.
