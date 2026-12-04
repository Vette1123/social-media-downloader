# Depth for the Pinterest and Facebook landing pages

## What
Search Console (28 days to 2026-12-03) showed `/es/pinterest-downloader` 102 impressions
at position 52.5, `/pinterest-downloader` 84 at 33.5 and `/es/facebook-downloader` 81 at
65.3, all with 0 clicks. Position problems, so the fix is page depth, not titles. No title
or meta title changed: the 2026-11-22 lesson set a core-update re-check for 2026-12-09.

Queries those pages are shown for (page-filtered Search Console pull):
- es Pinterest: descargar imagenes de pinterest, descargar imagen de pinterest, descargar
  pin de pinterest, descargar fotos de pinterest, sin marca de agua, sin aplicaciones.
- en Pinterest: pinterest video downloader, pinterest reel downloader, pinterest video pins,
  pinterest pin download, pin downloader, pinterest story downloader.
- es Facebook: descargar reels de facebook, reel android, sin marca de agua, video privado,
  grupos privados, online.

Added: two cards on Pinterest and three on Facebook, and a rewritten 5-entry FAQ on each
(reels, images without an app, which links work, watermark, boards and profiles; Android and
iPhone reels, Watch/Pages/groups, private and stories, which links, watermark). Every claim
was checked against `validator.ts`, `downloader.ts` (`tryPinterestPin`) and `linkAdvice.ts`.
The FAQ feeds the FAQPage JSON-LD through the existing mechanism, in all five languages.

## Mistakes
- `worktree.mjs setup <path>` ignores its argument and works on the current directory, so it
  said "main checkout, nothing to do" and linked nothing. Run it with the worktree as cwd.
- With `node_modules` as a junction, Turbopack (dev and build) cannot find `next`, and
  `--webpack` fails on `pageExtensions.flatMap`. The dev server only worked with
  `next dev --webpack`; `pnpm cf:build` and so `pnpm seo:verify` could not run here. Run
  them from the main checkout after merge.
- `platformFaq.test.ts` caps a FAQ at 4-5 entries, so new questions replaced weaker ones
  instead of being appended; extra depth went into cards, which have no cap.

## What worked
- Page-filtered `searchAnalytics` query (page equals filter, dimension query) names the
  real queries per URL; `seo:gsc` only lists them site-wide.
- The existing data shape took everything: edit `platforms.ts`, patch the four locale files
  with the same array shape, `pnpm i18n:lock`. No component change.

## Rules
- Depth fixes for position problems go in cards and FAQ, never in a title during a core update.
- A new English FAQ entry needs the same count in es, pt, id and ar, then `pnpm i18n:lock`.
- Re-check these three pages in Search Console around 2026-12-18 (two weeks after deploy).
