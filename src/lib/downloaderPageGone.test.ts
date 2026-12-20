import { afterEach, describe, expect, it, vi } from 'vitest'

import { failureCode } from './analyticsErrors'
import { Downloader, PAGE_GONE } from './downloader'

const PAGE = 'https://clips.example/video/one'

/** A site whose page answers `status`, and the requests made along the way. */
function site(status: number): { downloader: Downloader; asked: string[] } {
  const asked: string[] = []
  const downloader = new Downloader()
  const chain = downloader as unknown as { tryStreamingCobalt: () => Promise<null> }
  vi.spyOn(chain, 'tryStreamingCobalt').mockResolvedValue(null)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      asked.push(input instanceof Request ? input.url : String(input))
      return new Response('gone', { status, headers: { 'content-type': 'text/html' } })
    }),
  )
  return { downloader, asked }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The 403 counterpart, which must still reach the relay, is in universalFallback.test.ts.
describe('a page its own site removed', () => {
  it('says so, as an expected failure, without asking a relay', async () => {
    const { downloader, asked } = site(410)
    await expect(downloader.downloadVideo(PAGE)).rejects.toThrow(PAGE_GONE)
    expect(asked).toEqual([PAGE])
    expect(failureCode(PAGE_GONE, PAGE)).toBe('unavailable')
  })
})
