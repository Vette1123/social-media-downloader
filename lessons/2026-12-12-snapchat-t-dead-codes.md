# Snapchat /t/ share codes: dead codes named, landings recorded

## What

- **#125/#133 (and #124)**: `snapchat.com/t/*` was 28 of 32 Snapchat failures in 7 days to 2026-12-11 (22 `inconclusive`, 6 `unsupported`; the rest were Spotlight links). `landed` was empty on all of them, three days after the 2026-12-08 fix promised it.
- Why it was empty: `downloadVideo` followed the code and recursed, but only the Facebook path wrapped its give-up in `landedFailure`. The Snapchat give-up came from the generic extractor and kept no landing.
- A made-up code answers `404` with no redirect (checked with a browser user agent). A code that does not redirect now ends with `SNAPCHAT_SHARE_GONE` (`unavailable`, an expected code the watch ignores) instead of a Cobalt/page-scrape run that finished on a "may be private" guess.
- A code that does redirect and still fails now throws `landedFailure`, so `resolve_failed` carries `landed` as a shape.

## Mistakes

- The 2026-12-08 lesson called the `landed` field shipped. No query checked that a Snapchat failure ever carried it; 0 of 28 did. Check the new field on a real event the same day.
- No real `/t/` code was available (PostHog keeps no URL, none is public), so the 404 verdict is reasoned from a fake code, not a failing user link. If real dead codes answer something else, `landed` will say so.
- A 404 from a datacenter IP could in theory also hit a live code. That case still ends as a failure, as before, only with a different message.

## What worked

- Grouping `resolve_failed` by code, `landed` and shape: the empty `landed` column was the finding.
- Mocking `followRedirect` instead of the network: the verdict is a branch on status, so the test needs only the status.

## Rules

- A failure event for a link we follow must carry the landing, on every platform path, not just the first one built.
- A short code the host answers 404 is a verdict. Say it before running the extractor chain.
