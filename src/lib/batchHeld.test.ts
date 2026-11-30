import { beforeEach, describe, expect, it, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return import('./batchHeld')
}

const sized = (size: number) => ({ size }) as File
let m: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  m = await load()
})

const settled = async (promise: Promise<void>) =>
  Promise.race([promise.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 5))])

describe('files held for one press', () => {
  it('keeps what was fetched until it is released', () => {
    m.holdFiles('a', [sized(1)])
    m.holdFiles('b', [sized(2)])
    m.releaseHeld(['a'])
    expect([...m.getHeld().keys()]).toEqual(['b'])
  })

  it('stops fetching at the limit and goes on once files are saved', async () => {
    m.holdFiles('a', [sized(m.HELD_LIMIT_BYTES)])
    const room = m.roomToHold()
    expect(await settled(room)).toBe(false)
    m.releaseHeld(['a'])
    expect(await settled(room)).toBe(true)
  })

  it('a cancelled run does not wait for a press', async () => {
    m.holdFiles('a', [sized(m.HELD_LIMIT_BYTES)])
    const controller = new AbortController()
    const room = m.roomToHold(controller.signal)
    controller.abort()
    expect(await settled(room)).toBe(true)
  })
})
