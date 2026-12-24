import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachedNudgeDue, attachedNudgeKind, queueHintKey } from './proSignals'

describe('queueHintKey', () => {
  it('invites a paste only from somebody who can run it', () => {
    expect(queueHintKey(true, true)).toBe('batchHint')
    expect(queueHintKey(false, true)).toBe('batchHintFree')
    expect(queueHintKey(false, false)).toBe('batchFreeUsed')
  })
})

/**
 * The gate the finished-download ask uses. It must not fire on every save
 * (that is how a footnote trains blindness), and the first save of the day
 * must keep its moment.
 */
describe('attachedNudgeDue', () => {
  it('shows on the first and second save of the day', () => {
    expect(attachedNudgeDue(1)).toBe(true)
    expect(attachedNudgeDue(2)).toBe(false)
  })

  it('then gets a turn once every three saves', () => {
    expect(attachedNudgeDue(3)).toBe(true)
    expect(attachedNudgeDue(4)).toBe(false)
    expect(attachedNudgeDue(5)).toBe(false)
    expect(attachedNudgeDue(6)).toBe(true)
    expect(attachedNudgeDue(7)).toBe(false)
  })

  it('reads an empty day (0 resolves) as not due', () => {
    // The nudge only renders beside a finished resolve, which by definition
    // means the count is at least one — zero is the pre-render snapshot and
    // must behave as the quiet state.
    expect(attachedNudgeDue(0)).toBe(false)
  })
})

// Everyone gets one run of the batch queue a day (owner, 2026-12-24).
describe('the free batch run', () => {
  const stored = new Map<string, string>()
  let onVisible: () => void = () => {}

  beforeEach(() => {
    vi.resetModules()
    stored.clear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 24, 22, 0))
    const localStorage = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    }
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('window', { localStorage })
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (_: string, fn: () => void) => { onVisible = fn },
      removeEventListener: () => { onVisible = () => {} },
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('is there until it is used, and gone for the rest of the day', async () => {
    const { getSnapshot, recordFreeRun } = await import('./proSignals')
    expect(getSnapshot().freeRunUsed).toBe(false)
    recordFreeRun()
    expect(getSnapshot().freeRunUsed).toBe(true)
  })

  it('comes back the next day in a tab that was never reloaded', async () => {
    const { getSnapshot, recordFreeRun, subscribe } = await import('./proSignals')
    const seen = vi.fn()
    const stop = subscribe(seen)
    recordFreeRun()
    expect(getSnapshot().freeRunUsed).toBe(true)
    seen.mockClear()
    vi.setSystemTime(new Date(2026, 11, 25, 8, 0))
    onVisible()
    expect(seen).toHaveBeenCalled()
    expect(getSnapshot().freeRunUsed).toBe(false)
    stop()
  })

  it('is what a habit is offered first; supporting is offered once it is used', () => {
    expect(attachedNudgeKind(3, true, false)).toBe('free-run')
    expect(attachedNudgeKind(3, true, true)).toBe('links-today')
    expect(attachedNudgeKind(1, true, false)).toBe('watermark-video')
  })
})

// A browser with site storage blocked throws from the `localStorage` getter, and
// `typeof localStorage` calls that getter too. The old guard threw during render
// and blanked the page (PostHog early_crash, Android Chrome, 2026-11-14).
describe('storage that refuses access', () => {
  it('records and dismisses without throwing', async () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError')
      },
    })
    try {
      const { recordResolve, dismissNudge } = await import('./proSignals')
      expect(() => recordResolve()).not.toThrow()
      expect(() => dismissNudge('x')).not.toThrow()
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage
    }
  })
})

describe('attachedNudgeKind', () => {
  it('names the habit once there is one, whatever the media', () => {
    expect(attachedNudgeKind(3, true, true)).toBe('links-today')
    expect(attachedNudgeKind(6, false, true)).toBe('links-today')
  })

  it('names the video or the saved tap before that', () => {
    expect(attachedNudgeKind(1, true, true)).toBe('watermark-video')
    expect(attachedNudgeKind(1, false, false)).toBe('auto-save')
  })
})
