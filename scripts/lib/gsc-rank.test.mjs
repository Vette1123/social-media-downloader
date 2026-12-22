import { describe, expect, it } from 'vitest'
import { flatten, isScraper, seenNotClicked, strikingDistance, sumWindow } from './gsc-rank.mjs'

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
