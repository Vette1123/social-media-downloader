import { useEffect, type RefObject } from 'react'
import { trackFeatureUsed } from '@/lib/analytics'
import { createDwell } from '@/lib/dwell'

/**
 * Report `feature` once when at least half of the element stays on screen for a
 * full second. A `*_shown` event only says it mounted; the gap between the two is
 * how many visitors never scrolled to it.
 */
export function useSeen(
  ref: RefObject<HTMLElement | null>,
  feature: 'promo_seen' | 'nudge_seen',
  action: string,
  outcome?: string,
  enabled = true,
): void {
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return
    const dwell = createDwell(() => trackFeatureUsed(feature, { action, outcome }), 1000)
    const io = new IntersectionObserver(
      ([entry]) => dwell.update(entry.intersectionRatio >= 0.5),
      { threshold: [0, 0.5] },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      dwell.stop()
    }
  }, [ref, feature, action, outcome, enabled])
}
