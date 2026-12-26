import { contentDay } from '@/config/build'
import { siteConfig } from '@/config/site'
import { fill, LOCALES, type Locale } from '@/lib/i18n'
import { contentFor, platformFor } from '@/lib/localeContent'
import { localePath } from '@/lib/localeRoutes'
import { versionedIcon } from '@/lib/appIcon'
import type { PageCopy } from '@/lib/pageCopy'
import type { Platform, PlatformSlug } from '@/lib/platforms'

/**
 * A JSON-LD graph as the text of a `<script type="application/ld+json">`.
 * `JSON.stringify` leaves `<` alone, so a string holding `</script>` would end
 * the tag early and spill the rest of the graph into the page as HTML.
 * The escaped form is the same character to a JSON parser and inert to HTML.
 */
export function jsonLdText(graph: unknown): string {
  return JSON.stringify(graph).replace(/</g, '\\u003c')
}

const ogImage = siteConfig.ogImage

/** Every platform with its own page, by display name ("Any Site" is not one). */
export function dedicatedPlatformNames(): string[] {
  return contentFor('en')
    .platforms.filter((p) => p.slug !== 'video-downloader')
    .map((p) => p.name)
}
const datePublished = `${siteConfig.foundingYear}-01-01`
const dateModified = contentDay

// Short name first, then the two ways people type it into a search box.
const ALTERNATE_NAMES = [siteConfig.shortName, 'SocialDownloader', 'socialdownloader.space']

const personNode = {
  '@type': 'Person',
  '@id': `${siteConfig.url}/#person`,
  name: siteConfig.author.name,
  url: siteConfig.author.url,
  email: `mailto:${siteConfig.supportEmail}`,
  jobTitle: siteConfig.author.jobTitle,
  sameAs: [
    siteConfig.links.twitter,
    siteConfig.links.github,
    siteConfig.links.portfolio,
  ],
}

const LOGO_PATH = versionedIcon('/icons/512')

const organizationNode = {
  '@type': 'Organization',
  '@id': `${siteConfig.url}/#organization`,
  name: siteConfig.name,
  alternateName: ALTERNATE_NAMES,
  url: siteConfig.url,
  logo: {
    '@type': 'ImageObject',
    // Google wants a raster logo: the 512px PNG the manifest already ships.
    url: `${siteConfig.url}${LOGO_PATH}`,
    contentUrl: `${siteConfig.url}${LOGO_PATH}`,
    width: 512,
    height: 512,
  },
  image: ogImage,
  founder: { '@id': `${siteConfig.url}/#person` },
  foundingDate: datePublished,
  // The product's own profiles only. The founder's links live on the Person,
  // or Google reads the brand as that person.
  sameAs: [siteConfig.links.github, siteConfig.links.telegram],
}

const websiteNode = {
  '@type': 'WebSite',
  '@id': `${siteConfig.url}/#website`,
  url: siteConfig.url,
  name: siteConfig.name,
  alternateName: ALTERNATE_NAMES,
  description: siteConfig.description,
  inLanguage: LOCALES,
  publisher: { '@id': `${siteConfig.url}/#organization` },
  // No potentialAction, on purpose. Google retired the sitelinks search box in
  // 2024, and crawled the SearchAction/UseAction templates as literal URLs
  // ("/?url={search_term_string}", "/?url={url}" in Search Console, 2026-11).
}

/** The tool itself, in the language of the page that describes it. */
function webApplicationNode(locale: Locale) {
  const { webApp } = contentFor(locale).copy
  return {
    '@type': ['WebApplication', 'SoftwareApplication'],
    '@id': `${siteConfig.url}/#webapp`,
    name: siteConfig.name,
    alternateName: siteConfig.shortName,
    url: siteConfig.url,
    description: webApp.description,
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'VideoDownloader',
    operatingSystem: 'Any',
    browserRequirements: webApp.browserRequirements,
    softwareVersion: '1.0',
    datePublished,
    dateModified,
    isAccessibleForFree: true,
    inLanguage: locale,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      priceValidUntil: '2099-12-31',
      availability: 'https://schema.org/InStock',
      url: siteConfig.url,
    },
    featureList: [
      ...webApp.featureList,
      fill(webApp.dedicated, { platforms: dedicatedPlatformNames().join(', ') }),
    ],
    screenshot: ogImage,
    image: ogImage,
    author: { '@id': `${siteConfig.url}/#person` },
    creator: { '@id': `${siteConfig.url}/#person` },
    publisher: { '@id': `${siteConfig.url}/#organization` },
    mainEntityOfPage: { '@id': `${siteConfig.url}/#website` },
  }
}

// Site-wide, in the root layout, so English by construction. What has words in
// it (the WebApplication) rides each landing page's own graph instead.
export const globalStructuredData = {
  '@context': 'https://schema.org',
  '@graph': [websiteNode, personNode, organizationNode],
}

function faqPageNode(
  id: string,
  faqs: Array<{ q: string; a: string }>,
  locale: Locale,
) {
  return {
    '@type': 'FAQPage',
    '@id': id,
    inLanguage: locale,
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  }
}

function breadcrumbNode(
  id: string,
  items: Array<{ name: string; url: string }>,
) {
  return {
    '@type': 'BreadcrumbList',
    '@id': id,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: it.url,
    })),
  }
}

function webPageNode({
  url,
  name,
  description,
  isPartOfId,
  locale,
  breadcrumb = true,
  image = true,
}: {
  locale: Locale
  url: string
  name: string
  description: string
  isPartOfId: string
  /** A page with one crumb has no trail to show, so it points at none. */
  breadcrumb?: boolean
  /** Only pages that render their own share card point at it. */
  image?: boolean
}) {
  return {
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: locale,
    isPartOf: { '@id': isPartOfId },
    // Every home and platform route renders its own share card beside it.
    ...(image && {
      primaryImageOfPage: `${url.replace(/\/$/, '')}/opengraph-image`,
    }),
    publisher: { '@id': `${siteConfig.url}/#organization` },
    ...(breadcrumb && { breadcrumb: { '@id': `${url}#breadcrumb` } }),
  }
}

function localizedUrl(locale: Locale, path: string): string {
  const localized = localePath(locale, path)
  return localized === '/' ? siteConfig.url : `${siteConfig.url}${localized}`
}

/** The steps a page tells: three on the home page, the platform's own on its page. */
function howToNode({
  url,
  locale,
  name,
  description,
  supply,
  tool,
  steps,
  howTo,
}: {
  url: string
  locale: Locale
  name: string
  description: string
  supply: string
  tool: string
  steps: Array<{ name: string; text: string }>
  howTo: PageCopy['howTo']
}) {
  // The home page's anchors sit on the bare origin, a platform's on its own URL.
  const anchor = url === siteConfig.url ? `${url}/` : url
  return {
    '@type': 'HowTo',
    '@id': `${anchor}#howto`,
    name,
    description,
    totalTime: 'PT30S',
    image: ogImage,
    inLanguage: locale,
    estimatedCost: {
      '@type': 'MonetaryAmount',
      currency: 'USD',
      value: '0',
    },
    supply: [{ '@type': 'HowToSupply', name: supply }],
    tool: [
      { '@type': 'HowToTool', name: howTo.browserTool },
      { '@type': 'HowToTool', name: tool },
    ],
    step: steps.map(({ name, text }, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name,
      text,
      url: `${anchor}#step-${i + 1}`,
    })),
  }
}

export function homepageStructuredData(locale: Locale = 'en') {
  const url = localizedUrl(locale, '/')
  const { copy, homeFaqs } = contentFor(locale)
  const { howTo, home } = copy
  return {
    '@context': 'https://schema.org',
    '@graph': [
      webPageNode({
        url,
        name: home.metaTitle,
        description: home.metaDescription,
        isPartOfId: `${siteConfig.url}/#website`,
        locale,
        breadcrumb: false,
      }),
      webApplicationNode(locale),
      howToNode({
        url,
        locale,
        name: howTo.homeName,
        description: howTo.homeDescription,
        supply: howTo.homeSupply,
        tool: howTo.homeTool,
        // The steps the page shows, so the markup cannot drift from the words.
        steps: home.steps.map(({ title, sub }) => ({ name: title, text: sub })),
        howTo,
      }),
      faqPageNode(`${url}#faq`, homeFaqs, locale),
    ],
  }
}

function platformHowToNode(p: Platform, url: string, locale: Locale) {
  const { howTo } = contentFor(locale).copy
  const vars = { name: p.name }
  return howToNode({
    url,
    locale,
    name: fill(howTo.platformName, vars),
    description: fill(howTo.platformDescription, vars),
    supply: fill(howTo.platformSupply, vars),
    tool: fill(howTo.platformTool, vars),
    steps: p.steps,
    howTo,
  })
}

export function platformStructuredData(
  slug: PlatformSlug,
  locale: Locale = 'en',
) {
  const p = platformFor(locale, slug)
  const url = localizedUrl(locale, `/${slug}`)
  const { nav } = contentFor(locale).copy
  return {
    '@context': 'https://schema.org',
    '@graph': [
      webPageNode({
        url,
        name: p.metaTitle,
        description: p.metaDescription,
        isPartOfId: `${siteConfig.url}/#website`,
        locale,
      }),
      webApplicationNode(locale),
      breadcrumbNode(`${url}#breadcrumb`, [
        { name: nav.home, url: localizedUrl(locale, '/') },
        { name: p.brandLabel, url },
      ]),
      platformHowToNode(p, url, locale),
      faqPageNode(
        `${url}#faq`,
        p.faqs.map((f) => ({ q: f.q, a: f.a })),
        locale,
      ),
    ],
  }
}

/**
 * /pro, /privacy and /terms: a WebPage inside the site and a two-step trail
 * home. They carried only the site-wide nodes, so search engines saw a page
 * with no place in the site's structure.
 */
export function infoStructuredData(
  page: 'pro' | 'privacy' | 'terms',
  locale: Locale = 'en',
) {
  const { legal, nav } = contentFor(locale).copy
  const doc = legal[page]
  const url = localizedUrl(locale, `/${page}`)
  return {
    '@context': 'https://schema.org',
    '@graph': [
      webPageNode({
        url,
        name: doc.metaTitle,
        description: fill(doc.metaDescription, { site: siteConfig.name }),
        isPartOfId: `${siteConfig.url}/#website`,
        locale,
        image: false,
      }),
      breadcrumbNode(`${url}#breadcrumb`, [
        { name: nav.home, url: localizedUrl(locale, '/') },
        { name: page === 'pro' ? 'Pro' : legal[page].title, url },
      ]),
    ],
  }
}
