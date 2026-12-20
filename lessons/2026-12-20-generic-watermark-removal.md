# Generic watermark and overlay removal in the browser

## What

The result card has a "Remove watermark" button. A lazy-loaded editor samples 16 frames, shows the
marks it found, lets the user drag boxes (with a slider to find the frame that shows the mark) and
re-encodes the repaired video in the tab with `mediabunny` + WebCodecs. The math is in
`src/lib/watermarkEngine.ts` (pure, Vitest), the wiring in `src/lib/watermarkVideo.ts`, and
`pnpm watermark:flow` drives the built page in real Chrome.

## Mistakes

- **The first detector removed anything with contrast in a single frame, and every test passed.**
  The tests used smooth gradients. On real clips it smeared window tracery, shelves and a
  character's shoulder, up to 9% of a frame in videos with no watermark, and erased real text from
  a screen recording. One frame cannot tell a mark from the scene; repetition over a changing
  scene can.
- A mean-gradient test alone still found 9 to 32 false marks per clean clip. Counting the samples
  that agree on the edge direction removed them. Letters over a same-coloured shirt vanish for a
  while, so a loose share outlines the mark and a strict core confirms it. Measured strict part:
  real marks 0.12 to 1.00, chance edges 0.00 to 0.07.
- Audio was decoded and re-encoded, and dropped without a word when it could not be decoded.
  mediabunny's `Conversion` copies the packets and lists discarded tracks; a lost track is now an
  error.
- Start was enabled with nothing to remove, which re-encoded the video for no reason.
- A portrait preview filled the dialog with a `touch-none` canvas, which blocks scrolling on a
  phone. It is capped at half the viewport height.
- Sampling fewer patch rows to speed up analysis cost accuracy (14 to 11 of 16 frames) and saved
  little. The slow part was text that never moves on still screens; skipping it took 6 s to 2.5 s.
- The bundled 2018 ffmpeg ignores colour tags, so decoded output looked 4/255 off. Naming BT.709 on
  both sides showed 1.3. Check the measuring tool before the code.

## What worked

- Running the engine over real downloads with a mark drawn on them, counting cleaned frames and
  repainted pixels outside the mark. Pinned half-transparent marks: every frame cleaned on the
  changing clips. Jumping marks: 14 to 16 of 16.

## Limits

- A still picture or screen recording gives no evidence, so nothing is detected and the user drags
  a box. The same goes for a mark partly over black bars, and for a jumping mark that is faint.
- The area behind a mark is interpolated from its edges, so a large box over detail looks blurred.

## Rules

- Detection changes are checked against real footage **without** a watermark first: it must find
  nothing. Synthetic backgrounds must change between samples.
- Run `pnpm cf:build && pnpm watermark:flow` (also `--manual`, `--phone --lang ar`) after touching
  any of the three files.
- Keep removal an optional action on the result card; no "watermark remover" claims on landing or
  platform pages.
- New sentences go through `d()` and all four deep locales in the same commit, with
  `pnpm i18n:lock`.
