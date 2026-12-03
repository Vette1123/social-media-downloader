import type { Offer, OfferPlacement } from '@/config/offers'

function matchesPlacement(offer: Offer, placement: OfferPlacement, now: number): boolean {
  if (offer.until && now >= Date.parse(offer.until)) return false
  return offer.placements.includes(placement) && offer.weight > 0
}

function targetsPlatform(offer: Offer, platform: string | undefined): boolean {
  if (offer.platforms === 'all') return false
  if (!platform) return false
  return offer.platforms.includes(platform)
}

/**
 * Platform-specific offers beat generic ones outright rather than merely
 * outweighing them: a matched offer converts several times better, and a
 * blended pool would dilute that away.
 */
function candidatesFor(
  offers: readonly Offer[],
  placement: OfferPlacement,
  platform: string | undefined,
  now: number,
): Offer[] {
  const eligible = offers.filter((o) => matchesPlacement(o, placement, now))
  const targeted = eligible.filter((o) => targetsPlatform(o, platform))
  if (targeted.length > 0) return targeted
  return eligible.filter((o) => o.platforms === 'all')
}

/** The slot's two cards. A third would squeeze both on a phone. */
export const MAX_OFFERS = 2

/**
 * Sponsor slots are unlimited; the cards are two. When more paid offers tie
 * for the last cards than there are cards, `seed` turns the tied run like a
 * wheel, so over many downloads every sponsor gets the same share. A tie that
 * includes our own apps keeps catalogue order.
 */
function shareTie(ranked: Offer[], seed: number): Offer[] {
  if (ranked.length <= MAX_OFFERS) return ranked
  const weight = ranked[MAX_OFFERS - 1].weight
  const start = ranked.findIndex((o) => o.weight === weight)
  const tied = ranked.filter((o) => o.weight === weight)
  const end = start + tied.length
  if (end <= MAX_OFFERS || tied.some((o) => o.ownApp)) return ranked
  const turn = ((Math.floor(seed) % tied.length) + tied.length) % tied.length
  return [...ranked.slice(0, start), ...tied.slice(turn), ...tied.slice(0, turn), ...ranked.slice(end)]
}

/**
 * Every offer the slot shows, heaviest first. A tie keeps catalogue order,
 * except a tie between sponsors, which `seed` rotates (see shareTie).
 */
export function selectOffers(
  offers: readonly Offer[],
  opts: { placement: OfferPlacement; platform?: string; now?: number; seed?: number },
): Offer[] {
  const ranked = candidatesFor(offers, opts.placement, opts.platform, opts.now ?? Date.now())
    .sort((a, b) => b.weight - a.weight)
  return shareTie(ranked, opts.seed ?? 0).slice(0, MAX_OFFERS)
}

/**
 * Attribution rides on the affiliate network's own sub-id parameter, read back
 * in their dashboard.
 */
export function offerHref(
  offer: Offer,
  placement: OfferPlacement,
  platform?: string,
): string {
  // Nothing reads a subid on our own page, and an affiliate-shaped URL on a
  // sponsored link is what a content blocker exists to stop.
  if (offer.ownApp) return offer.href

  const subid = `${placement}_${platform || 'none'}`

  // The fragment has to be split off before `subid` is inserted and
  // reattached last. Deciding the separator on `includes('?')` alone, without
  // this split, put `subid` after a `#` on a fragment URL — inside the
  // fragment, which is never sent to the server, so the click would never
  // show up in the affiliate dashboard. subid is the only attribution
  // mechanism this design has, so that failure is silent and total.
  const hashIndex = offer.href.indexOf('#')
  const base = hashIndex === -1 ? offer.href : offer.href.slice(0, hashIndex)
  const fragment = hashIndex === -1 ? '' : offer.href.slice(hashIndex)
  const separator = base.includes('?') ? '&' : '?'
  return `${base}${separator}subid=${subid}${fragment}`
}

/** Google must follow a link to our own app; an affiliate link it must not. */
export function offerRel(offer: Offer): string {
  return offer.ownApp
    ? 'noopener noreferrer'
    : 'sponsored nofollow noopener noreferrer'
}
