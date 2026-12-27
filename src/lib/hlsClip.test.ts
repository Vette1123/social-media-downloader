import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { segmentUrls } from './hlsClip'
import { fetchMedia, isPlaylistUrl, pickVariant } from './mediaFetch'

/** The muxer is mediabunny's own; here it hands back the bytes it was given. */
const mux = vi.hoisted(() => ({ discarded: [] as unknown[], input: null as Blob | null, soundOnly: undefined as boolean | undefined }))
vi.mock('mediabunny', () => ({
  MPEG_TS: {},
  Mp4OutputFormat: class {},
  BlobSource: class {
    constructor(blob: Blob) {
      mux.input = blob
    }
  },
  Input: class {},
  BufferTarget: class {
    buffer: ArrayBuffer | null = null
  },
  Output: class {
    target: { buffer: ArrayBuffer | null }
    constructor(options: { target: { buffer: ArrayBuffer | null } }) {
      this.target = options.target
    }
  },
  Conversion: {
    init: async ({ output, video }: { output: { target: { buffer: ArrayBuffer | null } }; video: { discard: boolean } }) => {
      mux.soundOnly = video.discard
      return {
        isValid: true,
        discardedTracks: [...mux.discarded, ...(video.discard ? [{ reason: 'discarded_by_user' }] : [])],
        execute: async () => {
          output.target.buffer = await mux.input!.arrayBuffer()
        },
      }
    },
  },
}))

const BASE = 'https://cdn.test/hls/clip/'
const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=268x476
low/index.m3u8
#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9,BANDWIDTH=900000,RESOLUTION=720x1280
high/index.m3u8
`
const LIST = `#EXTM3U
#EXT-X-TARGETDURATION:6
#EXTINF:6.0,
seg0.ts
#EXTINF:6.0,
seg1.ts
#EXTINF:2.0,
seg2.ts
#EXT-X-ENDLIST
`

describe('isPlaylistUrl', () => {
  it('knows a playlist from a file and from our own routes', () => {
    expect(isPlaylistUrl(`${BASE}master.m3u8`)).toBe(true)
    expect(isPlaylistUrl(`${BASE}master.M3U8?token=1`)).toBe(true)
    expect(isPlaylistUrl(`${BASE}clip.mp4?from=x.m3u8.mp4`)).toBe(false)
    expect(isPlaylistUrl('/api/video?url=https%3A%2F%2Fa%2Fb.m3u8')).toBe(false)
    expect(isPlaylistUrl(undefined)).toBe(false)
  })
})

describe('reading a playlist', () => {
  it('takes the sharpest variant, resolved against the master', () => {
    expect(pickVariant(MASTER, `${BASE}master.m3u8`)).toBe(`${BASE}high/index.m3u8`)
    expect(pickVariant(MASTER, `${BASE}master.m3u8`, true)).toBe(`${BASE}low/index.m3u8`)
    expect(pickVariant(LIST, `${BASE}index.m3u8`)).toBeNull()
  })

  it('lists the segments in order', () => {
    expect(segmentUrls(LIST, `${BASE}high/index.m3u8`)).toEqual([
      `${BASE}high/seg0.ts`,
      `${BASE}high/seg1.ts`,
      `${BASE}high/seg2.ts`,
    ])
  })

  it('refuses what it cannot join instead of saving half of it', () => {
    const url = `${BASE}index.m3u8`
    expect(() => segmentUrls('<html>', url)).toThrow('Not a playlist')
    expect(() => segmentUrls(LIST.replace('#EXT-X-ENDLIST\n', ''), url)).toThrow('live stream')
    expect(() => segmentUrls(LIST.replace('#EXTINF', '#EXT-X-MAP:URI="i.mp4"\n#EXTINF'), url)).toThrow('EXT-X-MAP')
    expect(() =>
      segmentUrls(LIST.replace('#EXTINF', '#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF'), url),
    ).toThrow('EXT-X-KEY')
    expect(segmentUrls(LIST.replace('#EXTINF', '#EXT-X-KEY:METHOD=NONE\n#EXTINF'), url)).toHaveLength(3)
  })
})

describe('fetchMedia', () => {
  let failures: Record<string, number>
  let spy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    failures = {}
    mux.discarded = []
    spy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if ((failures[url] ?? 0) > 0) {
        failures[url] -= 1
        return new Response('no', { status: 503 })
      }
      if (url.endsWith('master.m3u8')) return new Response(MASTER)
      if (url.endsWith('index.m3u8')) return new Response(LIST)
      // The first segment answers last, so arrival order is not playlist order.
      if (url.endsWith('seg0.ts')) await new Promise((r) => setTimeout(r, 15))
      return new Response(`[${url.split('/').pop()}]`)
    })
    vi.stubGlobal('fetch', spy)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('leaves an ordinary file to a plain fetch', async () => {
    await (await fetchMedia(`${BASE}clip.mp4`)).text()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('answers a playlist with one MP4, its segments in playlist order', async () => {
    const progress: number[] = []
    const response = await fetchMedia(`${BASE}master.m3u8`, {}, (p) => progress.push(p))
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(await response.text()).toBe('[seg0.ts][seg1.ts][seg2.ts]')
    expect(progress).toEqual([32, 63, 95])
  })

  it('keeps the sound alone for MP3', async () => {
    const response = await fetchMedia(`${BASE}master.m3u8`, {}, undefined, true)
    expect(response.headers.get('content-type')).toBe('audio/mp4')
    expect(mux.soundOnly).toBe(true)
  })

  it('asks again for a segment that failed once', async () => {
    failures[`${BASE}high/seg1.ts`] = 1
    expect(await (await fetchMedia(`${BASE}master.m3u8`)).text()).toBe('[seg0.ts][seg1.ts][seg2.ts]')
  })

  it('fails with the status when a segment never comes, rather than leave a hole', async () => {
    failures[`${BASE}high/seg1.ts`] = 99
    await expect(fetchMedia(`${BASE}master.m3u8`)).rejects.toMatchObject({
      message: 'HTTP 503',
      response: { status: 503 },
    })
  })

  it('refuses a stream it would save without its sound', async () => {
    mux.discarded = [{ reason: 'undecodable' }]
    await expect(fetchMedia(`${BASE}master.m3u8`)).rejects.toThrow('cannot be joined')
  })

  it('stops at a cancel, with no retry', async () => {
    const stop = new AbortController()
    spy.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('master.m3u8')) return new Response(MASTER)
      if (String(input).endsWith('index.m3u8')) return new Response(LIST)
      stop.abort()
      throw new DOMException('stopped', 'AbortError')
    })
    await expect(fetchMedia(`${BASE}master.m3u8`, { signal: stop.signal })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(spy.mock.calls.filter((c) => String(c[0]).endsWith('.ts')).length).toBeLessThanOrEqual(3)
  })
})
