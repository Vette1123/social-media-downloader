# Depth for six landing pages from their real queries

## What
Search Console (28 days to 2026-12-08) showed six landing pages ranking poorly:
`/twitter-video-downloader` 430 impressions at position 47.8, `/twitch-clip-downloader` 384 at
57.7, `/reddit-video-downloader` 302 at 29.3, `/vimeo-downloader` 261 at 34.4 (21 clicks),
`/threads-video-downloader` 30 at 17.7 and `/youtube-downloader` 29 at 17.5. Position problems,
so the fix is page depth. No title or meta title changed. `pnpm seo:gsc --json --page <slug>`
already does the page-filtered query, so no throwaway auth script was needed.

Queries each page is shown for:
- Twitter: twitter video downloader hd, twitter video download hd, twitter to mp4, twitter reels
  download, save twitter video, an Arabic "تحميل فيديو من تويتر".
- Twitch: twitch clip downloader, download twitch clips, twitch video download, twitch stream
  downloader, French and Russian "download a Twitch clip".
- Reddit: reddit video downloader (free, hd, url), v.redd.it, reddit downloader with sound,
  reddit to mp4, reddit comment video downloader.
- Vimeo: vimeo to mp4, vimeo mp4 download, from vimeo to mp4, vimeo mp4 downloader, free vimeo
  to mp4 converter.
- Threads: save threads videos, download video threads hd, save from threads, thread photo and
  image downloader.
- YouTube: shorts to mp3 and audio download, youtube reels download, shorts audio download link.

Added, in en, es, pt, id and ar: 2-3 cards per page (several attachments, MP3, app links,
HD or Data saver, link shapes, play-only Vimeo, clip vs VOD vs live stream) and a rewritten
FAQ that answers those queries (which links work, HD, MP3, photos, why a link fails).
Every claim was checked against `validator.ts`, `downloader.ts` and `linkAdvice.ts`.

## Mistakes
- First draft rewrote the Twitch VOD claims as "VODs cannot be saved" because `tryTwitchClip`
  returns null for VODs and its comment says a manifest cannot be muxed. The 2026-12-06
  lesson had already measured 3 of 3 VOD downloads completing in production through Cobalt.
  Caught before commit; the VOD card and FAQ are the original text. A code comment about one
  extractor is not proof about the whole chain, and a lesson on the same page comes first.
- `platforms.ts` has mixed CRLF and LF lines. The first apply script matched `\n` only, so
  the English half silently changed one line while the four locale files changed fully. The
  diff stat (2 lines against 144) showed it; the regexes now take `\r?\n`.
- Applying the locale patch twice would have shifted the keep-index arrays; the second run
  was English only (`EN_ONLY`) after resetting `src`. Patch scripts that use positions need
  a reset before a rerun.
- Left alone: the Twitch intro, tagline and meta description still say "VOD" and "sub-only";
  that stays true, and metas are frozen during the core-update window.
- Not verified: `mobile.twitter.com` is listed in the Twitter url examples but the validator
  regex does not match that host, so no new copy claims it. Worth a fix or a test later.

## What worked
- The existing `seo:gsc --page` flag, then one data file with every entry in five languages
  (a number keeps the existing entry at that index) applied to `platforms.ts` and the four
  locale JSONs by one script, then `pnpm i18n:lock`. `pnpm test`, `lint` and `typecheck` all
  pass (2131 tests).
- `platformFaq.test.ts` kept every FAQ at 5 entries, so weaker questions were replaced and
  the extra depth went into cards.

## Rules
- Before changing any claim on a page, check `lessons/` and PostHog for a measured answer.
- A script that patches by array position resets its inputs before every rerun, and its
  regexes accept CRLF.
- Re-check these six pages in Search Console on 2026-12-23 (two weeks after deploy). Pinterest
  and Facebook keep their own re-check on 2026-12-18.
