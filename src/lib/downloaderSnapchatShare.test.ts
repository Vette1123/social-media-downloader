import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode, isExpectedFailure } from './analyticsErrors'
import { Downloader, SNAPCHAT_SHARE_GONE, isSnapchatShortCode } from './downloader'

/**
 * `snapchat.com/t/<code>` failed 28 times in a week: 22 as a "may be private"
 * guess, 6 as unsupported, none saying where the code went. Snapchat answers a
 * dead code 404 with no redirect; a live one is followed and a miss now names
 * where it landed.
 */
const CODE = 'https://www.snapchat.com/t/AbCdEfGh'
const PROFILE = 'https://www.snapchat.com/add/someone?share_id=x'

type Private = {
  followRedirect(u: string): Promise<{ url: string; answered: boolean; status?: number }>
  downloadGeneric(): Promise<never>
}

function setup(hop: { url: string; answered: boolean; status?: number }) {
  const d = new Downloader()
  const p = d as unknown as Private
  vi.spyOn(p, 'followRedirect').mockResolvedValue(hop)
  vi.spyOn(p, 'downloadGeneric').mockRejectedValue(new Error('No video or image was found.'))
  return d
}

afterEach(() => vi.restoreAllMocks())

describe('Snapchat /t/ share codes', () => {
  it('names the code shape', () => {
    expect(isSnapchatShortCode(CODE)).toBe(true)
    expect(isSnapchatShortCode('https://www.snapchat.com/spotlight/abc')).toBe(false)
  })

  it('says a code Snapchat answers 404 is gone, as an expected failure', async () => {
    const d = setup({ url: CODE, answered: false, status: 404 })
    await expect(d.downloadVideo(CODE)).rejects.toThrow(SNAPCHAT_SHARE_GONE)
    expect(failureCode(SNAPCHAT_SHARE_GONE)).toBe('unavailable')
    expect(isExpectedFailure(failureCode(SNAPCHAT_SHARE_GONE))).toBe(true)
  })

  it('does not call a timeout a dead code', async () => {
    const d = setup({ url: CODE, answered: false })
    await expect(d.downloadVideo(CODE)).rejects.toThrow('No video or image')
  })

  it('records where a live code landed when nothing resolves', async () => {
    const d = setup({ url: PROFILE, answered: true, status: 200 })
    const error = await d.downloadVideo(CODE).catch((e: Error & { landed?: string }) => e)
    expect((error as Error & { landed?: string }).landed).toMatch(/\/add\//)
    expect((error as Error & { landed?: string }).landed).not.toMatch(/someone/)
  })
})
