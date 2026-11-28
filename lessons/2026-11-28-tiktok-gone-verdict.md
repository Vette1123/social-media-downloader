# TikTok: a removed post gets a verdict, and the paste stops waiting for 6 s

## What

Issue #70 (37 events, 16 people in 7 days): TikTok ended `inconclusive` with "might be
blocking requests or the video is private", 22 of 46 at ~6000 ms. Two fixes:

- `downloadTikTok`, once the chain is spent, reads TikTok's link-crawler preview of the post
  and of a known-good control post. Post generic ("Visit TikTok to discover videos!") while
  the control is titled ("TikTok · <author>") throws `TIKTOK_POST_GONE`, code `unavailable`.
- `resolve()` ends the browser/server race the moment the server answers `unavailable`, instead
  of waiting for the browser's tikwm leg.

## Mistakes

- The suggested signal was oembed. Measured: `/oembed` answers 200 with the same title-less body
  for a live post, a fake id and a fake author. It cannot say "gone". Only a 400 for a non-numeric id.
- The browser-UA page (statusCode 10204 for gone) is not usable: a real post got a 1462-byte
  challenge page on the same request.
- The 6 s was not a server timeout. tikwm takes 16-19 s to say "Url parsing is failed" for a
  removed post; the browser leg is cut at TIKWM_TIMEOUT_MS = 6000 and the race waited for it
  even though the server had answered in about a second.
- This agent started in a worktree of the wrong repo (Reely); caught by `git remote -v`.

## What worked

- Same probe, three populations: 8 live posts (7 titled), 4 fabricated ids/authors (4 generic),
  and the one "live" feed post that was generic was also tikwm "Url parsing is failed". Agreement
  between two independent sources is the reliability evidence.
- A control post in the same request (lesson 2026-10-31): a blocked crawler reads generic for
  everything and then stays `inconclusive`.
- Red without the fix, green with it: `downloaderTikTokGone.test.ts`, and the `resolve.test.ts`
  case where tikwm never answers.

## Rules

- A third-party "not found" signal is measured against live posts, fakes, and a control before it
  becomes a verdict. A signal with no control turns an outage into "removed" for everybody.
- A race that waits for its slow leg wastes a fast definitive answer: settle on a verdict.
- Limits: private posts could not be probed (no private link available), so "removed or not
  public" is the honest wording; the Worker's egress was not measured, only a home connection.
