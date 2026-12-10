# Instagram MP3 waited on Cobalt; sweep of 10 Dec

## What

- **Owner: "instagram takes so much time to be downloaded".** PostHog, 14 days, humans: Instagram
  video resolves in 1.3 s median and its file transfer is the fastest of the big four (2.27 MB/s
  median). Instagram MP3 was the slowest resolve on the site: 5.4 s median, 7.0 s p90.
- Cause: `downloadAudio` asked Cobalt's audio tunnel first for every platform. Both public
  instances answer 400 for Instagram, which cost ~6 s before the Instagram extractor had a turn.
  `VIDEO_FIRST_AUDIO` (Instagram, Facebook) now runs the video chain first, Cobalt kept last
  inside it. Measured with `DEPLOY_TARGET=cloudflare pnpm link:probe --audio`, same reels:
  Instagram 7.6 s / 6.9 s → 1.4 s / 1.0 s; Facebook 1.8 s (Cobalt, filename as title) → 0.5 s.
- **#128 (Instagram MP3 fails 53%)**: every failure was "Could not extract audio", code
  `inconclusive`, while the same week's Instagram video failures were coded `private` (152) and
  `rate_limited` (64). The MP3 fallback swallowed the video chain's verdict. On the video-first
  path the verdict now reaches the visitor, so #128's count stops charging private posts and
  rate limits to us.
- PostHog 01a255c6 `AbortError: PostHog request timed out after 3000ms`: posthog-js's own
  transport timeout (its bundle builds the string), dropped in `analyticsNoise.ts`, suppressed.
- Platform monitor red on 8 Dec: Instagram 422 rate-limit on the Worker; green again 9 Dec.
- README: status badges, contents line, platform headings link to their landing pages, the
  "no tracking" claim narrowed to what is true (PostHog runs), self-hosting grants folded.

## Mistakes

- The first timing probe ran with yt-dlp available locally, so "after" read 4 s and the titles
  came back as yt-dlp's "Video by …". `nativeMediaAvailable()` is off on the Worker; measure with
  `DEPLOY_TARGET=cloudflare` or the numbers describe a host we do not run.
- Entering a worktree in the main session confined every subagent's shell to it: both read-only
  sweep agents were blocked after three commands. Start sweep agents before `EnterWorktree`.

## Rules

- Before reordering a chain, compare the format's resolve time against the same platform's video
  time in PostHog; a gap that size is a source ordering problem, not a network one.
- A fallback that catches an error must not replace a definite verdict with a generic one; the
  failure code is what `posthog:watch` charges to us.
- Still open, asked of the owner: a private or rate-limited Instagram post takes 8.8-9.3 s to say
  so, waiting on Cobalt's 400s inside the race. Resolve events do not record which source won, so
  Cobalt's rescue rate on Instagram is unknown; record it before cutting it.
