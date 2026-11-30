# "Send them to the queue" pressed twice did nothing

## What

A supporter with 8 unsaved links pressed the Recent row's button and nothing
visible happened. PostHog showed three presses, a refresh, another press, then
a manual Start, then refreshes that killed the saves in flight.

Three causes, one fix each:

- A repeat press with the same list was dropped as "the same request".
  Every press is now a request with its own id; `mergeLinks` keeps a repeat
  from doubling the list.
- The press only filled the box. It now starts the run.
- The queue never told Recent a link was saved, so the count never went down,
  and a row read "done" while its file was still arriving. Saves are marked in
  Recent, and a refresh asks first while files are still being written.

## Mistakes

- First read of the logs blamed the saves ("Failed to fetch") on the network.
  Every one of them shared a millisecond with a `$pageleave`: the page was
  being refreshed. Ask what the simultaneous failures have in common first.
- PostHog boots 4 s after load, so `$pageview` is stamped 4 s late and an early
  press shares its timestamp. Read reloads from `$pageleave`.
- The queue path was not driven in a browser as a supporter: the local build
  has no supporter account. The store and merge rules are unit-tested; the
  auto-start is checked by types and lint only.

## What worked

- One subagent for the click path and the events, then reading only the three
  spots it named.

## Rules

- A "same request twice" guard on a button is a dead button. Deduplicate the
  data, never the press.
- A button that says it sends work somewhere starts the work.
- A row may say "done" only for what is on disk, or the page must hold the
  visitor until it is.
