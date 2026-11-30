# Sent is not saved

## What
A batch row is ticked only on proof: a file this page wrote into a chosen folder, a share sheet
that says it was completed, or the visitor's own yes. Everything else reads "Sent". Chrome and Edge
(Android too) get "Save to a folder". iPhone gets one "Save all" press for the whole batch.

## Mistakes
- Four limits were listed for the owner to read instead of being measured or removed.
- Delivery was inferred from focus, visibility and time. An allowed, a held and a blocked download
  are identical to the page and to the server's log, so every such rule ticked rows that had no file.
- iPhone was called "untested" for days. The first run in the iOS Simulator: 8 links, 7 failed, and
  the one ticked was a prompt that had been closed.
- A red check done with `sed` broke the syntax, so every test "failed". Read how many fail: a real
  mutation breaks its own tests only.
- `i18n:deep` scanned only files importing `@/lib/i18nDeep`; a relative import hid two sentences.

- The first version remembered a Yes forever, so a site blocked later ticked rows again. Every run
  asks now.
- Chrome was opened on the shared phone without claiming it, over another session's test. A phone
  released is not yours again until you ask.

- The iOS check took six runs. Safari's first-run tip, sheet coordinates relative to the sheet and
  measured while it was still sliding, an empty list counted as "all ready", and a cold runner were all
  script faults. "Closing the sheet ticks nothing" passed once without the sheet ever closing: a check on
  an absence must first assert the event happened.
- A run was reported as going before checking it existed; its dispatch had failed. Read back the run id.

## What worked
- Free macOS runners on the public repo: `gh workflow run batch-ios.yml`.
- `pnpm batch:desktop`: allowed, prompt unanswered in a covered window, blocked, blocked then folder.
- The phone: Block pressed on the real prompt, nothing ticked; the folder then got every file whole.

## Rules
- Inferred is not delivered. Tick on a closed file, a completed sheet or an answer.
- "Untested" is work, not a limit.
- Skip `youtube-dl-exec`'s download on shared runners (`YOUTUBE_DL_SKIP_DOWNLOAD`): it is rate-limited.
- Dailymotion refuses its manifest to anything but its own player (403 with and without its
  cookies). Not retried.
