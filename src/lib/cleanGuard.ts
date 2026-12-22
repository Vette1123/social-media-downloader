/**
 * Bound a browser-side watermark clean so a wedged decoder, encoder or chunk
 * load can never hold a finished download hostage.
 *
 * The job gets its own AbortSignal (aborted on stall or visitor cancel) and an
 * `alive()` callback to call whenever it makes progress; `alive()` resets the
 * stall timer. The returned promise rejects with CleanStalledError when no
 * progress happens for stallMs, and with AbortError as soon as `signal` aborts.
 * Either way the caller can fall back to the original bytes.
 */

/** How long a clean may make no progress before it is treated as stuck. */
export const CLEAN_STALL_MS = 30_000

export class CleanStalledError extends Error {
  constructor(timeoutMs: number) {
    super(
      `Watermark removal made no progress for ${Math.round(timeoutMs / 1000)} s`,
    )
    this.name = 'CleanStalledError'
  }
}

/** Longest a scan may hold the page before a paint or a tap on Cancel gets its turn. */
const TURN_MS = 40

/** Lets the page work. Unlike a timer, a message is not slowed to one a second in a hidden tab. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

/** Run a long calculation in turns, calling `onTurn` before each pause and stopping on abort. */
export async function runInTurns<T>(
  steps: Generator<void, T>,
  signal?: AbortSignal,
  onTurn?: () => void,
): Promise<T> {
  let started = performance.now()
  let step = steps.next()
  while (!step.done) {
    if (performance.now() - started >= TURN_MS) {
      onTurn?.()
      await nextTurn()
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      started = performance.now()
    }
    step = steps.next()
  }
  return step.value
}

export function guardClean<T>(
  job: (signal: AbortSignal, alive: () => void) => Promise<T>,
  signal?: AbortSignal,
  stallMs = CLEAN_STALL_MS,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const work = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let done = false

    const finish = (settle: () => void) => {
      if (done) return
      done = true
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      settle()
    }
    const stopWork = () => work.abort()
    const onAbort = () => {
      stopWork()
      finish(() => reject(new DOMException("Aborted", "AbortError")))
    }
    const alive = () => {
      if (done) return
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        stopWork()
        finish(() => reject(new CleanStalledError(stallMs)))
      }, stallMs)
    }

    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    alive()
    try {
      job(work.signal, alive).then(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error)),
      )
    } catch (error) {
      finish(() => reject(error))
    }
  })
}
