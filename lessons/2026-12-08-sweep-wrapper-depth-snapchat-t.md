# Sweep: Google wrappers in depth, Snapchat /t/ followed

## What

- **#73 recurred** (`google.com www|/*?url&gsessionid`, 4 failures on 2026-12-07, after the
  any-path fix). The event's `link` is the unwrapped url, so the unwrap really failed. `url` is
  not a route word, so `/url` itself shapes as `/*`; these are plain `/url?url=…` wrappers whose
  value is not an http(s) link once decoded. `unwrapRedirect` now decodes a twice-encoded target
  and unwraps up to 3 nested wrappers. A wrapper that still does not unwrap sends
  `wrapped: empty|relative|scheme:<x>|text|web` on `resolve_failed`, the kind and never the value.
- **#124/#125**: `snapchat.com/t/<code>` failed 9/9 on 6–7 Dec as `inconclusive`, with nothing
  logged about where the code pointed. A `/t/` code is now a short link: followed once, so the
  extractors see the post (a real Spotlight post resolves in 2.8 s through `link:probe`), and a
  miss records `landed`.

## Mistakes

- The first probe used a Spotlight id I made up; its FAIL proved nothing. The real post came
  from one fetch of the public Spotlight page.
- Neither fix is proven on a real failing link: PostHog keeps no URL, and no public `/t/` code
  was found. Both ship with the field that will name the cause if they recur, so a third guess
  is never needed.

## What worked

- Checking which url the event's `link` holds (unwrapped, `resolve.ts:117`) before calling it a
  routing bug. A wrapper that unwrapped to a no-video site would have been expected, not a fault.

## Rules

- A failure event for a link we transform (unwrap, expand) carries what the transform saw.
  A shape key alone cost #73 two guesses.
