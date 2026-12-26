// Which words do people search that the page Google shows them never says? The pure half of
// `pnpm seo:gaps`, ported from portfolio-v1's lib/query-gaps.ts (same logic, this site's stop words).
import { isScraper } from './gsc-rank.mjs'

/** @typedef {{ page: string, query: string, impressions: number, position: number }} GapRow */
/** @typedef {{ page: string, impressions: number, queries: (GapRow & { missing: string[] })[] }} Gap */

/** Words that say nothing about what a page must cover. */
const STOP = new Set(
  (
    'the and for with from can are you your how what why when who does did not any ' +
    'de del la el los las para por con como da do das dos em um uma yang dari di ke dan untuk ' +
    'في من على عن الى ما هو هي هل كيف مع'
  ).split(' '),
)
/** Deeper than this Google was only trying the page out. */
const MAX_POSITION = 40

/** One spelling per word: no accents or Arabic marks, one alef, ya and ta marbuta. */
const fold = (text) =>
  text
    .replace(/[أإآٱ]/g, 'ا')
    .normalize('NFKD')
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()

/** Without the Arabic article and feminine ending, or the English plural and verb endings. */
const stem = (word) =>
  word.replace(/^(?:وال|بال|لل|ال)(?=..)/, '').replace(/(?<=...)(?:ه|ies|es|s|ing|ed|er|ers)$/, '')

const words = (text) => fold(text).match(/[\p{L}\p{N}_]+/gu) ?? []

/** The word as written and its stem: "الكتروني" only looks like it starts with "the". */
const forms = (word) => [word, stem(word)]

/**
 * The words a reader or Google sees: no scripts, styles or tags; title and description count.
 * @param {string} html
 */
export function pageWords(html) {
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? ''
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ')
  const plain = `${text} ${description}`.replace(/&#x27;|&#39;/g, "'").replace(/&[a-z]+;/g, ' ')
  return new Set(words(plain).flatMap(forms))
}

/**
 * Query words the page never says. Two words the page writes as one ("ابو ظبي", "أبوظبي") count as said.
 * @param {string} query
 * @param {Set<string>} page
 */
export function missingWords(query, page) {
  const list = words(query)
  const said = (w, i) =>
    [w, `${list[i - 1] ?? ''}${w}`, `${w}${list[i + 1] ?? ''}`].flatMap(forms).some((form) => page.has(form))
  return [...new Set(list.filter((w, i) => w.length > 2 && !STOP.has(w) && !said(w, i)))]
}

const bySeen = (a, b) => b.impressions - a.impressions

/**
 * Pages with unanswered words, most-seen first. A page whose text is unknown is left out.
 * @param {GapRow[]} rows
 * @param {Map<string, Set<string>>} text page -> pageWords
 * @returns {Gap[]}
 */
export function queryGaps(rows, text) {
  const gaps = new Map()
  for (const row of rows) {
    const page = text.get(row.page)
    if (!page || row.position > MAX_POSITION || isScraper(row.query)) continue
    const missing = missingWords(row.query, page)
    if (missing.length === 0) continue
    const gap = gaps.get(row.page) ?? { page: row.page, impressions: 0, queries: [] }
    gap.impressions += row.impressions
    gap.queries.push({ ...row, missing })
    gaps.set(row.page, gap)
  }
  return [...gaps.values()].map((g) => ({ ...g, queries: g.queries.sort(bySeen) })).sort(bySeen)
}

/**
 * The missing words of one page, summed over its queries: the order to answer them in.
 * @param {Gap} gap
 * @returns {[string, number][]}
 */
export function wordTotals(gap) {
  const totals = new Map()
  for (const { missing, impressions } of gap.queries)
    for (const word of missing) totals.set(word, (totals.get(word) ?? 0) + impressions)
  return [...totals].sort((a, b) => b[1] - a[1])
}
