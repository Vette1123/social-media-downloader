#!/usr/bin/env node
/**
 * `pnpm cf:logs <text> [--days 3] [--limit 200] [--shapes]`
 *
 * What the deployed Worker logged, from Workers Logs. `<text>` is matched
 * anywhere in the log line. Prints one line per event, newest first; `--shapes`
 * counts them instead, with ids and codes masked, which is what answers "how
 * many of these are the same failure".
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
import { logShape, parseLogArgs } from './lib/cf-logs.mjs'

const ENV_FILE = join(fileURLToPath(new URL('..', import.meta.url)), '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

const { text, days, limit, shapes } = parseLogArgs(process.argv.slice(2))
if (!text) {
  console.error('usage: pnpm cf:logs <text> [--days 3] [--limit 200] [--shapes]')
  process.exit(2)
}
const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env
if (!token || !account) {
  console.error('cf-logs: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set in .env')
  process.exit(1)
}

const to = Date.now()
const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${account}/workers/observability/telemetry/query`,
  {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      queryId: 'cf-logs',
      timeframe: { from: to - days * 86_400_000, to },
      view: 'events',
      limit,
      parameters: {
        datasets: ['cloudflare-workers'],
        filters: [{ key: '$metadata.message', operation: 'includes', type: 'string', value: text }],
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
  message: String(e.$metadata?.message ?? '').replace(/\s+/g, ' '),
}))
if (shapes) {
  const counts = new Map()
  for (const { message } of events) counts.set(logShape(message), (counts.get(logShape(message)) ?? 0) + 1)
  for (const [shape, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(5)}  ${shape}`)
} else {
  for (const { at, message } of events) console.log(`${at}  ${message.slice(0, 400)}`)
}
const capped = events.length >= limit ? ` (the limit: there may be more, raise --limit)` : ''
console.log(`cf-logs: ${events.length} events with "${text}" in ${days} day(s)${capped}`)
