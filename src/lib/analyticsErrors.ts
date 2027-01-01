/**
 * What kind of failure a resolve or a transfer was, as an enum a dashboard can
 * break down on. Pure, so the mapping is pinned by analyticsErrors.test.ts.
 *
 * The free text from extractors is not a breakdown: it varies per post. The
 * `code` is what groups, and only `upstream` and `server` are faults of ours.
 */
import { isUnsupportedHost } from './validator'

export type FailureCode =
  | 'private'
  | 'inconclusive'
  | 'unavailable'
  | 'unsupported'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'upstream'
  | 'server'
  // The visitor's own browser or disk refused: storage full, a blob's temp file gone.
  | 'device'
  // A supporter-only resolve asked for without a supporter token: a refusal by design.
  | 'supporter'
  // A link shape we refuse on purpose and tell the visitor why (a Snap shared from the
  // app, a TikTok code that opens a profile or a sound).
  | 'declined'

const RULES: [RegExp, FailureCode][] = [
  // Before the rate limits: this one is ours, and filing it as expected hid it for a day.
  [/used up its requests for today/i, 'server'],
  [/supporter feature/i, 'supporter'],
  [/shared from the snapchat app is not supported/i, 'declined'],
  [/opens a (sound,|profile(,| or a page))|address of a video file, not/i, 'declined'],
  [/requested file could not be read|i\/o read operation failed|notreadableerror|quotaexceedederror|no space left|disk is full/i, 'device'],
  [/failed to fetch|network ?error|network request failed|load failed|offline/i, 'network'],
  [/timed? ?out|aborterror|gateway/i, 'timeout'],
  [/rate.?limit|too many|\b429\b/i, 'rate_limited'],
  // A last-resort message that lists guesses ("may be private, age-restricted, or
  // unavailable") is not a diagnosis: it comes before `private` so the word inside it
  // does not decide the breakdown.
  [/\b(may|might) be (private|blocking)\b/i, 'inconclusive'],
  [/private|log ?in|logged[- ]in|signed[- ]in members|sign in|age.?restricted|checkpoint/i, 'private'],
  [/not supported|unsupported|cannot repackage|invalid url|valid url|not a (post|valid)|no video or image|text only/i, 'unsupported'],
  [/unavailable|not found|removed|deleted|\b404\b|region|outside the app|embed size limit/i, 'unavailable'],
  // A host that refuses us: it blocks automated requests, a link expired (401/403/410),
  // our proxy relays that the origin failed (502/504/530), or the origin sent a page
  // where the media should be (our 415).
  [/blocks automated|\b(401|403|410|415|502|504|530)\b/i, 'unavailable'],
  // A status outside the standard 4xx set (432-450, 452-499: nginx 444/499, a CDN's 470)
  // is a media host's own refusal; we never send one. Standard 4xx stay ours to explain.
  [/\bHTTP 4(3[2-9]|4\d|5[2-9]|[6-9]\d)\b/i, 'unavailable'],
  [/\b5\d\d\b|internal|invalid response/i, 'server'],
]

/** What an unsupported host's give-up gets filed as, instead of a guess about the post. */
const GUESSED_ON_UNSUPPORTED = new Set<FailureCode>(['private', 'inconclusive', 'unavailable', 'upstream'])

function messageCode(message: string | undefined): FailureCode {
  for (const [pattern, code] of RULES) {
    if (message && pattern.test(message)) return code
  }
  return 'upstream'
}

/**
 * `url` is optional: on a host known to have nothing to extract, a guess such
 * as "private" is really "unsupported". Passing conditions (rate limit, network)
 * keep their own code.
 */
export function failureCode(message: string | undefined, url?: string): FailureCode {
  const code = messageCode(message)
  return isUnsupportedHost(url) && GUESSED_ON_UNSUPPORTED.has(code) ? 'unsupported' : code
}

/** A failure with no fault of ours behind it: an event, not an Error Tracking issue. */
export function isExpectedFailure(code: FailureCode): boolean {
  return code !== 'upstream' && code !== 'server'
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error !== 'object' || error === null) return String(error)
  // A promise rejected with a plain object read as "[object Object]" on the
  // board (2026-11-12) and could never be traced. Its own message if it has
  // one, else its shape: constructor and key names, never values (privacy).
  const { message } = error as { message?: unknown }
  if (typeof message === 'string' && message) return message
  const kind = (error as object).constructor?.name || 'Object'
  const keys = Object.keys(error).slice(0, 6)
  return `[${kind}]${keys.length ? ` keys: ${keys.join(', ')}` : ' (no keys)'}`
}
