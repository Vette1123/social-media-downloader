# Instagram failures took 8-12 s; TikTok waited on its title

## What

- PostHog, 7 days: Instagram failures p50 8.2 s (free) and 10.1 s (Pro), successes 1.3 s. Pro failed 16 of 33. TikTok success p50 2.8 s.
- Workers Logs, 48 h: an Instagram failure that never reached Cobalt ended in ~0 ms. Every one that reached Cobalt spent p50 3.7 s (max 10 s) there, both public instances answering 400. The silent second run in `resolve.ts` asked both again 500 ms later and got the same 400, which doubled the wait.
- The second run stays. It recovers posts through the crawler, which is past its cooldown by then. Instead `tryCobaltInstances` remembers a link that every instance refused for a link reason (`error.api.content.*`, `error.api.link.*`, `fetch.empty`) for 2 minutes. The repeat skips Cobalt. `fetch.fail`/`fetch.rate` are not remembered.
- A Cobalt 400 now logs Cobalt's own error code. Before, every log said only "status code 400".
- The Cobalt POST timeout dropped from 12 s to 8 s, and a timeout is no longer retried (it was retried twice: 36 s per stalled instance). 429/5xx still retry.
- TikTok: the oembed title lookup was awaited next to the stream probe, with a 12 s timeout. It now gets the probe's time plus 700 ms and a 3 s timeout, and the filename title stands in. The Worker tikwm call went from 30 s to 8 s.

## Mistakes

- The resolve events had carried a `pro` super-property all along (`registerAnalyticsContext`). An early query used the wrong property name and wrongly concluded Pro and free could not be split. Grep for `register` before saying a property is missing.
- The production Instagram session has expired: media-info answers "login wall — session stale" all week. So Pro got no extra reach from it, only an extra racer. The fix is a fresh burner-account cookie, which needs a human login.
- Cobalt's real refusal codes for these posts are still unknown (the code was never logged). The 2-minute memo covers `fetch.empty` on a guess. Read the new log line before widening or narrowing that list.

## What worked

- Grouping Workers Logs events by request id and log signature, then measuring each group's span: the Cobalt leg stood out at once.

## Rules

- A retry after a timeout costs the full timeout again. Retry a fast failure (429/5xx), move on from a slow one.
- When a third-party API explains its refusal in the body, the log carries that reason.
