# Instagram sound links, a package refresh, and a log line that says whose clip it is

## What
Three leftovers from the same day's Instagram work.

- `instagram.com/reels/audio/<id>` is a sound's page. The shortcode parser read "audio" as a post
  code, so we asked Instagram for a post called "audio" and told the visitor it was private or
  deleted. It now gets its own advice ("That is an Instagram sound, not a post") in five languages,
  on the page before any request and from the server, which also covers a `/share/` link that lands
  on a sound.
- An `EmptyPost` thrown outside the method loop was answered with a 500, which files a visitor's link
  as a Worker crash. TikTok's "opens a profile, a sound or a LIVE" had this since it shipped. The
  shared `resolveFailure` now answers 422 by the class name.
- Ten packages updated, among them next 16.5.3, TypeScript 7.1.2, oxlint 1.99 and posthog-js
  1.467. The Worker is 171 KiB against the 200 KiB gate.
- A page with a cover and no clip (3 posts in a day) now logs what the first video list after the
  post holds and how many posts come before it. An answer whose cover carries another post's id is
  logged too.

Settled without a change:

| Question | Answer |
|---|---|
| 30 posts in a day whose page does not name them | A made-up code gets the same page (485 KB, no `og:title`), so "private or deleted" stands. 7 of the 30 did not end in a failure |
| Rage clicks on the link box (104 in 14 days) | 72 were followed by a submitted link, on average 8 s later. People selecting the old link, not a stuck box |
| Dead clicks with no text | Taps on the page or card background |

## Mistakes
- "video_versions present" in our own log line meant the words appear anywhere in 730 KB. I read it
  as "this post has a clip we failed to parse" and called it a likely parser miss. Two of the three
  posts were answered by the fallback, and the line could not say which post the words belonged to.
- `instagramCsrf` had no caller since `a29ebe77` removed the extractor that sent the header. Two
  tests kept calling it, so it looked used. oxlint 1.99 found it.
- The first push fixed the sound link only in the page's own check. Asking the live API once showed
  the old "private" answer still there for every other caller and for share links.
- The second push copied TikTok's `EmptyPost` throw and its test. That test checked the message and
  the failure code, never the HTTP status, so both answered 500. The live probe printed it.
- I wrote a script to ask our own live site for four reels. The social-pace guard blocks any
  scripted request built around Instagram links, and it is right to: each one still costs an
  Instagram request. Visitors' own requests answer the same question through the log.

## What worked
- Probing one made-up code as a control, once, settled what the uniform page means.
- Reading what follows a rage click before planning a fix for it.

## Rules
- A log clue says where it looked. "Present" without a position is not evidence about one post.
- A link refused in the page is refused in the server too: share links and API callers skip the page.
- A new refusal is tested through `resolveFailure`, status included, not only by its message.
- Private code that only a test calls is dead. Delete both.
- Next: after a day of traffic, `pnpm cf:logs "carries another id" --days 1` and
  `pnpm cf:logs "poster only" --days 1`. A neighbour's clip means the parser needs a tighter anchor.
