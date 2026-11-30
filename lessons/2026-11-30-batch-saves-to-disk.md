# Batch saves reach the disk, and the phone controls fit

## What
"Download them all" ran all 8 links, but most files were read into page memory, so leaving the
page killed them, and rows said Done at resolve. Videos now go to the browser's own downloads
through a hidden iframe, photos and audio save as one ZIP without a second press, and every save
(batch, Background, in-page) ticks Recent. A handed-off file that answers an error page is
unticked and gets Retry. Progress on a phone is two rows: the numbers, then two 44px buttons.

## Mistakes
- The previous fix stopped at "the press starts the run" and never counted files on disk.
- `markSaved` before the Recent row existed did nothing, silently.
- A count cap meant for the text box also dropped links sent by a button.
- The first redesign of Background kept one row and cut the byte count at 360px. Nobody had
  looked at a phone width until the owner reported it.
- The first "nothing is cut" check looked only at `bdi`, which a truncating parent hides.

## What worked
- PostHog timestamps: eight failures in one instant beside a `$pageleave`.
- `pnpm batch:flow`: real Chrome, real files, closes the tab mid-download, shoots 320/360/1100.

## Rules
- A download feature is checked by counting files on disk, not by its status text.
- Saved means the file left the page's hands. Resolve is not saved.
- Numbers are never truncated; check the narrowest phone with the longest figures.
- `pnpm cls` on this PC is noisy near 0.006; a failure that moves between scenarios is load.
