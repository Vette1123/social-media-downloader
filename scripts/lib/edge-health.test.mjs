import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  FLOOD_AGENTS,
  floodExpression,
  guardRule,
  HEALTH_MUST_PASS,
  HEAVY_ADDRESS_CALLS,
  hideAddresses,
  isMustPassStop,
  isProbePath,
  quotaVerdict,
} from './edge-health.mjs'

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

  // No crawler or link preview needs the API, and the flood rule stops scripts there by any name.
  it('ignores a crawler name stopped on the API, but not one stopped at a webhook', () => {
    expect(isMustPassStop({ userAgent: GOOGLEBOT, clientRequestPath: '/api/download' })).toBe(false)
    expect(isMustPassStop({ userAgent: 'Creem-Webhook', clientRequestPath: '/api/billing/webhook' })).toBe(true)
  })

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

/** Runs a firewall expression on one request, so these tests judge what it does, not how it reads. */
function stops(expression, request) {
  const js = expression
    .replace(/ip\.src in \{([^}]*)\}/g, (_, list) => `${JSON.stringify(list.split(' '))}.includes(r.ip)`)
    .replace(/http\.request\.version in \{([^}]*)\}/g, (_, list) => `[${list.split(' ').join(',')}].includes(r.version)`)
    .replace(/starts_with\(http\.request\.uri\.path, ("[^"]*")\)/g, 'r.path.startsWith($1)')
    .replace(/http\.user_agent contains ("[^"]*")/g, 'r.agent.includes($1)')
    .replace(/http\.user_agent eq ("[^"]*")/g, 'r.agent === $1')
    .replace(/http\.request\.timestamp\.sec lt (\d+)/g, 'r.at / 1000 < $1')
    .replace(/cf\.client\.bot/g, 'r.verifiedBot')
    .replace(/ and /g, ' && ')
    .replace(/ or /g, ' || ')
    .replace(/\bnot /g, '!')
  return runInNewContext(js, { r: request })
}

describe('guardRule', () => {
  const now = new Date('2026-12-30T08:00:00Z')
  // Counts from 30 Dec 2026 and from the ordinary week before it; the addresses are documentation ones.
  const ORDINARY = [
    { address: '198.51.100.1', calls: 1_458 },
    { address: '198.51.100.2', calls: 532 },
  ]
  const FLOOD = [{ address: '203.0.113.7', calls: 46_365 }, { address: '2001:db8::4f:ea', calls: 6_491 }, ...ORDINARY]
  const plan = (over = {}) => guardRule({ callers: ORDINARY, alarm: false, liveExpression: '', now, ...over })
  const visitor = {
    path: '/api/download',
    agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36',
    version: 'HTTP/2',
    ip: '198.51.100.2',
    at: now.getTime(),
    verifiedBot: false,
  }
  const day = 86_400_000

  it('stops the flood by address, whatever it calls itself, and nobody else', () => {
    const { addresses, expression } = plan({ callers: FLOOD })
    expect(addresses).toEqual(['2001:db8::4f:ea', '203.0.113.7'])
    const script = { ...visitor, ip: '203.0.113.7' }
    expect(stops(expression, script)).toBe(true)
    expect(stops(expression, { ...script, agent: 'okhttp/4.12.0' })).toBe(true)
    expect(stops(expression, { ...script, agent: GOOGLEBOT })).toBe(true)
    expect(stops(expression, { ...script, path: '/' })).toBe(false)
    expect(stops(expression, visitor)).toBe(false)
    expect(stops(expression, { ...visitor, ip: '198.51.100.1' })).toBe(false)
  })

  it('is the plain rule on an ordinary day, so nothing is rewritten', () => {
    expect(plan().expression).toBe(floodExpression())
    expect(stops(plan().expression, { ...visitor, version: 'HTTP/1.1' })).toBe(false)
    expect(stops(plan().expression, { ...visitor, agent: FLOOD_AGENTS[0] })).toBe(true)
  })

  it('turns away browser names on HTTP/1 on a day running out, and lets them in at midnight UTC by itself', () => {
    const { expression } = plan({ alarm: true })
    const fake = { ...visitor, version: 'HTTP/1.1' }
    expect(stops(expression, fake)).toBe(true)
    expect(stops(expression, visitor)).toBe(false)
    expect(stops(expression, { ...fake, agent: 'node' })).toBe(false)
    expect(stops(expression, { ...fake, at: Date.UTC(2026, 11, 30, 23, 59) })).toBe(true)
    expect(stops(expression, { ...fake, at: Date.UTC(2026, 11, 31) })).toBe(false)
  })

  it('stays strict once the block has brought the count down, for that day only', () => {
    const liveExpression = plan({ alarm: true, callers: FLOOD }).expression
    expect(plan({ liveExpression }).strict).toBe(true)
    expect(plan({ liveExpression, now: new Date('2026-12-31T00:10:00Z') }).strict).toBe(false)
    // A flood that goes on: the second day must be dated anew, or it would lapse at once.
    const second = plan({ liveExpression, alarm: true, callers: FLOOD, now: new Date('2026-12-31T06:00:00Z') })
    expect(second.expression).not.toBe(liveExpression)
    expect(stops(second.expression, { ...visitor, version: 'HTTP/1.1', at: Date.UTC(2026, 11, 31, 20) })).toBe(true)
  })

  it('lets a blocked address back in within two days when nothing runs any more', () => {
    const { expression } = plan({ callers: FLOOD })
    const script = { ...visitor, ip: '203.0.113.7' }
    expect(stops(expression, { ...script, at: now.getTime() + day })).toBe(true)
    expect(stops(expression, { ...script, at: now.getTime() + 2 * day })).toBe(false)
  })

  it('never stops a webhook or a crawler Cloudflare has verified', () => {
    const { expression } = plan({ callers: FLOOD, alarm: true })
    const worst = { ...visitor, ip: '203.0.113.7', version: 'HTTP/1.1' }
    expect(stops(expression, worst)).toBe(true)
    expect(stops(expression, { ...worst, path: '/api/billing/webhook' })).toBe(false)
    expect(stops(expression, { ...worst, path: '/api/telegram' })).toBe(false)
    expect(stops(expression, { ...worst, verifiedBot: true })).toBe(false)
  })

  it('leaves the live rule alone when Cloudflare answers with no data', () => {
    expect(() => plan({ callers: [] })).toThrow(/no API calls/)
  })

  it('writes only real addresses and fits the 4,096 characters a rule may have', () => {
    expect(plan({ callers: [{ address: '1.1.1.1} or (true', calls: 9_999 }] }).addresses).toEqual([])
    const many = Array.from({ length: 500 }, (_, i) => ({
      address: `2001:db8:1111:2222:3333:4444:5555:${(0x1000 + i).toString(16)}`,
      calls: HEAVY_ADDRESS_CALLS + 1 + i,
    })).reverse()
    const { addresses, expression } = plan({ callers: many, alarm: true })
    expect(expression.length).toBeLessThanOrEqual(4096)
    expect(addresses).toContain(many[0].address)
  })

  // The allow rule skips every rule after it for any agent that merely contains a crawler's name.
  it('comes before the rule that lets crawler names through', () => {
    const setup = readFileSync(new URL('../cf-setup.mjs', import.meta.url), 'utf8')
    const rules = setup.slice(setup.indexOf('const WAF_RULES = ['))
    expect(rules.indexOf('floodExpression()')).toBeGreaterThan(0)
    expect(rules.indexOf('floodExpression()')).toBeLessThan(rules.indexOf('ALLOWED_BOT_UAS'))
  })
})

describe('hideAddresses', () => {
  it('takes every address out of a message bound for a public log', () => {
    const said = hideAddresses('filter parsing error: "ip.src in {203.0.113.7 2001:db8::4f:ea}" at 203.0.113.9.')
    expect(said).not.toMatch(/203\.0|2001|db8/)
    expect(said).toContain('filter parsing error')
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
