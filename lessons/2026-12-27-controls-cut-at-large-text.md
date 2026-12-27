# Controls cut off at large text, and a footer cut at normal text

## What

`pnpm shots` now fails when the edge of the screen cuts a button, link or field, checks a 1024 px
tablet as well, and takes `--text 200` to double the text size. What it found, all fixed:

- **Footer, normal text, screens 1024 to 1248 px wide:** `lg:-mx-16` pushed "Built by" up to 48 px
  off the left edge and "Our apps" as far off the right. The margin now stops 1rem from the edge.
- **320 px phone, doubled text, all five languages:** Format and Quality, the platform icons, the
  Support chip, the support panel, the app cards, the feature cards, the headlines, the batch bar,
  the plan buttons and the email on `/pro`.

## Mistakes

- **"Fits" meant "does not scroll sideways".** The page clips instead of scrolling, so the script
  passed a footer that was cut for every tablet held sideways. A layout check has to ask whether a
  control can be reached, not whether the page scrolls.
- **The first "old build" was not old.** Another session had rebuilt `out/` with these edits in the
  tree, so the before-run passed. Check the build's time, or force the old rule in the page.
- **`git pull --autostash` ran while another session had unsaved work in this checkout.** It came
  back intact, but its files were off the disk for a moment. Fetch, and commit your own paths first.
- **Letting a button wrap was not enough.** Its padding and icon took 144 of 174 px, so the longest
  word still ran out. Padding in rem doubles with the text; cap it with `min(…rem, …vw)`.
- **The green check still missed five cuts.** It measures controls against the screen, so it cannot
  see a headline, card text or a button cut by its own card. Those came from looking at pictures of
  each section. A pass from `pnpm shots --text 200` means "every control is reachable", nothing more.
- **`overflow-wrap: break-word` on the page was the wrong cure.** It broke headlines into "Desca /
  rgar" and Arabic words into single letters. Give the words room instead: cap the size by screen
  width, or let the row wrap.

## What worked

- Building `git archive HEAD` plus my own files in a temp folder, with `node_modules` linked and
  `turbopack.root` widened there, kept two sessions' half-finished work apart.
- `rounded-3xl` draws the same pill as `rounded-full` on one line and still holds a shape on two.

## Rules

- A row of label plus buttons gets `flex-wrap` when it is written.
- A link that must stay in one piece gets `inline-block`, not `whitespace-nowrap`: it still moves down
  whole, and breaks inside only when it is wider than the line.
- A negative margin is capped by the viewport: `max(-4rem, (100% - 100vw) / 2 + 1rem)`.
- In Git Bash, `--routes /,/ar` needs `MSYS_NO_PATHCONV=1`.
