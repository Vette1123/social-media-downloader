import { describe, expect, it } from 'vitest'
import { contentLink, linkHost, linkShape, scrubEvent, scrubText, scrubUrl } from './analyticsPrivacy'

describe('scrubUrl', () => {
  it('drops the share-target link and keeps the path', () => {
    expect(
      scrubUrl('https://www.socialdownloader.space/?url=https%3A%2F%2Fa.com%2Fp%2F1'),
    ).toBe('https://www.socialdownloader.space/')
  })

  it('keeps campaign tags, and only those', () => {
    expect(scrubUrl('https://x.space/pro?text=secret&utm_source=mail')).toBe(
      'https://x.space/pro?utm_source=mail',
    )
  })

  it('drops a fragment', () => {
    expect(scrubUrl('https://x.space/a#https://a.com/p/1')).toBe('https://x.space/a')
  })

  it('leaves a URL with no query alone', () => {
    expect(scrubUrl('https://x.space/pro')).toBe('https://x.space/pro')
  })
})

describe('contentLink', () => {
  it('drops share tokens', () => {
    expect(contentLink('https://www.instagram.com/reel/abc/?igsh=TOKEN')).toBe(
      'https://www.instagram.com/reel/abc/',
    )
  })

  it('keeps the query value that IS the content id', () => {
    expect(contentLink('https://www.youtube.com/watch?v=abc&si=TOKEN&t=3')).toBe(
      'https://www.youtube.com/watch?v=abc',
    )
  })

  it('refuses something that is not a link', () => {
    expect(contentLink('not a link')).toBeUndefined()
  })
})

describe('scrubText', () => {
  it('replaces a quoted link', () => {
    expect(scrubText('Failed to fetch https://a.com/p/1?x=2 today')).toBe(
      'Failed to fetch <url> today',
    )
  })
})

describe('scrubEvent', () => {
  it('reaches every automatic place a link can sit', () => {
    const event = scrubEvent({
      properties: {
        $current_url: 'https://x.space/?url=secret',
        $exception_list: [{ value: 'bad https://a.com/secret' }],
        $exception_values: ['bad https://a.com/secret'],
      },
      $set_once: { $initial_current_url: 'https://x.space/?text=secret' },
    })
    expect(JSON.stringify(event)).not.toContain('secret')
  })
  it('leaves the deliberate download record alone', () => {
    const event = scrubEvent({
      properties: { content_url: 'https://a.com/watch?v=1' },
    })
    expect(event.properties?.content_url).toBe('https://a.com/watch?v=1')
  })
})

describe('linkHost', () => {
  it('keeps the registrable domain only', () => {
    expect(linkHost('https://www.dailymotion.com/video/x8abc?token=SECRET')).toBe('dailymotion.com')
    expect(linkHost('https://m.vimeo.com/123')).toBe('vimeo.com')
  })

  it('keeps co.uk-style suffixes whole', () => {
    expect(linkHost('https://www.bbc.co.uk/iplayer/episode/b0')).toBe('bbc.co.uk')
  })

  it('accepts a link with no scheme', () => {
    expect(linkHost('www.dailymotion.com/video/x8abc')).toBe('dailymotion.com')
  })

  it('records nothing for text, IPs or empty input', () => {
    expect(linkHost('hello world')).toBeUndefined()
    expect(linkHost('http://192.168.0.1/x')).toBeUndefined()
    expect(linkHost('')).toBeUndefined()
    expect(linkHost(undefined)).toBeUndefined()
  })
})

describe('linkShape', () => {
  it('keeps the route words and hides every name and id', () => {
    expect(linkShape('https://www.threads.com/@someone/post/Db-50iLEbpn/media?xmt=AQF0')).toBe(
      'www|/@*/post/*/media?xmt',
    )
    expect(linkShape('https://m.threads.com/%40someone/post/Db-50iLEbpn')).toBe('m|/@*/post/*')
    expect(linkShape('x.com/jack/status/20')).toBe('|/*/status/#')
    // A login wall has to say so: masked to '/*/*' it read as somebody's post.
    expect(linkShape('https://www.instagram.com/accounts/login/?next=%2Fshare%2FBAbC')).toBe('www|/accounts/login?next')
  })

  it('never carries a query value or a long path', () => {
    const shape = linkShape(`https://example.com/${'a/'.repeat(80)}?token=secret`) ?? ''
    expect(shape).not.toContain('secret')
    expect(shape.length).toBeLessThanOrEqual(120)
  })

  it('refuses something that is not a link', () => {
    expect(linkShape('hello')).toBeUndefined()
    expect(linkShape(undefined)).toBeUndefined()
  })
})
