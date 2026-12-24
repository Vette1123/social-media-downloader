# /pro shows the queue, and the queue takes 50 links (2026-12-24)

## What
A full sweep with two aims: more from search, more people reaching the extras.
Error board, CI, edge health and indexing (92 of 95) were clean.

- **/pro.** In 45 days 128 people opened it, 23 pressed a plan button, and the
  median visit was about 8 seconds, mostly on phones. It was 13 identical text
  cards with payment steps above any benefit. It now opens with what the queue
  does, a picture of it mid-run and both prices, all on the first phone screen.
  The perks sit in three sections, `#links`, `#files` and `#tap`, and the plan
  buttons come back after the files section and at the end.
- **The watermark and file-name asks** land on `/pro#files`, not on the queue.
- **The hero line** names the habit from the third link of the day.
- **The queue takes 50 links.** A playlist import always returned up to 50, and at
  20 the other 30 rows were dropped on arrival.
- **The ZIP** splits by size (150 MB), not by count, and two posts that produce the
  same file name both keep their file. The second used to overwrite the first
  while both posts were marked saved.
- **Telegram post links** show Telegram's real reason. They were on the
  unsupported list, so the page said "This site isn't supported" over the
  server's answer (23 people in a week).
- **Arabic prices.** `$5` and `50$` stood side by side on one button.
- Search copy on the Twitter, Vimeo and home pages uses the words people type
  ("Twitter downloader", "Twitter to MP4", "convert a Vimeo link to MP4").

## Mistakes
- The first headline was "Supporters paste 50 links at once". Free visitors can
  paste a list too; the queue that saves it is the difference. The second, "They
  save themselves", was not true of photos and audio, which come as a ZIP. Check
  what the free path does before writing a contrast with it.
- Linking an ask to a section put people past the price, with the next button a
  screen and a half away. A deep link needs its own way forward.
- The Indonesian copy said "downloader". `seoSweep.test.ts` caught it: the page
  says "pengunduh".
- The hero test passed in every language while reading only English, because the
  dictionaries load on demand. A translation test must register them first.

## What worked
- Reading the visit length and the button presses before touching the layout.
- One script for the bad cases: five languages at 320 px, text doubled, motion
  off, the hero line at 128 links. It took under a minute.
- A reviewer who had only the screenshots found all four remaining defects.

## Rules
- `PRO_BENEFITS` is addressed by position (`PRO_GROUPS`, `PANEL_BENEFIT_INDEXES`):
  add a perk at the end, never in the middle.
- `fill()` isolates a price in Arabic. Never build one with a template string.
- The hero ask is never longer than the line it replaces, in any language.
- Check from 2027-01-07: `pro_cta_clicked` by surface (`hero_habit`,
  `pro_*_files`, `pro_*_end`) and plan presses per /pro visitor against 23 of 128.
