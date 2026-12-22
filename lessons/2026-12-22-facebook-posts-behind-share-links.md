# Facebook share links that open a post

## What

- About 200 Facebook `/share/` links in 14 days ended as "private". Public ones resolve
  from the live Worker. What failed is where they land: over the same days group posts
  failed 47 times before the 12-19 group fix and 2 after, while `story.php` failed 38 and
  4, and `/<page>/posts/` 8 and 0.
- The group path now covers `/<page>/posts/`, `story.php` and `permalink.php` too.
- A share link that opens a profile or a page says that, after one request, and files as
  `declined`.
- A post that names no video logs what Facebook served (status, size, `og:type`), so the
  next refusal can be explained from the logs.
- New `pnpm cf:logs <text>` searches the Worker's logs. `pnpm link:probe --live` asks the
  deployed site past its cache.

## Mistakes

- The refusals were not logged, so the cause had to be worked out from landing shapes.
- The first version assumed a page's post carries the same field as a group's. Live, 0 of 6
  resolved. The new log line showed why within a minute: five are walled (377 KB, no
  `og:type`), and one is typed `video.other` without that field. The id now also comes
  from the post's own `og:` tags, only when Facebook types the post as a video.
- That one video is found now and still not served: the embed player and Cobalt both refuse
  it. So 0 of these 6 resolve, and none of the six has a route left that needs no login.
  Don't try them again; wait for a post that logs something new.

## What worked

- Splitting the failures by the address the link lands on, and by the date of an earlier
  fix.

## Rules

- Every refusal logs what the platform served.
- A fix for one shape of a post link is tried on its other shapes the same day.
- Facebook links are probed through our own site, never from this PC.
