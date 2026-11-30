# A download that outlives the app

## What

A running video or audio download can be moved to the browser's own download
manager: a "Background" button beside Cancel, and by itself when a phone hides
the app mid-transfer. `/api/video` and `/api/audio` answer as a saved file,
under our filename, when asked with `dl=<name>`.

## Mistakes

- The existing "too big for memory" handoff sent a proxy URL that answers
  `inline` into a hidden iframe. It played where nobody could see it and saved
  nothing, while the page said the download had started. Found only because the
  new feature needed the same URL.
- First test clip on the phone was a host the generic reader refuses (422).
  Eight seconds lost; use a link already seen to resolve.
- Bash heredocs collapsed backslashes in two edit scripts. Scripts with escapes
  are written with the Write tool.

## What worked

- Leaving the in-page path untouched and adding the handoff beside it: tags,
  the share sheet and progress are all still there for a download that stays.
- Excluding what the handoff cannot keep: iOS (no download manager handoff),
  tagged MP3s, and a transfer with under 5 s left.
- Proving the hidden-page case on a real phone before shipping: Home pressed
  one second into a 30 MB transfer, and the 30,704,510-byte file landed in
  Downloads under our name.

## Rules

- A URL handed to a navigation must answer `Content-Disposition: attachment`.
  `handoffUrl` returns null for anything else.
- A handed-off download starts again from zero and shows no in-app progress;
  only offer it when that costs the visitor nothing they asked for.
- Desktop gets the button and a leave-site prompt, never the automatic handoff.
