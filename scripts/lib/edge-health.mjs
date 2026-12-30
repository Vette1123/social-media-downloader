/**
 * Who the edge may never stop, and which stops say nothing about that.
 *
 * Shared by scripts/cf-setup.mjs (`waf` writes the probe rule, `health` reads
 * the firewall events back) so the rule and the check agree on one list.
 */

/**
 * Extensions nothing here serves. `out/` contains no .php/.asp/.jpg at all —
 * checked, not assumed — so no real request can match, and every hit is a
 * vulnerability scan.
 */
export const PROBE_EXTENSIONS = ['.php', '.asp', '.aspx', '.cgi', '.env', '.sql', '.bak']

/**
 * Clients whose challenge or block is a defect, not a defence.
 *
 * Search crawlers first: a challenge to one of these is an unindexed page. Then
 * this project's own senders — `indexnow` submits the deployed sitemap after
 * every deploy and swallows its own failures, so it fails silently by design;
 * the webhook robots pay for support that never gets granted.
 */
export const HEALTH_MUST_PASS = [
  /googlebot/i,
  /google-inspectiontool|googleagent|^google$/i,
  /bingbot|duckduckbot|yandexbot|applebot|baiduspider/i,
  /gptbot|oai-searchbot|chatgpt-user|perplexity|claudebot|anthropic/i,
  /facebookexternalhit|twitterbot|telegrambot|whatsapp|discordbot|linkedinbot|slackbot/i,
  /socialdownloader-indexnow/i,
  /creem/i,
]

/**
 * Scripts that spent the Worker's whole daily allowance, by their exact user agent.
 *
 * On 2026-12-30 two of them made 120,000 of the day's 130,000 API calls. The free plan
 * stops the Worker at 100,000 a day, so from 15:39 UTC to midnight every visitor got error
 * 1027 instead of a download. A blocked request never reaches the Worker and costs nothing.
 *
 * Exact and whole, never a fragment: a browser version is something people also have. In the
 * 28 days before, one real visitor used the first of these and nobody the second.
 *
 * ponytail: a script that changes its agent walks past this. `pnpm cf:quota` is what
 * notices, and prints the agent to add here before running `pnpm cf:waf`.
 */
export const FLOOD_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36 Edg/151.0.0.0',
]

/** The WAF expression that stops them: the API only, so the pages still open for anyone. */
export function floodExpression(agents = FLOOD_AGENTS) {
  const named = agents.map((agent) => `(http.user_agent eq "${agent}")`).join(' or ')
  return `starts_with(http.request.uri.path, "/api/") and (${named})`
}

/** Worker requests the free plan serves in one UTC day. Past it, every call answers error 1027. */
export const DAILY_REQUEST_LIMIT = 100_000

/** A few quiet minutes after midnight project to anything: say nothing below this. */
const QUOTA_MIN_USED = 15_000

/**
 * Whether today is on course to spend the allowance. `used` is today's Worker requests so far.
 * An ordinary day ends near 18,000, so there is room between "busy" and "somebody is a script".
 */
export function quotaVerdict(used, now = new Date()) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const elapsed = Math.max(now.getTime() - midnight, 1) / 86_400_000
  const projected = Math.round(used / elapsed)
  return { projected, alarm: used >= QUOTA_MIN_USED && projected >= DAILY_REQUEST_LIMIT * 0.9 }
}

/** A path no page lives at: the probe rule's own match, so a stop there is the rule working. */
export function isProbePath(path) {
  const lower = String(path ?? '').toLowerCase()
  return PROBE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

/**
 * A stop that means a crawler or sender lost a real page.
 *
 * A user agent is a claim anyone can type. Scanners wear `bingbot` and
 * `Googlebot` precisely because sites wave those through, and on 2026-11-02 the
 * weekly run failed on 13 such groups — every one a single IP asking for
 * `/core/.env` or `/env.bak`. A failure that fires on scanners every week stops
 * being read, and then the one real Bingbot block goes unseen with it.
 */
export function isMustPassStop(event) {
  if (isProbePath(event.clientRequestPath)) return false
  const agent = event.userAgent ?? ''
  return HEALTH_MUST_PASS.some((pattern) => pattern.test(agent))
}
