# Google's redirect wrapper lives on any path, not just /url

## What

- posthog-watch #83 (`google.com www|/*?url` in `generic`, 2 people in 3 days) reopened after
  the scheme-less fix. `REDIRECT_WRAPPERS` matched Google only on the exact path `/url`, but the
  shape key `/*` means any path: `/imgres?url=`, `/amp/s/…?url=`, `/search?q=https…`.
- The Google entries now match every path and read `url` then `q`; a wrapped http(s) link is
  unwrapped in `unwrapRedirect` (shared by `extractLink` and `resolve`) before detection.
  A Google link with no wrapped web link routes as before.

## Mistakes

- The first fix read the example in the issue (`/url?...`) as the whole shape and pinned only
  that path. The shape key's `/*` was the spec; the example was one member of it.

## What worked

- Reproducing from the shape key with other paths: red on `/imgres`, green with the path
  widened. The existing javascript:/ordinary-query tests held the safety edge.

## Rules

- Read a PostHog shape key literally (`/*` is any path) and test two members of it, not the
  one example in the issue body.
