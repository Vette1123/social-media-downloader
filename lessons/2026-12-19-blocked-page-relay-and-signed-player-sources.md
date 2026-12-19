# Blocked pages recover through the relay, and signed player sources need their token

## What

A public watch page that answered Cloudflare Worker egress with 403/451 was written off even though the signed page relay already existed for walled 200 pages. `tryPageScrape` now falls through to the relay when the direct response is non-OK and no recipe resolves, and a relay-derived candidate is probed before it is returned. Production now returns `200 success=true` and a 206 MP4 stream for pages that previously ended 422.

A second page advertised an unsigned `contentUrl` in JSON-LD near byte 7,700 while its inline player config shipped `{ src, k }` objects near byte 83,000, above the 64 KB fast window. The player appends `?h=<k>`; the bare URL answers 403. The extractor now pairs `src` with its `k` token, removes the unsigned duplicate of the same path, and scores the tokenized source above structured metadata. Because the fast window already held a JSON-LD candidate, the wide sweep still has to run when signed sources are present.

## Mistakes

- Treated a non-OK page response as final. Worker egress blocks return 403/451 while the relay sees the same public page as 200, so relay fallback belongs on failure as much as after an empty walled page.
- Trusted a relayed page's media URL without probing it. Relayed markup is only as good as the URL it advertises; an unprobed candidate can name a 403 or an HTML page.
- Let an early structured metadata URL end the search. A bare `contentUrl` looked valid but was unsigned; the playable token lived with the player config past the fast window.
- Assumed a bare media URL from metadata was the final file. The player added `?h=<k>` from a paired field; without that token the CDN refuses the request.
- Missed that the fast-window candidate was not weak by the existing check, so the wide scan never ran. Signed player objects are a separate signal from weak manifest/preview candidates.
- Tried to delete the scratch Worker with the repo's `.env` API token and got "Worker does not exist" while the URL still answered. The Worker belonged to a different account's OAuth login; wrangler run from the scratch directory (with no `.env`) used that account and deleted it.

## What worked

- Regression tests for signed `{ src, k }` extraction past the fast window, query-preserving token joining, removing an unsigned duplicate, and non-OK direct recovery through the relay with a media probe.
- Production verification called the deployed `/api/download`, received a relative proxy URL, prefixed the origin, and fetched a 206 MP4 with `ftyp` magic bytes for a relay-recovered page and a tokenized player source.
- Checking a second host's public API showed it publishes only an HLS master playlist and TS segments (`media=hls4A`); with no ffmpeg on the Worker, muxing stays out of scope. Another host's public page still answered 403 to both relay and Worker, and one returned a CAPTCHA form.

## Rules

- Any page fetch can be blocked at egress regardless of status code; try the external relay on non-OK responses too, after any recipe resolver.
- Probe relay-derived media before returning it, and carry the probe's byte size into the result.
- A signed player source must be paired with its token field; drop unsigned duplicates of the same path and rank the signed candidate above structured metadata.
- A fast-window metadata hit is not a reason to skip scanning for signed player sources.
- Clean up scratch Workers with the account credentials that deployed them; run wrangler from a directory without `.env` when the repo token points at a different account.
- Do not build HLS muxing for one host when the Worker has no ffmpeg; only ship progressive media paths the runtime can serve.
