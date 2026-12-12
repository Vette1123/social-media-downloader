# The Cobalt refusal memo never fired: the second run lands on another isolate

**Date:** 2026-12-12
**Area:** `src/lib/downloader.ts`, `src/lib/apiRoutes.ts`, `src/lib/resolve.ts`

## What happened

PR #140 added a per-isolate memo (`cobaltMiss`) so the app's silent second
resolve would not ask every Cobalt instance about a link they had all refused
half a second earlier (p50 3.7 s of a failed Instagram resolve). In the first
minutes after deploy, Workers Logs showed zero "skipped, every instance refused
this link moments ago" lines. A `fetch.empty` refusal was followed 3.4 s later
by a fresh round of Cobalt calls for the same link: the second POST landed on a
different isolate, where the Map was empty.

## Fix

Made the hint stateless. When every instance refuses for the link's own reason,
the `Downloader` sets `cobaltRefusedAll`; `/api/download` adds
`cobaltRefused: true` to its failure JSON (422 and `resolveFailure` paths); the
browser echoes it on `attempt: 2`; the server then builds the downloader with
`skipCobalt`. The hint can only make the server do less, so trusting it from the
client is safe. The isolate memo stays as a backup for other repeats.

## Mistakes

- Shipped a per-isolate cache for a repeat that, by construction, comes from a
  new request, without first checking how often two POSTs from one browser share
  an isolate. On Workers they mostly do not. Any "remember this for the next
  request" state has to ride on the request itself or on a shared store.
- Verified the memo only in a unit test, where there is one process. The
  production log line that would prove it fired was the real check, and it said
  zero.
