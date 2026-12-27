# Douyin links save, and Truth Social says why it cannot

2026-12-27, third pass of the day ("check and handle end to end").

## What

- **The check.** Error board 0 open, 100/100 live pages, no crawler blocked, deploy of `d19b9ac0` green. Instagram's rate-limit
  failures (139 of 210 in 7 days) were two people saving reels in bulk, and stopped by themselves on 26 December. TikTok's "removed or not
  public" is spread over many people and countries and comes from the control-post check, so it stands.
- **Douyin works.** 33 failures from 12 people in 30 days, 0 saves ever, and rising (4 people in November, 10 in December).
  `douyin.com` answers a script page with no post, but the page its Share button leads to
  (`iesdouyin.com/share/video/<id>`) carries the whole post as JSON to a phone browser, videos and photo posts alike.
  `src/lib/douyinPost.ts` reads it: 1080p, or 540p with Data saver, H.264 and AAC in 8 of 8 files. LIVE rooms,
  profiles, deleted posts and retired codes each get their own sentence.
- **The bytes skip our Worker.** Both file hosts (`douyinvod.com`, `zjcdn.com`) send open CORS, but the 302 in front of them does not,
  so the resolver follows it and hands the page the signed file. They answer 403 to our own Referer and 206 to none.
- **Truth Social blocks us** (403 to the Worker on every post). Visitors were told the site "may be unsupported, or signed-in only".
  They now hear that it blocks our server. We do not route around a block.

## Mistakes

- Two earlier passes today read the failure list by platform, where both sites sit inside `generic` at 55 % and look like the long
  tail. Grouping by host with a people count showed them in one query.
- The first edge measurement asked its requests one after another and ran out of time with nothing to show. In parallel the
  same questions took five seconds.
- Two scratch Workers were written with guesses about the page. The third imported the real `Downloader`, and that is the
  one that proved the change before the push. It should have been the second.

## What worked

- A scratch `wrangler dev --remote` Worker that imports `src/lib/downloader` with a `tsconfig.json` beside it for `@/`. The real
  resolver runs at the edge before anything ships, and nothing scripted touches the site from this PC.
- `web.archive.org/cdx` again, for real short links and photo posts.

## Rules

- Rank `generic` failures by host and people, not by platform.
- A host that refuses the Worker gets the "blocks us" sentence, not a guess about the post.
- No Douyin landing page yet: Search Console shows 0 Douyin impressions in 180 days. Truth Social has 83 there (3 clicks, home page),
  and we cannot serve it, so it gets no page either.
- From 2027-01-06, when the TikTok page and `/video-downloader` unlock: one FAQ line that Douyin links work, and "fourteen" platforms
  becomes fifteen. Re-read `resolve_succeeded` for `douyin.com` the same day.
