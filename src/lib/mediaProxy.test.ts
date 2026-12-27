import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleAudioProxy, handleImageProxy, handleVideoProxy } from './mediaProxy'
import { tinyClip, tinyFragments } from './tinyClip.fixture'

const ask = (handler: (r: Request) => Promise<Response>) =>
  handler(new Request('https://x.space/api/x?url=' + encodeURIComponent('https://cdn.test/f')))

const upstream = (...answers: (number | Error)[]) => {
  const fetchMock = vi.fn(async () => {
    const next = answers.shift()!
    if (next instanceof Error) throw next
    return new Response(next < 400 ? 'bytes' : 'no', {
      status: next,
      headers: { 'content-type': 'application/octet-stream' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe.each([
  ['audio', handleAudioProxy],
  ['video', handleVideoProxy],
  ['image', handleImageProxy],
])('%s proxy when the upstream host refuses', (_name, handler) => {
  it('passes an expired-link 403 through instead of turning it into our 500', async () => {
    const fetchMock = upstream(403)
    expect((await ask(handler)).status).toBe(403)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('answers 502 for an upstream 530, after one retry', async () => {
    const fetchMock = upstream(530, 530)
    expect((await ask(handler)).status).toBe(502)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('answers 502 when the upstream connection drops', async () => {
    upstream(new Error('connection reset'), new Error('connection reset'))
    expect((await ask(handler)).status).toBe(502)
  })

  it('recovers when the retry succeeds', async () => {
    upstream(503, 200)
    expect((await ask(handler)).status).toBe(200)
  })
})

describe.each([
  ['audio', handleAudioProxy],
  ['video', handleVideoProxy],
])('%s proxy reopening a seek', (_name, handler) => {
  it('keeps a ranged read out of the edge cache, and only a ranged read', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response('bytes', {
        status: 206,
        headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 10-14/99' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const url = 'https://x.space/api/x?url=' + encodeURIComponent('https://cdn.test/f')
    await handler(new Request(url, { headers: { Range: 'bytes=10-14' } }))
    await handler(new Request(url))
    expect(fetchMock.mock.calls.map(([, init]) => init?.cache)).toEqual(['no-store', undefined])
  })

  it('answers 502, not 500, when the reopened request drops', async () => {
    // A closed range on an upstream that omits Content-Range makes the proxy
    // re-ask from the seek point. That second fetch dropping was the last way
    // left to reach the catch-all 500 (PostHog worker:/api/audio:500).
    const answers: (Response | Error)[] = [
      new Response('bytes', { status: 206 }),
      new Error('connection reset'),
      new Error('connection reset'),
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const next = answers.shift()!
        if (next instanceof Error) throw next
        return next
      }),
    )
    const res = await handler(
      new Request('https://x.space/api/x?url=' + encodeURIComponent('https://cdn.test/f'), {
        headers: { Range: 'bytes=10-20' },
      }),
    )
    expect(res.status).toBe(502)
  })
})

describe('image proxy serving our own origin', () => {
  const answer = (type: string) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<script>alert(1)</script>', { headers: { 'content-type': type } })))

  // /api/image?url=<any page> used to answer 200 text/html: anyone's markup
  // and script, rendered on socialdownloader.space.
  it.each(['text/html; charset=utf-8', 'text/plain', 'application/javascript', 'application/xhtml+xml'])(
    'refuses a %s upstream with 415',
    async (type) => {
      answer(type)
      const res = await ask(handleImageProxy)
      expect(res.status).toBe(415)
      expect(res.headers.get('content-type')).toMatch(/json/)
    },
  )

  it.each(['image/jpeg', 'image/webp', 'image/svg+xml', 'application/octet-stream', 'binary/octet-stream'])(
    'streams a %s upstream, sandboxed so an SVG cannot run script',
    async (type) => {
      answer(type)
      const res = await ask(handleImageProxy)
      expect(res.status).toBe(200)
      expect(res.headers.get('x-content-type-options')).toBe('nosniff')
      expect(res.headers.get('content-security-policy')).toMatch(/sandbox/)
    },
  )
})

describe.each([
  ['audio', handleAudioProxy],
  ['video', handleVideoProxy],
])('%s proxy refusing a page', (_name, handler) => {
  const answer = (type: string) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('<html>not media</html>', {
          status: 200,
          headers: { 'content-type': type },
        }),
      ),
    )

  // Relabelling an HTML error page as media is how a 200-page saved as an
  // .mp4. The proxy forces a media type for tunnels, so it has to refuse the
  // one input that must never get that treatment.
  it.each([
    'text/html; charset=utf-8',
    'application/xhtml+xml',
    'application/json',
    'application/xml',
  ])('answers 415 for a %s upstream', async (type) => {
    answer(type)
    const res = await ask(handler)
    expect(res.status).toBe(415)
    expect(res.headers.get('content-type')).toMatch(/json/)
    expect(await res.json()).toMatchObject({ error: expect.any(String) })
  })

  it('still streams a real media type', async () => {
    answer('video/mp4')
    const res = await ask(handler)
    expect(res.status).toBe(200)
  })
})

describe.each([
  ['audio', handleAudioProxy],
  ['video', handleVideoProxy],
  ['image', handleImageProxy],
])('%s proxy given a URL that is not http(s)', (_name, handler) => {
  it('answers 400 without fetching it', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await handler(new Request('https://x.space/api/x?url=' + encodeURIComponent('file:///etc/passwd')))
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

/**
 * `dl=<name>` turns the proxy's answer into a saved file. Without it a hidden
 * iframe handed a proxy URL plays the clip where nobody can see it, and the
 * page says "download started" about a file that never reaches the disk.
 */
describe.each([
  ['audio', handleAudioProxy, 'mp3'],
  ['video', handleVideoProxy, 'mp4'],
])('%s proxy asked for a saved file', (_name, handler, ext) => {
  const get = (query: string) =>
    handler(new Request(`https://x.space/api/x?url=${encodeURIComponent('https://cdn.test/f')}${query}`))
  const disposition = async (query: string) =>
    (await get(query)).headers.get('Content-Disposition') ?? ''

  it('stays inline without dl, so in-page playback is unchanged', async () => {
    upstream(200)
    expect(await disposition('')).toMatch(/^inline; filename="social-/)
  })

  it('answers as an attachment under the name it was given', async () => {
    upstream(200)
    expect(await disposition(`&dl=${encodeURIComponent(`My clip.${ext}`)}`)).toBe(
      `attachment; filename="My clip.${ext}"; filename*=UTF-8''My%20clip.${ext}`,
    )
  })

  it('carries a non-Latin title in filename* and keeps the plain one ASCII', async () => {
    upstream(200)
    const value = await disposition(`&dl=${encodeURIComponent(`مقطع.${ext}`)}`)
    expect(value).toContain(`filename="____.${ext}"`)
    expect(value).toContain(`filename*=UTF-8''${encodeURIComponent('مقطع')}.${ext}`)
  })

  it('cannot be used to break out of the header or the folder', async () => {
    upstream(200)
    const value = await disposition(`&dl=${encodeURIComponent(`..\\a"/b\r\nX-Evil: 1.${ext}`)}`)
    expect(value).toBe(
      `attachment; filename="abX-Evil 1.${ext}"; filename*=UTF-8''abX-Evil%201.${ext}`,
    )
  })

  it('falls back to its own name when dl is empty', async () => {
    upstream(200)
    expect(await disposition('&dl=')).toMatch(/^attachment; filename="social-/)
  })
})

it('a picture is never saved under the video name it was asked for', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('bytes', { headers: { 'content-type': 'image/jpeg' } })),
  )
  const response = await handleVideoProxy(
    new Request(`https://x.space/api/video?url=${encodeURIComponent('https://cdn.test/f')}&dl=clip.mp4`),
  )
  expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; filename="social-image-.*\.jpe?g"/)
})

describe('what the audio proxy calls an MP4', () => {
  // The browser's own download manager saves this answer, so no page can rename it.
  it.each([
    ['video/mp4', 'song.m4a', 'audio/mp4'],
    ['audio/mp4; codecs="mp4a.40.2"', 'song.m4a', 'audio/mp4'],
    ['audio/mpeg', 'song.mp3', 'audio/mpeg'],
    ['application/octet-stream', 'song.mp3', 'audio/mpeg'],
  ])('%s saves as %s', async (upstream, name, type) => {
    vi.stubGlobal('fetch', async () => new Response('bytes', { headers: { 'content-type': upstream } }))
    const response = await handleAudioProxy(
      new Request('https://app.test/api/audio?url=https%3A%2F%2Fcdn.test%2Fa&dl=song.mp3'),
    )
    expect(response.headers.get('content-disposition')).toContain(`filename="${name}"`)
    expect(response.headers.get('content-type')).toBe(type)
  })
})

describe('audio proxy with one MP4 for both buttons', () => {
  const save = async (query: string, init?: RequestInit) => {
    const clip = tinyClip()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(clip, {
      headers: { 'content-type': 'video/mp4', 'content-length': String(clip.size) },
    })))
    const url = 'https://x.space/api/audio?url=' + encodeURIComponent('https://cdn.test/f.mp4')
    const res = await handleAudioProxy(new Request(url + query, init))
    return { res, saved: Buffer.from(await res.arrayBuffer()), clip }
  }

  it('gives the download manager the sound alone, which no page is left to do', async () => {
    const { res, saved, clip } = await save('&dl=song.mp3')
    expect(saved.includes('soun')).toBe(true)
    expect(saved.includes('vide')).toBe(false)
    expect(saved.byteLength).toBeLessThan(clip.size)
    expect(res.headers.get('content-length')).toBe(String(saved.byteLength))
    expect(res.headers.get('content-disposition')).toContain('song.m4a')
    // The offsets are ours, not the upstream file's: a resume must start over.
    expect(res.headers.get('accept-ranges')).toBe('none')
  })

  it('does the same for a relay that sends its MP4 with no type', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(await tinyFragments[0][1].arrayBuffer(), {
      headers: { 'estimated-content-length': '9999' },
    })))
    const url = 'https://x.space/api/audio?dl=song.mp3&url=' + encodeURIComponent('https://cdn.test/tunnel')
    const res = await handleAudioProxy(new Request(url))
    const saved = Buffer.from(await res.arrayBuffer())
    expect(saved.includes('soun') && !saved.includes('vide')).toBe(true)
    expect(res.headers.get('content-type')).toBe('audio/mp4')
    expect(res.headers.get('content-disposition')).toContain('song.m4a')
    expect(res.headers.get('accept-ranges')).toBe('none')
    expect(res.headers.get('x-estimated-content-length')).toBeNull()
  })

  it('gives the page the file as it is', async () => {
    const { res, saved, clip } = await save('')
    expect(saved.byteLength).toBe(clip.size)
    expect(res.headers.get('accept-ranges')).toBe('bytes')
  })
})
