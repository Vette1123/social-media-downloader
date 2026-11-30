# `x.com/i/web/status/` and `on.soundcloud.com` went to the generic extractor

## What

- `posthog:watch --dry` flagged `x.com |/i/*/*` in `generic`. Reading the X matcher against it,
  `/i/web/status/<id>` failed too, in the validator and in both API readers. `tweetPath` now
  reads every X form for both. `pnpm link:probe` on a real post: FAIL before, ok after.
- `on.soundcloud.com` (the app's Copy link) was not SoundCloud and was not followed. It is
  now, and `snd.sc` is followed too.
- The flagged links themselves are three segments, so they are not posts (`/i/broadcasts/`,
  `/i/spaces/`...). The shape hid which. `linkShape` now keeps those route words.
- Eleven `HTTP 403` YouTube failures from one visitor in 11-151 ms: Cloudflare logged no 403 on
  `/api/download` that hour, from any country. They never reached us. No change.
- GSC: no manual action, no security issue. Bing: 0 crawl issues. Titles stay frozen until the
  2026-12-01 re-check.

## Mistakes

- The edit script's anchor `"b23.tv"` matches two lists, and it stopped after writing two of three
  files, twice. Assert every anchor before writing any file.
- Checked 95 URLs in a row against Bing's GetUrlInfo: throttled after 11, and Reely's calls on
  the same key failed with it. A throttle answer is not "not indexed".

## What worked

- Edge logs filtered by path, then by country, before touching the WAF.

## Rules

- A shape with `*` where a route word should be is a gap in the shape, not evidence.
- A 403 in under 20 ms that the edge never logged is on the visitor's side.
