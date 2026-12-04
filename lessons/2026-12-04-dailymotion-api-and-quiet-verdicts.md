# Dailymotion asks its own API; a silent TikTok verdict now says why, 2026-12-04

## What

- Issue #113 (Dailymotion, `inconclusive`): 11 of 41 resolves in 7 days failed with "may be
  private". The reproduced video `xc04nhi` is public by Dailymotion's own API (published, not
  private, geo allow, embeddable). Both public Cobalt instances answer `tunnel` and stream
  0 bytes for it (#108 already moves past one empty instance; now both are empty), and Dailymotion
  had nothing behind Cobalt. Its media is HLS only (`qualities.auto` is one m3u8), which this
  deployment cannot save as a file.
- Fix: `tryDailymotion` runs after Cobalt and reads `api.dailymotion.com/video/<id>`.
  Published + embeddable gives the player (`embedUrl`, as for Vimeo). Private gives
  `DAILYMOTION_PRIVATE` (code `private`). A 404, unpublished or `access_error` gives
  `DAILYMOTION_GONE` (`unavailable`). An API that does not answer returns null and the old
  give-up stays. `link:probe` from this PC: `xc04nhi` resolves; a made-up id says "removed".
- Issue #70 (TikTok, reopened): no `unavailable` verdict since 2026-11-30 14:53. The 11-30
  refactor (17fa196) is behaviour-identical for TikTok, so the cause is outside our code: the 2019
  control post died, or TikTok retitled the crawler preview (`<title>TikTok · …`). Either way the
  control reads not-live and every verdict goes quiet. The guard forbids probing TikTok from this
  PC, so `previewGone` now logs `preview verdict: control not live` with both titles.

## Mistakes

- Defined a `pageTitle` helper next to the imported one from `htmlExtract`; typecheck caught the
  clash. Grep the imports before naming a helper.

## What worked

- The `unavailable` count by day: a verdict that stops on one date is a dead control or a
  retitled page, not a code path.

## Rules

- A check that compares against one live control needs a log line on the quiet branch, or its
  death is invisible.
- Re-check 2026-12-05: Workers Logs `preview verdict` lines name the control's title. Retitled →
  update `tiktokPreviewIsLive`; dead → pick a new control post. Then close #70.
