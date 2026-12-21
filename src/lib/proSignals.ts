/**
 * How much work this visitor has done by hand today.
 *
 * Pro cannot be sold on reach — it never unlocks anything a free visitor cannot
 * already download — so the only honest pitch is the one made to somebody who
 * is visibly doing Pro's job manually. That means the pitch has to know when
 * that is happening, which is what this counts.
 *
 * Entirely local. The count lives in localStorage, is keyed by date, and is
 * never sent anywhere: the nudge is a client-side decision about a client-side
 * observation, and shipping "downloads per user per day" to a server to decide
 * where to put a button would be collecting behavioural data to solve a layout
 * problem.
 *
 * Modelled as an external store for the same reason ./prefs is: a nudge that
 * appears one frame after paint reads as a pop-up, and `useSyncExternalStore`
 * gets the stored value on the first client pass with no effect and no
 * hydration mismatch.
 */

import { useSyncExternalStore } from 'react'
import { canUseLocalStorage } from '@/lib/storageAccess'

const COUNT_KEY = 'smd:resolves'
/** Nudges the visitor has closed. One key, so a new nudge cannot resurrect an old dismissal. */
const DISMISSED_KEY = 'smd:nudged'

/**
 * How many resolves in a day before the header pill is allowed to say more than
 * "Pro".
 *
 * Three is the first count that cannot be a one-off: one is a visit, two is a
 * pair, three is a habit — and a habit is the only thing the queue actually
 * helps with. Set it lower and the pill interrupts people who were never going
 * to want it, which is how persistent chrome earns its blindness.
 */
export const HABIT_THRESHOLD = 3

export interface ProSignals {
  /** Successful resolves today. Resets at local midnight, by date key. */
  today: number
  dismissed: readonly string[]
}

const EMPTY: ProSignals = { today: 0, dismissed: [] }

let cache: ProSignals | null = null
const listeners = new Set<() => void>()

function emit(): void {
  cache = null
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Local date, not UTC — "today" has to mean the visitor's today. */
function dayKey(now: Date): string {
  const month = `${now.getMonth() + 1}`.padStart(2, '0')
  const day = `${now.getDate()}`.padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function readCount(): number {
  try {
    const raw = localStorage.getItem(COUNT_KEY)
    if (!raw) return 0
    const parsed = JSON.parse(raw) as { day?: string; n?: number }
    // A stale day is zero rather than an error: yesterday's habit is not today's.
    if (parsed.day !== dayKey(new Date())) return 0
    return typeof parsed.n === 'number' && parsed.n > 0 ? parsed.n : 0
  } catch {
    return 0
  }
}

function readDismissed(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function getSnapshot(): ProSignals {
  if (cache) return cache
  if (!canUseLocalStorage()) return EMPTY
  cache = { today: readCount(), dismissed: readDismissed() }
  return cache
}

/** Prerender and hydration both see "no signals", which is the quiet state. */
function getServerSnapshot(): ProSignals {
  return EMPTY
}

/**
 * One more link resolved. Called from the single place a successful resolve
 * lands, next to the history write.
 */
export function recordResolve(): void {
  if (!canUseLocalStorage()) return
  try {
    localStorage.setItem(COUNT_KEY, JSON.stringify({ day: dayKey(new Date()), n: readCount() + 1 }))
  } catch {
    // Private mode, or a full quota. A nudge is not worth an exception.
    return
  }
  emit()
}

export function dismissNudge(id: string): void {
  if (!canUseLocalStorage()) return
  try {
    const next = [...new Set([...readDismissed(), id])]
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
  } catch {
    return
  }
  emit()
}

/**
 * Whether a finished download may carry the attached Pro ask this time.
 *
 * The ask earns its placement by being rare. Every save producing a pitch is
 * exactly how a footnote reads as a stream of interruptions — and the toolbar's
 * blindness is permanent once trained. The first save of the day keeps its
 * moment (it is when someone is most likely deciding whether the site is
 * worth supporting); afterwards the card gets a turn once every three saves.
 * The day count already exists (recordResolve), so no second ledger.
 */
export const SAVES_PER_ATTACHED_NUDGE = 3

export function attachedNudgeDue(resolvesToday: number): boolean {
  // Zero is a day that hasn't started (the pre-render snapshot) — the quiet
  // state. Rendering the ask beside it would be a pitch with no observation.
  if (resolvesToday === 0) return false
  return resolvesToday <= 1 || resolvesToday % SAVES_PER_ATTACHED_NUDGE === 0
}

/**
 * Which ask the finished download carries. The generic one ("Saved you some
 * time?", a list of six perks and a price) was shown to 1,979 people in 28 days
 * for one click, while the ask that names what the visitor is doing ("you pasted
 * N links") got 17 clicks from 146. So a habit names the habit, a video names its
 * watermark, and everything else gets one short line.
 */
export type AttachedNudge = 'links-today' | 'watermark-video' | 'auto-save'

export function attachedNudgeKind(resolvesToday: number, offersWatermark: boolean): AttachedNudge {
  if (resolvesToday >= HABIT_THRESHOLD) return 'links-today'
  return offersWatermark ? 'watermark-video' : 'auto-save'
}

export function useProSignals(): ProSignals {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
