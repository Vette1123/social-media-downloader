# Out of memory goes to the download manager

## What

- PostHog `01a19180-42ad-7b00-b7ff-04439bdbba16`: `[download:video] Array buffer
  allocation failed`, /vimeo-downloader, 1 person. Vimeo has no direct tunnel, so the
  video came through the in-page proxy path, which holds the whole file in a Blob. A long
  video ran the tab out of memory, and the visitor got a red "Failed to download".
- The direct path already sent a body too big for memory to the browser's download
  manager, which streams to disk. The proxy path (video and audio) had no such exit.
  Now `memoryHandoffUrl` (src/lib/directSave.ts) recognises V8 and Firefox
  out-of-memory errors and both proxy paths hand the same file to the browser through
  the saving proxy URL. The direct path treats an out-of-memory throw as `too-big`.
- The repeated "give to browser, confirm after 2.8 s" block (2 copies) is one helper,
  `browserTakesOver`, used 4 times.
- Pinned in `backgroundHandoff.test.ts`: 3 tests, red without the helper
  (`memoryHandoffUrl is not a function`), 2142/2142 green with it.

## Mistakes

- The first read was "device fault, add it to the `device` code" as on 2026-11-21. That
  would have hidden it. The file was in memory because our code put it there, and a
  route that streams to disk already existed one branch away.
- Not driven in a browser: forcing a real allocation failure needs a file larger than
  the tab's heap. The handoff it reuses is the one the direct path ships daily.

## Rules

- Before filing a browser error as the visitor's device, check whether our code chose
  to hold the data where it failed.
