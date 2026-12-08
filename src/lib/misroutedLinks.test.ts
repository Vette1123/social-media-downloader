import { describe, expect, it } from 'vitest'

import { linkShape } from './analyticsPrivacy'
import { isShortLink, tweetPath } from './downloader'
import { detectPlatform } from './validator'

/** Links of hosts we support that PostHog showed landing in the generic extractor (2026-11-30). */
describe('links that were misrouted to generic', () => {
  it.each(['https://x.com/i/web/status/20', 'twitter.com/i/web/status/20?s=20'])('%s is an X post', (url) => {
    expect(detectPlatform(url)).toBe('twitter')
    expect(tweetPath(url)?.tweetId).toBe('20')
  })

  it('keeps reading the ordinary X forms', () => {
    expect(tweetPath('https://x.com/jack/status/20/video/1?s=20')).toEqual({ username: 'jack', tweetId: '20' })
    expect(tweetPath('https://x.com/i/status/20')).toEqual({ username: 'i', tweetId: '20' })
    expect(tweetPath('https://x.com/i/broadcasts/1abc')).toBeNull()
  })

  it('sends the SoundCloud share link through its redirect', () => {
    expect(detectPlatform('https://on.soundcloud.com/AbC12')).toBe('soundcloud')
    expect(isShortLink('https://on.soundcloud.com/AbC12')).toBe(true)
    expect(isShortLink('https://soundcloud.com/artist/track')).toBe(false)
  })

  // posthog-watch #124/#125, 2026-12-07: 9 `|/t/*` codes ended inconclusive in
  // 2 days and logged nothing about where the code pointed. Followed once, the
  // extractors see the post, and a miss records the `landed` shape.
  it('follows a Snapchat /t/ share code, never a post link', () => {
    expect(isShortLink('https://snapchat.com/t/AbCdEf12')).toBe(true)
    expect(isShortLink('www.snapchat.com/t/AbCdEf12')).toBe(true)
    expect(isShortLink('https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYZ')).toBe(false)
    expect(isShortLink('https://www.snapchat.com/@user/spotlight/W7_E')).toBe(false)
  })

  it('names which X page it was, never whose', () => {
    expect(linkShape('https://x.com/i/broadcasts/1abc')).toBe('|/i/broadcasts/*')
    expect(linkShape('https://www.tiktok.com/music/some-sound-12')).toBe('www|/music/*')
    expect(linkShape('https://x.com/i/web/status/20')).toBe('|/i/web/status/#')
  })
})
