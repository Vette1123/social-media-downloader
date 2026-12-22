# A README that promised what the site does not do

## What

The README went from 646 lines to about 135, written for someone who wants to save a video: how to
use it, supported sites in one table, what it can't fetch, then how to support it. The developer
reference moved to `docs/development.md` with only its links changed. `src/config/readme.test.ts`
checks the platform links, the prices, the batch size and the privacy wording.

## Mistakes

- The README said "nothing logs what you download" and "no tracking of what you download" while our
  own privacy page says analytics record the platform, link, title and author.
- It listed slideshow-to-MP4 as a feature of the live site. That needs ffmpeg, so it only works when
  self-hosted, and the site had already hidden the button for that reason.
- It listed YouTube MP3 as free. It has been a supporter feature since 2026-11-23.
- It showed batch paste under "How to use" without saying it is for supporters.
- Each of those changed in the code or on the site, and nobody opened the README afterwards.
- On Snapchat, an earlier message to visitors blamed a refused file. The scraper had taken a web page
  for the video (`d4fec575`). The logs were re-read seven minutes after that deploy with no
  Snapchat request in them, and reported as "none since". Check the UTC deploy time before reading
  silence as proof; the fix is still unconfirmed on a real failing link.

## What worked

- Reading the README against the privacy page, `pro.ts` and `nativeMedia.ts` rather than for style.
- Checking every relative link and anchor with a script after the split.

## Rules

- A change to what is free, what is recorded or what the live site can do includes the README.
- README is for visitors; anything a contributor needs goes in `docs/development.md`.

## Second pass, same day

- The first version was checked as one shrunken screenshot and called good. At real size the film was
  an empty black box, the three-column table was cut off on a phone, and the main link looked like
  any other. Look at a README at full size, at desktop and phone width.
- The "star the repo" link went to `/stargazers`, which is a 404 for anyone signed out.

## TikTok alert, checked last

- The watch kept listing #70 and it was reported twice as leftovers from before the fix. Five failures
  (two people) came after it. Query from the deploy time before calling an alert old.
- Four of the five logged `preview verdict: control not live` with both titles a bare "TikTok": TikTok
  served its empty shell to the Worker for the control and the target alike. Two bursts in seven days
  (12-19 12:05, 12-22 04:22), so "inconclusive" is the honest answer. A bare "TikTok" title is a wall, not
  a retitle; do not loosen `tiktokPreviewIsLive` for it.
