import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_BATCH_URLS } from '@/lib/batchQueue'
import { platforms } from '@/lib/platforms'
import { SUPPORT_PRICES } from './support'

const readme = readFileSync('README.md', 'utf8')

describe('README', () => {
  it('links every platform page', () => {
    const missing = platforms.map((p) => p.slug).filter((slug) => !readme.includes(`.space/${slug})`))
    expect(missing).toEqual([])
  })

  it('quotes the current prices and batch size', () => {
    const { monthly, yearly, lifetime } = SUPPORT_PRICES
    expect(readme).toContain(`$${monthly} a month, $${yearly} a year, or $${lifetime} once`)
    expect(readme).toContain(`Up to ${MAX_BATCH_URLS} links`)
  })

  // The privacy page says analytics record the platform, link, title and author.
  it('makes no privacy promise the privacy page contradicts', () => {
    expect(readme).not.toMatch(/no tracking|nothing logs/i)
  })
})
