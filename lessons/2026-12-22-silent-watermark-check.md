# A finished download that sat at 100%

## What

- A supporter's 1.3 MB clip from X stayed at "Downloading… 100%" on a phone. The
  bytes were already there: the watermark check was running, and said nothing.
- The check took 4 s on a desktop, about 16 s on a phone, in one piece on the main
  thread. Almost all of it compared patches to their last pixel. `matchNear` now stops
  at the first row where even a perfect remainder could not reach the best score:
  the same answer, for a third of the pixels or fewer.
- The scan runs in turns of 40 ms (`runInTurns`), so the page paints and Cancel works.
  It also feeds the 30 s stall guard, which a scan in one piece could not.
- The button and the line under it say "Checking for a watermark…" with a spinner, from
  the last byte until the search ends.
- The clip has no watermark. A lattice fence filmed by hand was taken for a mark that
  jumps. A jumping mark now has to cross 15% of the frame's width or height; the fence
  moved by 4%.
- A post without words was titled "https://t.co/…", because X ends the text with a link
  to its own media. That link is dropped, and the title falls back to the author.
- The Download button held two hidden spinners that turned all day.
- Same clip, `watermark:flow --clip`: phone at a quarter of the speed 16.9 s to 4.8 s,
  desktop 5.2 s to 2.0 s.

## Mistakes

- The progress callback fired only once a mark was being removed. The most common case,
  a video without one, was therefore the silent one.
- `watermark:flow` was green all along: it checked the saved file and never what the
  visitor reads meanwhile. Its label recorder even turned "100%" into "N%".
- My first speed test compared two clock times and failed as soon as the PC was busy.
  It now counts compared pixels.
- `perf:idle` printed "[object SVGAnimatedString]" for the spinners, and "OK" for
  Chrome's own error page.

## What worked

- Timing the reported clip itself before touching code: resolve 0.5 s, file 1.3 MB, so
  the wait had to be after the download.
- Running old and new engine on the same frames and comparing the whole answer.

## Rules

- Work that starts after the last byte says so before it starts, not when it finds
  something.
- A long calculation in the page yields by message, not by timer: a hidden tab slows
  timers to one a second.
- A speed test counts work, never time.
- Check with `pnpm watermark:flow --cancel --clip <file> --phone --cpu 4`.
