# A stream manifest masked the progressive file deeper in the page

## What

Generic page extraction stopped after the 64 KB fast window whenever it found any usable media URL. Some players place an HLS manifest near the top, a grid of preview `.t.mp4` thumbnails inside the fast window, and the real progressive `<video>` source far below it (measured around byte 240,000-262,000). The manifest or preview therefore became the returned candidate, and callers rejected the manifest or probed a preview instead of saving the real file.

The extractor now treats a fast-window result as unfinished when it is either a manifest or a preview-looking URL: it runs the full scan, and a progressive candidate outranks a stream even when the manifest URL advertises a higher resolution. The full-scan cap is 384 KB because the real player source starts around byte 242,000-262,000 and the long pages extend past 400 KB; a 256 KB cap truncated the player tag on the longer pages. This resolves the page shape through the existing generic path.

Also, Telegram's embed renders a blurred placeholder `<video>` and the normal player `<video>` with the same CDN URL. The parser now deduplicates video URLs so a single clip resolves as one file instead of a two-item gallery.

## Mistakes

- Treated "the fast window found something" as "the page has nothing better". A stream is not an answer the caller can save, so it should not stop the search.
- After preferring progressive files, treated any `.mp4` in the fast window as the answer - including a preview clip explicitly marked as a thumbnail - so the wide sweep never ran.
- Ranked candidates by URL resolution hints before usefulness: a 1080p manifest could beat a 480p progressive file even though only the file is downloadable.
- Indexed thumbnails against raw tag order while collecting video URLs; duplicate tags broke that pairing and turned one clip into an album.
- Trusted a local resolver probe as proof the in-Worker scraper worked. The local runtime has a native extractor fallback that can resolve the link even when page extraction returned a preview; test the extractor directly on live HTML and check the deployed endpoint.

## What worked

- Live page inspection showed the manifest, preview thumbnail, and real player source positions, and confirmed the real file served bytes with the page as Referer.
- Regression tests cover progressive-over-manifest ranking, the wide-window sweep when the fast window yields only a manifest or a preview, and Telegram duplicate-tag deduping.
- Direct extraction checks on live HTML plus a deployed `/api/download` check verified the real file is selected end to end.

## Rules

- A fast-window hit that is a manifest or preview-looking URL is not permission to skip the wide scan.
- Any progressive file outranks an HLS/DASH manifest regardless of advertised resolution, but a preview candidate must still trigger the wide scan.
- Set the full-scan cap from the measured player-source offset with headroom, not from a single earlier page.
- Dedupe media URLs inside embed parsers before treating them as album items.
- Local resolver proof is not deploy proof when native fallbacks exist.
