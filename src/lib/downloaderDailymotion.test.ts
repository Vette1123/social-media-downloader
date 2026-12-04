import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, parseDailymotionId } from './downloader'
import { http } from './httpClient'

vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

/**
 * Issue #113, 2026-12-04: 11 of 41 Dailymotion resolves in 7 days failed as
 * "may be private" (inconclusive). The video behind them was public: the
 * Dailymotion API reads `xc04nhi` as published, not private, geo `allow`,
 * embeddable. Both public Cobalt instances answered `tunnel` and streamed
 * 0 bytes, and Dailymotion had nothing behind Cobalt. Its media is HLS only,
 * which this deployment cannot save as a file, so the honest answer for a
 * public video is the player (as for Vimeo) and for a gone one, the API's word.
 */

type Private = {
  downloadVideo(url: string): Promise<{ downloadUrl: string; embedUrl?: string; title: string }>
  tryStreamingCobalt(url: string): Promise<unknown>
  tryPageScrape(url: string): Promise<unknown>
}

const LINK = 'https://www.dailymotion.com/video/xc04nhi'
const PUBLIC = {
  id: 'xc04nhi',
  title: 'The Door Was Waiting',
  thumbnail_720_url: 'https://s1.dmcdn.net/v/x/x720',
  duration: 249,
  'owner.screenname': 'Zilal Stories',
  private: false,
  status: 'published',
  access_error: null,
  allow_embed: true,
}

function cobaltEmpty(api: { status: number; data: object }) {
  const d = new Downloader() as unknown as Private
  vi.spyOn(d, 'tryStreamingCobalt').mockResolvedValue(null)
  vi.spyOn(d, 'tryPageScrape').mockResolvedValue(null)
  const get = vi.spyOn(http, 'get').mockResolvedValue(api as never)
  return { d, get }
}

afterEach(() => vi.restoreAllMocks())

describe('a Dailymotion link', () => {
  it('names its video id, from either link shape', () => {
    expect(parseDailymotionId(LINK)).toBe('xc04nhi')
    expect(parseDailymotionId('https://dai.ly/xc04nhi')).toBe('xc04nhi')
    expect(parseDailymotionId('https://www.dailymotion.com/video/x84sh87?playlist=x6hynp')).toBe('x84sh87')
    expect(parseDailymotionId('https://www.dailymotion.com/user/someone')).toBeNull()
  })
})

describe('a public Dailymotion video Cobalt could not tunnel', () => {
  it('offers the player instead of calling the video private', async () => {
    const { d, get } = cobaltEmpty({ status: 200, data: PUBLIC })
    const result = await d.downloadVideo(LINK)
    expect(result.embedUrl).toBe('https://www.dailymotion.com/embed/video/xc04nhi')
    expect(result.downloadUrl).toBe('')
    expect(result.title).toBe('The Door Was Waiting')
    expect(String(get.mock.calls[0][0])).toContain('api.dailymotion.com/video/xc04nhi')
  })
})

describe('a Dailymotion video the API says is not watchable', () => {
  const reasonFor = async (api: { status: number; data: object }) => {
    const { d } = cobaltEmpty(api)
    const error = await d.downloadVideo(LINK).catch((e: Error) => e)
    return failureCode((error as Error).message)
  }

  it('is private when the owner made it private', async () => {
    expect(await reasonFor({ status: 200, data: { ...PUBLIC, private: true } })).toBe('private')
  })

  it('is unavailable when it was deleted', async () => {
    expect(
      await reasonFor({ status: 404, data: { error: { code: 404, type: 'not_found' } } }),
    ).toBe('unavailable')
  })

  it('is unavailable when it is not published or access is refused', async () => {
    expect(await reasonFor({ status: 200, data: { ...PUBLIC, status: 'rejected' } })).toBe(
      'unavailable',
    )
    expect(
      await reasonFor({ status: 200, data: { ...PUBLIC, access_error: { code: 'DM007' } } }),
    ).toBe('unavailable')
  })

  it('stays inconclusive when the API itself does not answer', async () => {
    expect(await reasonFor({ status: 503, data: {} })).toBe('inconclusive')
  })
})
