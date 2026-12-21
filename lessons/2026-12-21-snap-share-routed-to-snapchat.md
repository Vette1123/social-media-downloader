# A Snap share refused on purpose was still filed under generic

## What

PostHog's only open issue (#150) was a misroute: `snapchat.com www|/@*/*`
landing in `generic` for 2 people in 3 days. The extractor already refused those
links on purpose (`isSnapchatSnapShare` -> `SNAPCHAT_SNAP_SHARE`, coded
`declined`, expected since #124), but `detectPlatform` only knew
`/@user/spotlight/<id>` and the older `/spotlight`, `/t`, `/p`, `/add`, `/u`
paths. A single Snap shared from the app (`/@user/<id>`) therefore resolved as
`generic` and the watcher's misroute rule, which checks platform before
expected codes, kept surfacing it.

- Added the `/@user/<id>` pattern to `snapchat` in `src/lib/validator.ts`. The
  refusal path is unchanged: detection now puts the event on `snapchat` with
  code `declined` instead of `generic`.
- Regression added in `src/lib/extractLink.test.ts` alongside the other
  Snapchat share shapes (red before the validator change, green after: 32 tests
  across `extractLink`, `misroutedLinks`, `downloaderSnapchatSpotlight`).
- Full `pnpm verify` green: 169 files, 2217 tests, typecheck and lint clean.

## Mistakes

- Assumed a shape the extractor already refused did not also need a
  `detectPlatform` pattern. The `declined` code keeps the platform rule quiet
  but not the misroute rule, and the event still carried the wrong platform.
- Nearly treated #150 as a duplicate of #124/#133 ("declined by design"). The
  refusal was correct; the routing label around it was not.

## What worked

- Reading the watched shape at the router level (`www|/@*/*`) and mapping it
  to the exact extractor guard (`isSnapchatSnapShare`) before editing.
- Checking both the router test and the extractor test together so the
  classification and the decline stay pinned to the same URL shape.

## Rules

- When an extractor refuses a link on purpose, confirm `detectPlatform`
  recognizes that same shape. Otherwise analytics files the refusal under
  `generic` and the misroute watch reopens it.
- Pin a new share shape in `src/lib/extractLink.test.ts` (`detectPlatform`),
  not only in the extractor test.
- The watcher misroute rule runs before the expected-code filter: a supported
  host under `generic` is always a routing defect, even when the final code is
  `declined`.
