# An empty Cobalt tunnel ended the search

## What

- Platform monitor red since 2026-11-30 17:21 UTC: Dailymotion answered 422. `co.otomir23.me` hands
  out a tunnel of 0 bytes for Dailymotion; `cobaltapi.cjs.nz` serves the whole file (20 MB read).
  `tryCobaltInstances` now takes an `accept` check, so `tryStreamingCobalt` asks the next instance
  when a tunnel does not stream. `pnpm link:probe` 0/2 before, 2/2 after.
- #106 (X `/i/*/*`) and #107 (TikTok `/*/*`): every event predates dfb8831 (06:34 UTC, 30 Nov), and
  neither shape is a post. `linkShape` now names TikTok's page words (music, tag, shop...), so a
  real gap can be told from a sound or a shop page.
- The 2026-12-01 title re-check: home 6.9 (18 Nov) to 5.5 (29 Nov), "social media video downloader"
  7.3 to 5.0, "social media downloader" 4.8 to 3.2. Recovering unaided, so no title changed.

## Mistakes

- 17fa196 refused the empty tunnel and stopped there, so a 0-byte file became a 422. Its test
  mocked `tryCobaltInstances` whole and could not see that a second instance was never asked.
- The smoke check accepted a resolve with no bytes ("dailymotion's behaviour, not ours"). It was
  green while downloads were empty. An exemption like that hides the fault it describes.
- Nearly built an HLS reader for Dailymotion before asking the second instance.

## What worked

- The platform monitor's strict mode, and reading each instance's tunnel by hand.

## Rules

- Refusing a source means asking the next one. Validate inside the loop, not after it.
- A mock of the whole chain cannot test the chain's order.
