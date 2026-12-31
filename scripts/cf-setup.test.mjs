import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { FLOOD_RULE, floodExpression } from './lib/edge-health.mjs'

const SCRIPT = fileURLToPath(new URL('./cf-setup.mjs', import.meta.url))
const dir = mkdtempSync(path.join(tmpdir(), 'cf-setup-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Stands in for all of Cloudflare: loaded before the script, so no request ever leaves this machine. */
const FAKE = `
import { writeFileSync } from 'node:fs'
const { workerRequests, callers, rules, refuse } = JSON.parse(process.env.FAKE_CLOUDFLARE)
const answer = (body) => new Response(JSON.stringify(body))
const groups = (rows) => answer({ data: { viewer: { zones: [{ httpRequestsAdaptiveGroups: rows }] } } })
globalThis.fetch = async (url, { method = 'GET', body = '' } = {}) => {
  if (url.endsWith('/graphql')) {
    if (body.includes('workersInvocationsAdaptive')) {
      if (workerRequests === null) return answer({ errors: [{ message: 'account analytics is down' }] })
      return answer({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: workerRequests } }] }] } } })
    }
    if (body.includes('dimensions { clientIP }')) return groups(callers.map(([clientIP, count]) => ({ count, dimensions: { clientIP } })))
    return groups([{ count: 9, dimensions: { userAgent: 'node' } }])
  }
  if (url.includes('/zones?name=')) return answer({ success: true, result: [{ id: 'zone' }] })
  if (url.endsWith('http_request_firewall_custom/entrypoint')) return answer({ success: true, result: { id: 'custom', name: 'n', kind: 'zone', phase: 'p', rules } })
  if (method === 'PUT' && url.endsWith('/rulesets/custom')) {
    if (refuse) return answer({ success: false, errors: [{ code: 1, message: 'cannot parse ' + body }] })
    writeFileSync(process.env.FAKE_WRITTEN, body)
  }
  return answer({ success: true, result: { id: 'other', status: 'active', rules: [] } })
}`

let runs = 0
function cfSetup(args, scenario) {
  const written = path.join(dir, `${(runs += 1)}.json`)
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(FAKE)}`, SCRIPT, ...args],
    {
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...process.env,
        CLOUDFLARE_API_TOKEN: 'fake',
        CLOUDFLARE_ACCOUNT_ID: 'fake',
        FAKE_WRITTEN: written,
        FAKE_CLOUDFLARE: JSON.stringify({ workerRequests: 10, callers: [], rules: [], refuse: false, ...scenario }),
      },
    },
  )
  let rules = null
  try {
    rules = JSON.parse(readFileSync(written, 'utf8')).rules
  } catch {
    // Nothing was written, which some of these tests are about.
  }
  return { status, log: stdout + stderr, rules, flood: rules?.find((rule) => rule.description.endsWith(FLOOD_RULE))?.expression }
}

const FLOODER = '203.0.113.7'
const callers = [[FLOODER, 46_365], ['198.51.100.2', 532]]
const byHand = { description: 'made by hand', expression: 'true', action: 'log', enabled: true }
const liveFlood = { description: `[smd-waf] ${FLOOD_RULE}`, expression: floodExpression({ addresses: [FLOODER] }), action: 'block', enabled: true }

describe('cf-setup quota --guard', () => {
  it('blocks the flood, keeps rules it does not own, and never logs an address', () => {
    const { status, log, rules, flood } = cfSetup(['quota', '--guard'], { callers, rules: [byHand] })
    expect(status).toBe(0)
    expect(flood).toContain(FLOODER)
    expect(flood).not.toContain('198.51.100.2')
    expect(rules).toContainEqual(byHand)
    expect(log).toContain('1 address')
    expect(log).not.toMatch(/203\.0|198\.51/)
  })

  it('still blocks the flood when the day count cannot be read, and fails', () => {
    const { status, log, flood } = cfSetup(['quota', '--guard'], { callers, workerRequests: null })
    expect(flood).toContain(FLOODER)
    expect(status).toBe(1)
    expect(log).toContain('account analytics is down')
  })

  it('fails the run, so GitHub mails, on a day that is running out', () => {
    const { status, flood } = cfSetup(['quota', '--guard'], { callers, workerRequests: 99_000 })
    expect(status).toBe(1)
    expect(flood).toContain('http.request.version')
  })

  it('hides the addresses when Cloudflare refuses the rule and quotes it', () => {
    const { status, log } = cfSetup(['quota', '--guard'], { callers, refuse: true })
    expect(status).toBe(1)
    expect(log).toContain('cannot parse')
    expect(log).not.toMatch(/203\.0|198\.51/)
  })
})

describe('cf-setup waf', () => {
  it('keeps the live block when Cloudflare has no call data to give', () => {
    const { flood } = cfSetup(['waf'], { rules: [liveFlood] })
    expect(flood).toBe(liveFlood.expression)
  })
})
