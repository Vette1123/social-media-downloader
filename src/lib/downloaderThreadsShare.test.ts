import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, THREADS_SHARE_GONE, THREADS_SHARE_CONTROL } from './downloader'

/**
 * A dead Threads share code answers the link crawler 200 without redirecting.
 * The chain then ran four extractors (3-12 s) to a "may be private" guess: 32
 * events from 8 people in five days (2026-11-29). The control link keeps a
 * Threads block from reading as "deleted" for every visitor.
 */
const DEAD = 'https://www.threads.com/share/BAAAAAAAAA'
const POST = 'https://www.threads.com/@someone/post/Dc1j54Rmhw4'

const at = (finalUrl: string, status = 200) => {
  const res = new Response(null, { status })
  Object.defineProperty(res, 'url', { value: finalUrl })
  return res
}

/** HEAD answers for the dead link and the control; everything else fails. */
const threads = (dead: () => Response, control: () => Response) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method?.toUpperCase() !== 'HEAD') throw new TypeError('fetch failed')
    return String(input).startsWith(THREADS_SHARE_CONTROL) ? control() : dead()
  })

/** The chain behind the verdict is stubbed: reaching it at all is the result. */
const failure = () => {
  const d = new Downloader()
  vi.spyOn(
    d as unknown as { downloadGeneric(): Promise<never> },
    'downloadGeneric',
  ).mockRejectedValue(new Error('reached the chain'))
  return d.downloadVideo(DEAD).then(
    () => '',
    (e: Error) => e.message,
  )
}

describe('a Threads share link that names no post', () => {
  afterEach(() => vi.restoreAllMocks())

  it('gets its verdict from two requests when a known link still redirects', async () => {
    const spy = threads(() => at(DEAD), () => at(POST))
    expect(await failure()).toBe(THREADS_SHARE_GONE)
    expect(spy).toHaveBeenCalledTimes(2)
    expect(failureCode(THREADS_SHARE_GONE)).toBe('unavailable')
  })

  // #173: the same dead code, sent to the home page instead of staying where it was.
  it('reads the home page with an error as a dead code too', async () => {
    threads(() => at('https://www.threads.com/?error=invalid_post'), () => at(POST))
    expect(await failure()).toBe(THREADS_SHARE_GONE)
    for (const control of [THREADS_SHARE_CONTROL, 'https://www.threads.com/?error=invalid_post']) {
      threads(() => at('https://www.threads.com/?error=invalid_post'), () => at(control))
      expect(await failure(), control).toBe('reached the chain')
    }
  })

  it('does not blame the post when the known link does not redirect either', async () => {
    threads(() => at(DEAD), () => at(THREADS_SHARE_CONTROL))
    expect(await failure()).toBe('reached the chain')
  })

  it('does not blame the post on an error status', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    threads(() => at(DEAD, 429), () => at(POST))
    expect(await failure()).toBe('reached the chain')
    expect(warn).toHaveBeenCalledWith('threads share: no redirect, status 429')
  })

  // 25 and 26 Dec 2026: the redirect did not come, and the chain asked for the embed of the
  // share link itself, which is a 404 every time. The post was one more ask away.
  it('asks a share link again when its redirect did not come', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let asked = 0
    threads(() => (++asked === 1 ? at(DEAD, 429) : at(POST)), () => at(POST))
    const d = new Downloader()
    const chain = vi
      .spyOn(d as unknown as { downloadGeneric(url: string): Promise<never> }, 'downloadGeneric')
      .mockRejectedValue(new Error('reached the chain'))
    await d.downloadVideo(DEAD).catch(() => {})
    expect(asked).toBe(2)
    expect(chain.mock.calls[0][0]).toBe(POST)
  })

  it('never asks for the embed of a share link', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(at(DEAD, 404))
    const d = new Downloader() as unknown as { tryThreadsEmbed(url: string): Promise<unknown> }
    expect(await d.tryThreadsEmbed(DEAD)).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })
})
