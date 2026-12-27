import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

import { PRO_BENEFITS, PRO_GROUPS } from './pro'
import { panelBenefits, PRO_EMAIL, PRO_SUBJECT, proGmailUrl, proMailto } from './support'

// The old payment provider suspended the account on 2026-11-06. Every link to
// it now sends a supporter to a dead page, so nothing live may name it.
// lessons/ and migrations/ are history and stay as written.
const BANNED =
  'buymeacoffee|buy me a coffee|/api/billing/bmc|BMC_WEBHOOK|bmc-https-robot|#bmc-'
const HISTORY = [':!lessons', ':!migrations']
const SELF = 'src/config/support.test.ts'

/** Tracked text files outside history that match `pattern` (case-insensitive). */
function trackedHits(pattern: string): string[] {
  // git grep, not a readFileSync walk over `git ls-files`: -I skips binaries by
  // content. The walk took 11.7 s and timed out under a full suite (27 Nov).
  const run = spawnSync(
    'git',
    ['grep', '-l', '-I', '-i', '-E', pattern, '--', '.', ...HISTORY, `:!${SELF}`],
    { encoding: 'utf8' }
  )
  // Exit 1 is "no match"; above 1 is a real error, which must not pass as clean.
  expect(run.status, run.stderr).not.toBeGreaterThan(1)
  return run.stdout.split('\n').filter(Boolean)
}

describe('the suspended payment provider is gone', () => {
  it('no tracked file outside history names it', () => {
    expect(trackedHits(BANNED)).toEqual([])
  })

  it('the scan finds a name that is there', () => {
    // Guards the guard: a broken pathspec or flag would pass the test above vacuously.
    expect(trackedHits('proMailto')).not.toEqual([])
  })
})

describe('proMailto', () => {
  it('addresses the Pro inbox with an encoded subject and body', () => {
    const href = proMailto('Lifetime', 'a+b@example.com')
    expect(href.startsWith(`mailto:${PRO_EMAIL}?subject=`)).toBe(true)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('subject')).toBe('Downloader supporter — Lifetime')
    expect(params.get('body')).toContain('a+b@example.com')
  })

  it('leaves the sign-in address blank for the sender to fill when unknown', () => {
    const params = new URLSearchParams(proMailto('Monthly or yearly').split('?')[1])
    expect(params.get('body')).toContain('The email I sign in with: \n')
  })
})

describe('proGmailUrl', () => {
  it('writes the same mail, with the subject the auto-reply looks for', () => {
    const params = new URL(proGmailUrl('Any plan')).searchParams
    expect(params.get('to')).toBe(PRO_EMAIL)
    expect(params.get('su')).toContain(PRO_SUBJECT)
    expect(params.get('body')).toContain('The email I sign in with:')
  })
})

describe('panelBenefits', () => {
  // Positions, not titles: adding a perk in the middle once swapped one silently.
  it('names the four perks it means to', () => {
    expect(panelBenefits(PRO_BENEFITS).map((b) => b.title)).toEqual([
      'The batch queue',
      'One-tap ZIP bundles',
      'Saves without asking',
      'Watches your clipboard',
    ])
  })

  it('shows exactly the four the copy promises, in every locale', async () => {
    const { LOCALES } = await import('@/lib/i18n')
    const { contentFor } = await import('@/lib/localeContent')
    for (const locale of LOCALES) {
      const { support } = contentFor(locale).copy
      expect(panelBenefits(support.benefits)).toHaveLength(4)
      expect(support.benefits.length).toBeGreaterThan(4)
    }
  })
})

describe('/pro sections', () => {
  it('list every perk once', () => {
    const listed = PRO_GROUPS.flatMap((group) => [...group.perks]).sort((a, b) => a - b)
    expect(listed).toEqual(PRO_BENEFITS.map((_, index) => index))
  })

  // A paid perk that takes a mark off somebody's video is what a payment
  // provider refuses. The checkbox is free, so no plan may list it.
  it('sell no watermark removal, in any language', async () => {
    const { LOCALES } = await import('@/lib/i18n')
    const { contentFor } = await import('@/lib/localeContent')
    for (const locale of LOCALES) {
      const { support, legal } = contentFor(locale).copy
      expect(JSON.stringify([support, legal.pro]), locale).not.toMatch(/watermark|marcas? d[e’']|علام/i)
    }
  })

  it('keep file names under #files, where that ask links', () => {
    const files = PRO_GROUPS.find((group) => group.id === 'files')?.perks.map((index) => PRO_BENEFITS[index].title)
    expect(files).toEqual(expect.arrayContaining(['File names your way']))
  })

  it('name the real queue size in every language', async () => {
    const { LOCALES } = await import('@/lib/i18n')
    const { contentFor } = await import('@/lib/localeContent')
    const { MAX_BATCH_URLS } = await import('@/lib/batchQueue')
    for (const locale of LOCALES) {
      const { support, legal } = contentFor(locale).copy
      expect(support.benefits[0].body, locale).toContain(String(MAX_BATCH_URLS))
      expect(legal.pro.h1Lead, locale).toContain(String(MAX_BATCH_URLS))
      expect(legal.pro.queueCount, locale).toContain(`${MAX_BATCH_URLS}/${MAX_BATCH_URLS}`)
    }
  })
})

describe('the hero ask', () => {
  it('is never longer than the line it replaces, so the swap cannot add a row', async () => {
    const { LOCALES, registerDictionary, translate } = await import('@/lib/i18n')
    const { dictionaries } = await import('@/lib/i18nDictionaries')
    for (const locale of LOCALES) {
      if (locale !== 'en') registerDictionary(locale, dictionaries[locale])
      const first = `${translate(locale, 'proHeroFree')} ${translate(locale, 'proHeroLink')}`
      const habits = (['proHeroHabitLink', 'proHeroFreeRun'] as const).map(
        (link) => `${translate(locale, 'proHeroHabit', { n: 128 })} ${translate(locale, link, { max: 50 })}`,
      )
      // Arabic vowel marks take no width of their own.
      const width = (text: string) => text.replace(/\p{M}/gu, '').length
      for (const habit of habits) expect(width(habit), locale).toBeLessThanOrEqual(width(first))
    }
  })
})

describe('Arabic prices', () => {
  it('keep the dollar sign on the same side of every number', async () => {
    const { fill } = await import('@/lib/i18n')
    const { contentFor } = await import('@/lib/localeContent')
    const { membershipPrice } = contentFor('ar').copy.legal.pro
    // After an Arabic word the bidi rules draw a bare $50 as 50$; \u2066…\u2069 stops that.
    expect(fill(membershipPrice, { monthly: 5, yearly: 50 })).toBe('\u2066$5\u2069 شهريًا · \u2066$50\u2069 سنويًا')
    expect(fill('${monthly}/month', { monthly: 5 })).toBe('$5/month')
  })
})
