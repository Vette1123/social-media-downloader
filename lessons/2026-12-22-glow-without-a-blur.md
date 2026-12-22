# The glow without a blur, and three pages with more to say

## What
- Desktop background blobs were solid discs under `filter: blur(60px)`. They are now radial
  gradients that follow the same falloff. Without a graphics card, at 4x CPU throttle, focusing the
  paste box went from about 84 ms to 48 and the Download tap from about 160 to 120 (6 runs each).
  The two renders differ by at most 5 of 255 on any channel. Phones never drew the blobs.
- Cards added in five languages from Search Console queries: `/video-downloader` (one box for any
  link, 20 links at once, nothing to install), `/tiktok-downloader` (short links and share text,
  several at once), `/dailymotion-downloader` (several at once, and "already an MP4, no converter").
- Two Arabic strings called the Recent list «الأخيرة»; its heading says «الأحدث».

## Measured, no change made
- Tap response: the raw p75 (desktop 432 ms) was one visitor with 286 events. Counted per person in
  Chrome it is flat week over week: desktop 240 to 214, mobile 304 to 325.
- Slow Paste taps are iPhone Safari: about 0.65 s inside the handler with no script running, which
  fits Safari holding the page while its own Paste bubble waits for an answer (inferred, no iPhone
  here). Moving `readText()` out of the tap risks a refusal for those visitors, so it was left.
- Six pages deepened 2026-12-09, before (to 12-08) against after (from 12-10), average position:
  twitter 46.2 to 14.2, reddit 28.7 to 17.7, vimeo 34.4 to 13.3, twitch 55.2 to 34.4, youtube 18.6
  to 15.9, threads 17.9 to 18.2. `/video-downloader`, untouched, also rose 38.3 to 21.6, so part of
  this is recovery from the core update and depth is not proven on its own.
- `/pinterest-downloader`: about 200 desktop impressions a day on one query with no clicks is a rank
  tracker. Left alone.
- Snapchat, Threads, Reddit and `t.me` failures were read by message: deleted Spotlights, single
  Snaps, Telegram's embed size limit, private channels. Each already says so to the visitor.
- `/linkedin-video-downloader` got nothing new: every true claim is already on the page.

## Mistakes
- Traced the live site first and read numbers off Cloudflare's bot check page. Print the page title
  before trusting a trace.
- Took a cold first tap (300 ms, tracing on) for the cost of a tap. Warm it was 40. Discard run one.
- The first Dailymotion card repeated the card already at the top of that page, and the Arabic
  cards named a list by a word that is not on screen. A review caught both; compare new cards with
  their neighbours and with the real UI labels first.
- The new CSS test failed on a comment line that began with `filter:`.

## Rules
- Judge a web vital per person before calling a regression.
- Test paint cost with the graphics card off too. That is where a blur shows up.
- Re-check `/video-downloader`, `/tiktok-downloader` and `/dailymotion-downloader` on 2027-01-06.
