# The install card pushed the page down, and English in the translated pages

## What

- **Install card.** Chrome offers the install 1-3 s after load. The card went into its slot at the end
  of the hero even when a visitor had already scrolled there, and pushed every section below it down
  152 px. In 7 days the section after it held 108 of about 230 poor phone CLS readings.
  `useClearSlot` in `InstallPrompt.tsx` now waits until the slot is below the fold.
- The same card: Install stopped 24 px short on one side of a phone, and the close button was 24 px to
  tap. Install spans the card, the close button takes 40 px.
- **The gate could not see it.** Headless Chrome never fires `beforeinstallprompt`. `pnpm cls` has an
  `installable` visitor who scrolls to the slot and gets the event: the old build scores 0.0662, the
  new one 0.0000. `--only <visitor>` runs one of them.
- **A lost offer.** The card unmounts while a result shows, and the install event with it, so after one
  download the offer never came back. What a visit has offered and closed now lives outside the component.
- **English in 64 translated pages.** "Batch download" and "Remove watermarks from videos" came from the
  dictionary that loads late, so es/pt/id/ar carried them in English in the HTML Google reads, and the
  words changed width after load. Six phrases moved to the first-load dictionary. `pnpm seo:verify` now
  fails on any such phrase (old build: 192 problems).
- **The supporter's checkbox** rendered on `tier`, so it arrived at hydration and pushed the batch bar and
  Recent down 44 px. It is in the static HTML under `data-pro-only`, ticked as it is by default.
- **Geist** was preloaded on every page (29 KB) and no style used it. Gone.
- **Arabic.** Weight 800 picks Segoe UI Black on Windows, which has no Arabic, so headings fell back to
  Times New Roman: they are 700 now, with a line height of 1.35. The empty link field follows the page's
  direction, so its placeholder starts on the right and the Paste chip sits at the other end.
- **Text at 200%.** Hero link cards cut their words, both install buttons left the screen, and the Paste
  chip covered the whole link field. Cards wrap, the install card stacks, the chip drops to its icon.
- **Rank trackers.** One stray phone impression put "pinterest downloader" (1,169 impressions, no click)
  back among the real queries. `rankTrackerQueries` asks for 99% desktop, not 100%.
- **`pnpm seo:pending`** inspected 95 pages one at a time and lost everything on a timeout. It runs 10
  at a time (45 s) and writes its ledger in `finally`.
- **The re-check due today** (`seo:gsc --split 2026-12-09`), average position before -> after:

  | Page | desktop | phones | clicks |
  |---|---|---|---|
  | `/vimeo-downloader` | 34.6 -> 12.7 | 32.3 -> 14.5 | 6 -> 57 |
  | `/twitter-video-downloader` | 37 -> 13 | 36.8 -> 18 | 1 -> 19 |
  | `/reddit-video-downloader` | 34.5 -> 19.1 | 30.8 -> 18.5 | 3 -> 14 |
  | `/twitch-clip-downloader` | 50.1 -> 38.6 | 37 -> 27.2 | 3 -> 1 |
  | `/snapchat-downloader` | 25.3 -> 13.6 | 9.6 -> 9.5 | 18 -> 36 |

  Pages nobody touched on 12-09 rose too (`/dailymotion-downloader` 41 -> 23.3), so the cards cannot
  take all the credit.
- `/snapchat-downloader` is the one that stood still on phones, with 465 impressions. People type "download
  snapchat spotlight (video)"; the page now says how, on a phone, in five languages. No title changed.

## Mistakes

- A comment first said "158 of 245" readings. The query behind it counted another element too. Re-run a
  number before it goes into a comment.
- One audit ran while the build was still writing `out/`. Its result meant nothing and was thrown away.
- The locale script rewrote each file through `JSON.parse` and stopped at Arabic, which holds escaped
  direction marks, with three files already written. Check every input before writing the first one.
- `pnpm cls` on `/ar` had passed the day before and failed today with nothing changed in between. It was
  taken for noise first. The words arrive 50 ms after first paint, so a slow run caught them and a fast
  one did not. Recording each frame showed it 10 times out of 10.
- Moving the words did not finish it: `/ar` still failed 4 of 16. The checkbox row was a second cause
  behind the same symptom.
- With the checkbox in the static HTML it was unticked until hydration, telling a supporter their
  watermarks would stay. The reviewer saw it; the pictures showed only the settled page.
- The first run of the new English check passed on the old build and proved nothing: the phrases had
  already been removed from the dictionary it reads. It needs the old words beside the old build.
- The full suite timed out in three tests while a browser run was going. Alone they pass. Never both.

## What worked

- Asking the field which element moved (`largestShiftTarget`), then making the lab do what that visitor
  did. A gate that has only ever passed proves nothing about an event it never fires.

## Rules

- A word that shows at first paint comes from `t()`, never `d()`. The build check enforces it.
- An intermittent layout shift is a race. Record the frames before calling it noise, and repeat the run
  after the fix: one pass proves nothing.
- Static HTML holds the default state of a control, not the state before the data arrives.
- An empty `dir='auto'` field is left-to-right whatever the page is. Set it only once there is text; then
  logical padding and an overlaid chip agree. This replaces the physical-side rule of 2026-11-16.
- An element that arrives late waits until its place is off screen, or floats.
- A lab check for a browser event sends the event itself and fails when the element never shows.
- Slow taps on Android wait on painting (median 440 ms of 600), and the lab does not reproduce it (80-120
  ms at 4x slowdown). The blurs went on 2026-12-22. Re-check from 2026-12-30 with the CLS one.
- Re-check `/snapchat-downloader` from 2027-01-06: `pnpm seo:gsc --split 2026-12-23 --page snapchat-downloader`.
