import { afterEach, describe, expect, it, vi } from 'vitest'
import { frameShowsPage, startBrowserDownload } from './browserDownload'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fakeFrame(href: string | Error) {
  let onLoad = () => {}
  const frame = {
    style: {},
    addEventListener: (_: string, fn: () => void) => {
      onLoad = fn
    },
    remove: vi.fn(),
    contentWindow: {
      location: {
        get href(): string {
          if (href instanceof Error) throw href
          return href
        },
      },
    },
  }
  return { frame, load: () => onLoad() }
}

describe('handing a file to the browser', () => {
  it('a blank frame is a download; a page or an unreadable frame is a failure', () => {
    expect(frameShowsPage(fakeFrame('about:blank').frame as never)).toBe(false)
    expect(frameShowsPage(fakeFrame('https://x.example/api/video').frame as never)).toBe(true)
    expect(frameShowsPage(fakeFrame(new Error('cross-origin')).frame as never)).toBe(true)
  })

  it('reports a failure only when a page came back', () => {
    vi.useFakeTimers()
    for (const [href, calls] of [
      ['about:blank', 0],
      ['https://x.example/e', 1],
    ] as const) {
      const { frame, load } = fakeFrame(href)
      vi.stubGlobal('document', {
        createElement: () => frame,
        body: { appendChild: vi.fn() },
      })
      const onFail = vi.fn()
      startBrowserDownload('/api/video?url=x&dl=a.mp4', onFail)
      load()
      expect(onFail).toHaveBeenCalledTimes(calls)
    }
  })
})
