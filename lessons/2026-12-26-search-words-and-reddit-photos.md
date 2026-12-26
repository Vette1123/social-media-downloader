# The phrase each page is searched by, and Reddit posts that are not a video with sound

## What

- **`pnpm seo:gaps`** lists words people search that the page Google shows them never says
  (`scripts/lib/query-gaps.mjs`, ported from the portfolio repo). It reads the built pages in `out/`,
  so build first. Almost everything left on the list is a competitor's name or a typo.
- **Titles and headings that dropped or split their own phrase**, from 28 days of Search Console:

  | Page | What people type | Was | Now |
  |---|---|---|---|
  | `/twitter-video-downloader` | "twitter" in 88% of impressions, "x" in 2% | Twitter / X Video Downloader | Twitter Video Downloader, X second |
  | `/facebook-downloader` (en, pt, id) | "reel" in 83% | Facebook Video & Reels | Facebook Reels first, "No App" |
  | `/vimeo-downloader` | "convert(er)", about 90 impressions at 10 to 20 | Vimeo to MP4 Downloader | Vimeo to MP4 Converter & Downloader |
  | home (en, pt, id) | "social media video downloader", 4,291 impressions | heading "Download any public video" | the phrase itself |

  "Reels" led the Facebook title in Spanish since 22 Dec; the others waited for Google's December core
  update, which finished on 18 Dec.
- **Reddit photos, galleries, GIFs and silent videos download now.** The mirror we ask
  since 11 Nov answers all of them, and we threw everything away except a video with sound. The page has
  promised "GIFs come through as MP4" the whole time.
- **A PNG or GIF is saved under its own extension**, alone and in both ZIPs. Every still was named `.jpg`, and a
  GIF under that name shows one frame.
- **Reddit `/s/` share links** go to the mirror when Reddit refuses to expand them for the Worker: it
  opens them from outside Cloudflare. `/comments/<id>` and `/gallery/<id>` links are read too.
- **A Reddit text or link post** says so, instead of "may be private".
- **Facebook posts behind a share link (#69)**: the crawler page answers 200 with not one `og:` tag. That
  is Facebook's gated page (`2026-11-20-facebook-walled-share-links.md`), so once every other route has refused
  too, the visitor is told that the post opens for logged-in viewers. An error status or an empty page still
  blames nobody.
- **Threads "200 without media"** logs the size and the shape of the address asked and landed on, and a failed
  Threads share link carries where it landed. No message changed: the cause is not known yet.
- **Threads photos on Meta's other host, or brought over from Facebook,** are read now. The reader accepted only
  `cdninstagram.com` and `t51.*-15`; the Worker is also handed `fbcdn.net` and `t39.*-6`. With a caption such a
  post was called text only. Whether this is all of the 29 vague Threads failures in 14 days is not proven: the
  log now also names the kinds of picture and whether there was text.
- **"Failed to send the request"** (PostHog 01a2b035) is filtered: Edge on iOS, nine in one millisecond, no stack,
  and the text is in no file we ship.

## Measured, no change made

- "social video download" clicks at 2%: steady, 98% on phones, mostly India. The query, not
  the page.
- 92 of 95 pages indexed. `/telegram-downloader` has the same 20 internal links as every other page, so
  "unknown to Google" is crawl demand. Indexing was requested on 23 Dec.

## Mistakes

- I edited the Arabic pages and `/video-downloader`, then found both under a dated re-check (12 Jan and
  6 Jan). All of it was reverted, after the share cards had been redrawn for nothing. Search
  `lessons/` for `re-check` BEFORE writing copy.
- An early search for links to the Telegram page came back empty and I reported "zero internal links". Git Bash
  had rewritten the pattern that began with `/`. An empty search result needs one known-good match first.
- No step on the Reddit path logged anything, so the failures of 7 people in three days said only
  "inconclusive". Four requests to the mirror, one per kind of post, showed the answer was there.
- The first test for the text post expected `unavailable`; X and Threads file the same case as `unsupported`.
- I watched "the latest deploy run" and got another branch's pull request. Pick the run by commit:
  `gh run list --commit <sha>`.
- I left Threads as "cause unknown, wait for the log" while the picture paths of three days were already in the
  Worker log. Count what the Worker is really handed before waiting for new evidence.

## What worked

- Reading the mirror's own source: its three card types gave the whole mapping.
- `link:probe --live` after the deploy: `/gallery/` links passed every unit test and still went to the generic
  extractor, because the link check in `validator.ts` did not know the shape. Second push.
- One throwaway `wrangler dev --remote` worker settled "do these hosts answer the edge" in 30 seconds.

## Rules

- An extractor that returns null says why in the log.
- Re-check from 2027-01-14, together with the 25 Dec copy: `pnpm seo:gsc --split 2026-12-26`, then
  `--page` for `twitter-video-downloader`, `facebook-downloader` and `vimeo-downloader`. The January core
  update is announced: compare with pages this change did not touch.
- From 2027-01-06, `/video-downloader`: say "online" in the intro.
- From 2027-01-12, `/ar/telegram-downloader`: 46 of 67 counted impressions spell it «تليجرام», the page writes
  «تيليجرام». That page has most of the Arabic clicks, so add the other spelling and keep the first.
  The `/ar` home heading can name «السوشيال ميديا» then too.
