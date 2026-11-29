# A seek waited for the whole file

## What

Seeking far into a proxied preview stalled: `/api/video` with `bytes=30000000-33999999`
took 20 s or timed out, against 1.4 s straight from the CDN. Reads from byte 0 ran at full
speed. The Worker's default `fetch` goes through Cloudflare's cache, and on a MISS it fills
a mid-file range by reading from byte 0. Ranged upstream reads now use `cache: 'no-store'`.
Measured on the real edge at 40 MB: default 0 bytes in 28 s (MISS), no-store 4 MB in 9.1 s.

Same change set: the proxy's own 415 (the host sent a page, not media) now re-resolves the
link before failing, and is filed as `unavailable`.

## Mistakes

- The first speed check only read from byte 0, where the bug cannot show, so the proxy was
  first called fine. A single stalled read was nearly written off as noise.
- The re-dispatch order warmed the cache: the later default reads were HITs and proved
  nothing. Only the first MISS counts.

## What worked

- A scratch Worker under `wrangler dev --remote` that prints `cf-cache-status` per read.

## Rules

- Time a proxy at a deep offset as well as at byte 0, and record `cf-cache-status`.
