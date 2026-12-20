import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { failureCode } from './analyticsErrors'
import { Downloader } from './downloader'
import { SiteNotAnsweringError } from './pageScrape'

/**
 * 2026-12-20: one link worked at 11:36, failed three times in 31 s at 13:06 and
 * worked again at 13:33. It was never retried, and was reported as an
 * unsupported site.
 */
const PAGE = 'https://clips.example/video/one'
const FILE = 'https://cdn.example/one.mp4'
const HTML = `<html><head><title>One</title></head><body><video><source src="${FILE}" type="video/mp4"></video>${'<p>filler</p>'.repeat(400)}</body></html>`

const page = () => new Response(HTML, { status: 200, headers: { 'content-type': 'text/html' } })
const file = () =>
  new Response(new Uint8Array(64), {
    status: 206,
    headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-63/2048' },
  })
const status = (code: number) => () => new Response('no', { status: code })

type Answer = () => Response

/** Each URL's answers in order; the last one repeats. Anything else is a 404. */
function scrape(pages: Answer[], files: Answer[]) {
  const asked: string[] = []
  const next = (list: Answer[]) => (list.length > 1 ? list.shift()! : list[0])()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input)
      asked.push(url)
      if (url === PAGE) return next(pages)
      if (url === FILE) return next(files)
      return new Response('nope', { status: 404 })
    }),
  )
  const d = new Downloader() as unknown as {
    tryPageScrape: (url: string) => Promise<{ downloadUrl: string } | null>
  }
  return { result: d.tryPageScrape(PAGE), count: (url: string) => asked.filter((u) => u === url).length }
}

beforeEach(() => {
  vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
  vi.stubEnv('PAGE_RELAY_KEY', '')
  vi.stubEnv('SCRAPE_UNLOCKER_URL', '')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('a site that stops answering for a moment', () => {
  it('asks for the page again after a 503', async () => {
    const { result } = scrape([status(503), page], [file])
    await expect(result).resolves.toMatchObject({ downloadUrl: FILE })
  })

  it('asks for the video file again after a 502', async () => {
    const { result } = scrape([page], [status(502), file])
    await expect(result).resolves.toMatchObject({ downloadUrl: FILE })
  })

  it.each([
    ['page', [status(503)], [file]],
    ['video file', [page], [status(503)]],
  ])('says the site is down, and logs why, when the %s stays down', async (_, pages, files) => {
    const { result } = scrape(pages, files)
    const error = await result.then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(SiteNotAnsweringError)
    expect(failureCode((error as Error).message, PAGE)).toBe('unavailable')
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(/clips\.example.*503/))
  })

  it('does not ask twice for a file that is gone', async () => {
    const { result, count } = scrape([page], [status(404)])
    await expect(result).resolves.toBeNull()
    expect(count(FILE)).toBe(1)
  })
})
