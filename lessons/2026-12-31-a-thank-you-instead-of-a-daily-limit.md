# A thank-you instead of a daily limit

## What

The owner asked about a daily download limit for free users. The numbers said no: a script never
sees a limit on the page, a refusal inside the Worker still spends one of the 100,000 daily
requests, and the 180 of 2,236 people who pass ten downloads in a day make half of all downloads
on those days. What shipped instead blocks nobody.

- Every tenth link of the day (10, 20, 30) ends the result card with one line: the count, that it
  was all free, and a link to support the site. `thanksCount` in `src/lib/proSignals.ts` decides when
  the result lands, `ProNudge` with `tone='row'` draws it, and its id is `tenth-link`.
- The card under the app cards is unchanged on links 1, 3, 6 and 9. On 30, 60 and so on it stays
  quiet, so one result never carries two asks.
- `pnpm cls:flow --shots <dir> --resolves 10` now fails when a result carries two asks, and
  `--text 200` shoots it for a reader who doubled the text size.
- Picking a quality or format on the result card no longer counts as another link (reopening one
  from Recent still does). It had since the counter was written,
  so every "N links today" on the site ran high for people who switch to MP3 or Data saver.

## Mistakes

- **I told the owner only a small support line existed. There was already a card**, on links 1, 3,
  6, 9 and 12. I had read the header line and not the result area before answering.
- **The first idea was to put the new message where that card is.** Of 131 people it was mounted
  for, 22 saw it. A new sentence in a place nobody scrolls to would have changed nothing.
- **"You've saved 10 today" was the wording I promised, and it would have been false.** The counter
  counts links that resolved, not files saved, so the line says "links today".
- **The first version followed the day's count, not the result.** Changing the quality on the tenth
  link made it eleven and the line vanished from the card in use; on the ninth it appeared a link
  early; a paste of three from eight jumped over the tenth. 2,745 green tests and eight good
  screenshots said nothing. The code review found it, and a browser run on the old build showed it.
- **The first screenshots had the close icon 14px short of the card's edge.** The other tones have
  padding of their own, a row has none. Only a picture showed it.
- **Two screenshot runs died on "Cannot navigate to invalid URL".** Git Bash turns `/ar` into a
  Windows path. Set `MSYS_NO_PATHCONV=1` before passing `--routes`.

## What worked

- Asking how many people SAW each message, not how many were sent it, before choosing the place.
- Reusing `ProNudge`: dismissal, tracking and hiding from supporters came with it.

## Rules

- A message about a result is decided once, when the result lands, and kept with it. Reading a live
  counter at render time lets any later change to the counter move the card.
- Judge `tenth-link` by `nudge_seen` and clicks on `nudge_tenth-link`, never by
  `pro_nudge_shown`, which only says it was mounted. First look 2027-01-14, two weeks in.
- In the 2027-01-04 comparison, `links-today` is due a little less often from 31 Dec: compare clicks
  per person who saw it, not totals.
- Support copy says what the money pays for. It never says or hints that paying gets more
  downloads.
- Before saying what the site shows a visitor, open the result area, not only the header.
