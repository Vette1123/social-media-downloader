# The recipe save was a stub the preview never saw

## What

On `SCRAPE_SITE_RULES` hosts the preview played and the download saved a 642 KB
placeholder instead of the video (63 MB), reported as a success.

The preview reads our `/api/video` proxy. The save read `directVideoUrl` in the
browser. The CDN now redirects any request with `Sec-Fetch-Site: cross-site` to a
placeholder that carries `Access-Control-Allow-Origin: *`, so the page could read
it. A page cannot remove `Sec-Fetch-*`. Both recipe URL forms (player API and
`/dload/` ladder) and both client paths (fetch, hidden iframe) got the stub.

Recipe URLs now have no direct form: the save uses the proxy the preview uses.
`directBrowser` and the unverified `hcap` answer are gone. The proxies refuse a
page type (415), and the caches read an expiry stamped in the path.

## Mistakes

- An unfinished draft blamed an IP-bound signature and had a short-body detector
  with re-resolve wired through the client. One request from another address with
  no `Sec-Fetch-*` returned the full file, so the theory was wrong.
- `referrerPolicy: 'no-referrer'` (2026-09-22) was trusted without rechecking; the
  CDN has since added the `Sec-Fetch-*` check.
- `directIsAttachment` was assumed for every recipe URL. The player API's file
  carries no `Content-Disposition` at all.
- PostHog counted the stubs as `download_completed`, so nothing alerted. The tell
  was "direct" video saves finishing in 330 to 1200 ms.

## What worked

- Same URL, one header changed at a time.
- Diffing the working surface (preview) against the broken one (save) first.

## Rules

- A probe that stands in for a browser sends `Origin` and `Sec-Fetch-*`.
- Open CORS plus 200 is not proof of the right file. Compare the length.
