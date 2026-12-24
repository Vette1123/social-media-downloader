# TikTok posts that are closed to visitors, and the words people type

## What

- **Issue #70 came back** (TikTok `vt.tiktok.com` links, `inconclusive`). The posts were ones TikTok
  itself does not play to visitors. Cobalt said so each time
  (`error.api.content.post.unavailable`) and the chain dropped the reason, so people read "TikTok might
  be blocking". `TIKTOK_POST_CLOSED` now names it, as `private`. It is thrown only after every source
  missed, and a second press keeps it.
- **MP3 of such a post** said "YouTube blocks audio extraction". It keeps the video chain's verdict.
- **`pnpm cf:logs --at <UTC time> [text]`** shows the 90 s around one failure, and prints the numbered
  fields Workers Logs files beside a message. The reasons after "All cobalt instances failed:" were
  there all along and never shown.
- **`linkShape` masked `/accounts/login` to `/*/*`**, so a login wall in the logs read as somebody's
  post. It is named now, with `challenge` and `checkpoint`.
- **Words people type and the pages never said.** GSC queries against the text of each page: "online"
  was on none of them (337 impressions in 28 days from five home page queries alone), "without watermark" and
  "application" were missing on `/facebook-downloader`, and "without" on `/threads-video-downloader`. They are in the body copy now, in five languages. No
  title or meta description changed.
- **Telegram** was missing from the platform list in the English and Indonesian home intro.
- **Not ours:** Facebook `/share/` links that end as `private` have been 6-29% of Facebook resolves every
  day since 23 Nov. They open only for a logged-in viewer (`2026-11-20-facebook-walled-share-links.md`).
- **The home page fell** from position 4.4 to 5.2 (10-16 Dec against 17-23 Dec), clicks 1,084 to 674.
  Nothing of ours landed in between. Google finished the December core update on 18 Dec, so the timing
  fits; that is not proof.

## Mistakes

- `pnpm verify | tail` in the background reported exit 0 while the type check had failed. Only the 3 s
  run time gave it away. Write the log to a file and `exit $code`.
- The first red run of the TikTok tests proved nothing: `cobaltInstances` is a getter, so assigning to it
  did nothing. `Object.defineProperty` is what overrides it.
- The MP3 test hung until `./nativeMedia` was mocked.
- An empty `python - <<EOF` line hung a whole command and held up the query after it. Use node.
- The Indonesian copy first said "download", because 19 impressions a month do. A test stopped it: those
  pages use Unduh/Pengunduh only (`2026-11-17-seo-marketing-sweep.md`). Search `seoSweep.test.ts` for the
  page's wording rules before writing copy.
- `cf:logs --at` shipped reading a time without a zone as this PC's own, two hours off, while it prints UTC.
  Its test only used a `Z` time. PostHog got the blame first; `SELECT now()` showed that it prints UTC.

## What worked

- Reading the log at the second of one failure instead of grouping a week of them.
- The copy script counts every old sentence first and writes only if each occurs exactly once. It
  stopped on a Spanish sentence that is on the page twice, with no file touched.

## Rules

- `post.unavailable` is not proof by itself: 5 of 95 such refusals fell inside a TikTok resolve that
  succeeded. It stays the last word in the chain and never ends the race early.
- A background check reports its own exit code, never a pipe's.
- Re-check from 2027-01-14: `pnpm seo:gsc --split 2026-12-25 --page facebook-downloader`, then
  `threads-video-downloader` and the home page for queries with "online". The January 2027 core update is
  announced and not released. If it lands before then, compare with pages this change did not touch.
