# Dependency refresh, ten minor/patch bumps

## What
`pnpm update --latest` moved posthog-js 1.453.2 to 1.456.7, youtube-dl-exec 3.1.19 to
3.1.20, vitest 5.1.1 to 5.1.2, wrangler 4.166.0 to 4.170.0, oxlint 1.94.0 to 1.96.0,
oxlint-tsgolint 7.0.2008 to 7.0.2009, sharp 0.35.5 to 0.35.6, @types/node 26.6.6 to
26.6.11, @types/react 19.3.0 to 19.3.3 and @cloudflare/workers-types 5.20261123.1 to
5.20261201.1. Verified with `pnpm verify` (2104 tests), `pnpm cf:build` and a frozen,
`--ignore-scripts` install in a clean folder, then pushed to main.

## Mistakes
A linter minor is not a no-op: oxlint 1.96 added `react/set-state-in-effect` and flagged the
auto-save effect, and `no-meaningless-void-operator` flagged a dead `void html` in the
playlist cap test. `verify` caught both before the push; the first run was red.

## What worked
- `pnpm verify` before the build surfaced the new lint rules in seconds.
- Frozen-install check in a fresh folder matches Cloudflare's install.
- The dead test variable was deleted rather than silenced.

## Rules
- After a lint-tool bump, run `pnpm verify` before anything else; fix new findings in the same commit.
- Disable a new rule only on the exact line, with the reason in a comment above it.

## Addendum: `video/` Dependabot alerts

`video/` is its own pnpm project, so the root refresh never touched it. Its lockfile still had `cross-spawn` <7.1.0 (critical) and `ws` <8.23.0 (high). Remotion went to 4.0.548, which fixed cross-spawn. `@remotion/renderer` pins `ws` 8.21.0 exactly, so `video/pnpm-workspace.yaml` overrides `ws@<8.23.0` to `^8.23.1`. Remove that override once Remotion lifts the pin.

- Mistake: treated "all deps latest" as one `pnpm outdated` at the root. Every `pnpm-lock.yaml` in the repo is its own refresh.
