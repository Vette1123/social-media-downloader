import { describe, expect, it } from 'vitest'
import sitemap from '@/app/sitemap'
import { platforms } from '@/lib/platforms'
import { LOCALES } from '@/lib/i18n'
import { buildDate, homeChanged, lastChanged, platformChanged } from './build'

describe('lastChanged', () => {
  it('reads the commit date, not the clock', () => {
    expect(lastChanged(['LICENSE']).getTime()).toBeLessThan(buildDate.getTime())
  })

  it('falls back to the build date for a path git has never seen', () => {
    expect(lastChanged(['no/such/file'])).toBe(buildDate)
  })
})

// A shallow clone knows one commit, so every date is that commit's.
const shallow = lastChanged(['LICENSE']).getTime() === lastChanged(['package.json']).getTime()

describe.skipIf(shallow)('sitemap dates', () => {
  it('finds the block of every page in every language, never the build date', () => {
    const undated = LOCALES.flatMap((locale) => [
      ...(homeChanged(locale) === buildDate ? [`${locale} home`] : []),
      ...platforms
        .filter((p) => platformChanged(locale, p.slug) === buildDate)
        .map((p) => `${locale} ${p.slug}`),
    ])
    expect(undated).toEqual([])
    // Five files through git blame: 4.6 s alone, so 5 s failed whenever the machine was busy.
  }, 30_000)

  // One shared date tells Google that everything changed, so it trusts none of it.
  it('dates each platform page on its own', () => {
    const dates = sitemap()
      .filter((entry) => entry.url.endsWith('-downloader'))
      .map((entry) => Number(entry.lastModified))
    expect(dates).toHaveLength(platforms.length * LOCALES.length)
    expect(new Set(dates).size).toBeGreaterThan(3)
  })
})
