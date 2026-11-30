import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/storageAccess', () => ({ canUseLocalStorage: () => true }))

const URL_A = 'https://a.example/1'
const row = (url: string) => ({ url, title: 't', author: '', ts: 1 })

let store: Map<string, string>
let onStorage: ((e: { key: string | null }) => void) | undefined

beforeEach(() => {
  store = new Map()
  onStorage = undefined
  vi.resetModules()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    addEventListener: (_: string, fn: typeof onStorage) => {
      onStorage = fn
    },
    removeEventListener: () => {},
  })
})

describe('the saved mark', () => {
  it('survives a file handed off before its Recent row is written', async () => {
    const h = await import('./history')
    h.markSaved(URL_A, 5)
    expect(h.addHistory(row(URL_A))[0].savedAt).toBe(5)
  })

  it('is taken back when the browser got an error page, but never a later save', async () => {
    const h = await import('./history')
    h.addHistory(row(URL_A))
    h.markSaved(URL_A, 5)
    h.unmarkSaved(URL_A, 5)
    expect(h.loadHistory()[0].savedAt).toBeUndefined()
    h.markSaved(URL_A, 9)
    h.unmarkSaved(URL_A, 5)
    expect(h.loadHistory()[0].savedAt).toBe(9)
  })

  it('shows a save made in another tab or the installed app', async () => {
    const h = await import('./history')
    h.addHistory(row(URL_A))
    const heard = vi.fn()
    h.subscribeHistory(heard)
    store.set('smd:history:v1', JSON.stringify([{ ...row(URL_A), savedAt: 7 }]))
    onStorage?.({ key: 'smd:history:v1' })
    expect(heard).toHaveBeenCalled()
    expect(h.getHistorySnapshot()[0].savedAt).toBe(7)
  })
})

describe('a link with no file to save', () => {
  it('stops counting as left to save, even when looked up again', async () => {
    const h = await import('./history')
    h.addHistory(row(URL_A))
    expect(h.loadHistory().filter(h.isLeftToSave)).toHaveLength(1)
    h.markViewOnly(URL_A)
    h.addHistory(row(URL_A))
    expect(h.loadHistory().filter(h.isLeftToSave)).toHaveLength(0)
  })
})
