# A Douyin page, and players with no file

## What
`/douyin-downloader` in five languages, because people paste Douyin links and nothing on the site said the
name. A Vimeo video that Vimeo gives us only as a player now asks Cobalt for a file first. The card under a
Vimeo or Dailymotion player names that site. It said "Playing via YouTube". The Dailymotion page says that many newer
uploads only stream.

Seen the same day: 92 of 100 pages indexed, Bing with 0 crawl issues, 0 open PostHog errors, weekly visitors
858 (29 Nov) to 1,762 (20 Dec).

## Mistakes
- The 27 Dec lesson said "no Douyin page yet: 0 Search Console impressions in 180 days". That is no evidence.
  A site that never says a name is not shown for it. What counted: 17 people pasted a Douyin link in 45 days,
  Google completes "douyin downloader" with 10 suggestions, and a video, its sound and photo posts all saved.
- Vimeo's gap was blamed on the player. 64% of people with a Vimeo result start a download, against 84-92% on
  most sites, and the code did stop at the player. Then PostHog's `content_type` was split: 3 of about 125 people got a
  player. The fix is right and small. It does not explain the gap, which is still open.
- Dailymotion was the real one, 41 people with a player and 14 with a file in 14 days, and its page promised an MP4 and an
  MP3 with no condition. Both had been proved in November on one video.
- The Indonesian page was written with "Download" where the site says "Unduh". `seoSweep.test.ts` caught it.
- A test for Chinese text glued to a link was made up, not copied from a real share, and would have pushed
  `extractLink` to break real links. Dropped.
- The English title on the Arabic card took three tries. Right-to-left put its "…" at the front. `dir='auto'` with
  `rtl:text-right` made Chrome drop the "…". `w-fit` alone let one long German word push the title off a phone.
  `dir='auto' w-fit max-w-full` holds. Two were found by opening
  pictures of a card with an ugly title, the third by the cut check in `pnpm shots`.
- The new share card was cramped, and so was the live TikTok one: the heading size looked at the first half of the
  title only. No test looks at a card; opening the picture did.
- The caption first said "Playing via Dailymotion" while nothing was playing: the player opens after a tap.

## What worked
- `pnpm shots --player`: the play-only card with a very long title, in every size. No view had drawn it before.
- Splitting results by `content_type` before believing a cause.
- Reading Cobalt's plain CDN link before it replaces a player that works: the one for vimeo.com/76979871
  answered 403 and would have been a dead Download button.

## Rules
- Zero impressions for a word the site never says means nothing. Look at what people paste and what Google
  completes.
- A format promise on a page is checked on this week's links, more than one of them.
- Before fixing a drop between "result" and "download", split the results by what the card offered.
- A foreign title inside a right-to-left card: `dir='auto' w-fit max-w-full`, never `text-right`.
- Re-check 2027-01-18: Douyin impressions, and Vimeo's share of people who save.
