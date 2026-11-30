# One file asks too

## What

A batch run that handed over a single file ticked it without asking, retries included. Every
hand-off asks now. One file gets its own words ("Yes, it's there" / "No, it's missing") and its
own advice, the answer is confirmed on screen, and focus moves to that line. The row status has a
minimum width, so a short new word does not re-wrap the title.

## Mistakes

- "A lone file is never held or blocked" was an assumption in a comment. Site settings can block it,
  and a transfer can break.
- "Allow multiple downloads" was the advice even for one file: the wrong setting to send anyone to.
- The browser check counted folder entries while Chrome was still clearing temporary files, and
  clicked a bar once before the page was ready. It passed twice and was nearly called a one-off flake.
- Regexes written in a shell heredoc lost their backslashes. Files with regexes go through the editor.

## What worked

- Writing the browser check first: it timed out waiting for the question on the old build.
- Rendering the question in all five languages at 320 px, for one link and a hundred.

## Rules

- A check on "nothing arrived" compares names, never counts.
- A press before hydration is lost: press until the result is on screen.
- Run a changed browser check several times in a row before believing it.
