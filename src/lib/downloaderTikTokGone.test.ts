import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, TIKTOK_POST_AGE, TIKTOK_POST_CLOSED, TIKTOK_POST_GONE, resetCobaltMiss, tiktokPreviewIsLive } from './downloader'
import { http } from './httpClient'

// As on the Worker: no yt-dlp, so the MP3 fallback goes straight to the video resolve.
vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

/**
 * Issue #70: every TikTok give-up ended "might be blocking requests or the video
 * is private", inconclusive, even for a removed post. Measured 2026-11-28, the
 * link crawler's preview page is titled "TikTok · <author>" for a live post and
 * "Visit TikTok to discover videos!" for a removed one; oembed answers 200 for
 * both. A known-good control guards against a crawler TikTok blocks outright.
 */

type Private = { downloadTikTok(url: string): Promise<unknown> }

const LIVE = '<html><head><title>TikTok · MrBeast</title></head></html>'
// Recorded from production Workers Logs, 2026-12-05: TikTok now prefixes a live
// preview title, and serves the generic one in the visitor's locale.
const LIVE_PREFIXED =
  '<html><head><title>Watch the full video now! TikTok · Scout, Suki & Stella</title></head></html>'
const GENERIC_VI = '<html><head><title>Truy cập TikTok để khám phá video!</title></head></html>'
const GENERIC ='<html><head><title>Visit TikTok to discover videos!</title></head></html>'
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

afterEach(() => {
  resetCobaltMiss()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a TikTok post TikTok itself shows nothing for', () => {
  it('reads a live title and a generic one', () => {
    expect(tiktokPreviewIsLive(LIVE)).toBe(true)
    expect(tiktokPreviewIsLive(GENERIC)).toBe(false)
  })

  it('reads the prefixed live title TikTok serves since 2026-12-04', () => {
    expect(tiktokPreviewIsLive(LIVE_PREFIXED)).toBe(true)
    expect(tiktokPreviewIsLive(GENERIC_VI)).toBe(false)
  })

  it('ends unavailable against the prefixed control, in any locale of the generic title', async () => {
    pages(GENERIC_VI, LIVE_PREFIXED)
    const error = await chainFails().downloadTikTok(POST).catch((e: Error) => e)
    expect((error as Error).message).toBe(TIKTOK_POST_GONE)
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

  // Reopened 2026-12-04: no `unavailable` verdict since 2026-11-30 14:53, every
  // TikTok give-up inconclusive again, and nothing in the logs says whether the
  // control post died or TikTok retitled its preview. The quiet branch now
  // names both answers.
  it('says why the verdict stayed quiet, with both titles', async () => {
    pages(GENERIC, '<html><head><title>New preview title | TikTok</title></head></html>')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(chainFails().downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
    const line = warn.mock.calls.map((c) => c.join(' ')).find((l) => l.includes('preview verdict'))
    expect(line).toContain('control not live')
    expect(line).toContain('New preview title | TikTok')
    expect(line).toContain('Visit TikTok to discover videos!')
  })

  it('stays inconclusive when the preview request itself fails', async () => {
    pages(GENERIC, new Error('socket hang up'))
    await expect(chainFails().downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
  })
})

/**
 * 2026-12-24, issue #70 reopened: the failing links were posts whose preview is
 * live while TikTok's own page refuses to play them, which Cobalt reports as
 * `content.post.unavailable`. The visitor read "TikTok might be blocking requests".
 */
describe('a TikTok post that exists but TikTok plays for nobody we can ask', () => {
  const refusing = (codes: string[]) => {
    const d = chainFails() as unknown as Record<string, unknown>
    delete d.tryTikTokCobalt // the real one, down to the instance call
    // A getter on the class, so an own property has to be defined over it.
    Object.defineProperty(d, 'cobaltInstances', { value: codes.map((_, i) => `https://cobalt${i}.example/`) })
    d.tryCobaltInstance = vi.fn(async (instance: string) => {
      const code = codes[Number(/cobalt(\d)/.exec(instance)![1])]
      throw Object.assign(new Error('status 400'), { cobaltCode: code })
    })
    return d as unknown as Private
  }
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {})

  it('says TikTok refuses it, once every source has missed', async () => {
    pages(LIVE, LIVE)
    quiet()
    const chain = refusing(['error.api.content.post.unavailable', 'error.api.fetch.fail'])
    const error = (await chain.downloadTikTok(POST).catch((e: Error) => e)) as Error
    expect(error.message).toBe(TIKTOK_POST_CLOSED)
    expect(failureCode(error.message)).toBe('private')
  })

  it('says the post is age-restricted when that is what TikTok answered, memo included', async () => {
    pages(LIVE, LIVE)
    quiet()
    const age = ['error.api.content.post.age', 'error.api.content.post.age']
    await expect(refusing(age).downloadTikTok(POST)).rejects.toThrow(TIKTOK_POST_AGE)
    await expect(refusing(age).downloadTikTok(POST)).rejects.toThrow(TIKTOK_POST_AGE)
    expect(failureCode(TIKTOK_POST_AGE)).toBe('private')
  })

  it('says the same on a second press, when the refusal comes from the memo', async () => {
    pages(LIVE, LIVE)
    quiet()
    const both = ['error.api.content.post.unavailable', 'error.api.content.post.unavailable']
    await refusing(both).downloadTikTok(POST).catch(() => {})
    await expect(refusing(both).downloadTikTok(POST)).rejects.toThrow(TIKTOK_POST_CLOSED)
  })

  it('still says removed when TikTok shows nothing for the post at all', async () => {
    pages(GENERIC, LIVE)
    quiet()
    await expect(refusing(['error.api.content.post.unavailable']).downloadTikTok(POST)).rejects.toThrow(TIKTOK_POST_GONE)
  })

  it('stays inconclusive when the instances failed for their own reasons', async () => {
    pages(LIVE, LIVE)
    quiet()
    await expect(refusing(['error.api.fetch.fail']).downloadTikTok(POST)).rejects.toThrow(/might be blocking/)
  })

  it('keeps the verdict for an MP3, instead of blaming the audio source', async () => {
    pages(LIVE, LIVE)
    quiet()
    const proto = Downloader.prototype as unknown as { downloadTikTok: () => Promise<unknown> }
    vi.spyOn(proto, 'downloadTikTok').mockImplementation(async function (this: { cobaltPostClosed: string }) {
      throw new Error(this.cobaltPostClosed || TIKTOK_POST_GONE)
    } as never)
    const audio = new Downloader({ mode: 'audio' }) as unknown as Record<string, unknown>
    Object.defineProperty(audio, 'cobaltInstances', { value: ['https://cobalt0.example/'] })
    audio.tryCobaltInstance = vi.fn().mockRejectedValue(
      Object.assign(new Error('status 400'), { cobaltCode: 'error.api.content.post.unavailable' }),
    )
    await expect((audio as unknown as Downloader).downloadVideo(POST)).rejects.toThrow(TIKTOK_POST_CLOSED)
  })
})
