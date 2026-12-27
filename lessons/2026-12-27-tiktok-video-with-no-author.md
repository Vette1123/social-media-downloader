# TikTok short links that landed on a video with no author

## What

A TikTok short link can redirect to `tiktok.com/@/video/<id>`, with nothing between `@` and `/video`. The platform
detector wanted a name there, so the link was read as "any other site": one source was asked instead of TikTok's own
chain, and when that one missed, the visitor was told "the site may be unsupported" instead of the real reason.
12 failures by 4 people since 2026-12-03. The detector and the cache rule now allow an empty name.

## Mistakes

- Issue #59 fixed this same shape for `/photo/` and left the `/video/` line right above it. Two patterns for one
  site differ by a single character; the fix for one is read against its neighbours before it is committed.
- The message was the clue and sat in PostHog for three weeks: no TikTok link should ever say "the site may be
  unsupported". Nothing looked for a named platform carrying the generic site's words.

- This file first said such links always failed. The live site resolved one before the fix was out: the generic path
  works while its one source does. Run the "before" on the live site before writing down what was broken.

## What worked

- Asking which path in the code can produce that exact sentence for that link. There was one.

## Rules

- A failure whose platform is named and whose message is `noMediaMessage('generic')` is a detector bug. Look at where
  the short link landed.
