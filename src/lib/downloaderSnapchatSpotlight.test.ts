import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import {
  Downloader,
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

function setup(fetchImpl: () => Promise<Response>) {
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

  it('refuses a Snap share instead of returning the profile\'s first Spotlight', async () => {
    const d = setup(async () => new Response(PROFILE_HTML, { status: 200, headers: { 'content-type': 'text/html' } }))
    await expect(d.downloadVideo(SNAP)).rejects.toThrow(SNAPCHAT_SNAP_SHARE)
    expect(failureCode(SNAPCHAT_SNAP_SHARE)).toBe('unsupported')
  })
})
