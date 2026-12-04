# Dailymotion HLS to MP4: built, then refused at Cloudflare's edge

## What

Dailymotion answers with a player only (`embedUrl`) because its media is HLS. PR #117 built a
browser-side stitch: the Worker returns the master playlist, the page fetches every segment
through `/api/video` and merges video and audio into one `.mp4` (`src/lib/hls.ts`, no
dependency). From this PC it worked end to end: `xc04nhi`, fMP4/CMAF with a separate audio
rendition, 171 requests, 25.8 MB, ffprobe h264 848x480 + aac, ffmpeg decodes it clean.

It was not merged. A scratch Worker in `wrangler dev --remote` (Cloudflare's edge, the same
egress as production) fetched the player metadata (200) and then the manifest URL that
metadata had just signed for it: **403, `X-Error-Code: E030`**, with the proxy's exact headers.
The same URL with the same headers from this PC: 200. The manifest's CORS allows only
`dailymotion.com`, so the browser cannot read it either. No path exists on the free plan.
Shipping it would have put a Save button in front of every Dailymotion visitor that always
fails. The code stays on the remote branch `feat/hls-to-mp4` for a host that does serve
Cloudflare (Vimeo was wired but never probed).

## Mistakes

- The feasibility check ran from this PC and called the Worker "served like curl" without
  running from a Worker. A host that fronts itself with Cloudflare can refuse Cloudflare
  egress (E030) while serving a residential IP. 30 minutes of build, then 5 minutes of probe
  that killed it; the probe belonged first.
- The first production replay went through `/api/video` from the page and got 403 from our
  own zone for curl ("Just a moment"), then 415 because the proxy refuses JSON as a page.
  Neither said anything about Dailymotion. The scratch remote Worker was the clean test.

## What worked

- `wrangler dev --remote` with a 20-line Worker: real edge egress, nothing deployed, 1 minute.
- Header bisection from this PC (no UA 403, foreign Referer 403, proxy headers 200) ruled out
  the headers before blaming the requester.

## Rules

- Probe from where the code will run. For anything the Worker fetches, run the probe in
  `wrangler dev --remote` before writing the feature.
- Dailymotion's manifest host (`cdndirector.dailymotion.com`) refuses Cloudflare egress with
  E030. Do not retry HLS for it through the Worker; the embed preview is the ceiling.
