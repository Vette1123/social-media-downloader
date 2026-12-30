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
- **Every Vimeo link Cobalt missed became an empty player called "Vimeo Video".** From Cloudflare, Vimeo answers its
  1.3 MB home page (200, HTML) for every player config, live or dead. Its public oEmbed does answer there, so a dead or
  private link now says so and a live one shows its real title and picture.
- **The Download tap waited for the keyboard to close.** On a phone the press took focus from the box, so the keyboard
  closed in the frame the tap waits for. The box now lets go after that frame: 120 ms to 88 ms median on a Galaxy A73
  (seven taps each, old build against new, keyboard open).

## Mistakes
- The Vimeo 404 rule was tested against Vimeo from this PC and shipped, and in production it never fired, because
  Cloudflare never sees that 404. `link:probe --live` on the dead id showed it one deploy later.
- The first tap change covered an empty box too. That tap reads the clipboard, and a late blur there could disturb
  Safari's Paste bubble; an old error also kept the keyboard open. The finish review found both by reading the paths.
- The first Vimeo sentence said "deleted". Vimeo's oEmbed 404 also covers private videos and an unlisted link without
  its key, so the sentence names all three.
- The new Vimeo and Pinterest sentences reached the API and no visitor: `errorMessages.ts` rewrote anything with "deleted" to
  "deleted or made private". The tests stopped at the thrown error. A reviewer followed the text to the screen.
- `pnpm verify` "passed" in 4 seconds: the command ended in `echo`, so the exit code was echo's. It had failed on types.
- A command that a guard blocks runs none of its parts. A type fix and a search for the old Cobalt host were in blocked
  commands, and both came back later as failures: the types in `tsc`, the host in `cobaltRouting.test.ts`.
- First draft read a Vimeo 403 as "private". A public video answers 403 too, so only the 404 is a verdict.
- The 2026-12-12 Pinterest verdict waited for `?show_error=true`. Pinterest stopped sending it and nothing failed.
- The oEmbed call had nothing catching a timeout, so a slow answer would have cost a live video its player. The second
  review found it before the push; the tests only had oEmbed answering.
- `cf:smoke` failed with 20 s timeouts while `seo:verify --live` and link probes ran beside it. Alone it passed 212 of
  212. Google was slow from this PC right after the failed run too, so the line here is the likely cause.

## What worked
- Asking each platform for one id that cannot exist, next to one that is live. The difference is the verdict.
- cobalt.directory's API refuses scripts; its public home page shows the same table, with a Turnstile column.

## Rules
- An extractor rule that reads a platform's status is proven from Cloudflare (scratch Worker, `wrangler dev --remote`),
  not from this PC. A 200 with the wrong content type is an answer to nothing.
- A dead end in an extractor logs the status it got. A bare `return null` hid the Vimeo and Pinterest answers.
- A new sentence is done when `failureLine` shows it, in five languages, so its test asserts on `failureLine`.
- A new upstream call gets a test where it throws, next to the one where it answers.
- Run `cf:smoke` with no other live check beside it. If it times out, time another site before blaming ours.
- Read a check's own exit code: `set -o pipefail`, and nothing after the command.
- After a blocked command, list what else was in it and run those parts again.
- A dropped Cobalt source is worth asking again: `cobalt.directory`, column Turnstile = no, then probe from a Worker.
- Bing: 98 pages in its index, 0 impressions in 164 days, and `site:` finds nothing. Nothing we serve explains it, so
  do not spend another session on tags. It needs Bing support, asked by the owner.
