import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, FACEBOOK_SHARE_WALLED, facebookReelIsLive } from './downloader'
import { http } from './httpClient'

/**
 * Issue #67: share links landing on a reel Facebook shows nobody ended
 * inconclusive. Measured 2026-11-30 with the link crawler: a live reel carries
 * og:title, a removed one is a bare page titled "Facebook" with no og tag.
 */
const LIVE = '<head><title>X on Reels</title><meta property="og:title" content="X"/></head>'
const GONE = '<head><title>Facebook</title></head>'
const REEL = 'https://www.facebook.com/reel/999999999999999/'

function resolve(target: string, control: string | Error, url = REEL) {
  const d = new Downloader() as unknown as Record<string, unknown>
  for (const name of ['tryFacebookPlugin', 'tryFacebookScrape', 'tryCobaltInstances', 'tryFacebookSession', 'tryFacebookPhoto']) {
    d[name] = vi.fn().mockResolvedValue(null)
  }
  vi.spyOn(http, 'get').mockImplementation(async (asked: string) => {
    const page = asked === url ? target : control
    if (page instanceof Error) throw page
    return { data: page } as never
  })
  return (d as unknown as { downloadFacebook(u: string): Promise<unknown> })
    .downloadFacebook(url)
    .catch((e: Error) => e.message)
}

afterEach(() => vi.restoreAllMocks())

describe('a Facebook reel Facebook shows nobody', () => {
  it('tells a live page from an empty one', () => {
    expect(facebookReelIsLive(LIVE)).toBe(true)
    expect(facebookReelIsLive(GONE)).toBe(false)
  })

  it('ends as a confident private, not inconclusive', async () => {
    const message = await resolve(GONE, LIVE)
    expect(message).toBe(FACEBOOK_SHARE_WALLED)
    expect(failureCode(message as string)).toBe('private')
  })

  it('stays inconclusive for a live reel, a blocked crawler, or another shape', async () => {
    expect(await resolve(LIVE, LIVE)).toMatch(/Could not download/)
    expect(await resolve(GONE, GONE)).toMatch(/Could not download/)
    expect(await resolve(GONE, new Error('hang up'))).toMatch(/Could not download/)
    expect(await resolve(GONE, LIVE, 'https://www.facebook.com/watch/?v=9')).toMatch(/Could not download/)
  })
})
