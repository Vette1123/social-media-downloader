# The address that names no post

## What
- **`v.redd.it/<id>` links give the video, with its sound (#160).** That address names no post, so the post reader had
  nothing to read. The video's own file list (`DASHPlaylist.mpd`) is public and names the picture and the sound track;
  vxreddit joins the two, as it already does for posts. Checked on videos from 2018 (silent), 2019 and 2026.
  `reddit.com/video/<id>`, where a browser lands, works too.
- **Pinterest videos the widget does not list get their title, author and cover.** The widget answers `data: []` for
  some live pins. Cobalt then gives the file, named `pinterest_<id>`, and nothing else. In 30 days that was 85 of
  1,039 finished results, 37 people, with no "Save thumbnail" button. Pinterest's oEmbed has all three. MP3s of
  pins, which ask Cobalt first, get their names the same way.
- The Pinterest page says a video pin's cover can be saved ("pinterest thumbnail downloader": 46 impressions, 0
  clicks, position 6.6), in en, es, pt and id. Arabic waits for its 2027-01-12 re-check.

## Mistakes
- #160 was closed that morning with a better error message, while the Reddit page promised in five languages that
  `v.redd.it` links work. The message was the wrong fix: the page's promise said what the fix had to be.
- The cover sentence was nearly published from reading the button's code. The live site returned no cover for the
  first pin tried. Ask the live API before writing what a page can do.
- The first oEmbed probe from Cloudflare sent no browser name, got 403, and looked like a block. With the headers the
  resolver always sends it answers 200. Probe with the real headers, or the answer is about the probe.
- The self-review found that captions would have passed for the sound and that MP3s stayed nameless. Both fixed.
- It also asked for a smaller file on the data saver. Written, tested, green, and wrong: vxreddit keeps one joined file
  per video id, so a 220p request would have become everybody's copy. Seen only because the live run printed the same
  5,056,417 bytes for both sizes. Taken out again.

## What worked
- One reading of the file list instead of guessing names: Reddit has used `DASH_9_6_M`, `DASH_480` and `CMAF_720.mp4`.
- PostHog's `content_title LIKE 'pinterest_%'` counted the nameless results without any new event.
- The real resolver in a scratch `wrangler dev --remote` worker, before the push.

## Rules
- Before closing a link that fails with a message, search the landing pages for it. If a page says it works, make it work.
- A sentence about a feature is checked on the live site with a real link, not in the code.
- Re-check the Pinterest page 2027-01-23, and add the cover sentence to Arabic on 2027-01-12.
- On 2027-01-15, when the Reddit page thaws, its FAQ "A v.redd.it link is followed to its post first" becomes: the
  link gives the video with its sound, without a title or a cover; paste the post's link for those. Five languages.
- Never ask a shared cache for a worse copy. Reddit through vxreddit has one size, so the data saver has no effect there.
