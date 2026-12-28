import { describe, expect, it } from 'vitest'
import { waitForRollout } from './rollout.mjs'

/** Rounds answered from a list, the last answer repeating, on a clock only sleep moves. */
function site(...answers) {
  let t = 0
  let round = 0
  return {
    rounds: () => round,
    ask: async () => answers[Math.min(round++, answers.length - 1)],
    clock: {
      now: () => t,
      sleep: async (ms) => {
        t += ms
      },
    },
  }
}

describe('waitForRollout', () => {
  it('does not trust a good answer that an old one follows', async () => {
    // 2026-12-28: new page seen, then the previous version's 404 again.
    const s = site(false, true, false, true)
    expect(await waitForRollout(s.ask, s.clock)).toEqual({ settled: true, waitedMs: 25_000 })
    expect(s.rounds()).toBe(6)
  })

  it('costs a settled site two short gaps', async () => {
    const s = site(true)
    expect(await waitForRollout(s.ask, s.clock)).toEqual({ settled: true, waitedMs: 10_000 })
  })

  it('gives up on a page that never comes, inside the limit', async () => {
    const s = site(false)
    const result = await waitForRollout(s.ask, s.clock)
    expect(result.settled).toBe(false)
    expect(result.waitedMs).toBeLessThanOrEqual(90_000)
  })
})
