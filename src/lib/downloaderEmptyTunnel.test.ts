import { afterEach, describe, expect, it, vi } from 'vitest'
import { Downloader } from './downloader'

vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

/**
 * 2026-11-30, on a real phone: Cobalt's Dailymotion tunnel answers 200 with
 * Content-Length 0. The batch saved that 0-byte file and ticked the row.
 */
const LINK = 'https://www.dailymotion.com/video/x84sh87'
const VIDEO = { title: 'x', downloadUrl: 'https://cobalt.example/tunnel?id=a', tunnel: true }

type Private = {
  downloadVideo(url: string): Promise<{ downloadUrl: string }>
  tryCobaltInstance(instance: string, url: string): Promise<unknown>
  cobaltInstances: string[]
  tryPageScrape(url: string): Promise<unknown>
}

function setup(body: string, result: object = VIDEO) {
  const d = new Downloader() as unknown as Private
  vi.spyOn(d, 'tryCobaltInstance').mockImplementation(async () => ({ ...result }))
  vi.spyOn(d, 'tryPageScrape').mockResolvedValue(null)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { headers: { 'content-length': String(body.length) } })),
  )
  return d
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a Cobalt tunnel on a platform with no extractor of its own', () => {
  it('is refused when the file behind it is empty', async () => {
    await expect(setup('').downloadVideo(LINK)).rejects.toThrow()
  })

  it('is kept when it streams', async () => {
    expect((await setup('video bytes').downloadVideo(LINK)).downloadUrl).toBe(VIDEO.downloadUrl)
  })

  it('gives way to the next instance, whose tunnel does stream', async () => {
    const d = setup('video bytes')
    const dead = 'https://dead.example/tunnel'
    vi.mocked(d.tryCobaltInstance).mockImplementationOnce(async () => ({ ...VIDEO, downloadUrl: dead }))
    vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(u === dead ? '' : 'video bytes')))
    expect((await d.downloadVideo(LINK)).downloadUrl).toBe(VIDEO.downloadUrl)
    expect(d.tryCobaltInstance).toHaveBeenCalledTimes(2)
  })

  it('a direct CDN link is kept even when it refuses this server', async () => {
    const direct = { ...VIDEO, tunnel: false }
    expect((await setup('', direct).downloadVideo(LINK)).downloadUrl).toBe(VIDEO.downloadUrl)
  })
})
