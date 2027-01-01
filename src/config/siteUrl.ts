// Apart from site.ts, so the Worker's Telegram bot does not carry the whole site config.

// Canonical site URL. Driven by NEXT_PUBLIC_SITE_URL in deploys; falls back to
// the production domain. Any trailing slash is stripped so `${siteUrl}/path`
// never produces a double slash.
export const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.socialdownloader.space'
).replace(/\/+$/, '')
