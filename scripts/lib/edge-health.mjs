/**
 * Who the edge may never stop, and which stops say nothing about that.
 *
 * Shared by scripts/cf-setup.mjs (`waf` writes the probe rule, `health` reads
 * the firewall events back) so the rule and the check agree on one list.
 */

import { isIP } from 'node:net'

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
 * A script that changes its agent walks past this list; `guardRule` below stops it by what it does.
 */
export const FLOOD_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36 Edg/151.0.0.0',
]

/**
 * Paths neither the guard nor the script challenge may touch: the webhook senders look like scripts.
 * The payment provider posts with an `axios` user agent and its handler verifies an HMAC over
 * their own body before a byte is trusted. Telegram posts with NO user agent (a challenge
 * answered it 403 and the bot went silent, 2026-11-16); its handler checks the webhook secret
 * header. Neither needs screening and neither can survive it.
 */
export const WEBHOOK_PATH_PREFIXES = ['/api/billing/', '/api/telegram']

/** Midnight UTC, `days` from the start of today, in the seconds Cloudflare counts in. */
function midnight(now, days) {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days) / 1000
}

/**
 * Anything that calls itself a browser over HTTP/1, until the UTC day ends.
 *
 * Of the 175,000 flood calls on 30 Dec 2026 all but two did; Chrome and Edge use HTTP/2 or 3 here.
 * Not for every day: some 7,700 addresses did the same in eight days at a few calls each, and some
 * of them were phones.
 */
function strictClause(now) {
  return `(http.request.version in {"HTTP/1.0" "HTTP/1.1"} and http.user_agent contains "Mozilla/" and http.request.timestamp.sec lt ${midnight(now, 1)})`
}

/**
 * The WAF expression that stops them: the API only, so the pages still open for anyone.
 *
 * It must come before the rule that lets crawlers through, which goes by a name anyone can type.
 * Here only a crawler Cloudflare has verified (`cf.client.bot`) is let off. Both guard clauses
 * carry their own end, so nobody stays shut out because a workflow stopped running.
 */
export function floodExpression({ addresses = [], strict = false, now = new Date() } = {}) {
  const named = FLOOD_AGENTS.map((agent) => `(http.user_agent eq "${agent}")`).join(' or ')
  const guarded = []
  if (addresses.length > 0) {
    guarded.push(`(ip.src in {${addresses.join(' ')}} and http.request.timestamp.sec lt ${midnight(now, 2)})`)
  }
  if (strict) guarded.push(strictClause(now))
  const spared = WEBHOOK_PATH_PREFIXES.map((path) => ` and not starts_with(http.request.uri.path, "${path}")`).join('')
  const guard = guarded.length > 0 ? ` or ((${guarded.join(' or ')}) and not cf.client.bot${spared})` : ''
  return `starts_with(http.request.uri.path, "/api/") and (${named}${guard})`
}

/**
 * One address past this many API calls in a day is a script. In the last week of 2026 the busiest
 * real browser made 532 and the busiest ordinary caller of any kind 1,458.
 */
export const HEAVY_ADDRESS_CALLS = 2_000

/** The longest rule Cloudflare accepts is 4,096 characters, and an IPv6 address takes 40. */
const MAX_ADDRESSES = 70

export const FLOOD_RULE = 'block the scripts that spend the daily Worker allowance'

/**
 * What the flood rule should say right now.
 *
 * `callers` is the last day's API calls per address, counted at the edge, so a blocked script that
 * keeps calling stays blocked and one that stops is let in a day later. Replayed on 28-30 Dec 2026
 * at the times GitHub really ran our sibling's watch, 30 Dec ends at 71,000 requests, not 189,000.
 *
 * ponytail: a flood that spends 100,000 between two runs still wins (they are up to 10 hours
 * apart), and so does one spread thinly over thousands of addresses on HTTP/2. The Workers Paid
 * plan has no daily limit and is the only full cure.
 */
export function guardRule({ callers, alarm, liveExpression = '', now = new Date() }) {
  // There is always somebody: an empty answer is a failed one, and would let the flood back in.
  if (callers.length === 0) throw new Error('Cloudflare reported no API calls at all; the live rule is left as it is')
  const addresses = callers
    .filter(({ address, calls }) => calls > HEAVY_ADDRESS_CALLS && isIP(address))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, MAX_ADDRESSES)
    .map(({ address }) => address)
    .sort()
  // Kept until the day ends: the block itself brings the projection back down.
  const strict = alarm || liveExpression.includes(strictClause(now))
  return { addresses, strict, expression: floodExpression({ addresses, strict, now }) }
}

/** An error from Cloudflare can quote the rule, and the workflow logs are public. */
export function hideAddresses(message) {
  return message
    .replace(/\d{1,3}(\.\d{1,3}){3}/g, '[address]')
    .replace(/[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,}/gi, '[address]')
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
  // Only the webhook senders need the API. A script there under a crawler's name is stopped on purpose.
  const calledApi = event.clientRequestPath?.startsWith('/api/')
  if (calledApi && !WEBHOOK_PATH_PREFIXES.some((prefix) => event.clientRequestPath.startsWith(prefix))) return false
  const agent = event.userAgent ?? ''
  return HEALTH_MUST_PASS.some((pattern) => pattern.test(agent))
}
