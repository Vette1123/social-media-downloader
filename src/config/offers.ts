import { installLink } from '@/lib/apps'

/**
 * The commercial catalogue. This file is the entire process for adding,
 * reweighting, or killing an offer — no component changes, no deploy-time
 * config.
 *
 * `platforms` drives intent matching: a user who just pulled a TikTok is a
 * different buyer from one who just pulled a Vimeo lecture. A platform-specific
 * offer always beats an 'all' offer for that platform (see selectOffers).
 *
 * `weight` ranks the matched set, and the slot shows the top two together. Set
 * it to 0 to bench an offer without deleting its config.
 *
 * Sponsor slots are unlimited. Book every paid sponsor at weight 2, post-result
 * only, with `until`: one sponsor shares the cards with Masareef, two take both
 * cards on every download, and three or more rotate so each gets the same share
 * (shareTie in lib/promo.ts). promo.test.ts fails on a paid weight that differs.
 *
 * Attribution is via the `subid` query parameter appended by offerHref(), read
 * back in each affiliate network's own dashboard. Shown and clicked counts per
 * offer are in PostHog, as `promo_shown` (mounted), `promo_seen` (half on
 * screen for a second) and `promo_click`.
 */

export type OfferPlacement = 'post-result' | 'in-content'

export interface Offer {
  /** Stable id. Also used as the React key and in the subid. */
  id: string
  headline: string
  body: string
  cta: string
  /** The affiliate destination, including whatever ref/aff parameter the network issues. */
  href: string
  /** Relative weight within the matched set. 0 benches the offer. */
  weight: number
  /** Platform slugs from detectPlatform(), or 'all'. */
  platforms: readonly string[] | 'all'
  placements: readonly OfferPlacement[]
  /**
   * Optional local creative, e.g. '/promo/pcloud.png'. Must live under
   * /public — no remote host, no next/image (that's the "zero third-party
   * script" rule and the CLS budget both at once). PromoSlot renders it at a
   * fixed size so adding one later cannot shift layout. Omit to render a
   * text-only card, which is what every current entry does.
   */
  image?: string
  /** The tag beside the button. Defaults to 'Sponsored'; our own apps say so. */
  label?: string
  /** Our link, not an affiliate's: a clean URL, followed by crawlers. */
  ownApp?: boolean
  /**
   * ISO instant the placement ends, checked in the visitor's browser, so a
   * paid month stops on time with no deploy. Required on every live paid offer
   * (promo.test.ts). Leave the entry in place afterwards as the record.
   */
  until?: string
}

/**
 * Placeholder hrefs marked TEMPLATE must be replaced with the real affiliate
 * link before the offer is given a non-zero weight. Weight 0 keeps an
 * un-approved program out of rotation without deleting its copy.
 */
export const OFFERS: readonly Offer[] = [
  {
    id: 'masareef',
    headline: 'Know where your money went',
    body: 'Masareef is an offline-first, multi-currency spending tracker, from the people behind this site.',
    cta: 'Get Masareef',
    // The app's own short domain, tagged apart from the footer's "Our apps" link.
    href: installLink('masareef', 'socialdownloader-promo'),
    weight: 1,
    platforms: 'all',
    placements: ['post-result', 'in-content'],
    image: '/promo/masareef.png',
    label: 'Our app',
    ownApp: true,
  },
  {
    id: 'rafiq',
    headline: 'Prayer, Qur’an and adhkar in one place',
    body: 'Rafiq is a private companion for prayer, Qur’an, adhkar and qibla, from the people behind this site.',
    cta: 'Get Rafiq',
    href: installLink('rafiq', 'socialdownloader', 'promo'),
    weight: 1,
    platforms: 'all',
    placements: ['post-result', 'in-content'],
    image: '/promo/rafiq.png',
    label: 'Our app',
    ownApp: true,
  },
  {
    // Paid flat fee for one month, on every download (post-result only;
    // the in-content box's reserved height was measured for the apps' copy).
    // Copy and SMD15 are the sponsor's own, used verbatim as agreed. Live
    // 2026-11-13 with their partner tracking link; ends itself 30 days later.
    // Weight 2, the paid weight every sponsor shares (see the header).
    id: 'proxy-seller',
    headline: 'Proxies for any workflow, 15% off',
    body: 'Proxy-Seller gives you reliable proxy infrastructure for any workflow: private residential, mobile (4G/5G/LTE), ISP, and datacenter IPv4/IPv6 proxies, all with HTTP(S) and SOCKS5 support. Tap into 47M+ residential IPs across 220+ locations, target exactly the country, city, or ISP you need, and count on 99.7% uptime backed by 24/7 support. Get 15% off with promo code SMD15.',
    cta: 'Get 15% off',
    href: 'https://proxy-seller.com/?partner=YCKV39B16YFQUX',
    weight: 2,
    platforms: 'all',
    placements: ['post-result'],
    until: '2026-12-13T12:00:00Z',
  },
  {
    // Paid monthly, recurring through GitHub Sponsors (Alex-Byteful), from
    // 2026-12-11, on every download (post-result only, like every sponsor).
    // Body, link and SOCIALDL10 are the sponsor's own, verbatim as agreed.
    // `until` is one paid month plus 3 days for the renewal charge to land:
    // when the next charge shows on github.com/sponsors/Vette1123/dashboard,
    // move it, and the README marker, on by a month.
    id: 'byteful',
    headline: 'Ethical proxies, 10% off',
    body: 'Byteful supplies ethical residential, mobile, ISP, and datacenter proxies, plus scraping and AI automation tools. Use code SOCIALDL10: 10% off residential proxies.',
    cta: 'Get 10% off',
    href: 'https://byteful.com/?utm_source=github&utm_medium=github-sponsor&utm_campaign=social_media_downloader_github_sponsorship',
    weight: 2,
    platforms: 'all',
    placements: ['post-result'],
    until: '2027-01-14T12:00:00Z',
  },
  {
    // Paid per order through their partner program, alongside Byteful: slots
    // are unlimited. Body is the sponsor's own. The label is the disclosure
    // their affiliate terms ask for, next to the button. No coupon code: the
    // offer is built into the link. Benched until the partner link exists. To
    // go live: put the link in `href`, set `weight: 2` and `until` (one month,
    // moved on while it earns), and add the dated README line.
    id: 'kasaro',
    headline: '10 GB of proxies free, then 10% off',
    body: 'Kasaro: residential proxies at a flat $0.30/GB, pay as you go. Get 10 GB free and 10% off for 30 days.',
    cta: 'Get 10 GB free',
    href: 'TEMPLATE_KASARO',
    weight: 0,
    platforms: 'all',
    placements: ['post-result'],
    label: 'Sponsored. We may earn a commission.',
  },
  {
    id: 'hitpaw-converter',
    headline: 'Convert and edit what you just saved',
    body: 'HitPaw Video Converter handles 1000+ formats, batch conversion, and quick edits on desktop.',
    cta: 'See HitPaw',
    href: 'TEMPLATE_HITPAW',
    weight: 0,
    platforms: ['tiktok', 'youtube', 'instagram', 'facebook', 'twitter'],
    placements: ['post-result', 'in-content'],
  },
  {
    id: 'pcloud-lifetime',
    headline: 'Somewhere to keep them',
    body: 'pCloud lifetime storage — pay once, keep your library off a phone that fills up.',
    cta: 'See pCloud',
    // Redirects to pcloud.com/lifetime. 20% of a $199-399 lifetime plan, and
    // the subid survives the redirect chain through to landing.pcloud.com, so
    // placement attribution works off this one link.
    // Benched for our own apps, which hold both of the slot's cards. Set to 1 and
    // one of those to 0 to swap back.
    href: 'https://partner.pcloud.com/r/156822',
    weight: 0,
    platforms: 'all',
    placements: ['post-result', 'in-content'],
  },
  {
    id: 'epidemic-sound',
    headline: 'Music you can actually post with',
    body: 'Epidemic Sound licenses every track for social — no copyright strikes on your own uploads.',
    cta: 'See Epidemic Sound',
    href: 'TEMPLATE_EPIDEMIC',
    weight: 0,
    platforms: ['tiktok', 'instagram', 'threads', 'snapchat'],
    placements: ['post-result'],
  },
  {
    id: 'nordvpn',
    headline: 'Blocked where you are?',
    body: 'NordVPN unblocks region-locked video and keeps your connection private.',
    cta: 'See NordVPN',
    href: 'TEMPLATE_NORDVPN',
    weight: 0,
    platforms: 'all',
    placements: ['in-content'],
  },
]
