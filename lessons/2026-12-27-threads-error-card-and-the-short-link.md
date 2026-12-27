# Threads' error card gets a verdict, and the Public app's short link is proven

## What

- **Threads: 30 of 75 links failed in 14 days, 25 of them with a guess ("may be private"). The log shows two causes.**
  1. The embed answers 200 with Threads' own error card (`class="EmbedError"`, about 34.6 KB, no text, no picture). The
     chain read that as "nothing found", asked two more methods and told the visitor the post "may be private". It now
     stops there and says Threads does not show the post outside the app. The card itself says "Thread not available"
     (read live after the deploy); the answer now takes 0.6 s, not 3.6 s.
  2. A `/share/<code>` whose redirect did not come (a 429 or a dropped request) went on as if it were a post. We asked for
     `/share/<code>/embed`, a 404 every time. The redirect is now asked for twice, and a share link never gets an embed ask.
- **Public app short links (`link.publicapp.co.in/<code>`) work**, proven with three real ones: two videos and a photo. An
  unknown code answers 404 and gets the "not found" message. The page names that link form in five languages, and
  `cf-smoke` resolves one on every deploy.
- **Public app saves in WebKit as an iPhone**: video, photo, audio and a short link, each file checked with ffprobe.

## Measured

- The error card belongs to the post, not to a throttle: the same link failed on every retry, while the same visitor's other
  Threads links saved in under a second just before and after.

## Mistakes

- Yesterday's pass logged the length and "no text, pictures none" and left the cause as unknown. One invented post id
  through our own site named it in a minute. The way to read a failure was there all along: make one on purpose.
- The short link shipped as "best effort, unproven" because a web search found no example. The Internet Archive lists
  every address it has seen on a host, and it held dozens.
- My first WebKit runs pressed the wrong button twice, and once typed before the page was ready. The video "saved" anyway,
  so only the photo run showed it.

- The full run failed on `redirects.test.ts`, a 5 s limit on a test that calls `sitemap()` (git blame on five files).
  `build.test.ts` got 30 s for the same call long ago; nobody looked for the other caller.

## What worked

- `link:probe --live` with a link that cannot exist, then `cf:logs`: the exact page Threads sends for a dead post, without
  one request to Threads from this PC.
- `web.archive.org/cdx/search/cdx?url=<host>/*` for real links on a short-link host.
- Playwright's WebKit is already on this PC (`%LOCALAPPDATA%/ms-playwright`): `playwright-core` from another project
  drives it with `executablePath`, so nothing is installed here.

## Rules

- "Cause unknown" is not a finding until a made-up link and a dead link have been sent through production and read in the log.
- A page Threads sends in place of a post is an answer. Read its block names before falling through.
- WebKit on Windows has no HLS player, so the preview of a Public video is not covered by that run. The save is.
