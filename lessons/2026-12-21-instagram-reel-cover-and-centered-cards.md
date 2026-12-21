# The Instagram page now answers "reel cover photo", and short card rows center

## What
- Search Console (28 days to 2026-12-20): `/instagram-downloader` had 33 impressions at
  position 17.8 and 0 clicks. Its queries asked for the cover: "instagram reel photo
  downloader", "download insta reel cover photo", "reels to photo". The product already
  saves it (Save thumbnail under a resolved reel, proxied for Instagram's CDN). The page
  never said so.
- Added a "Reel cover photo" card and FAQ in en, es, pt, id and ar. Each locale names the
  button by its own label (Guardar miniatura, Salvar miniatura, Simpan thumbnail,
  حفظ الصورة المصغرة). No title or meta title changed.
- The FAQ cap (`platformFaq.test.ts`, 4-5 entries) held. The stories FAQ was dropped, since the
  login answer above it already says stories are out of scope.
- The landing cards were a 3-column grid. With 4, 5 or 7 cards (Instagram, Dailymotion,
  Threads, Twitch, Reddit) the last row was stranded on the left. They are now a wrapped
  flex row, a third wide each, last row centered. Measured in the browser: Instagram 3 + 1
  (centered under the middle card), Reddit 3 + 3 + 1, equal heights per row.
- Resolved the one open PostHog issue: threads.com did not answer either attempt for one
  visitor. That is the outage message from the 2026-12-20 fix doing its job.
- Sweep, everything else green: 2207 tests, lint, typecheck, `seo:verify --live` 95/95,
  `seo:daily` OK (Bing 0 crawl issues), 0 Dependabot alerts. Pinterest and Vimeo stay
  untouched until the 2026-12-23 re-check.

## Mistakes
- Added a sixth FAQ before reading the cap test. The full test run caught it; read the
  tests that guard a content array before growing it.
- `next dev` (Turbopack) in a worktree cannot resolve the linked `node_modules`
  ("Could not find the Next.js package"). `next dev --webpack` follows the link.
- The dev server renders `/ar/*` as `<html lang="en" dir="ltr">`. Production serves
  `lang="ar" dir="rtl"`. Check RTL on the live page, not on dev.

## Rules
- Before writing a landing card, check the page's queries against what the product already
  does. A feature the page never mentions is the cheapest depth there is.
- Locale arrays are matched by index. Insert or remove at the same index in every locale,
  then run `pnpm i18n:lock`.
