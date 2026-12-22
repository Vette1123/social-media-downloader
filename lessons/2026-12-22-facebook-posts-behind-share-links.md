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
- The page Facebook serves for a page's post was never seen before writing this. If the
  new log line shows another shape, `facebookPostVideoId` is the place to change.

## What worked

- Splitting the failures by the address the link lands on, and by the date of an earlier
  fix.

## Rules

- Every refusal logs what the platform served.
- A fix for one shape of a post link is tried on its other shapes the same day.
- Facebook links are probed through our own site, never from this PC.
