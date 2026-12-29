import { describe, expect, it } from 'vitest'
import { asAttachment, handoffUrl, isOutOfMemory, memoryHandoffUrl } from './directSave'
import { worthHandingOff } from './downloadProgress'

/**
 * A download handed to the browser's own download manager outlives the tab or
 * the installed app. These pin the two decisions that make that safe: which
 * URL is handed over, and when a hidden page should hand over by itself.
 */
describe('the URL handed to the download manager', () => {
  const proxied = `/api/video?url=${encodeURIComponent('https://cdn.example/v.mp4')}`

  it('uses an attachment tunnel as it is, so the bytes skip our Worker', () => {
    expect(
      handoffUrl({ direct: 'https://tunnel.example/t?id=1', isAttachment: true, proxied }, 'clip.mp4'),
    ).toBe('https://tunnel.example/t?id=1')
  })

  it('asks our proxy for a saved file, under our name, when the source is a bare CDN', () => {
    const url = handoffUrl(
      { direct: 'https://video.twimg.com/v.mp4', isAttachment: false, proxied },
      'My clip.mp4',
    )
    expect(url).toBe(`${proxied}&dl=${encodeURIComponent('My clip.mp4')}`)
  })

  it('never hands over a bare proxy URL, which would play instead of saving', () => {
    expect(handoffUrl({ proxied }, 'a.mp4')).toContain('&dl=')
    expect(asAttachment('/api/audio?url=x', 'a.mp3')).toBe('/api/audio?url=x&dl=a.mp3')
  })

  it('leaves our routes that already answer as attachments alone', () => {
    expect(asAttachment('/api/youtube?id=1', 'a.mp4')).toBe('/api/youtube?id=1')
  })

  it('refuses a URL it cannot make save, rather than opening it', () => {
    expect(handoffUrl({ proxied: '/api/tunnel?id=1' }, 'a.mp4')).toBeNull()
    expect(handoffUrl({ proxied: 'https://cdn.example/v.mp4' }, 'a.mp4')).toBeNull()
  })

  it('has nothing to hand over without a source', () => {
    expect(handoffUrl({ direct: '', isAttachment: true, proxied: '' }, 'a.mp4')).toBeNull()
    expect(handoffUrl({}, 'a.mp4')).toBeNull()
  })
})

describe('whether a hidden page should hand its download over', () => {
  const startedAt = 1_000_000

  it('does while the transfer has not reported a byte yet', () => {
    expect(worthHandingOff(null, startedAt)).toBe(true)
    expect(worthHandingOff({ received: 0, total: 100, startedAt }, startedAt + 3000)).toBe(true)
  })

  it('does when a long stretch is still ahead', () => {
    // 10% in 10 s: about 90 s to go.
    expect(worthHandingOff({ received: 10, total: 100, startedAt }, startedAt + 10_000)).toBe(true)
  })

  it('does not when the page is about to finish by itself', () => {
    // 90% in 9 s: one second to go. Restarting from zero would only cost the
    // tags, the name and the share sheet.
    expect(worthHandingOff({ received: 90, total: 100, startedAt }, startedAt + 9000)).toBe(false)
  })
})

describe('a transfer the tab ran out of memory holding', () => {
  const proxied = `/api/video?url=${encodeURIComponent('https://vod.vimeocdn.com/v.mp4')}`

  it("goes to the download manager on V8's allocation failure", () => {
    const oom = new RangeError('Array buffer allocation failed')
    expect(memoryHandoffUrl(oom, { proxied }, 'long.mp4')).toBe(
      `${proxied}&dl=${encodeURIComponent('long.mp4')}`,
    )
  })

  it("recognises Firefox's wording too", () => {
    expect(isOutOfMemory(new Error('out of memory'))).toBe(true)
    expect(isOutOfMemory(new RangeError('allocation size overflow'))).toBe(true)
  })

  // 2026-12-28: a Vimeo save in Safari ran 8 minutes, then lost its own temporary file.
  it.each([
    'The I/O read operation failed.',
    'The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.',
  ])('goes there too when the browser loses the finished file: %s', (message) => {
    expect(memoryHandoffUrl(new Error(message), { proxied }, 'long.mp4')).toBe(
      memoryHandoffUrl(new Error('out of memory'), { proxied }, 'long.mp4'),
    )
  })

  it('leaves every other failure to the normal error path', () => {
    expect(memoryHandoffUrl(new Error('HTTP 404'), { proxied }, 'a.mp4')).toBeNull()
    expect(memoryHandoffUrl(new TypeError('Failed to fetch'), { proxied }, 'a.mp4')).toBeNull()
    expect(isOutOfMemory('Array buffer allocation failed')).toBe(false)
  })
})
