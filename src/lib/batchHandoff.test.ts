import { describe, expect, it, vi } from 'vitest'
import {
  getPendingBatchLinks,
  mergeLinks,
  requestBatchLinks,
  subscribeBatchLinks,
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
    expect(second?.text).toBe(links.join('\n'))
    expect(second?.id).not.toBe(first?.id)
  })

  it('ignores an empty list', () => {
    const before = getPendingBatchLinks()
    requestBatchLinks([])
    expect(getPendingBatchLinks()).toBe(before)
  })
})

describe('adding sent links to what the queue already holds', () => {
  it('fills an empty well', () => {
    expect(mergeLinks('  \n', 'https://a.example/1')).toBe('https://a.example/1')
  })

  it('appends after what was typed, never replacing it', () => {
    expect(mergeLinks('https://typed.example/x\n', 'https://a.example/1')).toBe(
      'https://typed.example/x\nhttps://a.example/1',
    )
  })

  it('does not repeat a link the well already holds', () => {
    const held = 'https://a.example/1\nhttps://a.example/2'
    expect(mergeLinks(held, 'https://a.example/2\nhttps://a.example/3')).toBe(
      `${held}\nhttps://a.example/3`,
    )
    expect(mergeLinks(held, held)).toBe(held)
  })
})
