# The thumbnail button that never saved for Pinterest

## What

"Save thumbnail" read the picture straight from its host. YouTube and X allow that. Pinterest, Snapchat and most
smaller sites let a page show the picture and not read it, so the button never once worked there: 30 failures by
11 people in 45 days, no success. The full-screen picture view had the same line and 4 failures. Both now use
`fetchPicture`, which asks the host first and our `/api/image` proxy second.

Found with it: 27 people in 45 days pasted a link to this site itself and were handed our own share image as the
result. `linkAdvice` now says what to paste, and our own `?url=` link opens the post inside it.

Pressing the button in every state, on a 320 px phone with doubled text, showed the rest of the result card had
never been looked at that way. Fixed: labels printed over each other, HD and MP3 cut by the screen, "None" in a
photo gallery off the screen, ticks covering the photos, keyboard focus lost on every save, a failure no screen
reader heard, and a failed picture's message staying under the next one. `pnpm shots --result` and `--gallery`
now draw both cards, and the check also fails on a label wider than its button or a button wider than its row.

## Mistakes

- The commit was ready with no picture of the button. "No visual change" was true of the diff and hid six faults
  around it; the UI gate stopped it. A changed control is looked at in all its states before it is called done.
- `pnpm shots` said in its own header that a result card is not covered. That note stood while the large-text work
  was called finished, on the one card every visitor sees.
- The first `--gallery` run passed 15 views of an empty card: a photo post opens its own gallery, and the script's
  click closed it. It now counts the photos before it measures, and that found the ZIP tick box squeezed flat.
- A red "could not save" box in a test picture was my stub answering `/api/images` in the wrong shape. Real photo
  posts: 2,382 saves, 8 failures in 30 days. Check the live numbers before calling a stub's failure a bug.
- Two made-up addresses were tested as pages. Both were the 404 page, which did turn out to be cut.

- The button's comment said "a plain fetch works everywhere this runs". Nobody had checked it by platform.
- `download_failed` for thumbnails carries no platform, so the failures sat in a row named `-` and no sweep that
  ranked by platform ever showed them. The error board is empty for them too: a failed fetch is an expected error.
- Seven failures from one person were nearly put down to a lost connection. They took 5 ms each, and the same
  person had saved pictures seconds before.

## What worked

- Reading one visitor's whole timeline. It showed the failing button, the working one beside it, and the pasted
  link to our own site, in one query.

## Rules

- A failure row with no platform is joined to the resolve before it, never skipped.
- A button is judged by its success count per platform. Zero successes with any failures is a broken button.
- A check that opens something proves it is open before it measures.
- A button that is busy takes `aria-disabled` and ignores the press; `disabled` throws keyboard focus away.
- Large text on a narrow phone is lost to nested padding first: cap gutters with `min(…rem, …vw)` from the outside in.
- Code that reads a picture's bytes uses `fetchPicture`; a bare `fetch` of a host's address is only for `<img>`.
