# A pasted list is a list, and a caption is not (2026-12-24)

## What
Found while rechecking the free daily run a few hours after it shipped.

- **Words were counted as links.** Somebody pasted one YouTube link with five words
  around it. The page offered "6 links", queued the words as five failures, and the
  one real link used up the day's run. `parseBatchInput` split on spaces and kept
  every piece.
- **Download on a list took the first link and dropped the rest**, silently, from
  2026-11-10 to today. #34 made the box read the link out of shared text, and the
  "several links?" check ran on what was left: one link. PostHog had it all along:
  `batch_started` with `multi_paste` went from 23 runs in
  ten days to none after 2026-11-09.
- The Paste button, paste-anywhere and the clipboard watcher did the same. They now
  leave the list in the box, under the offer to take it all.
- `linksIn` in `validator.ts` is the one reader for all of them, and cleans each link
  the way the main box does. It also drops Arabic punctuation, the invisible
  direction marks an Arabic chat adds, and the app link TikTok Lite puts in the share
  text of every video.

## Mistakes
- The queue's parser was written for supporters pasting clean lists. Opening it to
  everybody changed who pastes into it, and nobody looked at the parser again.
- The note shipped this morning told free visitors their list would "save to Recent to download one
  at a time". That was checked against the code of `processBatch`, not by pressing
  Download, so the copy promised something that had been dead for six weeks.
- The first version of `linksIn` passed its tests and still kept `،` and the invisible
  marks on the link. Only a table of real pastes (chat export, numbered list, CSV,
  Arabic) showed it.
- The first fix ran every link of an 80-link paste under a note that said 50, and the
  Retry button would have emptied the box. `pastTheCap` keeps what is over 50 there.
  Left as is: over 50 links with exactly one failure, then Retry, still clears it.
- Fixing the list alone would have broken TikTok Lite shares, which hold two links for
  one video.

## What worked
- Reading the first real sessions after a release, not only the error board: nothing
  here raised an error.
- A reviewer who was asked about something else traced the Download button and found
  the older, larger bug.
- `batch-flow.mjs` presses Download on a list and pastes one on the page. It was seen
  failing on the build before the fix.

## Rules
- When a feature opens to more people, re-read what it does with THEIR input.
- An event that drops to zero is a bug report. Compare event counts by month in a
  recheck, not only errors.
- Copy that says what a button does is checked by pressing the button.
- TikTok links that fail as "inconclusive" mostly fail again on an immediate retry, so
  a silent second try there would only double the wait (looked at 2026-12-24).
