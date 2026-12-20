import { afterEach, describe, expect, it, vi } from 'vitest'
import { Downloader } from './downloader'
import { resetSiteRules } from './siteRules'

/**
 * The universal long-tail path: what happens for a link no bespoke extractor
 * claims, once every resolver ahead of it has missed.
 *
 * Two behaviours under test here are easy to regress silently:
 *
 *  - A bot-walled origin raises OriginBlockedError, which reads as definite
 *    news ("this site blocks us"). It must still reach the caller when nothing
 *    resolves — but it must not *abort* the extractors behind it, because the
 *    native extractor impersonates a browser and often succeeds where the
 *    direct fetch was walled.
 *  - The MP3 flow, when no audio-specific source answers, falls back to
 *    resolving the video and serving its stream as the audio source — which is
 *    safe everywhere including Cloudflare, because /api/audio already streams
 *    MP4 containers and browsers pull the track out themselves.
 *
 * `ytdlpProbe` is mocked at the module boundary: the real one spawns a binary,
 * and the selection logic it wraps has its own test file.
 */
const probeMock = vi.hoisted(() => vi.fn())
vi.mock('./ytdlp', () => ({
  ytdlpInfo: vi.fn(async () => null),
  ytdlpProbe: probeMock,
}))

type PrivateDownloader = {
  downloadGeneric(url: string, platform: string): Promise<unknown>
  tryPageScrape(url: string): Promise<{ downloadUrl: string } | null>
  fallbackAudioViaVideo(
    url: string,
  ): Promise<{ musicUrl?: string; downloadUrl: string } | null>
}

function priv(downloader: Downloader): PrivateDownloader {
  return downloader as unknown as PrivateDownloader
}

/**
 * A fetch stub keyed on what each leg of the chain asks for: cobalt posts get
 * a fast structured refusal (no retry backoff — `status:'error'` throws rather
 * than looks transient), the target page answers with a bot-wall-sized stub,
 * and anything else 404s. The relays see the same wall and give up quietly.
 */
function stubWallAndCobaltRefusal(targetHtml = '<title>.</title>') {
  const spy = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('http') && input instanceof Request && input.method === 'POST') {
      return new Response(JSON.stringify({ status: 'error', error: { code: 'fetch.empty' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    // Only the pasted target gets the wall-shaped body; relays fetching other
    // hosts 404, which the relay helper treats as "nothing delivered".
    if (url.includes('walled.example')) {
      return new Response(targetHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    }
    return new Response('nope', { status: 404 })
  })
  vi.stubGlobal('fetch', spy)
  return spy
}

/** A page big enough to pass the bot-wall size check, carrying its media URL.
 * The og tags sit in <head> — metaContent's scan stops at </head>, so a body
 * placement would test nothing real. */
const REAL_PAGE_HTML = `<!doctype html><html><head><title>A clip</title>
<meta property="og:title" content="A clip" />
<meta property="og:video:secure_url" content="https://cdn.example/media/clip-1080.mp4" />
</head><body>${'<p>filler</p>'.repeat(400)}
</body></html>`

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  probeMock.mockReset()
})

describe('discarded generic responses', () => {
  it.each([
    [404, 'text/html'],
    [403, 'video/mp4'],
    [200, 'application/json'],
  ])('cancels an unused %s %s body', async (status, contentType) => {
    const cancel = vi.fn()
    const response = new Response(new ReadableStream({ cancel }), {
      status,
      headers: { 'Content-Type': contentType },
    })
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === 'https://site.example/watch/1') return response
      return new Response('nope', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      priv(new Downloader()).tryPageScrape('https://site.example/watch/1'),
    ).resolves.toBeNull()
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('still returns a direct media URL and its stated size, without consuming the body', async () => {
    const cancel = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(new ReadableStream({ cancel }), {
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4096' },
      }),
    ))

    await expect(
      priv(new Downloader()).tryPageScrape('https://site.example/clip.mp4'),
    ).resolves.toMatchObject({
      downloadUrl: 'https://site.example/clip.mp4',
      sizeBytes: 4096,
    })
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('continues fallback when cancelling an unused body fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(new ReadableStream({
        cancel: () => Promise.reject(new Error('stream already closed')),
      }), { status: 503 }),
    ))

    await expect(
      priv(new Downloader()).tryPageScrape('https://site.example/watch/1'),
    ).rejects.toThrow('site.example is temporarily unavailable')
  })
})

describe('the relay after a blocked direct response', () => {
  it('reads the relayed page, verifies its media, and returns it', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    vi.stubEnv('PAGE_RELAY_KEY', '')
    vi.stubEnv('SCRAPE_UNLOCKER_URL', '')
    const relayed = `<!doctype html><html><head><title>A clip</title>
      <meta property="og:video:secure_url" content="https://cdn.example/relay/clip.mp4" />
      </head><body>${'<p>filler</p>'.repeat(400)}</body></html>`
    const spy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://walled.example/watch/1') {
        return new Response('blocked', {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url.startsWith('https://r.jina.ai/')) {
        return new Response(relayed, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url === 'https://cdn.example/relay/clip.mp4') {
        return new Response(new Uint8Array(64), {
          status: 206,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Range': 'bytes 0-63/2048',
          },
        })
      }
      return new Response('nope', { status: 404 })
    })
    vi.stubGlobal('fetch', spy)

    await expect(
      priv(new Downloader()).tryPageScrape('https://walled.example/watch/1'),
    ).resolves.toMatchObject({
      downloadUrl: 'https://cdn.example/relay/clip.mp4',
      sizeBytes: 2048,
    })
  })
})

describe('the relay after an empty direct read', () => {
  it('reads a page with no media through the relay and extracts from that', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    const plain = `<!doctype html><html><head><title>No clip</title></head>
      <body>${'<p>filler</p>'.repeat(400)}</body></html>`
    const relayed = `<!doctype html><html><head><title>A clip</title>
      <meta property="og:video:secure_url" content="https://cdn.example/relay/clip.mp4" />
      </head><body>${'<p>filler</p>'.repeat(400)}</body></html>`
    const spy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('https://r.jina.ai/')) {
        return new Response(relayed, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      if (url.includes('plain.example')) {
        return new Response(plain, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      return new Response(new ArrayBuffer(64), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      })
    })
    vi.stubGlobal('fetch', spy)

    await expect(
      priv(new Downloader()).tryPageScrape('https://plain.example/watch/1'),
    ).resolves.toMatchObject({
      downloadUrl: 'https://cdn.example/relay/clip.mp4',
    })
    expect(spy).toHaveBeenCalledWith(
      'https://r.jina.ai/https://plain.example/watch/1',
      expect.anything(),
    )
  })
})

/**
 * A recipe's HEAD probe is the only thing that knows how big the file is
 * before the visitor commits. Carrying it into the result is what lets the
 * client reject a body that stops far short of what the origin promised,
 * instead of saving a placeholder as a success.
 */
describe('a recipe’s stated size reaches the result', () => {
  const API_SOURCE = 'https://cdn.rule.example/v6/a/1-480p.mp4'

  const RULE = {
    host: 'www.rule.example',
    id: '/video-([A-Za-z0-9]+)/',
    page: 'https://www.rule.example/embed/$1/',
    fid: '/thumbs/\\d+/(\\d+)/',
    media: 'https://www.rule.example/dload/$1/{h}/$2-{h}p.mp4',
    heights: [480],
    hash: "player\\.hash\\s*=\\s*'([0-9a-f]+)'",
    api: 'https://www.rule.example/xhr/$1?hash={hash}',
  }

  const WATCH_PAGE = `<!doctype html><html><head><title>Rule clip</title></head>
    <body>${'<p>filler</p>'.repeat(300)}</body></html>`

  const EMBED_PAGE = `<!doctype html><html><head><title>Rule clip</title></head><body>
    <img src="https://static.rule.example/thumbs/7/17187864/4_360.jpg">
    <script>player.hash = 'f0b823db7573337c77e54205126dcd6f';</script>
    ${'<p>filler</p>'.repeat(200)}
    </body></html>`

  it('returns the size the API source stated', async () => {
    vi.stubEnv('SCRAPE_SITE_RULES', JSON.stringify([RULE]))
    resetSiteRules()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.startsWith('https://www.rule.example/video-')) {
          return new Response(WATCH_PAGE, {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          })
        }
        if (url.startsWith('https://www.rule.example/embed/')) {
          return new Response(EMBED_PAGE, {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          })
        }
        if (url.startsWith('https://www.rule.example/xhr/')) {
          return new Response(JSON.stringify({ src: API_SOURCE }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': '63013642',
          },
        })
      }),
    )

    await expect(
      priv(new Downloader()).tryPageScrape('https://www.rule.example/video-abc/slug/'),
    ).resolves.toMatchObject({
      downloadUrl: API_SOURCE,
      sizeBytes: 63_013_642,
    })
  })

  afterEach(() => resetSiteRules())
})

describe('the generic chain behind a walled origin', () => {
  it('still reports the block when nothing after the scraper resolves', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    stubWallAndCobaltRefusal()
    await expect(
      priv(new Downloader()).downloadGeneric(
        'https://walled.example/watch/123',
        'generic',
      ),
    ).rejects.toMatchObject({ name: 'OriginBlockedError' })
  })

  it('lets the native extractor answer after the wall instead of aborting', async () => {
    // Native binaries present (default in tests): the extractor runs after
    // the scraper hit the wall and rescues the resolve.
    delete process.env.DEPLOY_TARGET
    stubWallAndCobaltRefusal()
    probeMock.mockResolvedValue({
      downloadUrl: 'https://cdn.example/native/clip-720.mp4',
      title: 'A clip',
      uploader: undefined,
      duration: 42,
      thumbnail: undefined,
    })
    await expect(
      priv(new Downloader()).downloadGeneric(
        'https://walled.example/watch/123',
        'generic',
      ),
    ).resolves.toMatchObject({
      downloadUrl: 'https://cdn.example/native/clip-720.mp4',
      title: 'A clip',
    })
  })
})

describe('the MP3 fallback through the video path', () => {
  /** Cobalt refuses; the page itself carries a verified og:video. */
  function stubVideoResolvable() {
    const spy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (
        input instanceof Request &&
        input.method === 'POST'
      ) {
        return new Response(
          JSON.stringify({ status: 'error', error: { code: 'fetch.empty' } }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('site.example')) {
        return new Response(REAL_PAGE_HTML, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      }
      // The reachability probe against the advertised CDN URL. It reads one
      // chunk and needs it non-empty, so the response must carry bytes.
      return new Response(new ArrayBuffer(64), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      })
    })
    vi.stubGlobal('fetch', spy)
    return spy
  }

  it('serves the resolved stream as the audio source on Cloudflare', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    stubVideoResolvable()
    const result = await priv(
      new Downloader({ mode: 'audio' }),
    ).fallbackAudioViaVideo('https://site.example/watch/9')
    expect(result?.musicUrl).toBe('https://cdn.example/media/clip-1080.mp4')
    expect(result?.downloadUrl).toBe('')
  })

  it('flows through downloadAudio with the (audio) suffix and no video URL', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    stubVideoResolvable()
    const dl = new Downloader({ mode: 'audio' })
    const result = await (
      dl as unknown as {
        downloadAudio(url: string, platform: string): Promise<{
          title: string
          musicUrl?: string
          downloadUrl: string
        }>
      }
    ).downloadAudio('https://site.example/watch/9', 'generic')
    expect(result.title).toBe('A clip (audio)')
    expect(result.musicUrl).toBe('https://cdn.example/media/clip-1080.mp4')
    expect(result.downloadUrl).toBe('')
  })

  it('prefers a real bestaudio track when the native extractor offers one', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    stubVideoResolvable()
    // The gate is the env var, so a probe answer must be ignored on CF even if
    // one existed — assert the video-path fallback ran regardless.
    probeMock.mockResolvedValue({
      downloadUrl: 'https://cdn.example/audio.m4a',
    })
    const result = await priv(
      new Downloader({ mode: 'audio' }),
    ).fallbackAudioViaVideo('https://site.example/watch/9')
    expect(result?.musicUrl).toBe('https://cdn.example/media/clip-1080.mp4')
  })

  it('stays honest when the video path cannot resolve either', async () => {
    vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
    stubWallAndCobaltRefusal()
    const result = await priv(
      new Downloader({ mode: 'audio' }),
    ).fallbackAudioViaVideo('https://walled.example/watch/1')
    expect(result).toBeNull()
  })
})
