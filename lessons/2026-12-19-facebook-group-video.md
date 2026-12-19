# Facebook group videos resolve

## What
A share link that landed on a public group's video ended `inconclusive` (issue
#69: 22 events from 5 people in three days). The plugin refuses a group
permalink, and nothing else in the chain reads that page. The link crawler's
view of the post names the video in
`"browser_native_hd_url":…,"id":"<video id>"`, and the plugin serves that id.
`tryFacebookGroupPost` joins the two. Two live posts went from 0/2 to 2/2 in
about a second each through `pnpm link:probe`.

## Mistakes
- The issue carried a written guess for three days: the crawler view has
  `og:video`. It does not. One capture of the real page settled it.
- The page's own `browser_native_*_url` values look like the answer. They point
  at `lookaside.fbsbx.com/lookaside/crawler/`, meant for crawlers alone, so the
  general parser would have returned a file no visitor could play.
- Old group links from yt-dlp's test list were tried first. They failed the same
  way a dead post does, so they proved nothing either way.
- Four web searches found no live link. Opening a busy public group by hand took
  a few minutes; do that first next time.

## What worked
- Feeding the id to `/plugins/video.php`, which already worked for watch and
  reel links, rather than writing a second parser.
- Two kinds of post in the sample: a clip uploaded to the group, and a reel
  shared into it.

## Rules
- A URL found in a crawler's view of a page is for crawlers until it has been
  fetched as a browser.
- Private groups still fail, correctly: the crawler view names no video.
