# A stream manifest masked the progressive file deeper in the page

## What

Generic page extraction stopped after the 64 KB fast window whenever it found any usable media URL. Some players place an HLS manifest near the top and the plain progressive `<video>` source far below the fast window (measured at byte 255,665). The manifest therefore became the returned candidate, and callers correctly rejected it as a stream instead of downloading a file.

The extractor now treats a manifest-only fast-window result as unfinished: it runs the full scan, and a progressive candidate always outranks a stream even when the manifest URL advertises a higher resolution. This resolves the page shape through the existing generic path.

Also, Telegram's embed renders a blurred placeholder `<video>` and the normal player `<video>` with the same CDN URL. The parser now deduplicates video URLs so a single clip resolves as one file instead of a two-item gallery.

## Mistakes

- Treated "the fast window found something" as "the page has nothing better". A stream is not an answer the caller can save, so it should not stop the search.
- Ranked candidates by URL resolution hints before usefulness: a 1080p manifest could beat a 480p progressive file even though only the file is downloadable.
- Indexed thumbnails against raw tag order while collecting video URLs; duplicate tags broke that pairing and turned one clip into an album.

## What worked

- Live page inspection showed the manifest and progressive source positions and confirmed the progressive URL served bytes with the page as Referer.
- Regression tests cover progressive-over-manifest ranking, the wide-window sweep when the fast window yields only a manifest, and Telegram duplicate-tag deduping.
- Live probes verified both a single-clip Telegram post and two page variants after the change.

## Rules

- A manifest-only fast-window hit is not permission to skip the wide scan.
- Any progressive file outranks an HLS/DASH manifest regardless of advertised resolution.
- Dedupe media URLs inside embed parsers before treating them as album items.
