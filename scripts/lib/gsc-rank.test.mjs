import { describe, expect, it } from 'vitest'
import { allRows, flatten, isScraper, rankTrackerQueries, seenNotClicked, strikingDistance, sumWindow } from './gsc-rank.mjs'

const rows = flatten([
  { keys: ['tiktok downloader'], clicks: 0, impressions: 15, position: 5.04 },
  { keys: ['download instagram reels'], clicks: 0, impressions: 65, position: 8.8 },
  { keys: ['socialdownloader'], clicks: 3, impressions: 15, position: 2.1 },
  { keys: ['x video download'], clicks: 0, impressions: 4, position: 41.5 },
  { keys: ['-site:facebook.com "video downloader"'], clicks: 0, impressions: 13, position: 16.5 },
])

describe('gsc-rank', () => {
  it('drops operator queries as scrapers', () => {
    expect(isScraper('-site:facebook.com "x"')).toBe(true)
    expect(isScraper('intitle:downloader')).toBe(true)
    expect(isScraper('tiktok downloader')).toBe(false)
    expect(rows).toHaveLength(4)
  })

  it('keeps page 1-2 rows with impressions as striking distance, biggest first', () => {
    expect(strikingDistance(rows).map((r) => r.key)).toEqual(['download instagram reels', 'tiktok downloader'])
  })

  it('needs zero clicks and enough impressions for seen-not-clicked', () => {
    expect(seenNotClicked(rows).map((r) => r.key)).toEqual(['download instagram reels'])
    expect(rows[0].position).toBe(5)
  })

  it('reads every page, not only the first, which is sorted by clicks', async () => {
    const data = [1, 2, 3, 4, 5]
    const asked = []
    const page = async (from) => (asked.push(from), data.slice(from, from + 2))
    expect(await allRows(page, 2)).toEqual(data)
    expect(asked).toEqual([0, 2, 4])
  })

  it('names a rank tracker, and never a query people make', () => {
    const from = (query, device, clicks = 0) =>
      Array.from({ length: 20 }, (_, i) => ({ keys: [query, `c${i}`, device], clicks, impressions: 10 }))
    const trackers = rankTrackerQueries([
      ...from('tracked', 'DESKTOP'),
      ...from('clicked', 'DESKTOP', 1),
      ...from('on phones too', 'DESKTOP'),
      { keys: ['on phones too', 'c1', 'MOBILE'], clicks: 0, impressions: 40 },
      { keys: ['one country', 'usa', 'DESKTOP'], clicks: 0, impressions: 900 },
    ])
    expect([...trackers]).toEqual(['tracked'])
  })

  it('one stray phone impression does not hide a tracker', () => {
    // "pinterest downloader", 23 Dec 2026: 1168 desktop impressions, 1 mobile, 44 countries, no click.
    const desktop = Array.from({ length: 44 }, (_, i) => ({ keys: ['tracked', `c${i}`, 'DESKTOP'], clicks: 0, impressions: 26 }))
    const phone = { keys: ['tracked', 'c0', 'MOBILE'], clicks: 0, impressions: 1 }
    expect([...rankTrackerQueries([...desktop, phone])]).toEqual(['tracked'])
  })

  it('a click on a phone does not hide a tracker, a click on desktop does', () => {
    // "pinterest downloader", 29 Dec 2026: one phone click put 3,024 desktop impressions back on the list.
    const desktop = Array.from({ length: 44 }, (_, i) => ({ keys: ['tracked', `c${i}`, 'DESKTOP'], clicks: 0, impressions: 68 }))
    const click = (device) => ({ keys: ['tracked', 'c0', device], clicks: 1, impressions: 4 })
    expect([...rankTrackerQueries([...desktop, click('MOBILE')])]).toEqual(['tracked'])
    expect([...rankTrackerQueries([...desktop, click('DESKTOP')])]).toEqual([])
  })

  it('sums one device in one window, position weighted by impressions', () => {
    const daily = [
      { keys: ['2026-12-01', 'DESKTOP'], clicks: 1, impressions: 90, position: 10 },
      { keys: ['2026-12-02', 'DESKTOP'], clicks: 2, impressions: 10, position: 50 },
      { keys: ['2026-12-02', 'MOBILE'], clicks: 9, impressions: 99, position: 1 },
      { keys: ['2026-12-03', 'DESKTOP'], clicks: 9, impressions: 99, position: 1 },
    ]
    const window = { from: '2026-12-01', to: '2026-12-02' }
    expect(sumWindow(daily, { ...window, device: 'DESKTOP' })).toEqual({ impressions: 100, clicks: 3, position: 14 })
    expect(sumWindow(daily, { ...window, device: 'TABLET' })).toEqual({ impressions: 0, clicks: 0, position: null })
  })
})
