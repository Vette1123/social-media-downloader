#!/usr/bin/env node
// seo-gsc: what Google Search shows of the site, and which queries are one push from clicks.
// Ported from masareef's seo-gsc.mjs; auth reuses search-engines.mjs (the same service
// account as seo:daily, a Full user on the property since 2026-11-21).
//
//   pnpm seo:gsc                 last 28 days: totals, striking distance, unclicked pages
//   pnpm seo:gsc --days 90
//   pnpm seo:gsc --json
//   pnpm seo:gsc --page es/pinterest-downloader    the queries one page is shown for
//   pnpm seo:gsc --split 2026-12-09                did a change that landed that day move its pages?
//   pnpm seo:gsc --split 2026-12-09 --page twitter-video-downloader
//   pnpm seo:gaps                                  words people search that the page never says
//   pnpm seo:gaps --page vimeo-downloader          (the same as seo:gsc --gaps)
//
// --gaps reads the pages from out/, so build first (`pnpm cf:build`) and a new line of copy is
// checked before it ships. It matches words, not meaning: answer a word only when it is true.
//
// --split compares the days before that date with the days after it (the date itself is left
// out), per page, desktop and mobile apart: the two rank differently, and a shift in the mix
// moves the average with no page having moved. It covers --days days in all, up to 480.
//
// LIMITS. Search Console data lags 2-3 days, and Google hides rare queries for privacy, so the
// query rows add up to less than the totals. Operator queries (-site:, intitle:) are scrapers
// and are dropped from the lists, and so are rank trackers (rankTrackerQueries: named in the
// output, never silently); the totals still count both.
import { existsSync, readFileSync, statSync } from 'node:fs'
import process from 'node:process'

import { GSC_SITE, baseUrl } from './indexnow.mjs'
import { PAGE_SIZE, allRows, flatten, rankTrackerQueries, seenNotClicked, strikingDistance, sumWindow } from './lib/gsc-rank.mjs'
import { htmlRouteFor } from './lib/indexnow-diff.mjs'
import { pageWords, queryGaps, wordTotals } from './lib/query-gaps.mjs'
import { googleAccessToken } from './lib/search-engines.mjs'

try {
  process.loadEnvFile('.env.local') // CI passes secrets as env instead
} catch {}

const args = process.argv.slice(2).filter((a) => a !== '--')
const bad = args.filter((a, i) => a.startsWith('--') && !['--days', '--json', '--page', '--split', '--gaps'].includes(a) && !['--days', '--page', '--split'].includes(args[i - 1]))
if (bad.length) {
  console.error(`unknown flag ${bad.join(', ')}; accepts --days <n>, --json, --page <path>, --split <YYYY-MM-DD>, --gaps`)
  process.exit(2)
}
const days = Number(args.includes('--days') ? args[args.indexOf('--days') + 1] : 28)
if (!Number.isInteger(days) || days < 1 || days > 480) throw new Error(`--days must be 1-480, got ${days}`)
const json = args.includes('--json')
const split = args.includes('--split') ? (args[args.indexOf('--split') + 1] ?? '') : null
if (split !== null && !/^\d{4}-\d{2}-\d{2}$/.test(split)) throw new Error(`--split needs a date, YYYY-MM-DD, got "${split}"`)
if (split && json) throw new Error('--split prints a table; it has no --json')
// A slug, a path or a full URL. Git Bash rewrites a leading-slash argument into a Windows path
// (/x -> C:/Program Files/Git/x), so the slug form is the one that survives every shell.
const pageArg = args.includes('--page') ? (args[args.indexOf('--page') + 1] ?? '') : null
const page = pageArg === null ? null : `/${pageArg.replace(baseUrl, '').replace(/^\/+/, '')}`
if (page?.includes(':'))
  throw new Error(`--page got ${pageArg}: Git Bash rewrote a leading /. Pass the slug without it (--page es/pinterest-downloader)`)
// One page's rows only: Search Console filters server-side, so the totals are that page's too.
const pageFilter = page
  ? [{ filters: [{ dimension: 'page', operator: 'equals', expression: baseUrl + page }] }]
  : undefined

if (!process.env.GSC_SERVICE_ACCOUNT_JSON) throw new Error('GSC_SERVICE_ACCOUNT_JSON is not set (.env.local or env)')
const sa = JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON)
const token = await googleAccessToken(sa)

const day = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10)
const [startDate, endDate] = [day(days), day(1)]

const query = (dimensions, dimensionFilterGroups = pageFilter) =>
  allRows((startRow) => queryPage(dimensions, startRow, dimensionFilterGroups))

async function queryPage(dimensions, startRow, dimensionFilterGroups) {
  const res = await fetch(
    `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ startDate, endDate, dimensions, rowLimit: PAGE_SIZE, startRow, dimensionFilterGroups }),
    },
  )
  if (res.status === 403)
    throw new Error(`403 from Search Console: add ${sa.client_email} as a user on ${GSC_SITE} (Settings > Users and permissions).`)
  if (!res.ok) throw new Error(`Search Console ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return (await res.json()).rows ?? []
}

if (split) {
  await printSplit()
  process.exit(0)
}
if (args.includes('--gaps')) {
  await printGaps()
  process.exit(0)
}

/** Per page: the query words its built HTML never says, most-seen first. */
async function printGaps() {
  const builtAt = statSync('out/index.html', { throwIfNoEntry: false })?.mtime
  if (!builtAt) throw new Error('out/ holds no build to read; run `pnpm cf:build` first')
  const [byOrigin, byPage] = await Promise.all([query(['query', 'country', 'device']), query(['page', 'query'])])
  const trackers = rankTrackerQueries(byOrigin)
  const rows = byPage
    .map(({ keys: [url, q], impressions, position }) => ({ page: url.replace(baseUrl, '') || '/', query: q, impressions, position }))
    .filter((r) => r.page.startsWith('/') && !trackers.has(r.query))
  const text = new Map()
  for (const path of new Set(rows.map((r) => r.page))) {
    const file = `out/${htmlRouteFor(baseUrl + path, baseUrl)}`
    if (existsSync(file)) text.set(path, pageWords(readFileSync(file, 'utf8')))
  }
  if (text.size === 0) throw new Error(`none of ${rows.length} page+query rows has a page in out/`)
  const gaps = queryGaps(rows, text)
  console.log(`${GSC_SITE}  ${startDate} -> ${endDate}, against the build of ${builtAt.toISOString().slice(0, 16)}: ${text.size} pages read, ${gaps.length} with words they never say`)
  for (const gap of gaps.slice(0, 25)) {
    console.log(`\n${gap.impressions} imp  ${gap.page}\n   ${wordTotals(gap).slice(0, 14).map(([w, n]) => `${w} ${n}`).join(', ')}`)
    for (const q of gap.queries.slice(0, page ? 25 : 4))
      console.log(`   ${String(q.impressions).padStart(5)} at ${q.position.toFixed(0).padStart(2)}  ${q.query.slice(0, 90)}  -> ${q.missing.join(', ')}`)
  }
}

/** One line per page: impressions, clicks and position on each device, before and after `split`. */
async function printSplit() {
  const shift = (date, by) => new Date(Date.parse(date) + by * 864e5).toISOString().slice(0, 10)
  const before = { from: startDate, to: shift(split, -1) }
  const after = { from: shift(split, 1), to: endDate }
  if (before.from > before.to || after.from > after.to)
    throw new Error(`--split ${split} leaves an empty side of ${startDate}..${endDate}; raise --days or pick a date inside it`)
  const paths = page
    ? [page]
    : flatten(await query(['page'])).sort((a, b) => b.impressions - a.impressions).slice(0, 15).map((r) => r.key.replace(baseUrl, '') || '/')
  const cell = ({ impressions, clicks, position }) =>
    `${String(impressions).padStart(6)} imp ${String(clicks).padStart(4)} clk  pos ${String(position ?? '-').padStart(5)}`
  console.log(`${GSC_SITE}  ${before.from}..${before.to}  ->  ${after.from}..${after.to} (data lags 2-3 days; the windows differ in length)`)
  const tables = await Promise.all(paths.map(async (path) => {
    const rows = await query(['date', 'device'], [{ filters: [{ dimension: 'page', operator: 'equals', expression: baseUrl + path }] }])
    return [path, ...['DESKTOP', 'MOBILE'].map((device) =>
      `  ${device.toLowerCase().padEnd(8)}${cell(sumWindow(rows, { ...before, device }))}   ->${cell(sumWindow(rows, { ...after, device }))}`)].join('\n')
  }))
  console.log(tables.join('\n'))
}

const [totalsRows, queryRows, pageRows, originRows] = await Promise.all([
  query([]),
  query(['query']),
  query(['page']),
  query(['query', 'country', 'device']),
])
const trackers = rankTrackerQueries(originRows)
const total = totalsRows[0] ?? { clicks: 0, impressions: 0, position: 0 }
const queries = flatten(queryRows).filter((r) => !trackers.has(r.key))
const pages = flatten(pageRows).map((r) => ({ ...r, key: r.key.replace(baseUrl, '') || '/' }))
const report = {
  window: { startDate, endDate },
  trackers: flatten(queryRows).filter((r) => trackers.has(r.key)),
  total: { clicks: total.clicks, impressions: total.impressions, position: Math.round(total.position * 10) / 10 },
  striking: strikingDistance(queries),
  unclickedPages: seenNotClicked(pages),
  topQueries: [...queries].sort((a, b) => b.impressions - a.impressions),
  pages,
}
if (report.total.impressions === 0)
  throw new Error(`0 impressions on ${GSC_SITE}${page ?? ""} from ${startDate} to ${endDate}: wrong property, not a quiet month.`)

if (json) {
  console.log(JSON.stringify(report, null, 2))
} else {
  const row = (r) =>
    `  ${String(r.impressions).padStart(6)} imp  ${String(r.clicks).padStart(4)} clk  pos ${String(r.position).padStart(5)}  ${r.key}`
  console.log(`${GSC_SITE}${page ? ` page ${page}` : ""}  ${startDate} -> ${endDate} (data lags 2-3 days)`)
  console.log(`total: ${report.total.clicks} clicks, ${report.total.impressions} impressions, avg position ${report.total.position}`)
  if (report.trackers.length) {
    console.log(`\nrank trackers, left out below (desktop, many countries, no click): ${report.trackers.length}`)
    report.trackers.slice(0, 10).forEach((r) => console.log(row(r)))
  }
  console.log(`\ntop queries by impressions: ${queries.length}`)
  report.topQueries.slice(0, 20).forEach((r) => console.log(row(r)))
  console.log(`\nstriking distance (position 4-20, 5+ impressions): ${report.striking.length}`)
  report.striking.slice(0, 25).forEach((r) => console.log(row(r)))
  console.log(`\npages seen 20+ times with 0 clicks (title/description not answering): ${report.unclickedPages.length}`)
  report.unclickedPages.slice(0, 25).forEach((r) => console.log(row(r)))
  console.log(`\nall pages: ${pages.length}`)
  pages.slice(0, 40).forEach((r) => console.log(row(r)))
}
