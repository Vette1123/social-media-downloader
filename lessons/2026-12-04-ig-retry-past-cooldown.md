# The Instagram second try was landing in its own cooldown, 2026-12-04

## What

- Owner report: many Instagram links fail on the first click and work on the next.
- PostHog, 7 days ({humans}): 343 of 1290 Instagram resolves failed (26.6%). 129 were the
  "rate-limiting" give-up, 138 the "private" give-up, 58 stories (login-gated by design).
  41 of the 106 failing sessions got a success later; one failed 20+ times first.
- Workers Logs, 3 days: the direct crawler view answered `302, 0 chars` 231 times and 429
  52 times. Every page-relay try answered 302 to `/accounts/login`, so the relay rescued nothing.
- The cause of the rate-limit bucket: one 429 set a 10-minute per-isolate cooldown, every reel
  in that isolate then skipped the crawler, and the silent second try (500 ms later, same
  isolate) hit the same cooldown. A guaranteed second failure.
- Fix: the second try sends `attempt: 2`, `/api/download` builds the Downloader with
  `secondTry`, and a second try asks the crawler view past the cooldown. The cooldown is
  60 s, not 10 min. The relay only stands in when the direct view was skipped or got a 429.
  The direct 302 log line now records its `Location` and whether it was a second try.
- PostHog issue `01a2346b-8081-7681-8e5c-789a98002aa1` ([download:images] all 4 gallery files
  failed): verdict "our bug, already fixed". The one event (12-02 01:43) predates 5e0226c (#109).
  Resolved with a note and added to `posthog-fixed.json`.
- CI: the PostHog watch failed once on 12-03 ("Query did not finish within 180s"), a PostHog
  slowdown; the earlier runs took 11-14 s. Rerun.

## Mistakes

- Took `render.yaml` and `deploy/cobalt` for a live Render Cobalt and built a cold-start theory
  on it. The owner: "we don't have render". Check what is actually deployed before reading a
  deploy folder as the production topology.
- Tried a scratch Worker to probe Instagram from Cloudflare; `guard-social-pace` refuses any
  scripted fetch at a social site from this PC. The production Workers Logs answered the question
  anyway. Read the logs before reaching for a probe.

## What worked

- A Workers Logs telemetry query (`/workers/observability/telemetry/query`, filter on
  `$metadata.message includes "instagram crawler view"`) grouped by message shape.

## Rules

- A retry that runs inside the window its first attempt opened is not a retry. Mark it and let
  it past.
- Re-check 2026-12-11: the Instagram `resolve_failed` share should fall from 26.6%, with the
  "rate-limiting" bucket shrinking most. Read the new 302 `→ location` lines to tell a login wall
  from a plain redirect before changing the chain again.
