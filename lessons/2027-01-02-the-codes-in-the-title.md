# The codes in the title (2027-01-02)

## What
- Pinterest titles showed emoji as `&#129321;`: 482 results, 49 people in 30 days. The pin widget sends HTML text and
  we never decoded it. Same for the author: the widget names it `full_name`, we read `username`, so every pin read
  from the widget was by "Pinterest".
- Titles from unlisted sites showed `&egrave;`, `&comma;`, `&ndash;`: 66 results, 12 people. `decodeEntities` knew six
  names. It now reads the letters with marks by one rule, and the punctuation that turned up.
- `/api/download` answers that arrive cut short with status 200 are treated as a dropped connection: asked again once,
  silently. They used to be an error filed as ours (1 person; their second tap worked in 130 ms).

## Mistakes
- The widget test used fields the widget does not send (`username`, `grid_title`), so it was green while every real
  author was wrong. Five real pins, none has either field.
- The old comment in `htmlExtract.ts` called an undecoded code "a cosmetic artifact in a title". It also went into the
  saved file's name, as `129321`.
- The decoder threw on a number outside Unicode (`&#99999999;`), and one such title would have failed the download.
- The first push did not deploy: 0.6 KiB of letters took the Worker to 200.2 KiB, over CI's 200. `cf:build` does not
  measure that. The push before had already gone from 197.4 to 199.5 KiB and nobody looked. The live site stayed on
  the version before.

## What worked
- Cutting what the Worker can never use instead of raising the limit: the yt-dlp module (now a stub with the same
  answer) and the site config the Telegram bot read one address from. 200.2 to 194.6 KiB.
- Reading the live check's output, not only its status codes: the codes were in a line that said 200.
- `content_title` in PostHog, searched for `&…;`, gave the platforms and the exact list of missing codes.

## Rules
- `pnpm cf:size` before a push that adds Worker code, next to `cf:build`.
- A fixture for someone else's API is copied from a real answer, not written from what the code reads.
- After touching a title, count leftovers: `match(content_title, '&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);')`. Look again
  2027-01-09; expect 0.
