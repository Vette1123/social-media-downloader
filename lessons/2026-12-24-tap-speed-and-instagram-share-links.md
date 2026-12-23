# The slow tap, and share links called private (2026-12-24)

## What
A sweep of PostHog, Cloudflare, GitHub and Search Console. Error board, GitHub,
CI and edge health were clean, 92 of 95 pages indexed. What was broken:

- **Tap response**, the failing Core Web Vital (Android Chrome p75 344 ms). Three
  causes, all in the frame a tap waits for:
  - hover shadows and lifts, which a phone starts on tap;
  - a loading card of 13 pulsing layers mounted in the same frame;
  - Next's router prefetching three pages the moment the paste box or button was
    touched.
  Download tap at 4x throttle: 104–120 ms before, 64–72 ms after. Focusing the
  paste box at 6x: 72 ms before, 56 ms after.
- **Instagram `/share/` links**: 32 people, 94 tries in a week, all told "private".
  `/share/reel/<code>` was read as a post id, and a share page that names no post
  was read as a refusal. We now ask a second way, and say "could not read" when
  neither answer names a post.
- **Links pasted without `https://`** threw "invalid URL" in the Worker.
- **Twitch app links** (`/<channel>/v/<id>`) were not seen as videos.

## Mistakes
- Blamed our analytics for script running inside the tap, and told the owner so.
  The profile showed a chunk name, not a caller. It was Next's router prefetch.
  Read the request list before naming a cause.
- Showing the loading card one frame late looked safe because every screenshot was
  of a FIRST download. On a second one the old result left before the card came,
  and the page collapsed by 844 px and jumped back. A reviewer reading the code
  found it. No layout check could: shifts inside 500 ms of a tap are not scored.
- The first repair read `state` inside the submit handler. "Paste anywhere"
  subscribes once and holds the first render's state, so it stayed broken there.
  The flag now comes from the reducer.
- The first hover test named three selectors, so it passed with four others still
  open to touch. It now fails on any hover rule without a pointer check.
- Shell traps: Git Bash rewrites arguments that start with `/` (`/ar`), so set
  `MSYS_NO_PATHCONV=1`. A background wrapper reported exit 0 while all four runs in
  it had crashed: print each run's own exit code. Four Chromes at once made a
  passing page fail.

## What worked
- Serving the old build next to the new one, same script, same machine. Every
  number above is a pair.
- `inp:flow` with real touch events and a list of what was requested between the
  tap and the download. It fails on the old build by naming the prefetched pages.
- Counting page height per frame, which sees what the layout score excuses.

## Rules
- Every `:hover` rule sits inside `@media (hover: hover) and (pointer: fine)`.
- Delay a loading state only when the space it fills is empty.
- Nothing is prefetched inside a tap: `WARM_DELAY_MS` in `lib/warmPrefetch.ts`.
- A platform page that names no post is "could not read", never "private".
- Check: field INP in PostHog from 2026-12-31. `pnpm cf:logs`, text "instagram
  share link", shows what Instagram answers the second request.
