# A brief site outage was reported as an unsupported site

## What
"Failing videos, it was working before today" was one link. It resolved at 11:36,
failed three times in 31 seconds at 13:06, and resolved again from 13:33 (33 of
33 tries, same colo, same network, same format and quality). Nothing in our code
changed the request, so the site or its file host stopped answering for a moment.
We asked once, said the site "may be unsupported", and logged no reason.

- The page and the video file are now asked for a second time after a 429, a 5xx
  or a dropped connection.
- If that fails too, the visitor reads that the site is temporarily unavailable,
  and the Worker log names the host, the step and the status.
- A page answering 410 now reads as removed, without five seconds of relays.

## Mistakes
- The first answer was a theory built on a sample of 41 other pages (one removed,
  two in a framed player). The reporter's link was neither. A sample shows how a
  site behaves, not what happened to one link.
- Said the link could not be known because PostHog drops it, and asked the owner
  for it twice. The Worker log had it: a link shared from a phone opens
  `/?text=<link>`, and that address is logged.
- Which step failed at 13:06 stays unknown, because the code swallowed the status.

## Rules
- For one failed link, ask the Workers Observability API
  (`/workers/observability/telemetry/query`, the `.env` token can read it) for the
  minute it happened, with the host as the needle, before sampling anything.
- Bypass the resolve cache (`?r=<n>`) when testing whether a failure still happens.
- "Unsupported" is a claim about a site. A fault that passes must never say it.
- A catch that turns a status into `null` has to log the status first.
- Only a 410 proves removal. A 403 or 404 can be a wall and still goes to the relay.
