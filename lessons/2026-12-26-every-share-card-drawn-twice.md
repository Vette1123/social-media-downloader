# The build that drew every share card twice

## What
The deploy took 8 minutes. 290 "pages" were rendered in 117 s, and 74 of them were
`twitter-image` routes that re-exported the `opengraph-image` beside them: the same PNG, drawn
again and then recompressed again. The routes are gone. Pages name the OpenGraph file (Next
uses it for X when a page has no Twitter image), and `scripts/twitterCards.mjs` copies each card
to its old `/twitter-image` URL, which posts already on X point at. PNGs are now recompressed
one per core, and the three layout-shift checks run side by side instead of in a row.

## Mistakes
- The first suspect was `git blame` in the sitemap, because it runs at build time. It is 3 s for
  the whole test that calls it on every page and language. The route list named the real cause.
- In a `--filter=blob:none` clone those same tests took 140 s and failed on time: blame fetches
  each old version over the network. That is the clone, not the code. CI checks out in full.

## What worked
Counting the generated routes by kind, then asking which kinds hold the same bytes.

## Rules
- A second URL for the same bytes is a copy after the build, never a second route
  (`scripts/twitterCards.test.mjs` fails if one comes back).
- A check that mostly waits runs beside the others, each with its own server and Chrome.
