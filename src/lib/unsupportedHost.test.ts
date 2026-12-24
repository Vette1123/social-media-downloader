import { describe, expect, it } from 'vitest'
import { failureCode } from './analyticsErrors'
import { failureRetry, friendlyError } from './errorMessages'
import {
  TELEGRAM_MEDIA_NOT_EMBEDDED,
  TELEGRAM_POST_NOT_FOUND,
  TELEGRAM_POST_TEXT_ONLY,
  TELEGRAM_PRIVATE_CHANNEL,
} from './telegramPost'

/**
 * t.me, google.com and friends failed 66% of generic resolves and were labelled
 * "private" (PostHog, 23 days): the chain's guess list says "may be private",
 * and nobody was told the site itself is the problem.
 */
const GUESS_LIST =
  'Could not download this generic content. The post may be private, region-locked, unavailable, or not supported.'

describe('a site we cannot read', () => {
  it.each(['https://t.me/+AbCdEfGh', 'https://www.google.com/search?q=cats'])(
    'says the site is unsupported, never private: %s',
    (url) => {
      const out = friendlyError(GUESS_LIST, url)
      expect(out.title).toBe('This site isn’t supported')
      expect(out.retry).toBe('no')
      expect(failureRetry(GUESS_LIST, url)).toBe(false)
    },
  )

  // Public channel posts have had their own extractor since 2026-11-16, and its
  // reasons were being replaced by "This site isn't supported" (23 people in 7 days).
  it.each([
    [TELEGRAM_MEDIA_NOT_EMBEDDED, 'https://t.me/durov/566', 'Telegram keeps this one in its app'],
    [TELEGRAM_POST_NOT_FOUND, 'https://t.me/s/durov/566', 'This post is private or login-only'],
    [TELEGRAM_PRIVATE_CHANNEL, 'https://t.me/c/1234567890/55', 'This post is private or login-only'],
    [TELEGRAM_POST_TEXT_ONLY, 't.me/durov/566', 'Couldn’t process this link'],
  ])('gives the real reason for a Telegram post: %s', (reason, url, title) => {
    expect(friendlyError(reason, url).title).toBe(title)
  })

  it('believes an extractor that says the site is not supported', () => {
    expect(friendlyError('This site is not supported, login required').title).toBe(
      'This site isn’t supported',
    )
  })

  it('keeps the private copy for a supported platform', () => {
    expect(
      friendlyError('This account is private', 'https://www.instagram.com/p/abc123/').title,
    ).toBe('This post is private or login-only')
  })
})

describe('failureCode on a host we do not support', () => {
  it('is unsupported, not private, when the link says why', () => {
    const msg = 'Could not download this generic content. Login required, the post may be private.'
    expect(failureCode(msg, 'https://t.me/+AbCdEfGh')).toBe('unsupported')
    expect(failureCode(TELEGRAM_MEDIA_NOT_EMBEDDED, 'https://t.me/durov/566')).toBe('unavailable')
    expect(failureCode(msg, 'https://www.instagram.com/p/abc123/')).not.toBe('unsupported')
    expect(failureCode('HTTP 429', 'https://t.me/+AbCdEfGh')).toBe('rate_limited')
  })
})
