# Public app videos download, and the Twitch page stops promising full streams

## What

- **Public app posts (`public.app/video/…`) download**, with a page in five languages. Most posts publish their video
  only as an HLS playlist. The browser reads the segments itself, side by side, and mediabunny (already shipped for
  the watermark tool) rewraps them as one MP4 with nothing re-encoded. No video byte crosses our Worker. MP3 keeps
  the sound track alone, Data saver takes the lighter variant, the batch queue and Telegram know the format too.
- **Link shapes that failed for a known reason:** the Instagram app's highlight share link (`/s/<code>`, the code is
  base64 of the highlight id), a link that is the picture itself, Reddit's `/media?url=` viewer, and a Google
  redirect that wraps shared text instead of a bare link.
- **The Twitch page says clips only**, in five languages, and a full-stream link gets told what it is.
- **LinkedIn's title starts with "Free"**: its searches with "free" sit at positions 5 to 13, the same words without
  it at 30 to 60.
- A Threads embed that holds a post picture we do not read now logs the tag that holds it.

## Measured, no change made

- Bing: 97 pages indexed (36 on 8 Nov), 0 crawl issues, sitemap read today, 0 impressions since July, 3 visitors in
  28 days against 2,673 from Google. Same verdict as `2026-11-17-gsc-bing-pass.md`: quality, not markup.
- Failure share per platform over 14 days, read against each page's promise: only Twitch promised something that never
  worked. SoundCloud failed 6 of 6, but no page offers it and the message gives the reason.
- YouTube Shorts "mp3" and "audio" searches (positions 13 to 37): the page already answers them, and MP3 there is
  a supporter feature, so no copy was added to pull in people who would meet a paywall.

## Mistakes

- The Twitch page promised full-stream downloads since its first day, 23 Jul. In 45 days 14 of 14 such links
  failed. The copy pass of 9 Dec even added to the claim, because nobody checked it against PostHog.
- Every unit test was green while the MP3 button on a playlist post saved 256 bytes: the playlist's own text. One
  real save in a browser found it. The test had even asserted "no MP3", which was not what the page showed.
- The preview was called fine because the first frame showed. Pressing play broke it four seconds in, every time: Chrome's
  own HLS player fails where this host switches quality. Each quality alone plays on, so the resolver now hands over one.
- For Data saver I first hid the choice in a `#sd` marker on the playlist address, across four files. Picking the quality
  in the resolver did the same job and fixed the preview, so the marker was deleted.
- The new page's Arabic description was 7 characters too short, and I built twice before running `seoLimits.test.ts`.
- `TaskStop` on `wrangler dev` left its process tree alive on the port, so the next walk would have tested the old build.

## What worked

- Asking PostHog for resolved against failed per platform, then reading each page's promises next to the numbers.
- A script that takes out one behaviour at a time, expects red, and restores the file: nine checks in under a minute.
- Decoding the saved file from start to end with ffmpeg, rather than trusting its size.

## Rules

- A page may promise only what has succeeded at least once in PostHog. Check it when the copy is written.
- A new kind of media gets every button on the card pressed once: video, MP3, batch, phone.
- After stopping a local server, check that its port is free.
- Twitch in Arabic was edited inside its freeze (to 2027-01-12) because the claim was false. Judge that page from
  2026-12-27, apart from the other `/ar` pages.
- `/video-downloader` still says "fourteen dedicated platforms"; there are fifteen. Fix it at its re-check, 2027-01-06.
- Re-check `/public-app-video-downloader`, `/twitch-clip-downloader` and `/linkedin-video-downloader` from 2027-01-17.
