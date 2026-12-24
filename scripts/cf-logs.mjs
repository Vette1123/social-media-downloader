#!/usr/bin/env node
/**
 * `pnpm cf:logs <text> [--days 3] [--limit 200] [--shapes]`
 * `pnpm cf:logs --at 2026-12-24T06:19:41Z [text]`   the 90 s around one moment
 *
 * What the deployed Worker logged, from Workers Logs. `<text>` is matched
 * anywhere in the log line. Prints one line per event, newest first; `--shapes`
 * counts them instead, with ids and codes masked, which is what answers "how
 * many of these are the same failure". `--at` takes the time PostHog gives a
 * failure (UTC) and shows what the Worker logged around it, with or without a text.
 *
 * The lines can hold links visitors pasted: read them, never commit them.
 *
 * Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in `.env`. Exits 1 when
 * the API refuses, 0 with "0 events" when nothing matched. Workers Logs keeps
 * a few days (3 on the free plan), so an empty answer further back proves nothing.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { logShape, logText, parseLogArgs } from './lib/cf-logs.mjs'

const ENV_FILE = join(fileURLToPath(new URL('..', import.meta.url)), '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const { text, days, limit, shapes, at } = parseLogArgs(process.argv.slice(2))
if (!text && at === null) {
  console.error('usage: pnpm cf:logs <text> [--days 3] [--limit 200] [--shapes], or --at <UTC time> [text]')
  process.exit(2)
}
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env
if (!token || !account) {
  console.error('cf-logs: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set in .env')
  process.exit(1)
}

// A resolve ends some seconds after its first log line, so the window leans back.
const to = at === null ? Date.now() : at + 30_000
const from = at === null ? to - days * 86_400_000 : at - 60_000
const where = at === null ? `${days} day(s)` : `the 90 s around ${new Date(at).toISOString()}`
const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`,
  {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      queryId: 'cf-logs',
      timeframe: { from, to },
      view: 'events',
      limit,
      parameters: {
        datasets: ['cloudflare-workers'],
        filters: text ? [{ key: '$metadata.message', operation: 'includes', type: 'string', value: text }] : [],
      },
    }),
    signal: AbortSignal.timeout(45_000),
  },
)
const body = await response.json().catch(() => null)
if (!response.ok || !body?.success) {
  console.error(`cf-logs: Cloudflare answered ${response.status}: ${JSON.stringify(body?.errors ?? body).slice(0, 400)}`)
  process.exit(1)
}

const events = (body.result?.events?.events ?? []).map((e) => ({
  at: new Date(e.timestamp).toISOString().slice(0, 19),
  message: logText(e),
}))
if (shapes) {
  const counts = new Map()
  for (const { message } of events) counts.set(logShape(message), (counts.get(logShape(message)) ?? 0) + 1)
  for (const [shape, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(5)}  ${shape}`)
} else {
  for (const { at, message } of events) console.log(`${at}  ${message.slice(0, 400)}`)
}
const capped = events.length >= limit ? ` (the limit: there may be more, raise --limit)` : ''
console.log(`cf-logs: ${events.length} events${text ? ` with "${text}"` : ''} in ${where}${capped}`)
