# The smoke test waits for the release

## What
The deploy of the Douyin page went red with the site healthy. For about 45 s after a release Cloudflare answers some
requests with the version before it. Smoke pass 1 read the old sitemap; pass 2 got the old 404 for a page pass 1 had
seen. In CI it now asks for the static pages until three rounds in a row are good, 90 s at most, then runs as before
(`scripts/lib/rollout.mjs`). Each platform check also names its site.

## Mistakes
- The red deploy was reported as green. The watcher was `gh run watch --exit-status; echo; tail`, and the "exit 0"
  read back was `tail`'s. It surfaced only because `gh run list` was printed for another reason.
- "Release settled" sounds like one good answer. Here a good answer was followed by an old one 8 s later.
- Four checks were all called "platform generic resolves a live public video", so a one-off 422 from one of them could
  not be traced to a site.

## What worked
- Reading both failures side by side: a different check failed in each pass, which is mixed versions, not a missing page.

## Rules
- The last command decides the exit code. After a watcher, read `gh run view <id> --json conclusion`, never the shell's.
- A new page is checked after several good answers in a row, not after the first.
