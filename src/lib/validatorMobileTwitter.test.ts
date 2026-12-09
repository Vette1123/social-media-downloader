import { describe, expect, it } from 'vitest'
import { detectPlatform } from './validator'

// The Twitter landing page lists mobile.twitter.com links as supported; the
// validator only knew www., so those links fell to the generic resolver.
describe('mobile Twitter/X hosts', () => {
  it.each([
    'https://mobile.twitter.com/nasa/status/1234567890',
    'https://mobile.x.com/nasa/status/1234567890',
    'mobile.twitter.com/i/web/status/1234567890',
  ])('%s is twitter', (url) => {
    expect(detectPlatform(url)).toBe('twitter')
  })
})
