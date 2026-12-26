# Reddit: a post nobody can open says so, and the page names photos and GIFs

## What

- **A Reddit link with no public post behind it** (#160) answers "Reddit has no public post at this link"
  instead of a list of guesses. The mirror answers such a link with 200, no card and the line "Failed to get
  data from Reddit": 693 bytes, the same for a visitor's link and for an invented post id. It is a strong hint
  and no proof, because the mirror having a bad minute reads the same. So the verdict is held, every later source
  is still asked, and it is said only when none has the post.
- **The Reddit page names photos, galleries and GIFs** in its description, a card heading, the feature list and a
  question, in five languages. They have downloaded since 26 Dec, and in 28 days Google showed the page
  for no photo or GIF search at all. The title and heading are unchanged: they lead with the phrase it ranks for.
- **Issues read against the deploy time.** #161 (`/s/` links): the three failures since the 26 Dec deploy are
  text or link posts, told so. #125 (`/t/` links): the last vague one was on 25 Dec; the five since are deleted
  Spotlights, told so.

## Measured, no change made

- 95 of 95 built pages: no duplicate title, description or heading, no dead internal link, no image without `alt`,
  every JSON-LD block parses, at least 19 internal links to each.
- "pinterest thumbnail downloader", 46 impressions at 6.6 with no click: 39 on desktop, from five countries. A
  rank tracker again (`2026-12-19-pinterest-recheck-two-day-spike.md`), so that page stays as it is.
- 92 of 95 pages indexed. The three others (`/telegram-downloader`, `/es/` and `/pt/dailymotion-downloader`) were
  requested on 17 and 23 Dec.
- Home, X, Facebook, Vimeo, Snapchat, TikTok, Dailymotion, Threads and `/video-downloader` are under a dated
  re-check. No copy touched there.
- Threads since the deploy: two failures, both `/share/` links, against four successes. Too few to act on.

## Mistakes

- The first red run of the Reddit test proved little: the new constant did not exist yet, so
  `toThrow(undefined)` accepted any error. Take out only the behaviour, keep the names, and run red again.
- The first version of the copy test read a localized page by slug from an array, so it was red in four languages
  for the wrong reason. It turned up only because the test stayed red after the copy was in.
- I added a sixth question where `platformFaq.test.ts` allows five; the copy tests I ran by hand did not include it,
  the full suite did. The HD question made room: the heading, the description and two cards already say it.
- A direct request to a Threads page to test a post id was blocked by the PC's social-site guard, rightly. The
  Worker log and PostHog had enough to decide.
- `curl` on our own sitemap gets the firewall's challenge page and an empty list, not an error. Read `out/`, or
  use the first-party user agent of `seo-verify.mjs`.

## What worked

- Asking the mirror for an invented post id: one request matched the visitor's 693 bytes and named the cause.
- Splitting every failure at the deploy time before opening an extractor: two of three open issues were done.

## Rules

- A failure count that spans a deploy is two counts. Read only the part after it.
- When an extractor starts to save a new kind of post, its page says so in the same commit.
- Re-check `/reddit-video-downloader` from 2027-01-15: `pnpm seo:gsc --split 2026-12-27 --page reddit-video-downloader`,
  for queries with photo, image, gallery or gif.
