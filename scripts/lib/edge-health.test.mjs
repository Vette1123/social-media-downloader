import { describe, expect, it } from 'vitest'
import { FLOOD_AGENTS, floodExpression, HEALTH_MUST_PASS, isMustPassStop, isProbePath, quotaVerdict } from './edge-health.mjs'

const BINGBOT =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36'
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

describe('isMustPassStop', () => {
  it('flags a crawler stopped on a real page', () => {
    expect(isMustPassStop({ userAgent: BINGBOT, clientRequestPath: '/es/tiktok-downloader' })).toBe(true)
    expect(isMustPassStop({ userAgent: GOOGLEBOT, clientRequestPath: '/' })).toBe(true)
  })

  // The 2026-11-02 weekly run failed on exactly these: scanners in crawler clothing.
  it.each(['/core/.env', '/document.php', '/env.bak', '/admin%2F.env', '/static/..;/..;/.env', '/DB.SQL'])(
    'ignores a crawler user agent probing %s',
    (path) => {
      expect(isMustPassStop({ userAgent: BINGBOT, clientRequestPath: path })).toBe(false)
    },
  )

  it('ignores a stopped client that is no crawler', () => {
    expect(isMustPassStop({ userAgent: 'python-requests/2.33.1', clientRequestPath: '/' })).toBe(false)
    expect(isMustPassStop({ clientRequestPath: '/' })).toBe(false)
  })
})

describe('floodExpression', () => {
  it('names whole agents on the API only, so a page still opens for anyone', () => {
    const rule = floodExpression()
    expect(rule.startsWith('starts_with(http.request.uri.path, "/api/") and (')).toBe(true)
    expect(rule).not.toMatch(/contains/)
    for (const agent of FLOOD_AGENTS) expect(rule).toContain(`(http.user_agent eq "${agent}")`)
  })

  it('never names a crawler or one of our own senders', () => {
    for (const agent of FLOOD_AGENTS) {
      expect(HEALTH_MUST_PASS.some((pattern) => pattern.test(agent))).toBe(false)
    }
  })
})

describe('quotaVerdict', () => {
  const at = (time) => new Date(`2026-12-30T${time}:00Z`)

  // Hourly API counts of the day it ran out, at 15:39 UTC.
  it('warns on 30 Dec 2026 with hours to spare', () => {
    expect(quotaVerdict(7_838, at('05:00')).alarm).toBe(false)
    expect(quotaVerdict(40_811, at('08:00')).alarm).toBe(true)
  })

  it('stays quiet on an ordinary day, whenever it is read', () => {
    expect(quotaVerdict(900, at('00:20')).alarm).toBe(false)
    expect(quotaVerdict(9_000, at('12:00')).alarm).toBe(false)
    expect(quotaVerdict(18_000, at('23:50')).alarm).toBe(false)
    // The busiest ordinary day: 45,176 on 20 Dec.
    expect(quotaVerdict(45_176, at('23:59')).alarm).toBe(false)
  })

  it('warns on a spent day however late', () => {
    expect(quotaVerdict(95_000, at('23:59')).alarm).toBe(true)
  })
})

describe('isProbePath', () => {
  it('leaves every served path alone', () => {
    for (const path of ['/', '/pro', '/es/tiktok-downloader', '/sitemap.xml', '/robots.txt', '/f62bfbe4672c27f2ad3204b176eaab35.txt']) {
      expect(isProbePath(path)).toBe(false)
    }
  })
})
