import { afterEach, describe, expect, it, vi } from 'vitest'
import { frameShowsPage, promptWatch, startBrowserDownload } from './browserDownload'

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

describe("the browser's own prompt", () => {
  const page = (focused: boolean) => ({
    focused,
    visibilityState: 'visible' as DocumentVisibilityState,
    hasFocus() {
      return this.focused
    },
  })

  async function track(wait: Promise<void>) {
    let done = false
    void wait.then(() => (done = true))
    await vi.advanceTimersByTimeAsync(1000)
    return () => done
  }

  it('holds the run until it is answered, and says so', async () => {
    vi.useFakeTimers()
    const doc = page(true)
    const watch = promptWatch(doc, 60_000)
    doc.focused = false
    const onAsk = vi.fn()
    const done = await track(watch.settled(onAsk))
    expect(done()).toBe(false)
    doc.visibilityState = 'hidden'
    await vi.advanceTimersByTimeAsync(1000)
    expect(done()).toBe(false)
    expect(onAsk).toHaveBeenCalledOnce()
    doc.focused = true
    await vi.advanceTimersByTimeAsync(300)
    expect(done()).toBe(true)
  })

  it('never holds a run with no prompt, in the background, or cancelled', async () => {
    vi.useFakeTimers()
    const focused = page(true)
    expect((await track(promptWatch(focused, 60_000).settled(vi.fn())))()).toBe(true)
    expect((await track(promptWatch(page(false), 60_000).settled(vi.fn())))()).toBe(true)
    const hidden = page(true)
    const watch = promptWatch(hidden, 60_000)
    hidden.focused = false
    const abort = AbortSignal.abort()
    expect((await track(watch.settled(vi.fn(), abort)))()).toBe(true)
    hidden.visibilityState = 'hidden'
    expect((await track(watch.settled(vi.fn())))()).toBe(true)
  })

  it('gives up for the whole run after one minute', async () => {
    vi.useFakeTimers()
    const doc = page(true)
    const watch = promptWatch(doc, 60_000)
    doc.focused = false
    const first = await track(watch.settled(vi.fn()))
    await vi.advanceTimersByTimeAsync(60_500)
    expect(first()).toBe(true)
    const onAsk = vi.fn()
    expect((await track(watch.settled(onAsk)))()).toBe(true)
    expect(onAsk).not.toHaveBeenCalled()
  })
})
