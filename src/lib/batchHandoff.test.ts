import { describe, expect, it, vi } from 'vitest'
import {
  getPendingBatchLinks,
  linksToRun,
  requestBatchLinks,
  subscribeBatchLinks,
  takeBatchLinks,
  withoutLink,
} from './batchHandoff'

/**
 * "Send them to the queue" pressed a second time did nothing at all: the same
 * list was treated as the same request and dropped, so a supporter who had
 * scrolled away, or whose first run had ended, pressed a dead button.
 */
describe('sending links to the queue', () => {
  const links = ['https://a.example/1', 'https://a.example/2']

  it('treats every press as a new request, even with the same list', () => {
    const heard = vi.fn()
    const stop = subscribeBatchLinks(heard)
    requestBatchLinks(links)
    const first = getPendingBatchLinks()
    requestBatchLinks(links)
    const second = getPendingBatchLinks()
    stop()
    expect(heard).toHaveBeenCalledTimes(2)
    expect(second?.urls).toEqual(links)
    expect(second?.id).not.toBe(first?.id)
  })

  it('ignores an empty list', () => {
    const before = getPendingBatchLinks()
    requestBatchLinks([])
    expect(getPendingBatchLinks()).toBe(before)
  })
})

describe('running what was sent', () => {
  it('keeps every sent link, whatever the count', () => {
    const many = Array.from({ length: 28 }, (_, i) => `https://a.example/${i}`)
    requestBatchLinks(many)
    expect(getPendingBatchLinks()?.urls).toEqual(many)
  })

  it('claims a request once, so a remounted panel does not run it again', () => {
    requestBatchLinks(['https://a.example/1'])
    const request = getPendingBatchLinks()!
    expect(takeBatchLinks(request)).toBe(true)
    expect(takeBatchLinks(request)).toBe(false)
  })

  it('skips links already under way', () => {
    expect(linksToRun(['a', 'b', 'b', 'c'], new Set(['a']))).toEqual(['b', 'c'])
  })

  it('drops a saved link from the box and leaves the rest', () => {
    const [a, b, c] = ['https://a.example/1', 'https://a.example/2', 'https://a.example/3']
    expect(withoutLink(`${a}, ${b}\n${c}`, b)).toBe(`${a}\n${c}`)
    // The caption around the last link goes with it: nothing is left to run.
    expect(withoutLink(`Watch this ${a} today`, a)).toBe('')
    expect(withoutLink('a typed\n', 'zzz')).toBe('a typed\n')
  })
})
