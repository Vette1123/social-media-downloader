# Development

How to run, configure, change and deploy the downloader. For what it does and how to use it, see the [README](../README.md).

**Contents:** [Tech stack](#tech-stack) · [Getting started](#getting-started) · [Project structure](#project-structure) · [Scripts](#scripts) · [API reference](#api-reference) · [Source fallback order](#source-fallback-order) · [Deployment](#deployment)

## Tech stack

| Layer            | Technology                          |
| ---------------- | ----------------------------------- |
| Framework        | Next.js 16 (App Router), React 19   |
| Language         | TypeScript 7 (native `tsc` typecheck; oxlint type-aware rules via tsgolint). `next build` type-checks through the native CLI (`useTypeScriptCli`); TS 6 stays only as `typescript6` for `i18n:deep`, which needs the JS compiler API |
| Styling          | Tailwind CSS 4                      |
| Animation        | Motion (formerly framer-motion) 14  |
| UI primitives    | Radix Accordion, `clsx`             |
| Icons            | Hand-rolled SVG (`src/components/icons.tsx`) |
| Hosting          | Cloudflare Workers — static export + a hand-written Worker for `/api/*` |
| Accounts         | Google OAuth (PKCE, no SDK) + Cloudflare D1 |
| Entitlements     | Hand-set grants in D1 + signed short-lived tokens |
| HTTP             | Native `fetch` (`src/lib/httpClient.ts`) |
| HTML scraping    | Regex extractors (`src/lib/htmlExtract.ts`) |
| ZIP bundling     | JSZip, lazily imported **in the browser** |
| Slideshow video  | ffmpeg via @ffmpeg-installer *(Node hosts only)* |
| YouTube fallback | youtube-dl-exec *(Node hosts only)* |
| Dynamic OG       | `next/og`, prerendered to PNG at build time |
| App shell        | PWA manifest + Share Target + shortcuts |

Four of these are deliberate removals: Axios
(~half the CPU of `/api/download`; see `src/lib/httpClient.ts`), Cheerio
(too slow for the Worker CPU budget), lucide-react (three icons, hand-copied
paths), and arctic (41% of the Worker bundle to reach one OAuth provider).
Nothing in the deployed Worker comes from `node_modules` any more. Adding a
dependency that the Worker imports is a CPU decision — run `pnpm cf:size`, and
before any push that adds Worker code: CI stops the deploy above 200 KiB.

## Getting started

**Prerequisites:** Node.js 22+ (what CI runs), pnpm.

```bash
git clone https://github.com/Vette1123/social-media-downloader.git
cd social-media-downloader
pnpm install
pnpm dev
```

Open <http://localhost:3000>.

Build for production:

```bash
pnpm build && pnpm start
```

### Environment variables

All optional. The app runs without any config. Signing in and Pro billing are
themselves optional: without the accounts/billing variables below, the site
still works as a fully anonymous, free downloader; sign-in simply is not
offered.

They all live in one gitignored `.env`, copied from `.env.sample`. Next reads it
for `next dev` and `next build`, wrangler reads it for `wrangler dev`, and
`pnpm cf:setup secrets` uploads the deploy-relevant half to the Worker — so a
value is set once rather than kept in step across three files. Do not add a
`.dev.vars`: wrangler prefers that file and then ignores `.env` entirely.

| Variable              | Purpose                                                                          |
| --------------------- | -------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`| Canonical site URL used for metadata, sitemap, and OG images.                    |
| `COBALT_API_URL`      | Self-hosted [Cobalt](https://github.com/imputnet/cobalt) instance to harden the extraction fallback chain. |
| `IG_SESSIONID`        | Instagram session cookie from a burner account. Public posts resolve without it. Setting it is **not** sufficient on its own: a request also needs the `ig` grant on its user row, so an unlisted visitor never carries the cookie. Never sold, never bundled with the supporter grant — see below. |
| `FB_COOKIE`           | Whole `Cookie` header of a logged-in Facebook session, burner account preferred. Sent only for accounts with the `ig` grant, and only after every anonymous route fails. Paste it into `.env.fb-cookie`, then `pnpm fb:secret` uploads it and deletes the file. |
| `NEXT_PUBLIC_CF_BEACON_TOKEN` | Enables Cloudflare Web Analytics by injecting the beacon script at build time. Build-time only, like `NEXT_PUBLIC_SITE_URL` — set it as build env, not a Worker var. If Web Analytics is already enabled at the zone level in the Cloudflare dashboard, Cloudflare injects the beacon at the edge automatically; setting this too would load it twice and double-count page views. Pick one mechanism. |
| `PRO_TOKEN_SECRET`    | HMAC key (WebCrypto HMAC-SHA256) for signing Pro access tokens and session-cookie values. Generate 32+ random bytes yourself. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client used for sign-in. Created in Google Cloud console; both the dev and production redirect URIs must be registered on it. Replacing the client with one from a *different* Google Cloud project changes every existing user's `sub`, since a `sub` identifies a person within a project rather than globally — `handleAuthCallback` re-keys the row by verified email so accounts survive the move, and the consent screen on the new project must be published (a project left in Testing admits only its listed test users). |
| `COBALT_API_KEY`      | Only if your Cobalt instance sets `API_AUTH_REQUIRED=1`; sent as `Authorization: Api-Key <key>`. |
| `SCRAPE_UNLOCKER_URL` | Where the generic chain retries a site that walls datacenter IPs. `deploy/resolver` serves exactly this shape at `/html`; host it anywhere that is not Cloudflare. |
| `SCRAPE_SITE_RULES`   | Per-host recipes for the generic chain. Unset, no host behaves differently. |
| `JINA_API_KEY`        | Raises the reader's rate limit for the generic chain. Leave empty to stay anonymous. |
| `PAGE_RELAY_KEY`      | Ed25519 key that signs page-relay URLs, used while Instagram rate-limits the Worker's address (`src/lib/pageRelay.ts`). |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` / `REGISTRY_KEY` | Let the self-hosted resolver register its rotating URL on each health ping, so the Worker can find it. |
| `TELEGRAM_BOT_TOKEN` / `TELEGRAM_WEBHOOK_SECRET` | The Telegram bot. `pnpm telegram:setup` registers the webhook. |
| `NEXT_PUBLIC_POSTHOG_KEY` | PostHog project token. Analytics runs only on a production build, away from localhost. |
| `POSTHOG_API_KEY`     | Personal API key for the `pnpm posthog:*` scripts. Never a Worker secret. |
| `NEXT_PUBLIC_ADS_ENABLED` | Display-ad switch. Leave unset: today it renders an empty card. |
| `OAUTH_TIMEOUT_MS`    | Bounds the Google token exchange in ms (default 10000). |
| `CREEM_API_KEY` | Dormant. Mints a customer-portal URL per click for any subscription that predates the withdrawal, and backs the lazy reconcile. Nothing creates subscriptions any more. |
| `CREEM_WEBHOOK_SECRET` | Dormant, and still never optional while the endpoint is registered: an unverified webhook endpoint would let anyone grant themselves the extras. |

The table covers the variables you are most likely to set. `.env.sample` lists every one the code reads, including the
Instagram cookie set, Cobalt, Upstash, scrape rules, Jina and PostHog, with a comment on each.

### Accounts and grants

Only needed to run your own copy with sign-in and the supporter extras.

<details>
<summary>Grants, what they may cover, and the Google, D1 and Cloudflare setup</summary>

There is no checkout. A $3/month subscription existed for two days in August
2026 and was withdrawn: two merchants of record refused to underwrite a
third-party downloader. Supporters arrange a donation by email (see
*Supporting the project* above) and get the extras as a grant.

Signing in is with a Google account, entitlement is a signed short-lived access
token, and preferences (HD/SD, video/audio) sync across devices for anyone
signed in. Signing in never changes what is free.

**Grants.** The `users.grants` column holds a comma-separated set. Support is
arranged by email (`PRO_EMAIL` in `src/config/support.ts`) since the payment
provider suspended the account on 2026-11-06, and `pro` is granted with one command:

```bash
pnpm pro someone@example.com            # grant
pnpm pro someone@example.com --until 1y # a year (or --until 2027-06-01)
pnpm pro someone@example.com --revoke   # take it back
```

The script records the grant against the address in `supporters` whether or not
an account exists yet, adds or removes the single name on every account holding
that address (never assigning the column, so `ig` survives), and an account
created later claims it on sign-in (`src/lib/billing/supporters.ts`). It takes
effect within one access-token TTL (15 minutes), with no deploy.

Two names are defined, and keeping them separate is the point:

| Grant | What it does |
| ----- | ------------ |
| `pro` | The batch queue, ZIP bundling, priority resolve, no sponsor card. What a supporter gets. |
| `ig`  | Attaches `IG_SESSIONID` and `FB_COOKIE` to that account's resolves. Operator only. |

**What a grant is allowed to be.** `pro` is every entitlement that is a property
of *this site* — resolver ordering, queueing, how results are packaged. None of
them widens what a link can reach, and none makes this service present
credentials on a user's behalf. That line is load-bearing:
a downloader that sells access to login-gated content is refused by every
merchant of record, explicitly so in some cases (Polar's acceptable-use policy
names third-party content downloaders outright; Paddle's catch-all covers
anything "enabling unauthorized access to data belonging to another party").

`ig` is on the other side of that line, which is why it is a separate
grant and not a flag inside `pro`. It is never offered, never bundled, and
`isEntitled` deliberately does not read it — a supporter is `pro` and is not
`ig`, and there is a test pinning both directions. Before this existed,
`IG_SESSIONID` alone was the whole gate, so setting it attached the cookie to
*every* visitor's Instagram resolve; a named grant is strictly less exposure
than that. Do not turn it into something anyone can obtain by paying — that is
not a policy you can reword your way around.

A credentialed resolve also bypasses both cache tiers in both directions. The
edge cache is shared and externally addressable, so a login-gated payload
written into it would be served to anonymous visitors; see the note in
`src/lib/apiRoutes.ts`.

Setting this up for a fork or self-hosted deployment, in order:

1. **Google Cloud console** — create an OAuth client and configure its consent
   screen. Register **both** redirect URIs (a mismatch between dev and
   production here is the most common thing to get wrong): the `wrangler dev`
   origin's `/api/auth/callback` and the production origin's `/api/auth/callback`.
2. **No payment provider.** There is nothing to configure here — a fork that
   wants the extras grants them with `pnpm pro` above.
   The Creem webhook, portal and reconcile code is still in
   `src/lib/billing/` and still tested, so a fork that finds a processor
   willing to underwrite this category has a working half to build on. Read
   `lessons/2026-08-10-creem-payout-rejection.md` first: two refused, and the
   second refusal came after every fixable checklist item had been fixed.
3. **Cloudflare** — create the D1 database, apply the migrations
   (`wrangler d1 migrations apply <name> --remote` — use this rather than
   executing the SQL files directly, or the `d1_migrations` bookkeeping table
   will disagree with the schema and later migrations will fail), add the `DB`
   binding in `wrangler.jsonc`, then set the secrets above with
   `pnpm cf:setup` (reads `.env`) or `wrangler secret put`.

4. **Edge policy** — `pnpm cf:waf` applies the zone's WAF rules, rate limit, bot
   settings and TLS settings; `pnpm cf:health` reads back who the edge stopped in
   the last 24 hours. Both are idempotent, and
   `.github/workflows/cloudflare-edge-policy.yml` runs them weekly, because zone
   state is not repo state and a dashboard edit outlives every push.

   The single thing to understand before touching it: **free-plan Bot Fight Mode
   runs outside the Ruleset Engine, so no `skip` rule can exempt anything from
   it.** Left on, it challenges crawlers, webhook senders and Google's own
   review fetches, and a challenged request appears in no log — not
   `wrangler tail`, not the deploy, nowhere but the zone's firewall events. It is
   off, and the defence it provided is re-expressed as WAF rules that can be
   scoped. `pnpm cf:health` is the only witness; run it after every change.

   Which crawlers are welcome lives in **`src/config/crawlers.json`**, read by
   both `src/app/robots.tsx` (the request) and `scripts/cf-setup.mjs` (the
   enforcement). Editing one list changes both, which is the point: a crawler
   invited in robots.txt and blocked at the edge is invisible until the traffic
   never arrives.

</details>

## Project structure

```
src/
├── app/
│   ├── page.tsx                  # Home page (English)
│   ├── layout.tsx                # Root layout, metadata, JSON-LD injection
│   ├── <platform>-downloader/    # 14 per-platform landing pages + video-downloader (SEO)
│   ├── [lang]/                   # es, pt, id, ar (RTL): home, [slug] landings, account, pro, privacy, terms
│   ├── account/  pro/            # Sign-in status and the support page
│   ├── privacy/  terms/
│   ├── opengraph-image.tsx       # OG card, prerendered to PNG (localized under [lang]/)
│   ├── robots.tsx  sitemap.tsx   # robots.txt (crawler policy from config/crawlers.json), sitemap + hreflang
│   ├── llms.txt                  # Plain-text site summary for AI crawlers
│   └── api/
│       ├── download/             # POST — resolve a URL to video/image/audio data
│       ├── video/  audio/        # GET  — range-aware stream proxy (video/mp4, audio/mpeg)
│       ├── image/  images/       # GET one image / POST many, with ZIP
│       ├── thumb/                # GET  — cached thumbnails for Recent tiles
│       ├── playlist/             # POST — expand a playlist, board or channel into batch rows
│       ├── subtitles/            # GET  — YouTube caption tracks as SRT/WebVTT
│       ├── slideshow/            # POST — images + audio to MP4 (ffmpeg, Node hosts only)
│       ├── telegram/             # POST — Telegram bot webhook
│       ├── health/               # GET  — liveness for monitors
│       └── tiktok/  youtube/     # Platform-specific resolve helpers
├── components/
│   ├── DownloaderApp.tsx         # Main client app (paste, batch, re-pick, Recent)
│   ├── PlatformLanding.tsx       # Shared landing-page template
│   ├── InstallPrompt.tsx         # PWA install nudge (Android + iOS)
│   └── icons.tsx                 # Hand-rolled SVG icons
├── config/
│   ├── site.ts                   # Site metadata and outbound links (incl. the Telegram bot)
│   ├── support.ts                # Support email, plans and prices
│   └── crawlers.json             # Welcome crawlers, read by robots.tsx AND the WAF setup
└── lib/
    ├── downloader.ts             # Core resolve logic + per-platform fallback chains
    ├── validator.ts              # URL validation and platform detection
    ├── platforms.ts              # Per-platform copy, colors, landing config
    ├── i18n.ts                   # The five locales and their dictionaries
    ├── telegram.ts               # The bot: webhook handling and replies
    ├── pageRelay.ts              # Signed page relay for rate-limited hosts
    ├── httpClient.ts  htmlExtract.ts   # Native fetch client and regex extractors
    ├── apiRoutes.ts              # Handlers shared by the Worker and the Next routes
    ├── auth/  billing/           # Google OAuth (PKCE), sessions, grants and supporters
    ├── responseCache.ts  history.ts  appReducer.ts
    ├── structuredData.ts         # JSON-LD graph (Schema.org)
    └── ytdlp.ts                  # youtube-dl-exec fallback (Node hosts only)

cloudflare/worker.js              # The Worker: answers /api/* only; pages are static assets
migrations/                       # D1 schema (accounts, grants, supporters)
deploy/cobalt/  deploy/resolver/  # Self-hosted Cobalt and the yt-dlp resolver
scripts/                          # Build, deploy, smoke, probes, grants (see Scripts)
video/  docs/films/               # The promo film source and its renders
lessons/                          # What each unit of work taught, mistakes first
```

## Scripts

| Command | What it does |
| ------- | ------------ |
| `pnpm dev` | Dev server (Turbopack) on http://localhost:3000 |
| `pnpm verify` | Typecheck + lint + tests; run before every PR |
| `pnpm test` / `pnpm typecheck` / `pnpm lint` | The three parts of `verify` on their own |
| `pnpm preview` | Static export + Worker under `wrangler dev` (the real runtime) |
| `pnpm cf:smoke [origin]` | One real post per platform against production or any origin |
| `pnpm link:probe [--live] <url…>` | Resolve real links and print what the chain returned: from this machine, or with `--live` through the deployed site |
| `pnpm cf:logs <text> [--days 3]` | Search the deployed Worker's logs |
| `pnpm cf:quota` | Worker requests spent today against the free 100,000, and who spent them. `--guard` also blocks the addresses past 2,000 API calls in a day (the busiest 70); `worker-quota.yml` runs that |
| `pnpm cf:health` / `pnpm cf:waf` | Read who the edge stopped / apply the WAF, rate limit and bot settings |
| `pnpm seo:verify [--live]` | Check every sitemap page's title, description, canonical and hreflang, in the build or live |
| `pnpm pro <email> [--until 1y] [--revoke]` | Grant or revoke the supporter extras |
| `pnpm sponsors:expire` | Remove README sponsor lines past their date (CI runs it daily) |
| `pnpm telegram:setup` | Register the Telegram bot webhook |
| `pnpm posthog:usage` / `posthog:issues` | Usage and error reports from PostHog |

Deploys are CI-only: a push to `main` builds and ships (see [Deployment](#deployment)).

## API reference

### `POST /api/download`

Resolves a supported URL and returns download links and metadata.

```json
{ "url": "https://www.instagram.com/reel/ABC123/" }
```

Video response:

```json
{
  "success": true,
  "downloadUrl": "/api/video?url=...",
  "audioUrl": "/api/audio?url=...",
  "metadata": { "title": "…", "author": "…", "thumbnail": "…", "platform": "instagram" }
}
```

Photo carousel response:

```json
{
  "success": true,
  "metadata": {
    "title": "…",
    "author": "…",
    "platform": "instagram",
    "images": ["…", "…"]
  }
}
```

### `GET /api/video?url=<encoded>`

Proxies a video file with `Content-Type: video/mp4`, adding the correct `Referer` for each CDN (via `lib/proxyHeaders.ts`) and honoring HTTP range requests so preview/seek works.

### `GET /api/audio?url=<encoded>`

Same proxy as `/api/video` but with `Content-Type: audio/mpeg`, so browsers treat it as an audio download.

### `GET /api/image?url=<encoded>`

Proxies a single image with the correct CDN `Referer` and permissive CORS headers. Instagram's CDN refuses cross-origin browser requests, so Instagram image previews and individual downloads are routed through this endpoint.

### `POST /api/images`

Fetches a list of image URLs. Returns either a JSON list of (proxied) downloadable URLs or a ZIP archive depending on `asZip`.

```json
{ "imageUrls": ["https://…"], "title": "post-title", "asZip": true }
```

### `POST /api/slideshow`

Renders a real MP4 from a TikTok photo carousel using ffmpeg, timing each image and laying the original music on top.

```json
{
  "imageUrls": ["https://…", "https://…"],
  "audioUrl": "https://…",
  "perImageSeconds": 3
}
```

## Source fallback order

The downloader tries providers in order and falls back automatically on failure.

- **TikTok videos:** Tikwm → Snaptik → SSSTik → direct scraping
- **Twitter/X videos:** vxTwitter → public Cobalt instances
- **Instagram posts/reels:** embed page (`shortcode_media`) → private media API (`/api/v1/media/<id>/info/`, session only) → public Cobalt instances. The embed resolves public posts, reels and carousels with no login; Cobalt covers what it misses. Anything Instagram will not serve logged-out — private, age- or region-restricted posts, and all stories — needs `IG_SESSIONID` *and* the `ig` grant on the requesting account. The web GraphQL extractor was removed on 2026-08-15: Instagram retired the persisted query and refuses the `doc_id` itself, identically for a logged-out and a logged-in caller.
- **YouTube videos/Shorts:** public Cobalt instances → public Piped instances → `youtube-dl-exec` (metadata enriched via YouTube oEmbed)
- **Facebook videos/reels:** video plugin page (`/plugins/video.php`) → direct page scrape (`browser_native_*_url`) → public Cobalt instances
- **Vimeo:** player config (`/config`) progressive renditions → embed-only when Vimeo ships no progressive rendition for that video (playable, not downloadable — the DASH/HLS manifests it ships instead need ffmpeg)
- **Reddit:** the embed view's `packaged-media-json` (pre-muxed MP4s; the raw `v.redd.it` renditions are video and audio in separate files) → vxreddit, which joins the two → Cobalt. A `v.redd.it/<id>` address names no post, so its own file list (`DASHPlaylist.mpd`) gives the two files to join
- **Threads:** the post's `/embed` view, requested as a link crawler (a browser user agent gets the empty app shell) → Cobalt
- **Twitch clips:** the public GraphQL clip query, signed with the access token from the same response → Cobalt. VODs are HLS and are not supported.
- **Pinterest:** the widget API (`/v3/pidgets/pins/info/`) — video renditions, or the image as a one-image gallery → Cobalt, with the title, author and cover from Pinterest’s oEmbed (the widget lists nothing for about 8% of video pins)
- **Snapchat and anything else:** best-effort via public Cobalt instances, then the generic page scrape

Four rules cut across the list:

- **MP3 asks Cobalt's audio tunnel first, except on Instagram and Facebook.** Their own extractors return the clip with its sound, so their MP3 runs the video chain above and keeps its verdict (private, rate-limited). Asking Cobalt first cost Instagram MP3 ~6 s per resolve (`VIDEO_FIRST_AUDIO` in `src/lib/downloader.ts`).
- **Supporters resolve first through the private Cobalt.** A `pro` request moves the private instance (`COBALT_API_URL`) from last to first (`priority` in `src/lib/downloader.ts`).
- **A tunnel counts only once it streams.** Cobalt answers `tunnel` even when the tunnel then sends 0 bytes, so a tunnel must prove it streams before it is offered; a dead one falls through to the next source.
- **Walled pages go through a relay.** Reddit falls back to the vxreddit mirror; Instagram, while it rate-limits the Worker's address, is read through the signed page relay (`PAGE_RELAY_KEY`).

The public Cobalt instances in the chain are `co.otomir23.me` and `rue-cobalt.xenon.zone`.

Each platform above tries its own endpoint *before* Cobalt because the one open
public instance now answers `api.fetch.fail`/`api.fetch.critical` for most of
them — its address is blocked by the origins. Cobalt stays in the chain: when it
does answer, it tunnels the media, which streams from any IP.

> Cobalt does the heavy lifting on serverless hosts (where `yt-dlp` isn't available). Set `COBALT_API_URL` to point the fallback chain at your own [Cobalt](https://github.com/imputnet/cobalt) instance for more reliable, higher-throughput extraction.

## Deployment

Production runs on **Cloudflare Workers**. `pnpm cf:build` exports the whole site to `out/`, wrangler uploads that as Workers Static Assets, and `cloudflare/worker.js` answers only `/api/*`. A page view matches an asset before the Worker is invoked, so it costs no CPU and nothing against the free plan's request cap.

A push to `main` deploys ([`.github/workflows/deploy-cloudflare.yml`](../.github/workflows/deploy-cloudflare.yml)). The same run checks the bundle against the upload limit and the isolate startup budget (`pnpm cf:startup`), pings IndexNow with the deployed sitemap, and publishes a dated [release](https://github.com/Vette1123/social-media-downloader/releases) listing what that deploy carried. The Cloudflare-side setup — D1, migrations, secrets, WAF — is in [Getting started](#getting-started).

### Is it still working?

Extractors do not break when this repo changes. They break when a platform changes, on a day nobody deployed. So [`.github/workflows/platform-monitor.yml`](../.github/workflows/platform-monitor.yml) resolves one real public post per platform against production every morning and fails the run if one stops working — the same `scripts/cf-smoke.mjs` that runs after each deploy, with `SMOKE_STRICT=1` so a platform's verdict counts. After a deploy those same probes are advisory: an upstream having a bad minute must never block shipping a fix.

Run the whole suite yourself against production with `pnpm cf:smoke`, or against any origin with `pnpm cf:smoke https://example.com`. Every check is a hard failure outside CI.

It also runs on any Node.js host that supports Next.js 16 (Node 22+): the App Router files under `src/app/api/` wrap the same handlers the Worker calls, so nothing here is Cloudflare-only except the deploy itself. For the most reliable extraction in production, set `COBALT_API_URL` to a self-hosted Cobalt instance.
