import { describe, expect, it } from 'vitest'
import { logShape, logText, parseLogArgs } from './cf-logs.mjs'

describe('parseLogArgs', () => {
  it('joins the words into one text and reads the options wherever they stand', () => {
    expect(parseLogArgs(['--days', '1', 'facebook', 'share', '--shapes'])).toEqual({
      text: 'facebook share',
      days: 1,
      limit: 200,
      shapes: true,
      at: null,
    })
  })

  it('takes a moment instead of a text, and refuses one that is not a time', () => {
    expect(parseLogArgs(['--at', '2026-12-24T06:19:41Z'])).toMatchObject({
      text: '',
      at: Date.UTC(2026, 11, 24, 6, 19, 41),
    })
    for (const time of ['2026-12-24T06:19:41', '2026-12-24 06:19:41.000000', '2026-12-24T08:19:41+02:00'])
      expect(parseLogArgs(['--at', time]).at, time).toBe(Date.UTC(2026, 11, 24, 6, 19, 41))
    expect(() => parseLogArgs(['--at', 'yesterday'])).toThrow('--at')
  })

  it('refuses a number that is not one', () => {
    expect(() => parseLogArgs(['x', '--limit', 'many'])).toThrow('--limit')
  })
})

describe('logText', () => {
  it('keeps the reasons Workers Logs files beside the message', () => {
    const line = logText({
      $metadata: { message: 'All cobalt instances failed:' },
      source: { 0: 'https://a.example/: Error: status 400 (error.api.fetch.fail)', level: 'warn', message: 'x' },
    })
    expect(line).toBe('All cobalt instances failed: https://a.example/: Error: status 400 (error.api.fetch.fail)')
  })
})

describe('logShape', () => {
  it('counts the same failure on two links as one shape, and names no post', () => {
    const a = logShape('walled: https://www.facebook.com/share/r/1AbCdEfGhI/?mibextid=x status 200')
    const b = logShape('walled: https://www.facebook.com/share/r/9ZyXwVuTsR/ status 200')
    expect(a.replace(/\/ /g, ' ')).toBe(b.replace(/\/ /g, ' '))
    expect(a).toContain('/share/r/*')
    expect(a).toContain('status 200')
    expect(a).not.toContain('1AbCdEfGhI')
  })
})
