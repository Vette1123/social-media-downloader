import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, TIKTOK_POST_GONE, tiktokPreviewIsLive } from './downloader'
import { http } from './httpClient'

/**
 * Issue #70: every TikTok give-up ended "might be blocking requests or the video
 * is private", inconclusive, even for a removed post. Measured 2026-11-28, the
 * link crawler's preview page is titled "TikTok · <author>" for a live post and
 * "Visit TikTok to discover videos!" for a removed one; oembed answers 200 for
 * both. A known-good control guards against a crawler TikTok blocks outright.
 */

type Private = { downloadTikTok(url: string): Promise<unknown> }

const LIVE = '<html><head><title>TikTok · MrBeast</title></head></html>'
const GENERIC = '<html><head><title>Visit TikTok to discover videos!</title></head></html>'
const POST = 'https://www.tiktok.com/@someone/video/7400000000000000123'

function chainFails(): Private {
  const d = new Downloader() as unknown as Record<string, unknown>
  for (const name of ['tryTikwmMethod', 'tryTikTokCobalt', 'tryYtDlpTikTok', 'trySnaptikMethod', 'trySSSMethod', 'tryDirectTikTokScraping']) {
    d[name] = vi.fn().mockResolvedValue(null)
  }
  return d as unknown as Private
}

function pages(target: string, control: string | Error) {
  vi.spyOn(http, 'get').mockImplementation(async (url: string) => {
    const page = String(url).includes('scout2015') ? control : target
    if (page instanceof Error) throw page
    return { data: page } as never
  })
}

afterEach(() => vi.restoreAllMocks())

describe('a TikTok post TikTok itself shows nothing for', () => {
  it('reads a live title and a generic one', () => {
    expect(tiktokPreviewIsLive(LIVE)).toBe(true)
    expect(tiktokPreviewIsLive(GENERIC)).toBe(false)
  })

  it('ends as a confident unavailable, not inconclusive', async () => {
    pages(GENERIC, LIVE)
    const error = await chainFails().downloadTikTok(POST).catch((e: Error) => e)
    expect((error as Error).message).toBe(TIKTOK_POST_GONE)
    expect(failureCode((error as Error).message)).toBe('unavailable')
  })

  it('stays inconclusive when the control is generic too (crawler blocked)', async () => {
    pages(GENERIC, GENERIC)
    await expect(chainFails().downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
  })

  it('stays inconclusive when the post still has a live preview', async () => {
    pages(LIVE, LIVE)
    await expect(chainFails().downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
  })

  it('stays inconclusive when the preview request itself fails', async () => {
    pages(GENERIC, new Error('socket hang up'))
    await expect(chainFails().downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
  })
})
