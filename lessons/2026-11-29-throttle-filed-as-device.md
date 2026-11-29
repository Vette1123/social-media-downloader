# Our Instagram throttle was filed as the visitor's disk

## What

Instagram answered our Worker with 429 and walled the page relay (302 to login)
on 2026-11-28. 57 `resolve_failed` events in four days carried code `device`, because
our message says the reel "could not be read" and the `device` rule matched those
words first. The rule now needs the browser's own text ("requested file could not be
read"). A carousel whose embed answered 429 is now described as rate-limited; it used
to be called private or deleted.

The throttle itself is Instagram's. The post probe recovered by itself within minutes.
The recipe-site save (d3083ba) was also confirmed with a real Chrome click: a
63,013,642 byte blob through `/api/video`.

## Mistakes

- A browser's error text was matched by a fragment loose enough to catch our own copy.
- The first UI test clicked the format toggle, also labelled "Video", and saw no save.

## What worked

- One resolve under `wrangler tail`: 429, relay 302 and both Cobalt 400s in one read.

## Rules

- Every message we write ourselves gets a row in `analyticsErrors.test.ts`.
