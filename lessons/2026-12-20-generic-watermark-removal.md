# Watermark removal on download, in the browser

## What

Pressing Download on a video cleans it for supporters, on by default, with a checkbox under the
quality options. Free users get the original file and never load the cleaner. A video without a
mark is saved as its original bytes. The math is in `src/lib/watermarkEngine.ts` (pure, Vitest),
the wiring in `src/lib/watermarkVideo.ts`, the hook-up in `deliverVideo` (`DownloaderApp.tsx`),
and `pnpm watermark:flow` drives the built page in real Chrome.

Measured on 60 s of 1080p25 (26 MB) on this PC with the GPU on, whole download: no mark 4.4 s,
fixed mark about 8 s, jumping mark about 12 s. With removal off the same file takes 0.8 s.

## Mistakes

- **The first version was an editor behind a second button.** The owner wanted the download itself
  to be clean. Ask what the press of the main button should give before building a dialog.
- **The first detector removed anything with contrast in a single frame, and every test passed.**
  The tests used smooth gradients. On real clips it smeared shelves and shoulders in videos with no
  watermark. One frame cannot tell a mark from the scene; repetition over a changing scene can.
- A mean-gradient test alone still found 9 to 32 false marks per clean clip. Counting the samples
  that agree on the edge direction removed them.
- **The edge of a black bar passes as a logo**: it stays put beside a moving picture. A jumping mark
  crossing the bar made the bar look alive too, and a real clip was altered. The first two tests for
  this passed without the fix; only a scene search found one that fails. See the test red first.
- Corners were measured from the frame, so black bars pushed a real logo out of its corner and it
  was left in. They are measured from the picture now.
- **Canvas readback was the slow part, not the encoder.** Drawing decoded frames into a
  `willReadFrequently: true` canvas took 12 to 20 s instead of 5. The full frame stays on the GPU
  and only crops are read. Following a jumping mark read every whole frame; reading the area around
  its last place took the cleaning itself from 25 s to 8 s.
- Sampling between keyframes decodes every frame since the last one. Keyframes are used when there
  are 12 or more.
- Speed was first measured in a test Chrome with the GPU disabled. Use `--gpu` for timing, and
  repeat a run: one gave 27.9 s where three others gave 12 s.
- Audio was re-encoded, and dropped without a word when it could not be decoded. mediabunny's
  `Conversion` copies the packets and lists discarded tracks; a lost track is an error, and an error
  saves the original.
- **Adding the perk in the middle of `PRO_BENEFITS` silently swapped one on the support panel**, which
  picks four by position. A test now names the four titles.

## Where it is offered

Free users see "Remove watermarks from videos PRO" where supporters have the checkbox, and the card
under a video result asks about the watermark (`data-pro-cta` `watermark_row` and
`nudge_watermark-video`). It is the first perk on `/pro` and in the support panel.

## Limits

- A still picture or screen recording gives no evidence, so nothing is removed. The same goes for a
  mark over a black bar, a fixed mark away from the corners, and a faint jumping mark.
- Over 10 minutes the video is saved as it came. Batch downloads are not cleaned.
- The area behind a mark is interpolated, so a solid mark over detail leaves a soft patch. The
  cleaned file is larger than the original (28.6 to 42.8 MB on the test clip).

## Rules

- Check detection on real footage **without** a watermark first: the saved bytes must be identical.
- Run `pnpm cf:build && pnpm watermark:flow` (also `--clean`, `--free`, `--off`,
  `--phone --lang ar`) after touching any of these files.
- Offer it only as a supporter extra inside the tool. Keep it out of titles, meta text, JSON-LD and
  share images: that wording is what the Creem review pointed at.
- New sentences go through `d()` and all four deep locales in the same commit, with
  `pnpm i18n:lock`.
