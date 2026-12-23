import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WARM_DELAY_MS, warmOnFirstInteraction } from './warmPrefetch'

describe('warmOnFirstInteraction', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // A browser that is idle the moment it is asked, as it is between a finger
    // landing on Download and lifting off it.
    vi.stubGlobal('requestIdleCallback', (run: () => void) => run())
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('stays out of the first tap, even when the browser is idle inside it', () => {
    const target = new EventTarget()
    const warm = vi.fn()
    warmOnFirstInteraction(target, warm)
    target.dispatchEvent(new Event('touchstart'))
    vi.advanceTimersByTime(1000)
    expect(warm).not.toHaveBeenCalled()
    vi.advanceTimersByTime(WARM_DELAY_MS)
    expect(warm).toHaveBeenCalledTimes(1)
  })

  it('warms once however many times the visitor touches the page', () => {
    const target = new EventTarget()
    const warm = vi.fn()
    warmOnFirstInteraction(target, warm)
    for (const name of ['touchstart', 'pointerdown', 'scroll', 'keydown']) {
      target.dispatchEvent(new Event(name))
    }
    vi.runAllTimers()
    expect(warm).toHaveBeenCalledTimes(1)
  })
})
