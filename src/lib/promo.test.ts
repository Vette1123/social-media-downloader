import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { offerHref, offerRel, selectOffers } from './promo'
import { OFFERS } from '../config/offers'
import type { Offer } from '@/config/offers'

const offer = (over: Partial<Offer> & { id: string }): Offer => ({
  headline: 'h',
  body: 'b',
  cta: 'c',
  href: 'https://example.com/x',
  weight: 1,
  platforms: 'all',
  placements: ['post-result'],
  ...over,
})

describe('our own apps in the offer slot', () => {
  const platforms = ['tiktok', 'instagram', 'facebook', 'twitter', 'youtube', 'reddit', 'vimeo', 'pinterest', undefined]

  it('shows Masareef and Rafiq together in the landing-page slot on every platform', () => {
    for (const platform of platforms) {
      const ids = selectOffers(OFFERS, { placement: 'in-content', platform }).map((o) => o.id)
      expect(ids, `in-content on ${platform}`).toEqual(['masareef', 'rafiq'])
    }
  })

  // The paid sponsors on the download cards. Proxy-Seller's month ends
  // 2026-12-13 12:00 UTC; Byteful (monthly, from 2026-12-11) runs to its
  // `until`, sharing with Masareef once alone, then both apps come back. All
  // with no deploy. Sorted, because two paid sponsors rotate their order.
  it('runs each paid sponsor to its own end date, then hands the cards back', () => {
    for (const platform of platforms) {
      const at = (iso: string) =>
        selectOffers(OFFERS, { placement: 'post-result', platform, now: Date.parse(iso) })
          .map((o) => o.id)
          .sort()
      expect(at('2026-12-11T13:00:00Z'), `both sponsors on ${platform}`).toEqual(['byteful', 'proxy-seller'])
      expect(at('2026-12-13T12:00:00Z'), `Proxy-Seller ended on ${platform}`).toEqual(['byteful', 'masareef'])
      expect(at('2027-01-14T11:59:59Z'), `Byteful last second on ${platform}`).toEqual(['byteful', 'masareef'])
      expect(at('2027-01-14T12:00:00Z'), `all ended on ${platform}`).toEqual(['masareef', 'rafiq'])
    }
  })
})

// Two proxy companies at once is allowed: no sponsor buys the slot alone.
it('gives Byteful and Kasaro a card each on every download once Kasaro has its link', () => {
  const booked = OFFERS.map((o) =>
    o.id === 'kasaro' ? { ...o, href: 'https://kasaro.com/?ref=x', weight: 2, until: '2027-02-01T12:00:00Z' } : o)
  const at = (offers: readonly Offer[], seed: number) =>
    selectOffers(offers, { placement: 'post-result', now: Date.parse('2027-01-02T12:00:00Z'), seed })
      .map((o) => o.id).sort()
  for (const seed of [0, 1, 2, 3]) expect(at(booked, seed)).toEqual(['byteful', 'kasaro'])
  expect(at(OFFERS, 0), 'benched until the partner link exists').toEqual(['byteful', 'masareef'])
})

describe('selectOffers', () => {
  const ids = (offers: readonly Offer[], platform?: string) =>
    selectOffers(offers, { placement: 'post-result', platform }).map((o) => o.id)

  it('returns nothing when no offer matches the placement', () => {
    expect(ids([offer({ id: 'a', placements: ['in-content'] })])).toEqual([])
  })

  it('prefers a platform-specific offer over an all-platforms one', () => {
    const offers = [
      offer({ id: 'generic', platforms: 'all' }),
      offer({ id: 'tiktok-only', platforms: ['tiktok'] }),
    ]
    expect(ids(offers, 'tiktok')).toEqual(['tiktok-only'])
  })

  it('falls back to all-platforms offers when nothing targets the platform', () => {
    const offers = [
      offer({ id: 'generic', platforms: 'all' }),
      offer({ id: 'tiktok-only', platforms: ['tiktok'] }),
    ]
    expect(ids(offers, 'vimeo')).toEqual(['generic'])
  })

  it('benches a zero or negative weight', () => {
    const offers = [
      offer({ id: 'zero', weight: 0 }),
      offer({ id: 'bad', weight: -3 }),
      offer({ id: 'live', weight: 1 }),
    ]
    expect(ids(offers)).toEqual(['live'])
  })

  it('drops an offer once its until date has passed, with no deploy', () => {
    const offers = [offer({ id: 'paid', weight: 2, until: '2026-12-14T00:00:00Z' }), offer({ id: 'own' })]
    const at = (iso: string) =>
      selectOffers(offers, { placement: 'post-result', now: Date.parse(iso) }).map((o) => o.id)
    expect(at('2026-12-13T23:59:59Z')).toEqual(['paid', 'own'])
    expect(at('2026-12-14T00:00:00Z')).toEqual(['own'])
  })

  it('caps the slot at the two heaviest, keeping catalogue order on a tie', () => {
    const offers = [
      offer({ id: 'first', weight: 1 }),
      offer({ id: 'second', weight: 1 }),
      offer({ id: 'heavy', weight: 5 }),
    ]
    expect(ids(offers)).toEqual(['heavy', 'first'])
  })
})

// Sponsor slots are unlimited (owner, 2026-12-03); the cards are two. Two
// sponsors each get every download; past two, they rotate and share evenly.
describe('more sponsors than cards', () => {
  const paid = (id: string) => offer({ id, weight: 2, until: '2027-01-01T00:00:00Z' })
  const own = offer({ id: 'own', ownApp: true })
  const shown = (offers: readonly Offer[], seed: number) =>
    selectOffers(offers, { placement: 'post-result', now: 0, seed }).map((o) => o.id)

  it('gives two sponsors both cards on every download, whatever the seed', () => {
    for (const seed of [0, 1, 2, 7]) expect(shown([paid('a'), paid('b'), own], seed)).toEqual(['a', 'b'])
  })

  it('gives each of three sponsors the same share of downloads', () => {
    const offers = [paid('a'), paid('b'), paid('c'), own]
    const counts: Record<string, number> = {}
    for (let seed = 0; seed < 300; seed++) for (const id of shown(offers, seed)) counts[id] = (counts[id] ?? 0) + 1
    expect(counts).toEqual({ a: 200, b: 200, c: 200 })
  })

  it('gives each of five sponsors two cards in every five downloads', () => {
    const offers = ['a', 'b', 'c', 'd', 'e'].map(paid)
    const counts: Record<string, number> = {}
    for (let seed = 0; seed < 5; seed++) for (const id of shown(offers, seed)) counts[id] = (counts[id] ?? 0) + 1
    expect(counts).toEqual({ a: 2, b: 2, c: 2, d: 2, e: 2 })
  })

  it('keeps our own apps in catalogue order, never rotated', () => {
    const apps = [offer({ id: 'first', ownApp: true }), offer({ id: 'second', ownApp: true }), offer({ id: 'third', ownApp: true })]
    for (const seed of [0, 1, 2]) expect(shown(apps, seed)).toEqual(['first', 'second'])
  })

  it('takes a negative or fractional seed without dropping a card', () => {
    expect(shown([paid('a'), paid('b'), paid('c')], -1)).toHaveLength(2)
    expect(shown([paid('a'), paid('b'), paid('c')], 1.5)).toHaveLength(2)
  })
})

describe('our own apps', () => {
  const own = OFFERS.filter((o) => o.ownApp)

  it('are the two apps, on their chooser pages', () => {
    expect(own.map((o) => o.id)).toEqual(['masareef', 'rafiq'])
  })

  it.each(own)('$id links to its own short domain, clean and followed', (o) => {
    // The app's own short domain with a source tag, never the long github.io
    // chooser or /go (owner's rule, 2026-11-05, same as Reely).
    expect(
      offerHref(o, 'in-content').startsWith(`https://${o.id}.mohamedgado.com/?s=socialdownloader`),
    ).toBe(true)
    expect(offerRel(o)).not.toMatch(/sponsored|nofollow/)
  })

  it('leaves an affiliate link sponsored', () => {
    expect(offerRel(offer({ id: 'pcloud' }))).toContain('sponsored nofollow')
  })
})

describe('offerHref', () => {
  it('appends a sub-id carrying placement and platform', () => {
    const href = offerHref(offer({ id: 'pcloud' }), 'post-result', 'tiktok')
    expect(href).toBe('https://example.com/x?subid=post-result_tiktok')
  })

  it('uses "none" for a missing platform', () => {
    const href = offerHref(offer({ id: 'pcloud' }), 'in-content')
    expect(href).toBe('https://example.com/x?subid=in-content_none')
  })

  it('preserves an existing query string', () => {
    const href = offerHref(
      offer({ id: 'x', href: 'https://example.com/x?ref=abc' }),
      'post-result',
      'youtube',
    )
    expect(href).toBe('https://example.com/x?ref=abc&subid=post-result_youtube')
  })

  it('inserts subid before a fragment rather than after it', () => {
    const href = offerHref(
      offer({ id: 'x', href: 'https://partner.com/deal#pricing' }),
      'post-result',
      'tiktok',
    )
    expect(href).toBe('https://partner.com/deal?subid=post-result_tiktok#pricing')
  })

  it('inserts subid before a fragment that follows an existing query', () => {
    const href = offerHref(
      offer({ id: 'x', href: 'https://partner.com/deal?a=1#pricing' }),
      'post-result',
      'tiktok',
    )
    expect(href).toBe('https://partner.com/deal?a=1&subid=post-result_tiktok#pricing')
  })
})

/**
 * The live catalogue, not a fixture. An offer only renders once its weight is
 * raised, and the weight and the href are edited at different moments — so the
 * failure this guards is real: a weight bumped while the href is still a
 * placeholder ships a dead link to every visitor who just downloaded something.
 */
describe('the shipped offer catalogue', () => {
  it('never gives a placeholder href a non-zero weight', () => {
    const live = OFFERS.filter((o) => o.weight > 0)
    const unfinished = live.filter((o) => o.href.startsWith('TEMPLATE_'))
    expect(unfinished.map((o) => o.id)).toEqual([])
  })

  it('only ships https destinations for offers that can render', () => {
    const live = OFFERS.filter((o) => o.weight > 0)
    const insecure = live.filter((o) => !o.href.startsWith('https://'))
    expect(insecure.map((o) => o.id)).toEqual([])
  })

  it('gives every paid placement an end date, so none runs past what was paid for', () => {
    const paid = OFFERS.filter((o) => o.weight > 0 && !o.ownApp)
    expect(paid.filter((o) => !o.until || Number.isNaN(Date.parse(o.until))).map((o) => o.id)).toEqual([])
  })

  // Rotation shares a tie. A sponsor booked at another weight would take every
  // download or none, against the same price.
  it('books every paid placement at one weight, so sponsors share the cards evenly', () => {
    const weights = new Set(OFFERS.filter((o) => o.weight > 0 && !o.ownApp).map((o) => o.weight))
    expect(weights.size).toBeLessThanOrEqual(1)
  })

  it('keeps offer ids unique, since the id is the React key and the subid', () => {
    const ids = OFFERS.map((o) => o.id)
    expect(ids).toEqual([...new Set(ids)])
  })
})

describe('own-app links', () => {
  it('never link the long chooser anywhere live', () => {
    for (const file of ['lib/apps.ts', 'config/offers.ts'])
      expect(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), file).not.toMatch(
        /github\.io\/[a-z]+-privacy\/go|mohamedgado\.com\/go|\/projects\/[a-z]+\/go/,
      )
  })
})
