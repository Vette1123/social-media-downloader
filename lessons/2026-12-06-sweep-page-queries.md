# Sweep, 6 Dec: per-page queries are a flag, a 5xx is requestable

## What
Sweep: test 2128/2128, lint, seo:verify 95/95, PostHog 0 open, GitHub 0 open, cf:health
blocks only WordPress/shell probes. 91 of 95 sitemap URLs indexed; the 4 that are not
(Telegram en/id unknown, Dailymotion es/pt crawled-not-indexed) were all requested
2026-11-25 to 2026-12-03 and are inside the cooldown.

- `pnpm seo:gsc --page <slug>`: the page-filtered query the 2026-12-04 lesson ran by hand,
  now a flag. Accepts a slug, path or full URL; a Git Bash-mangled `/path` is refused with the
  reason.
- `seo-pending.mjs` (shared with Reely): "Server error (5xx)" is now requestable and goes
  first. Reely had two title pages stuck there from a passing outage.

Weak pages, by query (28 days to 2026-12-05):
| Page | Pos | What it is shown for |
|---|---|---|
| /twitter-video-downloader | 50 | twitter video downloader hd, twitter to mp4 |
| /twitch-clip-downloader | 61 | twitch clip downloader, download twitch clips |
| /reddit-video-downloader | 29 | reddit video downloader, v.redd.it, hd, url |
| /vimeo-downloader | 30 | vimeo to mp4 |

Each page already answers those queries in title, cards and FAQ. No content change: these
are head terms where position is authority, and the Pinterest/Facebook depth experiment has
not been measured yet.

## Mistakes
- First `--page /twitter-video-downloader` run: Git Bash turned the argument into
  `C:/Program Files/Git/twitter-video-downloader`. The check caught it; the slug form is now
  the documented one.
- Nearly rewrote the Twitch page for claiming VOD downloads (no own extractor, falls to Cobalt).
  PostHog showed 3 of 3 VOD downloads completed in 30 days; the claim holds.

## What worked
- Checking a page claim against real completions in PostHog before "fixing" the copy.

## Rules
- 2026-12-18: re-check Pinterest/Facebook (`seo:gsc --page`). If depth moved them, give
  Twitter, Twitch, Reddit and Vimeo the same treatment; if not, stop adding depth for position.
