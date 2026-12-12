# Snapchat Spotlight failures: a 404 named, and a Snap share that returned the wrong video

## What

- 15 `snapchat.com/spotlight/<id>?share_id&locale` (and `/@user/spotlight/<id>`) failures in 14 days ended as "may be private, region-locked...". Measured 2026-12-12 with a browser user agent: a live Spotlight (308 to `/@user/spotlight/<id>`) answers 200 with `og:video`, `og:video:secure_url` and `contentUrl`, and `extractMediaFromHtml` reads it correctly; the CDN file serves 206 `video/mp4`. A Spotlight id that does not exist answers **404** with a 240 KB shell and no media. The extractor treated that like any failed page. It now throws `SNAPCHAT_SPOTLIGHT_GONE` (`unavailable`, expected).
- `snapchat.com/@user/<id>?invite_id&sid&share_id` (the two live `/t/` landings): for an id that is not a Spotlight the page is the creator's profile (200, 15 `VideoObject` entries that are other Spotlights, `og:title` "View this Snap from X"). Run through the scraper it returned the profile's FIRST Spotlight, a wrong video. It now throws `SNAPCHAT_SNAP_SHARE` (`unsupported`) before any fetch.

## Mistakes

- The Spotlight media path works from a home IP, so the failures are not a parser gap for live posts. Whether the daily failures are all deleted posts is inferred (404 is the only failing shape found), not proven; the Worker's datacenter IP may be served a different page. Check the new `unavailable` count against the old `inconclusive` count after deploy.
- No real `/@user/<id>` Snap-share id was available; the shape was reproduced by putting a Spotlight id in that position, which Snapchat renders as the profile. A real story-share id may behave differently.
- A temporary probe test printing with `console.log` showed nothing (vitest swallows it here); write to a file instead.

## What worked

- Fetching the page and running the real `extractMediaFromHtml` on it separated "parser cannot read it" from "page has nothing".
- Stubbing global `fetch` with trimmed pages drives `downloadVideo` through the real chain; both new tests fail 5 s (generic give-up) without the fix.

## Rules

- A page answering 404 for a post URL is a verdict; say it instead of running the generic chain.
- A page that is a profile must never feed a media scorer: its other entries look like the post.

- The first version put the "deleted" throw before the status check, so every
  Spotlight, live ones included, failed as deleted. Its tests covered only the
  404 and the Snap share, never a 200 that should still download. A guard that
  ends a path needs a test of the case it must let through. `still downloads a
  live Spotlight` now pins it.
