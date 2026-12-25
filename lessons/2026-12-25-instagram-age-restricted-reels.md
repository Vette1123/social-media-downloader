# The reel that was up, public and age-restricted (2026-12-25)

## What

A reel failed with "private, age- or region-restricted, or has been deleted". Instagram
answered 200 with a 583 KB page that named the post. `if_not_gated_logged_out` held nothing, and
`gating_ruling` was titled "Age-restricted content". Instagram shows such a post only to
people who are logged in, so no login-free route has the video.

- The page's ruling is now read (`instagramGate`). An age limit gets the existing
  "Age-restricted content" message; any other limit gets "Instagram shows this one only to
  logged-in people", in five languages.
- `pnpm cf:logs "og:title"` lists every page without a clip: the limit, the private flag and
  the field NAMES after the post id, never a value of the author's.
- On 2026-12-24, 155 posts had this shape (post named, no video). The two seen since the log
  changed both carry a ruling. Another 233 posts were not named in the page at all.

## Mistakes

- `avpt` links looked like 0 successes against 45 failures. `resolve_succeeded` never records
  `shape`, so that zero means nothing. Check that both events carry a field before comparing.
- Wrote a new message in five languages before knowing the limit's name. The app already had
  one titled exactly "Age-restricted content". Log the value first, then write the copy.

## What worked

- Letting production describe the page it had already fetched, instead of sending scripted
  requests to Instagram. One control reel on the same live site showed reels work in general.

## Rules

- A page that names the post but carries no media has a reason in it. Log the field names
  around the post id before guessing at a cause.
- Do not look for a way around an age limit. Say it is one.
