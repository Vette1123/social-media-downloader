import { afterEach, describe, expect, it, vi } from 'vitest'

import { failureCode, isExpectedFailure } from './analyticsErrors'
import { failureLine, failureRetry, failureTitle, friendlyError, limitLiftsAt, saveFailure } from './errorMessages'
import { fetchOk, fetchPart } from './mediaFetch'
import { readResolveAnswer, refusalError } from './resolveAnswer'
import { isTransientError } from './retry'

const page = (status: number) =>
  new Response('<!DOCTYPE html><html><body>Just a moment...</body></html>', {
    status,
    headers: { 'content-type': 'text/html; charset=UTF-8' },
  })

/**
 * A LinkedIn resolve got an HTML page back from /api/download (2026-11-25) and the
 * visitor read "Unexpected token '<'", filed as our fault with no status.
 */
describe('reading the /api/download answer', () => {
  it('passes a JSON answer through', async () => {
    const res = new Response(JSON.stringify({ success: true }), {
      headers: { 'content-type': 'application/json' },
    })
    await expect(readResolveAnswer(res)).resolves.toEqual({ success: true })
  })

  it('names the status of an HTML page instead of a JSON parse error', async () => {
    const err = await readResolveAnswer(page(403)).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toMatch(/Unexpected token/)
    expect((err as Error).message).toMatch(/\bHTTP 403\b/)
    expect((err as { response?: { status?: number } }).response?.status).toBe(403)
  })

  it('files a challenge page as unavailable and an HTML 500 as our fault', async () => {
    const challenge = (await readResolveAnswer(page(403)).catch((e: Error) => e)) as Error
    const crash = (await readResolveAnswer(page(500)).catch((e: Error) => e)) as Error
    expect(failureCode(challenge.message)).toBe('unavailable')
    expect(failureCode(crash.message)).toBe('server')
  })

  /**
   * 2026-12-30, 15:39 UTC to midnight: the Worker's 100,000 requests of the day were spent and
   * Cloudflare answered every download itself. 142 people read "the site is limiting how fast we
   * can read posts, try again in a few minutes", and it was filed as an expected failure.
   */
  it('says when our own daily limit is spent, and files it as ours', async () => {
    const capped = new Response(
      '<!doctype html><title>This website has been temporarily rate limited | Cloudflare</title><h1>Error 1027</h1>',
      { status: 429, headers: { 'content-type': 'text/html' } },
    )
    const { message } = (await readResolveAnswer(capped).catch((e: Error) => e)) as Error
    expect(failureLine(message)).toMatch(/reached its limit for today.* at \d\d:\d\d your time/)
    expect(failureRetry(message, undefined)).toBe(false)
    expect(isExpectedFailure(failureCode(message))).toBe(false)
  })

  // An iPhone, 2027-01-01: one of many saves came back 200 and cut short. It was filed as
  // our fault; the same link, tapped again, answered in 130 ms.
  it.each(['', '{"success":true,"downloadUrl":"https://cdn'])('calls a cut-off 200 a dropped connection: %j', async (body) => {
    const error = (await readResolveAnswer(new Response(body)).catch((e: Error) => e)) as Error
    expect(isTransientError(error)).toBe(true)
    expect(failureCode(error.message)).toBe('network')
    expect(friendlyError(error.message).title).toBe('Network hiccup')
  })

  it('keeps an ordinary edge 429 a rate limit that passes', async () => {
    const { message } = (await readResolveAnswer(page(429)).catch((e: Error) => e)) as Error
    expect(failureCode(message)).toBe('rate_limited')
    expect(failureRetry(message, undefined)).toBe(true)
  })
})

describe('limitLiftsAt', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['Asia/Jakarta', '07:00'],
    ['America/Sao_Paulo', '21:00'],
    ['Asia/Kolkata', '05:30'],
    ['UTC', '00:00'],
  ])('is midnight UTC on a clock in %s', (zone, shown) => {
    vi.stubEnv('TZ', zone)
    expect(limitLiftsAt(new Date('2026-12-31T15:39:00Z'))).toBe(shown)
  })
})

/** The same day, 8 people met the limit while saving, and a gallery blamed expired links. */
describe('saving a file while our daily limit is spent', () => {
  afterEach(() => vi.unstubAllGlobals())

  const saveError = async (answer: Response) => {
    vi.stubGlobal('fetch', async () => answer)
    return fetchOk('/api/images', { method: 'POST' }).catch((e: unknown) => e)
  }

  it('says so, and files it as ours', async () => {
    const error = await saveError(new Response('<h2>Error 1027</h2>', { status: 429 }))
    const shown = saveFailure(error, 'The links may have expired')
    expect(shown.text).toMatch(/reached its limit for today/)
    // The banner offers "Try again" unless told not to, right under "trying won't work".
    expect(shown.retry).toBe(false)
    expect(failureCode((error as Error).message)).toBe('server')
    expect(error).toMatchObject({ response: { status: 429 } })
  })

  it('gives a batch row the headline, not our own error text', () => {
    expect(failureTitle(refusalError(429, 'error 1027').message)).toBe(
      'Our downloader has reached its limit for today',
    )
  })

  it('keeps the button\'s own line for a refusal it cannot name', async () => {
    const error = await saveError(new Response('slow down', { status: 429 }))
    expect((error as Error).message).toBe('HTTP 429')
    expect(saveFailure(error, 'The links may have expired')).toEqual({ text: 'The links may have expired' })
  })

  it('is filed as ours for a file of a batch too', async () => {
    vi.stubGlobal('fetch', async () => new Response('<h2>Error 1027</h2>', { status: 429 }))
    const error = await fetchPart('/api/image?n=1', 'jpg').catch((e: unknown) => e)
    expect(failureCode((error as Error).message)).toBe('server')
  })

  it('reports a refusal by our own gallery route under its own name', async () => {
    vi.stubGlobal('fetch', async () => new Response('challenge', { status: 403 }))
    const error = await fetchOk('/api/images', {}, 'Failed to resolve image URLs').catch((e: unknown) => e)
    // "HTTP 403" is a media host's refusal: expected, so error tracking never sees it.
    expect(failureCode((error as Error).message)).toBe('upstream')
  })

  it('names a dropped connection', () => {
    const shown = saveFailure(new TypeError('Failed to fetch'), 'The links may have expired')
    expect(shown.text).toMatch(/connection/)
    expect(shown.retry).toBe(true)
  })
})
