# 2026-12-16 — a fork's errors in our PostHog, and a refusal counted as our fault

## What

The sweep found 7 new PostHog issues: D1 "no such table api_keys / api_download_logs /
api_usage_minutely", `/api/admin` "not configured", `/admin` JSON.parse. None of that code
exists in this repo on any branch. They came from a third-party fork deployed at
`social-media-downloader.tiktokinsta.workers.dev` (650 events, 3 people over 30 days, against
273k on our host). The fork posted with our `phc_` key, which was committed in `wrangler.jsonc`
and the deploy workflow.

- The key now lives in the `POSTHOG_PROJECT_KEY` GitHub secret. CI passes it to the build
  (`NEXT_PUBLIC_POSTHOG_KEY`) and to the Worker (`wrangler deploy --var`). A clone that deploys
  gets analytics off: `posthogClient` already does nothing with an empty key. `pnpm deploy`
  keeps the dashboard var (`--keep-vars`).
- Worker events now carry `$host` from the request URL.
- A PostHog transformation, "Drop foreign deployments" (`scripts/lib/posthog-foreign-hosts.mjs`,
  installed by `pnpm posthog:setup`), drops events whose `$host` is not ours or localhost. Before
  it enables, it runs 6 cases through PostHog's invocation endpoint and throws on a mismatch.

#124 (Snapchat 50% failing) kept reopening. 11 of its 13 "our fault" failures were the
deliberate Snap-share refusal from 2026-12-12, filed as `unsupported`. It now has its own
expected code, `declined`.

## Mistakes

- A `phc_` key is public by design, and I treated "public" as "fine to commit". The browser
  bundle exposes it anyway, but a committed key also hands every fork a working analytics
  config with zero effort. Their errors then land on our board under our markers.
- A refusal shipped on 12-12 with the generic `unsupported` code, and the watch counts
  `unsupported` as our fault on a supported platform. The issue reopened twice before the code
  was traced back to the refusal.
- Node string-anchor edits silently did nothing on a CRLF file. Normalise `\r\n` first and
  throw when the length doesn't change.

## Rules

- A public repo never commits the analytics key; it goes in a CI secret. Ingestion filters on
  `$host` for the forks that copy it from the live bundle.
- A refusal by design gets an expected failure code the day it ships, not a generic one.
- Enable the host filter only after the deploy that stamps `$host` on Worker events is live.
