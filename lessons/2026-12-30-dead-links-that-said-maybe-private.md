# Dead links that said "may be private"

## What
A sweep of every check, Search Console, Bing, PostHog and the production logs. The site itself was clean. What was not:
- **Vimeo, Pinterest, Facebook and TikTok links with a known reason got a guess.** A deleted Vimeo video, a dead
  `pin.it` code, a Facebook share link with text after its code and an age-restricted TikTok all read "may be private".
  Each now says what its own platform answered, and only after every other source has missed.
- **One of our two public Cobalt sources was dead.** `cobaltapi.cjs.nz` answers 403 behind a challenge. Replaced with
  `rue-cobalt.xenon.zone`, back since its September outage and checked from Cloudflare's network first.
- **The "not indexed" report was stale.** `seo:pending` did not inspect a page again for 14 days after asking Google to
  index it, so indexed pages stayed on the list. True state on the day: 98 of 105 indexed.

## Mistakes
- The new Vimeo and Pinterest sentences reached the API and no visitor: `errorMessages.ts` rewrote anything with "deleted" to
  "deleted or made private". The tests stopped at the thrown error. A reviewer followed the text to the screen.
- `pnpm verify` "passed" in 4 seconds: the command ended in `echo`, so the exit code was echo's. It had failed on types.
- A command that a guard blocks runs none of its parts. A type fix and a search for the old Cobalt host were in blocked
  commands, and both came back later as failures: the types in `tsc`, the host in `cobaltRouting.test.ts`.
- First draft read a Vimeo 403 as "private". A public video answers 403 too, so only the 404 is a verdict.
- The 2026-12-12 Pinterest verdict waited for `?show_error=true`. Pinterest stopped sending it and nothing failed.

## What worked
- Asking each platform for one id that cannot exist, next to one that is live. The difference is the verdict.
- cobalt.directory's API refuses scripts; its public home page shows the same table, with a Turnstile column.

## Rules
- A dead end in an extractor logs the status it got. A bare `return null` hid the Vimeo and Pinterest answers.
- A new sentence is done when `failureLine` shows it, in five languages, so its test asserts on `failureLine`.
- Read a check's own exit code: `set -o pipefail`, and nothing after the command.
- After a blocked command, list what else was in it and run those parts again.
- A dropped Cobalt source is worth asking again: `cobalt.directory`, column Turnstile = no, then probe from a Worker.
- Bing: 98 pages in its index, 0 impressions in 164 days, and `site:` finds nothing. Nothing we serve explains it, so
  do not spend another session on tags. It needs Bing support, asked by the owner.
