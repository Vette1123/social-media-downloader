# Glued share text, refused Facebook links, and a nudge nobody clicked

## What

- TikTok's share sentence arrived with its spaces gone
  (`vm.tiktok.com/CODE/PostinganinidibagikanviaTikTok`). TikTok answers the longer
  path with its home page, so a live video was reported as expired. `extractLink`
  and `linkTokens` now cut a short code at its end.
- Short codes that open a profile, a sound or a LIVE ran the whole chain and ended
  "TikTok might be blocking requests" (#70). They now say what the link is and file
  as `declined`, which also ends the client race at once.
- `facebook.com/watch/?v=` and `/photo/?fbid=` were refused as profiles before any
  request was made.
- `/snapchat-downloader` listed `snapchat.com/add/…` as a working link, which the
  app refuses. It now shows the shape the app shares today, with cards for the
  link shapes and the MP3 route.
- The nudge under a finished download was shown to 1,979 people in 28 days for one
  click. The ask that names what the visitor is doing got 17 clicks from 146, so
  the attached one now names the habit, the watermark, or the saved tap.
- `/pro` buttons are `mailto:` and do nothing without a mail app. The same mail
  opens in Gmail from a line under them, and the address is there to copy.

## Mistakes

- The first cut of the TikTok regex backtracked and dropped the last character of
  every normal short link. The "leaves these alone" tests caught it; the tests for
  the bug itself were green.
- `verify` ran beside `next build`, which rewrites `.next/types`, so lint failed on
  missing files. The shared runner then replayed that failure from cache until
  `--fresh`.
- Git Bash turned `--routes /pro` into a Windows path. `MSYS_NO_PATHCONV=1`.

## What worked

- Workers Logs show the pasted link; PostHog masks each segment as `*`, so the glued
  sentence was invisible there.
- A test that runs every advertised `urlExamples` through `linkAdvice` was written
  for Snapchat and found the Facebook bug.

## Rules

- A rule that trims a link gets tests for the links it must not touch.
- Advertised examples go through the app's own refusal code.
- `*_shown` is a mount, not a view. Judge a nudge by `nudge_seen` and its clicks.
  Compare `links-today`, `watermark-video` and `auto-save` from 2027-01-04.
- Never run a build and `verify` at the same time.
