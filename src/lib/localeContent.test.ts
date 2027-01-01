import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { collectDeepStrings } from '../../scripts/i18n-deep.mjs'
import { homepageFaqs } from '@/lib/homepageFaqs'
import { LOCALE_CONTENT } from '@/lib/localeContent'
import { ROUTE_LOCALES } from '@/lib/localeRoutes'
import { pageCopy } from '@/lib/pageCopy'
import { platforms, platformsBySlug } from '@/lib/platforms'
import { PLATFORM_SLUGS } from '@/lib/platformSlugs'

const english = {
  copy: pageCopy,
  homeFaqs: homepageFaqs.map(({ q, a }) => ({ q, a })),
  platforms: Object.fromEntries(
    platforms.map((p) => [
      p.slug,
      {
        brandLabel: p.brandLabel,
        metaTitle: p.metaTitle,
        metaDescription: p.metaDescription,
        h1: p.h1,
        tagline: p.tagline,
        intro: p.intro,
        cards: p.cards,
        faqs: p.faqs.map(({ q, a }) => ({ q, a })),
        featureList: p.featureList,
        steps: p.steps,
      },
    ]),
  ),
}

/** Every string in a document, by its path, so failures name the exact field. */
function leaves(value: unknown, path = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[path, value]]
  if (Array.isArray(value)) return value.flatMap((v, i) => leaves(v, `${path}[${i}]`))
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => leaves(v, `${path}.${k}`))
  }
  throw new Error(`Not text at ${path}`)
}

const tokens = (text: string): string[] => [...(text.match(/\{\w+\}/g) ?? [])].sort()

// Short strings legitimately survive translation: "MP3 audio", "Batch ZIP".
const MIN_UNTRANSLATED = 40

describe('platform slugs', () => {
  it('names every platform page', () => {
    expect([...PLATFORM_SLUGS].sort()).toEqual(platforms.map((p) => p.slug).sort())
  })
})

describe.each(ROUTE_LOCALES)('%s page content', (locale) => {
  const content = LOCALE_CONTENT[locale]
  const source = new Map(leaves(english))
  const translated = new Map(leaves(content))

  it('has exactly the fields of the English source', () => {
    expect([...translated.keys()].sort()).toEqual([...source.keys()].sort())
  })

  it('leaves no field empty or still in English', () => {
    const failures = [...translated].filter(([path, text]) => {
      const original = source.get(path) ?? ''
      return !text.trim() || (original.length >= MIN_UNTRANSLATED && text === original)
    })
    expect(failures).toEqual([])
  })

  it('keeps every {placeholder}', () => {
    const failures = [...translated]
      .filter(([path, text]) => tokens(text).join() !== tokens(source.get(path) ?? '').join())
      .map(([path]) => path)
    expect(failures).toEqual([])
  })

  it('fits a search result: title 60, description 160', () => {
    const pages = [content.copy.home, ...Object.values(content.platforms)]
    const long = pages.flatMap((p) => [
      ...(p.metaTitle.length > 60 ? [`${p.metaTitle.length}: ${p.metaTitle}`] : []),
      ...(p.metaDescription.length > 160
        ? [`${p.metaDescription.length}: ${p.metaDescription}`]
        : []),
    ])
    expect(long).toEqual([])
  })

  it('names the platform in each page title', () => {
    const missing = PLATFORM_SLUGS.filter((slug) => {
      const { name } = platformsBySlug[slug]
      // The universal page names no one platform.
      if (slug === 'video-downloader') return false
      // 'Twitter/X' may be written as either half.
      return !name.split('/').some((part) => content.platforms[slug].metaTitle.includes(part))
    })
    expect(missing).toEqual([])
  })

  it('keeps the rule that supporting never widens reach', () => {
    const support = leaves(content.copy.support).map(([, text]) => text).join(' ')
    expect(support).not.toMatch(/private|privad|privat|خاص/i)
  })
})

// Arabic searchers type «تويتر», not "Twitter". The one page that spelled its
// platform in Arabic (Telegram) drew 41 of the 54 clicks all Arabic pages got in
// the 28 days to 2026-12-21; most of the others were hardly shown at all.
describe('the Arabic pages name the platform the way it is searched', () => {
  const ARABIC_NAME: Partial<Record<(typeof PLATFORM_SLUGS)[number], RegExp>> = {
    'tiktok-downloader': /تيك توك/g,
    'twitter-video-downloader': /تويتر/g,
    'instagram-downloader': /[إا]نست(غرام|قرام)/g,
    'youtube-downloader': /يوتيوب/g,
    'facebook-downloader': /فيسبوك/g,
    'pinterest-downloader': /بنترست/g,
    'reddit-video-downloader': /ريديت/g,
    'threads-video-downloader': /ثريدز/g,
    'snapchat-downloader': /سناب شات/g,
    'twitch-clip-downloader': /تويتش/g,
    'vimeo-downloader': /فيميو/g,
    'dailymotion-downloader': /ديلي موشن/g,
    'linkedin-video-downloader': /لينكد إن/g,
    'telegram-downloader': /تيليجرام/g,
    'douyin-downloader': /دوين/g,
    // «ريد نوت» is Xiaomi's phone to every Arabic searcher, so the app keeps its Latin name.
    'rednote-downloader': /RedNote/g,
    'sharechat-downloader': /شير شات/g,
    // An Indian app with no Arabic spelling in use.
    'public-app-video-downloader': /Public/g,
  }

  it.each(PLATFORM_SLUGS.filter((slug) => slug !== 'video-downloader'))('%s', (slug) => {
    const page = LOCALE_CONTENT.ar.platforms[slug]
    const name = ARABIC_NAME[slug]
    if (!name) throw new Error(`Add the Arabic name of ${slug}`)
    expect(page.h1).toMatch(name)
    const words = leaves(page).map(([, text]) => text).join(' ')
    expect(words.match(name)?.length ?? 0).toBeGreaterThanOrEqual(8)
  })
})

// The subtitles answer once ended "the video and audio downloads stay free either
// way", but MP3 from YouTube, the site it is about, is a supporter feature.
describe('the home FAQ does not promise free YouTube audio', () => {
  const subtitles = homepageFaqs.findIndex(({ q }) => q.includes('subtitles'))
  const answers = [homepageFaqs, ...Object.values(LOCALE_CONTENT).map((c) => c.homeFaqs)]
  it.each(answers.map((faqs) => faqs[subtitles].a))('%s', (answer) => {
    expect(answer).toMatch(/SRT/)
    expect(answer).not.toMatch(/audio|áudio|الصوت/i)
  })
})

// It called the queue a supporter extra on a page whose own bar says "free once a day".
describe('the home FAQ says the queue is free once a day', () => {
  const playlist = homepageFaqs.findIndex(({ q }) => q.includes('whole playlist'))
  const answers = [homepageFaqs, ...Object.values(LOCALE_CONTENT).map((c) => c.homeFaqs)]
  it.each(answers.map((faqs) => faqs[playlist].a))('%s', (answer) => {
    expect(answer).toMatch(/once a day|una vez al día|uma vez por dia|sekali sehari|مرة كل يوم/)
  })
})

// Two ways a right-to-left line comes out in the wrong order. Latin on both sides
// of a dash joins into one left-to-right run ("Twitter / X — MP4 HD"), and the
// "/…" that ends a link example jumps to the other side of the link unless a
// left-to-right mark (U+200E) follows it.
describe('Arabic text with Latin words in it reads in order', () => {
  const texts = [...leaves(LOCALE_CONTENT.ar.copy), ...leaves(LOCALE_CONTENT.ar.homeFaqs), ...leaves(LOCALE_CONTENT.ar.platforms)]
    .map(([, text]) => text)
    .filter((text) => /[\u0600-\u06ff]/.test(text))

  it('starts what follows a dash in Arabic when Latin comes before it', () => {
    expect(texts.filter((text) => /[A-Za-z0-9)] — [A-Za-z0-9(]/.test(text))).toEqual([])
  })

  it('keeps the end of a link example on the link', () => {
    expect(texts.filter((text) => /[/=_](?:…|\.\.\.)(?![\w/\u200e])|\w\.[a-z]+\/[\w./]*[/_](?=\s)/.test(text))).toEqual([])
  })
})

describe('translation lock', () => {
  const LOCK = 'src/content/locales/en.lock.json'
  const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)
  const current = Object.fromEntries(leaves(english).map(([path, text]) => [path, hash(text)]))
  for (const sentence of collectDeepStrings().strings) {
    current[`deep:${sentence}`] = hash(sentence)
  }

  it('matches English, or a translator has not seen the change', () => {
    if (process.env.I18N_LOCK) {
      writeFileSync(LOCK, `${JSON.stringify(current, null, 1)}\n`)
      return
    }
    const locked: Record<string, string> = JSON.parse(readFileSync(LOCK, 'utf8'))
    const changed = [...new Set([...Object.keys(current), ...Object.keys(locked)])].filter(
      (path) => current[path] !== locked[path],
    )
    // Update src/content/locales and its deep/ folder, then `pnpm i18n:lock`.
    expect(changed).toEqual([])
  })
})

describe.each(ROUTE_LOCALES)('%s rare sentences', (locale) => {
  const { strings, errors } = collectDeepStrings() as { strings: string[]; errors: string[] }
  const dictionary: Record<string, string> = JSON.parse(
    readFileSync(`src/content/locales/deep/${locale}.json`, 'utf8'),
  )

  it('finds every sentence at its call site', () => {
    expect(errors).toEqual([])
  })

  it('has every sentence, and nothing stale', () => {
    expect(strings.filter((s) => !dictionary[s])).toEqual([])
    expect(Object.keys(dictionary).filter((s) => !strings.includes(s))).toEqual([])
  })

  // {noun} is English grammar: a language may use one general word instead.
  it('keeps the placeholders the sentence fills in', () => {
    const lost = strings.filter((s) =>
      tokens(s).some((token) => token !== '{noun}' && !tokens(dictionary[s] ?? s).includes(token)),
    )
    expect(lost).toEqual([])
  })

  it('invents no placeholder of its own', () => {
    const invented = strings.filter((s) =>
      tokens(dictionary[s] ?? s).some((token) => !tokens(s).includes(token)),
    )
    expect(invented).toEqual([])
  })
})

describe.each(ROUTE_LOCALES)('%s legal pages', (locale) => {
  const { legal } = LOCALE_CONTENT[locale].copy

  it.each(['pro', 'privacy', 'terms'] as const)('%s fits a search result', (page) => {
    expect(legal[page].metaTitle.length).toBeLessThanOrEqual(60)
    expect(legal[page].metaDescription.length).toBeLessThanOrEqual(160)
  })
})
