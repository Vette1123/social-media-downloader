# Chromium's bare AbortError is the same noise as Safari's

## What

- PostHog issue `01a21eb1-4e17-7c12-ac49-d2fbe65d6621`: `AbortError: signal is aborted without
  reason`, 1 person, Edge 158, `/tiktok-downloader`, 27 Nov. Verdict: noise, suppressed.
- The session showed a TikTok photo-post link, then `resolve_failed` (inconclusive, 6006 ms),
  then the unhandled exception 4 ms later.
- The single stack frame, `0odq6bjjn-t8h.js:1:9129`, is the `n.abort()` in tikwm's 6 s timeout
  (`src/lib/tikwmClient.ts`). Our `fetch` and `.json()` are both awaited in a try that returns
  null, and the resolve fell back to the server as designed. The unhandled copy came from a
  fetch wrapper outside our code.
- `analyticsNoise.ts` already dropped the Safari/Firefox text for the same bare abort ("The
  operation was aborted"). It now drops Chromium's text too. Pinned in `analyticsNoise.test.ts`,
  which failed before the pattern was added.

## Mistakes

- None. The first chunk fetch got Cloudflare's challenge page (no UA). Fetch production chunks
  with a browser UA to map a column.

## What worked

- Mapping the frame's column onto the live chunk named the exact `abort()` in seconds, which
  settled "ours, handled" before anything got rewritten.

## Rules

- A noise pattern for a DOMException covers every engine's wording, not only the one seen first.
