import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { resolveFailure } from './apiRoutes'
import { Downloader, INSTAGRAM_SHARE_UNREAD, INSTAGRAM_SOUND } from './downloader'
import { friendlyError } from './errorMessages'
import { parseInstagramShortcode } from './validator'

/**
 * An Instagram share link that names no post to a browser agent. The chain has no
 * shortcode then, skips every method but Cobalt, and told 32 people in a week
 * (94 tries, 2026-12-23) that their post "is private", which nobody had answered.
 */
const SHARE = 'https://www.instagram.com/share/BAbCdEfGh12'
const REEL = 'https://www.instagram.com/reel/DaBcDeFgHiJ/'

const at = (finalUrl: string, status = 200) => {
  const res = new Response(null, { status })
  Object.defineProperty(res, 'url', { value: finalUrl })
  return res
}

/** Share-link answers by method: a browser asks with GET, the link crawler with HEAD. */
const instagram = (browser: string, crawler: string, crawlerStatus = 200) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (!String(input).startsWith(SHARE)) throw new TypeError('fetch failed')
    return init?.method?.toUpperCase() === 'HEAD' ? at(crawler, crawlerStatus) : at(browser)
  })

type Internals = {
  resolveInstagramUrl(url: string): Promise<{ url: string; throttled: boolean }>
  tryCobaltInstances(url: string): Promise<null>
}
const make = () => {
  const d = new Downloader()
  const inner = d as unknown as Internals
  vi.spyOn(inner, 'tryCobaltInstances').mockResolvedValue(null)
  return { d, inner }
}

describe('an Instagram share link', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it('is asked for once when the browser answer already names the post', async () => {
    const spy = instagram(REEL, SHARE)
    expect((await make().inner.resolveInstagramUrl(SHARE)).url).toBe(REEL)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('is asked for again as a link crawler when the browser answer names none', async () => {
    instagram(SHARE, REEL)
    expect((await make().inner.resolveInstagramUrl(SHARE)).url).toBe(REEL)
  })

  it('is not called private when neither answer names a post', async () => {
    instagram(SHARE, 'https://www.instagram.com/')
    const error = await make().d.downloadVideo(SHARE).then(
      () => null,
      (e: Error & { landed?: string }) => e,
    )
    expect(error?.message).toBe(INSTAGRAM_SHARE_UNREAD)
    expect(error?.landed).toBe('www|/')
    expect(failureCode(INSTAGRAM_SHARE_UNREAD)).toBe('inconclusive')
    expect(friendlyError(INSTAGRAM_SHARE_UNREAD, SHARE).title).toBe('We couldn’t download this one')
  })

  it('says to wait when Instagram answered the link crawler with a 429', async () => {
    // 18 of the 36 share links asked for on 2026-12-24 ended this way, and their
    // visitors were told the post may be private. One retried 8 times in a minute.
    instagram(SHARE, 'https://www.instagram.com/some/where', 429)
    const error = await make().d.downloadVideo(SHARE).then(
      () => null,
      (e: Error) => e,
    )
    expect(failureCode(error?.message ?? '')).toBe('rate_limited')
    expect(friendlyError(error?.message ?? '', SHARE).title).toBe('Temporarily rate-limited')
  })

  it.each([
    ['a share link that lands on one', SHARE],
    ['its own link', 'https://www.instagram.com/reels/audio/1234567890123456/'],
  ])('is called a sound when it opens one: %s', async (_name, link) => {
    instagram('https://www.instagram.com/reels/audio/1234567890123456/', 'https://www.instagram.com/')
    const { d, inner } = make()
    const error = await d.downloadVideo(link).catch((e: Error) => e)
    expect((error as Error).message).toBe(INSTAGRAM_SOUND)
    // A 500 files the visitor's link as a Worker crash.
    expect(resolveFailure(error, 'x').status).toBe(422)
    expect(inner.tryCobaltInstances).not.toHaveBeenCalled()
    expect(failureCode(INSTAGRAM_SOUND, link)).toBe('declined')
    expect(friendlyError(INSTAGRAM_SOUND, link).title).toBe('That is an Instagram sound, not a post')
  })

  it('never has a sound page read as a post id', () => {
    expect(parseInstagramShortcode('https://www.instagram.com/reels/audio/1234567890123456/')).toBeNull()
    expect(parseInstagramShortcode('https://www.instagram.com/reels/audioTzoftf/')).toBe('audioTzoftf')
  })

  it('never has its share code read as a post id', () => {
    expect(parseInstagramShortcode('https://www.instagram.com/share/reel/BAbCdEfGh12')).toBeNull()
    expect(parseInstagramShortcode('https://www.instagram.com/share/p/BAbCdEfGh12/')).toBeNull()
    expect(parseInstagramShortcode('https://www.instagram.com/some.one/reel/DaBcDeFgHiJ/')).toBe('DaBcDeFgHiJ')
  })
})
