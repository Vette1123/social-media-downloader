# 2026-12-15 — sweep: motion 15 checked against a baseline before merge

## What

Full sweep (Reely + downloader). Downloader: test 2166, lint, tsc, seo:verify 95/95, PostHog 0
open, cf:health no red lines, seo:pending 92/95 indexed (3 in Request Indexing cooldown). The
Pinterest/`/ar` zero-click pages wait for their dated re-check on 2026-12-18
(`2026-12-06-sweep-page-queries.md`), so no SEO change. Merged the two green Dependabot PRs:
#144 (minor/patch group) and #145 (motion 14.14 → 15.0.1).

## Mistakes

- Motion 15 loads drag lazily, so I tested the `ImageLightbox` swipe on a throwaway fixture page.
  A mouse drag closed the lightbox instead of paging, and I nearly read that as a motion 15
  regression and held #145. The same drag on motion 14 also closed it. The close came from the
  Chrome tool's synthetic drag, not from motion. Without the baseline run, a false regression
  would have blocked a good upgrade.
- A baseline worktree with `node_modules` junctioned to main's gave "Internal Server Error":
  Turbopack could not resolve `next/package.json` through the junction. To run a dev server,
  swap versions inside the worktree that already has its own install.
- Next dev rewrote the tracked `AGENTS.md`. Deleting it as if it were a dev artefact left a
  tracked deletion behind. Restore it with `git checkout --`, don't delete it.

## What worked

- A fixture page that renders the component with local images (`/apps/*.webp`) plus an `#idx`
  readout. It needs no social URL, so guard-social-pace never fires.

## Rules

- A "regression" from a synthetic browser gesture only counts after the same gesture passes on
  the old version.
