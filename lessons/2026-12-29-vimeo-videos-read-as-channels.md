# Vimeo videos refused as "a whole channel"

## What
In 30 days 16 people had 66 Vimeo links refused in the paste box as "a whole channel, not one post". Any address that did
not start with a number was read as somebody's feed, so a video opened from a channel, a group, a showcase, the manage
page or the player was turned away. One person tried 19 times and signed in to get past it.
- Those forms become `vimeo.com/<id>` in `extractLink`; `detectImportSource` claims only a real user or channel page.
- The key of an unlisted video (`/<id>/<key>`, `?h=<key>`) goes to Vimeo's player config and to the embed.
- A refused link logs its shape, as a failed one does.
- PostHog `01a19180-42ad-7b00-b7ff-04439bdbba16` (Safari, "The I/O read operation failed."): the browser lost its own
  finished file after 8 minutes. Same fault as 2026-11-20 in other words. The save now goes to the browser's download
  manager, as it does when memory runs out.

## Mistakes
- Hours earlier the same rule was found refusing YouTube videos inside a playlist, and only YouTube was fixed. The other
  three branches of `detectImportSource` were not read. Vimeo had 16 people behind it, YouTube 3.
- Refusals logged a host and no form. "46 on vimeo.com" sat in the data for a month and looked like people pasting channels.
- The 20 Nov fix matched Chrome's sentence for a lost file, not the fault, and only relabelled it. The visitor still got
  "Failed to download video file" with a route that works one line above.

## What worked
- Reading refusals right after a release, not only failures. A refusal never shows on the error board.
- One row gave it away: platform `vimeo`, refused. The site had recognised the video and still said no.

## Rules
- A wrong refusal in one branch means reading every branch of that function the same day.
- A refusal is a claim about the link. Log enough to check the claim: host, shape, platform.
- `not_a_post` with a known platform is a bug until its shape says otherwise.
