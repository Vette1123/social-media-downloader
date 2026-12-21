# A stuck watermark cleaner, and a site outage filed as our bug

## What

A health sweep of the downloader found three separate failure paths:

- PostHog's only open issue (3 events, 1 person,
  `01a1d386-4c71-7722-87c4-22ee7656c94d`) was a `SiteNotAnsweringError`:
  a site had refused or dropped our request twice, the visitor was correctly
  told to retry, and the Worker answered 500. Cloudflare reports every 5xx as a
  server failure, so an expected upstream blip became an exception. It is
  content now: `resolveFailure` answers 422 for `SiteNotAnsweringError`, the
  same way it already did for `OriginBlockedError`.
- The Threads embed extractor turned every non-200 into `return null` without
  logging the status, and never retried a 429, a 5xx or a dropped request. It
  now asks twice on a passing fault, logs the status, and logs a 200 that
  carries only the app shell. The chain still falls through to page scrape and
  Cobalt when the embed genuinely has no media.
- A supporter download could hang forever in the browser cleaner. There was no
  timeout around `samplesAtTimestamps`, a decoder, an encoder or
  `Conversion.init`. `guardClean` now gives the clean a 30 s no-progress
  watchdog and its own `AbortSignal`; analysis samples and conversion progress
  both reset the timer. A stall aborts the clean and saves the original bytes.
  Only the visitor's own cancel stops the save.

Live probes confirmed the good Threads path: the share link's crawler HEAD and
GET both redirect to the post, a known-good embed answers 200 with a real
`<video>`, and a text-only post answers 200 and is correctly called text-only.
The failed production requests carried final post URLs (body lengths 115-166)
and returned 422 in about a second, so the share redirect was not the fault.

## Mistakes

- The first regression test for `SiteNotAnsweringError` set `.name` on a plain
  `Error`. The old `error.constructor === Error` branch passed it, so the test
  was green before the fix. A production named error is a subclass; the test
  now uses a subclass too.
- The first watchdog only reset on `conversion.onProgress`, which starts after
  analysis. A slow 4K analysis could trip the timeout while it was making
  progress. The heartbeat now runs through analysis and the format/init steps.
- The Workers telemetry query around the fast Threads failures found no status:
  the old code swallowed it. Live probes answered the good path, but the next
  failure will only be diagnosable because the status is logged now.
- A theory that the share redirect was failing did not survive the request
  sizes: the failed calls were already post URLs. Read the request shape before
  changing the redirect path.

## What worked

- PostHog full-row SQL to pull the issue's event properties, then Workers
  Observability (`/workers/observability/telemetry/query`) filtered on
  `$metadata.message`, with request `content-length` and response status to
  match client events to Worker requests.
- Live crawler-UA probes for the Threads share, a known-good embed and a
  text-only post.
- `guardClean` fake-timer tests: progress resets the timer, a stall rejects
  `CleanStalledError` and aborts the job, visitor cancel rejects `AbortError`,
  a job failure passes through, and no timer is left behind.
- The full watermark matrix: default, `--clean`, `--free`, `--off`,
  `--phone --lang ar`, `--gpu`. Default saved 0.5 MB in 1.6 s; GPU took 3.7 s.

## Rules

- A named upstream-content error is a subclass. Test it as a subclass, or the
  `constructor === Error` branch hides the bug.
- A catch that turns a status into `null` logs the status first.
- Ask twice on 429, 5xx or a dropped request. A 404 is an answer, not a blip.
- A browser-side clean gets a no-progress watchdog and falls back to the
  original bytes. It must never hold a finished download.
- Heartbeat the watchdog during analysis, not only during conversion.
- After touching `watermarkVideo.ts` or `DownloaderApp.tsx`, run the watermark
  matrix; use `--gpu` for timing.
