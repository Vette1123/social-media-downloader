import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import {
  Downloader,
  SNAPCHAT_FILE_REFUSED,
  SNAPCHAT_SNAP_SHARE,
  SNAPCHAT_SPOTLIGHT_GONE,
  isSnapchatSnapShare,
  isSnapchatSpotlight,
} from './downloader'

/**
 * Measured 2026-12-12 against snapchat.com: a live Spotlight answers 200 with
 * og:video; a deleted one answers 404 with a 240 KB shell and no media;
 * `/@user/<id>` for a non-Spotlight id answers 200 with the creator's profile,
 * whose VideoObjects are OTHER Spotlights (the scraper returned the first one).
 */
const ID = 'W7_EDlXWTBiXAEEniNoMPwAAYcnV3cW1obG5lAaIS6HPkAaIS6HPJAAAAAA'
const SPOTLIGHT = `https://www.snapchat.com/spotlight/${ID}?share_id=abc&locale=en-US`
const DEAD = `https://www.snapchat.com/@someone/spotlight/${ID}?share_id=abc`
const SNAP = `https://www.snapchat.com/@someone/${ID}?invite_id=1&locale=en-US&share_id=abc&sid=2`
const PROFILE_HTML = `<html><head><meta property="og:title" content="View this Snap from Someone on Snapchat!"/>
<script type="application/ld+json">{"@type":"VideoObject","contentUrl":"https://cf-st.sc-cdn.net/o/other.27.IRZXSOY?mo=x&uc=46","name":"other spotlight"}</script></head></html>`

const noCobalt = { tryStreamingCobalt: async () => null }

function setup(fetchImpl: () => Promise<Response> = async () => new Response('')) {
  const d = new Downloader()
  vi.spyOn(d as unknown as typeof noCobalt, 'tryStreamingCobalt').mockResolvedValue(null)
  vi.stubGlobal('fetch', vi.fn(fetchImpl))
  return d
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Snapchat Spotlight and Snap-share links', () => {
  it('tells a Spotlight from a Snap share', () => {
    expect(isSnapchatSpotlight(SPOTLIGHT)).toBe(true)
    expect(isSnapchatSpotlight(DEAD)).toBe(true)
    expect(isSnapchatSpotlight(SNAP)).toBe(false)
    expect(isSnapchatSnapShare(SNAP)).toBe(true)
    expect(isSnapchatSnapShare(DEAD)).toBe(false)
    expect(isSnapchatSnapShare('https://www.snapchat.com/@someone/preview/facebook.jpg')).toBe(false)
  })

  it('says a Spotlight Snapchat answers 404 was deleted, as an unavailable failure', async () => {
    const d = setup(async () => new Response('<html>Snapchat</html>', { status: 404, headers: { 'content-type': 'text/html' } }))
    await expect(d.downloadVideo(DEAD)).rejects.toThrow(SNAPCHAT_SPOTLIGHT_GONE)
    expect(failureCode(SNAPCHAT_SPOTLIGHT_GONE)).toBe('unavailable')
  })

  it('still downloads a live Spotlight', async () => {
    const LIVE_HTML = `<html><head><meta property="og:title" content="Spotlight"/>
<meta property="og:video" content="https://cf-st.sc-cdn.net/d/live.mp4?uc=46"/>
<meta property="og:video:type" content="video/mp4"/></head></html>`
    const d = setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | Request) => {
        const u = typeof input === 'string' ? input : input.url
        if (u.includes('live.mp4')) {
          return new Response('x', { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': '1' } })
        }
        return new Response(LIVE_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
      }),
    )
    const result = await d.downloadVideo(SPOTLIGHT)
    expect(result?.downloadUrl).toContain('live.mp4')
  })

  it('says the file was refused, not that the post may be private, when only the file answers 403', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const page = `<html><head><meta property="og:video" content="https://cf-st.sc-cdn.net/d/refused.mp4?uc=46"/>
<meta property="og:video:type" content="video/mp4"/></head></html>`
    const d = setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | Request) => {
        const u = typeof input === 'string' ? input : input.url
        if (u.includes('sc-cdn.net')) return new Response('', { status: 403 })
        return new Response(page, { status: 200, headers: { 'content-type': 'text/html' } })
      }),
    )
    await expect(d.downloadVideo(SPOTLIGHT)).rejects.toThrow(SNAPCHAT_FILE_REFUSED)
    expect(failureCode(SNAPCHAT_FILE_REFUSED)).toBe('unavailable')
    expect(warn.mock.calls.flat().join('\n')).toContain('video file on cf-st.sc-cdn.net failed, status 403')
  })

  it('takes the file on the CDN, not a snapchat.com page named as the video', async () => {
    const file = 'https://cf-st.sc-cdn.net/o/realfile.27.IRZXSOY?uc=46'
    const page = `<html><head><script type="application/ld+json">{"@type":"VideoObject","contentUrl":"https://www.snapchat.com/@someone/spotlight/${ID}"}</script></head>
<body><video src="${file}"></video></body></html>`
    const d = setup()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | Request) => {
        const u = typeof input === 'string' ? input : input.url
        if (u === file) {
          return new Response('x', { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': '1' } })
        }
        if (u.includes('/@someone/')) return new Response('', { status: 403 })
        return new Response(page, { status: 200, headers: { 'content-type': 'text/html' } })
      }),
    )
    expect((await d.downloadVideo(SPOTLIGHT))?.downloadUrl).toContain('realfile')
  })

  it('refuses a /t/ code that lands on a Snap share', async () => {
    const d = setup(async () => {
      const r = new Response(PROFILE_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
      Object.defineProperty(r, 'url', { value: SNAP })
      return r
    })
    await expect(d.downloadVideo('https://www.snapchat.com/t/AbCdEf12')).rejects.toThrow(SNAPCHAT_SNAP_SHARE)
  })

  it('refuses a Snap share instead of returning the profile\'s first Spotlight', async () => {
    const d = setup(async () => new Response(PROFILE_HTML, { status: 200, headers: { 'content-type': 'text/html' } }))
    await expect(d.downloadVideo(SNAP)).rejects.toThrow(SNAPCHAT_SNAP_SHARE)
    expect(failureCode(SNAPCHAT_SNAP_SHARE)).toBe('declined')
  })
})
