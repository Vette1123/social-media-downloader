import { describe, expect, it } from 'vitest'
import { logShape, parseLogArgs } from './cf-logs.mjs'

describe('parseLogArgs', () => {
  it('joins the words into one text and reads the options wherever they stand', () => {
    expect(parseLogArgs(['--days', '1', 'facebook', 'share', '--shapes'])).toEqual({
      text: 'facebook share',
      days: 1,
      limit: 200,
      shapes: true,
    })
  })

  it('refuses a number that is not one', () => {
    expect(() => parseLogArgs(['x', '--limit', 'many'])).toThrow('--limit')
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
