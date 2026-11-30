import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./i18nDeep', () => ({ d: (text: string) => text }))
vi.mock('@/lib/storageAccess', () => ({ canUseLocalStorage: () => true }))

const A = 'https://a.example/1'
let store: Map<string, string>

async function load() {
  vi.resetModules()
  return { ...(await import('./batchDelivery')), ...(await import('./history')) }
}

beforeEach(() => {
  store = new Map()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  })
})

describe('whether files handed to the browser arrived', () => {
  it('speaks of one file as one file', async () => {
    const m = await load()
    for (const say of [
      m.arrivalQuestion,
      m.savedNote,
      (n: number) => m.arrivalAnswers(n).yes,
      (n: number) => m.arrivalAnswers(n).no,
      (n: number) => m.missingAdvice(n, true),
      (n: number) => m.missingAdvice(n, false),
    ]) {
      expect(say(1)).not.toBe(say(2))
    }
    // "Multiple downloads" is not the setting that held one file back.
    expect(m.missingAdvice(1, false)).not.toContain('multiple')
    expect(m.missingAdvice(1, false)).not.toContain('folder')
  })

  it('keeps an unanswered link across a reload', async () => {
    ;(await load()).addSent(A)
    const again = await load()
    expect(again.getSent()).toEqual([A])
    again.dropSent([A])
    expect((await load()).getSent()).toEqual([])
  })

  it('ticks a single save, but not while the browser may be blocking', async () => {
    const m = await load()
    const row = { url: A, title: 't', author: '', ts: 1 }
    m.addHistory(row)
    m.setAnswer('no')
    m.noteDelivered(A, 5)
    expect(m.loadHistory()[0].savedAt).toBeUndefined()
    expect(m.getSent()).toEqual([A])
    m.setAnswer('yes')
    m.noteDelivered(A, 6)
    // Still unanswered from before.
    expect(m.loadHistory()[0].savedAt).toBeUndefined()
    m.dropSent([A])
    m.noteDelivered(A, 6)
    expect(m.loadHistory()[0].savedAt).toBe(6)
  })
})
