import { afterEach, describe, expect, it, vi } from 'vitest'
import { CleanStalledError, guardClean, runInTurns } from './cleanGuard'

afterEach(() => {
  vi.useRealTimers()
})

/** `count` steps that each keep the thread busy, like the watermark scan does. */
function* busySteps(count: number, ms: number, ran: number[]): Generator<void, string> {
  for (let i = 0; i < count; i++) {
    const until = performance.now() + ms
    while (performance.now() < until);
    ran.push(i)
    yield
  }
  return 'found'
}

// The scan ran in one piece: a phone sat at "Downloading… 100%" with a Cancel
// button that could not be pressed.
describe('runInTurns', () => {
  it('lets the page work while it runs, and says it is alive', async () => {
    let paints = 0
    let turns = 0
    const page = setInterval(() => paints++, 1)
    const found = await runInTurns(busySteps(20, 15, []), undefined, () => turns++)
    clearInterval(page)
    expect(found).toBe('found')
    expect(turns).toBeGreaterThanOrEqual(4)
    expect(paints).toBeGreaterThanOrEqual(3)
  })

  it('stops as soon as the visitor cancels', async () => {
    const cancel = new AbortController()
    const ran: number[] = []
    const scan = runInTurns(busySteps(40, 15, ran), cancel.signal)
    setTimeout(() => cancel.abort(), 1)
    await expect(scan).rejects.toMatchObject({ name: 'AbortError' })
    expect(ran.length).toBeLessThan(20)
  })
})

describe('guardClean', () => {
  it('resolves a job that finishes in time', async () => {
    await expect(guardClean(async () => 42, undefined, 1000)).resolves.toBe(42)
  })

  it('keeps waiting while the job reports progress', async () => {
    vi.useFakeTimers()
    const guarded = guardClean(
      (_signal, alive) =>
        new Promise<string>((resolve) => {
          let ticks = 0
          const timer = setInterval(() => {
            ticks += 1
            alive()
            if (ticks === 3) {
              clearInterval(timer)
              resolve('done')
            }
          }, 600)
        }),
      undefined,
      1000,
    )
    let settled = false
    void guarded.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(1799)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(guarded).resolves.toBe('done')
  })

  it('stops waiting and aborts the job when it stalls', async () => {
    vi.useFakeTimers()
    let jobSignal: AbortSignal | undefined
    let failJob: ((error: unknown) => void) | undefined
    const guarded = guardClean(
      (signal) => {
        jobSignal = signal
        return new Promise((_resolve, reject) => {
          failJob = reject
        })
      },
      undefined,
      1000,
    )
    const outcome = guarded.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(999)
    expect(jobSignal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const error = await outcome
    expect(error).toBeInstanceOf(CleanStalledError)
    expect((error as Error).message).toContain('1 s')
    expect(jobSignal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    // A job that rejects after the timeout was already handled.
    failJob?.(new Error('late'))
    await Promise.resolve()
  })

  it('rejects with AbortError as soon as the visitor cancels', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    let jobSignal: AbortSignal | undefined
    const guarded = guardClean(
      (signal) => {
        jobSignal = signal
        return new Promise<never>(() => {})
      },
      controller.signal,
      1000,
    )
    const outcome = guarded.catch((error: unknown) => error)
    controller.abort()
    const error = await outcome
    expect((error as Error).name).toBe('AbortError')
    expect(jobSignal?.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not start the job for an already-cancelled transfer', async () => {
    const job = vi.fn(async () => 'ran')
    const error = await guardClean(job, AbortSignal.abort(), 1000).catch(
      (reason: unknown) => reason,
    )
    expect((error as Error).name).toBe('AbortError')
    expect(job).not.toHaveBeenCalled()
  })

  it('passes a job failure straight through', async () => {
    const failure = new Error('No browser video encoder is available')
    await expect(
      guardClean(async () => {
        throw failure
      }, undefined, 1000),
    ).rejects.toBe(failure)
  })
})
