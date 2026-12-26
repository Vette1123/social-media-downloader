import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { metadata as notFoundMetadata } from '@/app/not-found'
import { LOCALES } from '@/lib/i18n'
import { contentFor, platformFor } from '@/lib/localeContent'
import { ogImageAlt } from '@/lib/pageMetadata'
import { pageCopy } from '@/lib/pageCopy'
import { platforms } from '@/lib/platforms'
import { PLATFORM_SLUGS } from '@/lib/platformSlugs'

const root = process.cwd()

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

describe('share-card alt text', () => {
  const english = (slug?: (typeof PLATFORM_SLUGS)[number]) => ogImageAlt('en', slug)

  it.each(LOCALES)('%s: the home page and every platform page have one', (locale) => {
    expect(ogImageAlt(locale).trim()).not.toBe('')
    for (const slug of PLATFORM_SLUGS) expect(ogImageAlt(locale, slug).trim()).not.toBe('')
  })

  it.each(LOCALES.filter((l) => l !== 'en'))('%s: is in that language, not English', (locale) => {
    expect(ogImageAlt(locale)).not.toBe(english())
    const same = PLATFORM_SLUGS.filter((slug) => ogImageAlt(locale, slug) === english(slug))
    expect(same).toEqual([])
  })

  // A file's `alt` export would be a second, English tag beside the localized one.
  it('no home or platform card file exports a fixed alt', () => {
    const files = walk(join(root, 'src/app')).filter(
      (f) => f.endsWith('opengraph-image.tsx') && !/[\\/]pro[\\/]/.test(f),
    )
    expect(files.length).toBeGreaterThan(15)
    expect(files.filter((f) => /^export const alt\b/m.test(readFileSync(f, 'utf8')))).toEqual([])
  })
})

describe('404 page', () => {
  it('leaves robots to the single noindex Next emits', () => {
    expect(notFoundMetadata.robots).toBeNull()
  })
})

describe('manifest shortcuts', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.json'), 'utf8')) as {
    shortcuts: Array<{ url: string }>
  }

  it('stay within the ten browsers show, each a real landing page', () => {
    expect(manifest.shortcuts.length).toBeLessThanOrEqual(10)
    const slugs = platforms.map((p) => `/${p.slug}`)
    expect(manifest.shortcuts.filter((s) => !slugs.includes(s.url))).toEqual([])
    expect(new Set(manifest.shortcuts.map((s) => s.url)).size).toBe(manifest.shortcuts.length)
  })

  it('cover the most used platforms', () => {
    const urls = manifest.shortcuts.map((s) => s.url)
    for (const slug of ['tiktok', 'instagram', 'youtube', 'facebook', 'pinterest']) {
      expect(urls.some((u) => u.includes(slug))).toBe(true)
    }
  })
})

describe('Indonesian wording', () => {
  // "Download" and "Unduh" both named the one action. Unduh/Pengunduh only now.
  it('says Unduh and Pengunduh, never Download or downloader', () => {
    const { copy, homeFaqs, platforms: pages } = contentFor('id')
    const text = JSON.stringify([copy, homeFaqs, pages])
      .replace(/Social Media Downloader|SocialDownloaderSpaceBot/g, '')
      .replace(/[\w-]+-downloader/g, '')
    expect(text.match(/\b[Dd]ownload(er)?\b/g)).toBeNull()
  })
})

/**
 * The words people type, read from Search Console 2026-12-26 (28 days). A title or
 * heading that splits or drops the phrase its page is shown for loses the match:
 * "Twitter / X Video Downloader" split the one 88% of that page's impressions use.
 */
describe('the phrase each page is searched by', () => {
  const titled = (slug: string) => {
    const page = platforms.find((p) => p.slug === slug)
    return [page?.metaTitle, page?.h1]
  }

  it.each([
    ['twitter-video-downloader', /^Twitter Video Downloader\b/],
    ['facebook-downloader', /^Facebook Reels\b/],
  ])('%s leads its title and heading with it', (slug, phrase) => {
    for (const text of titled(slug)) expect(text).toMatch(phrase)
  })

  it('vimeo says both "to MP4" and "converter"', () => {
    expect(titled('vimeo-downloader')[0]).toMatch(/^Vimeo to MP4 Converter\b/)
  })

  // The extractor has saved these since 2026-12-26; a page that only says "video" is never
  // shown to someone looking for a Reddit photo or GIF.
  it.each(LOCALES)('%s: the Reddit description and one question name photos and GIFs', (locale) => {
    const photo = /photo|foto|صور/i
    const page = platformFor(locale, 'reddit-video-downloader')
    const questions = page.faqs.map((f) => f.q).filter((q) => photo.test(q) && q.includes('GIF'))
    expect(page.metaDescription).toMatch(photo)
    expect(page.metaDescription).toContain('GIF')
    expect(questions).toHaveLength(1)
  })

  it('the home heading names social media', () => {
    expect(pageCopy.home.h1Lead).toBe('Social media video downloader')
    expect(contentFor('pt').copy.home.h1Lead).toContain('redes sociais')
    expect(contentFor('id').copy.home.h1Lead).toContain('media sosial')
  })
})
