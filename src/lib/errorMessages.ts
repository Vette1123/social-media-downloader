// Turn a raw backend/extractor error string into a clear, specific, human
// message for the results banner. The backend already returns fairly specific
// text; this classifier normalises the common failure modes into a consistent
// voice and adds an actionable hint, without swallowing genuinely novel errors.

import { dKnown, dn, speaksEnglish } from '@/lib/i18nDeep'
import { endsTheRun } from '@/lib/imageSaves'
import { linkAdvice } from '@/lib/linkAdvice'
import { isUnsupportedHost } from '@/lib/validator'

const GENERIC_HINT = dn('Something went wrong resolving the media. Try again in a moment.')

/**
 * Whether a retry can help: `yes` for a condition that passes (rate limit, a
 * dropped connection), `no` for a link that cannot work as pasted, `once` for
 * everything else — worth one more try, never fifty.
 */
export type RetryAdvice = 'yes' | 'once' | 'no'

export interface FriendlyError {
  /** Short headline shown in bold. */
  title: string
  /** One-line actionable hint. */
  hint: string
  retry: RetryAdvice
}

const PRIVATE = /private|login|log in|logged[- ]in|sign[- ]in|authenticat/i
const AGE = /age[- ]?(restrict|gate)|18\+|over[_ ]?18|mature|sensitive/i
const REGION = /region|geo[- ]?block|not available in your|country/i
const GONE = /deleted|removed|unavailable|not found|no longer|404/i
const UNSUPPORTED = /unsupported|invalid url|couldn'?t? (parse|recogni)|not a valid/i
const UNSUPPORTED_SITE = /(site|platform|website|host)s? (is|are) not supported|unsupported (site|platform|website|host)/i
const RATE =/rate[- ]?limit|too many|429|blocking requests|blocked/i
// "Failed to fetch" (Chrome/Firefox) and "Load failed" (Safari) are what a
// dropped connection actually reads as at the call site, and neither contains
// the word "network" — so this used to fall through to the generic branch and
// show somebody the browser's own internal phrasing.
const NETWORK =
  /network|timeout|timed out|econn|fetch failed|failed to fetch|load failed|socket/i
// Our own daily limit (resolveAnswer.ts), which no wait short of midnight UTC gets past.
const DAILY_LIMIT = /used up its requests for today/i
const STORY = /story|stories|highlight/i
const SUPPORTER = /supporter feature/i
const TELEGRAM_ONLY = /telegram does not show this post's media outside the app/i
const TELEGRAM_TOO_BIG = /telegram video is too big/i
const NO_MEDIA = /has no video or image (to download|of its own)/i
const VIMEO_MISSING = /vimeo shows no video to the public at this link/i
const PINTEREST_HOME = /opens its home page for this short link/i
const INSTAGRAM_SOUND = /instagram link opens a sound/i
const INSTAGRAM_GATED = /instagram shows this post only to people who are logged in/i
// The extractors' last resort lists GUESSES: "may be private, age-restricted,
// or unavailable". Read word by word, that made every X failure "Age-restricted"
// and every unknown site "private" (14 Nov), and people retried a post they had
// been told the wrong thing about. Same pattern as analyticsErrors' `inconclusive`.
const INCONCLUSIVE = /\b(may|might) be (private|blocking)\b/i

const REPEAT_HINT = dn(
  'Same result twice — retrying won’t change it. Try another post, or check this one opens in a private browser window.',
)

export interface ErrorContext {
  /**
   * False only when the browser is certain there is no connection.
   *
   * One-directional on purpose: `navigator.onLine === false` means definitely
   * offline, while `true` only means an interface is up — a captive portal or a
   * dead uplink still reports it. So this answers "offline" and never "online".
   */
  online?: boolean
}

/**
 * Whether the failure is the MP3 supporter refusal, which the same link as a
 * video always gets past. The banner then offers that switch in one tap: one
 * visitor re-pasted a Short 27 times in two days against a remembered MP3
 * choice (PostHog, 26-27 Nov).
 */
export function offersVideoInstead(raw: string | undefined): boolean {
  return SUPPORTER.test(raw ?? '')
}

/**
 * Map a raw error to a friendly headline + hint. Falls back to the raw text
 * (trimmed) as the hint so nothing is ever hidden from the user.
 */
export function friendlyError(
  raw: string | undefined,
  url?: string,
  context: ErrorContext = {},
): FriendlyError {
  const text = (raw || '').trim()
  const looksInstagramStory = !!url && /instagram\.com\/(stories|s)\//i.test(url)

  // First, because it outranks everything the text could say: with no
  // connection the request never reached us, so nothing about the post is
  // known — and telling somebody their link might be private when their wifi
  // is off sends them to check the wrong thing.
  if (context.online === false) {
    return {
      title: 'You are offline',
      hint: 'This link needs a connection to resolve. Reconnect and try again — nothing about the post is wrong.',
      retry: 'yes',
    }
  }

  if (DAILY_LIMIT.test(text)) {
    return {
      title: 'Our downloader has reached its limit for today',
      hint: 'Your link is fine. Downloads open again at {time} your time, and trying before then won’t work.',
      retry: 'no',
    }
  }

  // The link itself says what it is, so nothing the text guesses can be better.
  const advice = url ? linkAdvice(url) : null
  if (advice) return { title: advice.title, hint: advice.hint, retry: 'no' }

  // Before PRIVATE and friends: a refusal by design, not a fault in the post.
  if (SUPPORTER.test(text)) {
    return {
      title: 'MP3 from YouTube is for supporters',
      hint: 'YouTube now hides its audio behind a login. Saving the video stays free; supporters can pick MP3 (Support, at the top of the page).',
      retry: 'no',
    }
  }

  if (looksInstagramStory || (STORY.test(text) && PRIVATE.test(text))) {
    return {
      title: 'Stories need a logged-in session',
      hint: 'Instagram only serves stories & highlights to signed-in accounts, so they can’t be fetched anonymously here.',
      retry: 'no',
    }
  }
  // The site itself is the problem, so no guess about the post applies: a
  // known-unsupported host, or an extractor that says so in as many words.
  if (isUnsupportedHost(url) || (UNSUPPORTED_SITE.test(text) && !INCONCLUSIVE.test(text))) {
    return {
      title: 'This site isn’t supported',
      hint: 'We can only download from supported platforms, such as TikTok, Instagram, X, Facebook, YouTube and Reddit. Retrying won’t change this.',
      retry: 'no',
    }
  }
  if (TELEGRAM_TOO_BIG.test(text)) {
    return {
      title: 'This Telegram video is too big to save here',
      hint: 'Telegram doesn’t give its largest videos to other sites. Open the post in Telegram and save it there. Retrying won’t change this.',
      retry: 'no',
    }
  }
  if (NO_MEDIA.test(text)) {
    return {
      title: 'There is no video or photo in this post',
      hint: 'It is only text or a link, or its media was removed. Open the post to check. Retrying won’t change this.',
      retry: 'no',
    }
  }
  if (TELEGRAM_ONLY.test(text)) {
    return {
      title: 'Telegram keeps this one in its app',
      hint: 'Telegram doesn’t show this post to other sites. Open it in Telegram instead. Retrying won’t change this.',
      retry: 'no',
    }
  }
  // Before GONE, whose "deleted or made private" is a guess these two do not need.
  if (VIMEO_MISSING.test(text)) {
    return {
      title: 'Vimeo shows no public video at this link',
      hint: 'It was deleted or made private, or part of the link is missing. An unlisted video needs its full link. Retrying won’t change this.',
      retry: 'no',
    }
  }
  if (PINTEREST_HOME.test(text)) {
    return {
      title: 'This Pinterest link opens no pin',
      hint: 'The pin was removed, or a letter in the link is wrong. Copy the link from the pin again.',
      // A home page can also be a bot wall, so one more try stays possible.
      retry: 'once',
    }
  }
  if (INSTAGRAM_SOUND.test(text)) {
    return {
      title: 'That is an Instagram sound, not a post',
      hint: 'Open the post you want on that site and paste the link from its address bar.',
      retry: 'no',
    }
  }

  if (INSTAGRAM_GATED.test(text)) {
    return {
      title: 'Instagram shows this one only to logged-in people',
      hint: 'The post is up and your link is right, but Instagram put a limit on it, so people who are not logged in can’t see it. Retrying won’t change this.',
      retry: 'no',
    }
  }
  if (INCONCLUSIVE.test(text)) {
    return {
      title: 'We couldn’t download this one',
      hint: 'The site didn’t say why. Posts that only open for signed-in accounts fail this way. Check it opens in a private browser window.',
      retry: 'once',
    }
  }
  // The two passing conditions come before the post-level guesses: their text
  // often also says "login" or "unavailable", and only these are worth a wait.
  if (RATE.test(text)) {
    return {
      title: 'Temporarily rate-limited',
      hint: 'The site is limiting how fast we can read posts. Your link is fine — try again in a few minutes.',
      retry: 'yes',
    }
  }
  if (NETWORK.test(text)) {
    return {
      title: 'Network hiccup',
      hint: 'The request timed out. Check your connection and try again.',
      retry: 'yes',
    }
  }
  if (AGE.test(text)) {
    return {
      title: 'Age-restricted content',
      hint: 'The platform gates this behind an age check, so it can’t be resolved without a logged-in account.',
      retry: 'once',
    }
  }
  if (PRIVATE.test(text)) {
    return {
      title: 'This post is private or login-only',
      hint: 'Only public posts can be downloaded. Make sure the account and post are public, then try again.',
      retry: 'once',
    }
  }
  if (REGION.test(text)) {
    return {
      title: 'Region-locked content',
      hint: 'The source restricts this by country and blocks our server’s region.',
      retry: 'once',
    }
  }
  if (GONE.test(text)) {
    return {
      title: 'Post unavailable',
      hint: 'It may have been deleted or made private. Double-check the link opens in a browser.',
      retry: 'once',
    }
  }
  if (UNSUPPORTED.test(text)) {
    return {
      title: 'Unsupported or malformed link',
      hint: 'Paste a full post URL (e.g. the share link) from a supported platform.',
      retry: 'no',
    }
  }
  return {
    title: 'Couldn’t process this link',
    hint: text || GENERIC_HINT,
    retry: 'once',
  }
}

/**
 * Whether to offer "Try again" after `repeats` identical failures of one link.
 * A passing condition always; a dead-end never; anything else only the first time.
 */
export function failureRetry(
  raw: string | undefined,
  url: string | undefined,
  context: ErrorContext = {},
  repeats = 1,
): boolean {
  const { retry } = friendlyError(raw, url, context)
  if (retry === 'yes') return true
  return retry === 'once' && repeats < 2
}

/** The next 00:00 UTC, when Cloudflare's daily count starts again, on the visitor's own clock. */
export function limitLiftsAt(now = new Date()): string {
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  // en-GB for every language: 24-hour Latin digits, which read the same inside Arabic.
  return midnight.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

/**
 * The banner line in the page's language. Server text has no translation, so
 * where English would show it raw, a translated page says the general sentence.
 * From the second identical failure, the hint says retrying won't help.
 */
export function failureLine(
  raw: string | undefined,
  url?: string,
  context: ErrorContext = {},
  repeats = 1,
): string {
  const { title, hint, retry } = friendlyError(raw, url, context)
  if (retry === 'once' && repeats >= 2) return `${dKnown(title)} — ${dKnown(REPEAT_HINT)}`
  const known = dKnown(hint)
  const shown = known === hint && !speaksEnglish() ? dKnown(GENERIC_HINT) : known
  return `${dKnown(title)} — ${shown.replace('{time}', limitLiftsAt())}`
}

/** A failed save's banner: the cause when it is known for sure, else the button's own line. */
export function saveFailure(error: unknown, otherwise: string): { text: string; retry?: boolean } {
  if (!endsTheRun(error)) return { text: otherwise }
  return { text: failureLine(error.message), retry: failureRetry(error.message, undefined) }
}

/** For a short slot: the server's words in English, the headline elsewhere. */
export function failureTitle(raw: string): string {
  // Our own limit's raw text is for the error board, so English shows the headline too.
  if (speaksEnglish() && !DAILY_LIMIT.test(raw)) return raw
  // A refusal made on this page is already a sentence with a translation.
  const known = dKnown(raw)
  return known === raw ? dKnown(friendlyError(raw).title) : known
}
