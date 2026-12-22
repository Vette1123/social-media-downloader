# Arabic pages in Arabic words, and sitemap dates that mean something

## What

- The Arabic pages wrote brand names in Latin letters, and people search them in Arabic («تحميل فيديو
  تويتر»). The one page that already said its platform in Arabic, Telegram, had 41 of the 54 clicks all
  Arabic pages got in 28 days. The other 13 now do the same in title, heading and body, and keep the
  Latin name once. Arabic share cards redrawn.
- Every platform page in the sitemap carried one shared date, so a TikTok edit re-dated LinkedIn and a
  translation edit moved nothing. `platformChanged` and `homeChanged` in `config/build.ts` date each
  page, per language, from `git blame` of its own block.
- Two order flaws in Arabic lines. Latin on both sides of a dash joins into one left-to-right run, and
  the "/…" that ends a link example jumps to the far side. 7 headings reworded, 106 examples closed
  with U+200E.
- The home FAQ said audio stays free "either way" in an answer about YouTube, where MP3 is a supporter
  feature. Corrected in five languages. The format answer now covers saving audio from a post, which is
  what "social media audio video downloader" (171 impressions, position 8 to 9) asks.
- `fr.linkedin.com` posts reach the LinkedIn extractor. A Dailymotion `/user/` link says it is a
  channel; one visitor had pasted it 17 times.
- `pnpm seo:gsc --split <date>` compares each page before and after a change, desktop and mobile apart.
- `pnpm cls` could not pass on `/pro`: it demanded a Recent list on a page with no paste box. It now checks
  Recent only where there is one. It also crashed deleting Chrome's temporary folder, which hid its
  verdict. `closeChrome` in `scripts/lib/cdp.mjs` is now the one cleanup for all five Chrome scripts.

## Measured, no change made

- The pages deepened 2026-12-09, desktop position 11-24..12-08 against 12-10..12-21: twitter 37.0 to
  13.7, vimeo 35.8 to 13.1, reddit 34.5 to 19.4, twitch 51.3 to 38.8, youtube 26.2 to 23.7, threads 19.0
  to 16.9. `/video-downloader` and `/facebook-downloader`, not part of that work, rose too, so depth is
  still not proven on its own.
- Facebook `/share/` links refused as private (about 200 in 14 days): cause still not established. The
  refusal logs nothing, and three public share links that resolve from a home connection do not test
  the Worker.
- TikTok `vt` links "inconclusive" after the 12-21 fix: TikTok's empty page again, as already recorded.
- Home page, mobile, on a machine 53 to 93% busy: blocking time 111 to 205 ms on this build, 137 to 222 ms
  on the live one. Load, not the change.
- `/ar` with a saved Recent list shifted 0.0129 in one run of four, the one with three Chromes at once.
  Not reproduced alone.

## Mistakes

- The first `lastmod` ran `git log -L` once per page, 75 calls and 5 seconds. One `git blame` per file
  gives the same dates in 1.5.
- Piped the suite through `tail` and read "exit 0" on a run that had failed lint. `set -o pipefail`, or
  read the output.
- Cleared the Arabic share cards by eye and missed the heading order: the card splits its heading at
  the dash, the page does not. Look at the page itself.
- Fixing that order made the Facebook heading one letter too long, and its card ran into the chips.
  Reddit had done the same earlier. The second time it became a test.
- Started tracing Facebook and Snapchat failures that lessons from the last two days had mostly answered.
- Moving the cleanup out of `ui-shots.mjs` took its `rmSync` import too, which another line still used. The
  syntax check and the linter both passed it; only running the script showed it.

## What worked

- Counting the Arabic name on each page against the clicks of the one page that wins showed the cause.
- Reading the `generic` failures by host and shape: known sites in that list are links the validator
  does not recognise yet.
- `pnpm og:ar` draws four cards at a time: 33 s, against over 90 on a busy machine.

## Rules

- Arabic copy names a platform in Arabic first. `localeContent.test.ts` pins the names, the dash and the
  link examples.
- `lastmod` comes from the block that holds the page's words. A template change is not new content.
- Re-check the Arabic pages from 2027-01-12 with `pnpm seo:gsc --split 2026-12-22 --page ar/<slug>`.
