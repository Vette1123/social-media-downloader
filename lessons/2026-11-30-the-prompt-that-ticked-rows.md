# The prompt that ticked rows

## What
The batch was run on a real phone with real links. Four fixes: rows wait while the browser's own
prompt ("download multiple files?", "download again?") is open; a Cobalt tunnel with no bytes is
refused instead of saved as a 0-byte file; a post that only plays stops counting as "not saved
yet"; a failure reason takes its own line instead of leaving the card. Facebook reels Facebook
shows nobody now say so (#67): the link crawler's page has og:title for a live reel and none for
a gone one, judged against a known-good control.

## Mistakes
- The same-day batch fix was called verified on headless Chrome with downloads pre-allowed and
  every API answer stubbed. That setup cannot show a prompt, an empty tunnel or a long error.
- "The prompt cannot be observed" was accepted as a limit. It takes the page's focus.
- The first wait gave up after 60 s, and treated a screen turned off as an answer.
- A phone rerun tested the previous build: wrangler dev kept serving the old assets after
  cf:build. Read the served chunk before believing a device run.

- Desktop was reported as verified for the prompt from a run under the browser debugger, where
  focus is always true. That run had ticked rows with one file on disk, and the missing files were
  blamed on a Save As window that nothing showed. `pnpm batch:desktop` runs without a debugger.
- Known limit it exposed: if the window is covered or the tab is switched when the prompt appears,
  the page is hidden, the wait is skipped and rows are ticked early.

## What worked
- `pnpm batch:phone`: real Worker, real files, `adb reverse`, every file logged complete or CUT.
- A fresh `*.localhost` origin gets a fresh permission prompt.

## Rules
- Restart wrangler dev after every cf:build; a killed one can leave its port half-open, use a new one.
- A resolver's tunnel is a promise. Read its first bytes before offering it.
- A page under the debugger always reports focus; test focus logic on a real device.
- Block cannot be told from Allow by a page. Known limit.
