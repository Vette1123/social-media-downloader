# A refused Spotlight file, and text laid out by its first word

## What

- 66 Snapchat requests in two days opened the page, then got 403 from the video
  host, and the visitor read a guess ("may be private" or "blocks automated
  requests"). The message now says the file was refused and how to tell if it is
  gone. The Worker log names the file host.
- UI review of the supporter ask and `/pro`: 44px tap targets on the ask, the Gmail
  link no longer drops its comma to the next line in Arabic, prices centre when they
  wrap, and English sponsor copy keeps its full stop on the right side in Arabic.
- Footer, status and placeholder text sat at 3.8 to 4.47:1; it is 50% white or brighter now,
  pinned by `textContrast.test.ts`.
- `cls-flow --shots <dir>` saves the ask under a finished download, which `pnpm shots`
  cannot reach, and fails on a tap target under 44px or a sentence laid out against
  its own script.

## Mistakes

- Sponsor copy was first isolated with `<bdi>`. It takes its direction from the first
  strong letter, so Arabic copy that opens on "Masareef" flipped to left-to-right. The
  sponsor card was fixed and our own card broke; only looking at the shot showed it.
- The first direction check compared letter counts and flagged correct Arabic lines
  that list platform names. Any Arabic letter means right-to-left.
- `--shots` first ended with "every run at or under 0.1" after scoring nothing.
- The 66 were reported as visitors and as Snapchat refusing files. PostHog has about one
  unexplained Snapchat failure in that week, so most were scripts, and the refusal was
  our own wrong pick. A log count is requests, not people.
- The first test for that pick passed without the fix: its fake file ended in `.mp4`, which
  outscores the page. Real Snapchat files have no extension.
- The UI shipped in 96261439 before the review gate was run on it.

## What worked

- Six live Spotlights through production resolved, and every file link in a saved
  page still answered, which ruled out a block on the Worker and expired links.
- The log line that names the host answered it in seven hours: the refused "file" was
  on www.snapchat.com, a page our scraper took for the video. Those are now skipped,
  so a file on sc-cdn.net gets its turn. Which field named the page was not seen.

## Rules

- Run `impeccable detect` on the built `out/*.html`; on `.tsx` it skips contrast.
- Copy whose language is known gets an explicit `dir`. `<bdi>` and `dir="auto"` are for
  text nobody has read.
- A page that named a file was not a wall. Say which step was refused.
- A mode that measures nothing must not print the pass line.
