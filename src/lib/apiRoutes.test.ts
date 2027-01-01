import { describe, expect, it, afterEach, vi } from 'vitest'
import {
  directSaveUrl,
  handleDownload,
  handleImages,
  resolveCacheKey,
  resolveFailure,
} from './apiRoutes'
import { directFetch } from './directSave'

describe('resolveCacheKey', () => {
  it('produces equal keys for identical inputs', () => {
    const a = resolveCacheKey('video', 'hd', 'auto', 'https://x.com/a')
    const b = resolveCacheKey('video', 'hd', 'auto', 'https://x.com/a')
    expect(a).toBe(b)
  })

  it('differs when any input differs', () => {
    const base = resolveCacheKey('video', 'hd', 'auto', 'https://x.com/a')
    expect(resolveCacheKey('image', 'hd', 'auto', 'https://x.com/a')).not.toBe(base)
    expect(resolveCacheKey('video', 'sd', 'auto', 'https://x.com/a')).not.toBe(base)
    expect(resolveCacheKey('video', 'hd', 'audio', 'https://x.com/a')).not.toBe(base)
    expect(resolveCacheKey('video', 'hd', 'auto', 'https://x.com/b')).not.toBe(base)
  })

  /**
   * The key deliberately carries no tier. A resolve returns the same payload
   * whoever asks — Pro buys resolver ordering, never reach — so a Pro request
   * and a free one must land on one shared entry. A tier component creeping
   * back in would mean some entitlement had started changing what a resolve
   * can see, which is the shape no merchant of record will underwrite.
   */
  it('is identical regardless of who is asking', () => {
    expect(resolveCacheKey('video', 'hd', 'auto', 'https://x.com/a')).toBe(
      'video|hd|auto|https://x.com/a',
    )
  })
})

/**
 * A Cobalt tunnel is the one URL the browser saves as an attachment without
 * our proxy. Everything else must stay on the proxy — handing the browser a raw
 * CDN URL that needs our referer would fail from the tab.
 */
describe('directSaveUrl', () => {
  const base = {
    id: 'x',
    title: 'A clip',
    url: 'https://site.example/v/1',
    thumbnail: '',
    duration: 0,
    author: 'site.example',
    description: '',
    downloadUrl: 'https://cdn.example/raw/clip.mp4',
  }

  it('hands over a tunnel URL as-is', () => {
    expect(directSaveUrl({ ...base, tunnel: true })).toBe('https://cdn.example/raw/clip.mp4')
  })

  it('forces an insecure tunnel URL to https so navigation is not mixed content', () => {
    expect(
      directSaveUrl({ ...base, tunnel: true, downloadUrl: 'http://tunnel.example/f' }),
    ).toBe('https://tunnel.example/f')
  })

  it('is absent for an ordinary proxied stream', () => {
    expect(directSaveUrl(base)).toBeUndefined()
  })

  it('lets the page read a CORS CDN file itself, but never as an attachment', () => {
    for (const downloadUrl of [
      'https://video-mrs2-3.xx.fbcdn.net/o1/v/t2/clip.mp4?oh=1',
      'https://scontent-fra5-1.cdninstagram.com/o1/v/clip.mp4',
      'https://video.twimg.com/amplify_video/1/vid/avc1/720x1280/a.mp4',
      'https://v16-notes.tiktokcdn-us.com/300ccb/6afeaf18/video/tos/a.mp4',
      'https://cdn4.sharechat.com/33a7f2f_v.mp4',
    ]) {
      expect(directFetch({ ...base, downloadUrl })).toEqual({ url: downloadUrl, isAttachment: false })
      expect(directSaveUrl({ ...base, downloadUrl })).toBeUndefined()
    }
  })

  it('never offers a playlist as a file, on a host whose files the page may read', () => {
    const file = 'https://media-public.pix.in/public/videos/v1/a.mp4'
    const playlist = 'https://media-public.pix.in/public/hls/2026/12/25/a/master_h264.m3u8'
    expect(directFetch({ ...base, downloadUrl: file })).toEqual({ url: file, isAttachment: false })
    expect(directFetch({ ...base, downloadUrl: playlist })).toEqual({ isAttachment: false })
  })

  it('keeps other hosts, look-alikes and plain http on the proxy', () => {
    for (const downloadUrl of [
      base.downloadUrl,
      'https://fbcdn.net.evil.example/clip.mp4',
      'http://video.twimg.com/a.mp4',
      'https://pbs.twimg.com/media/a.jpg',
    ]) {
      expect(directFetch({ ...base, downloadUrl })).toEqual({ isAttachment: false })
    }
  })

  // A recipe host's CDN answers a cross-site browser with a 642 KB placeholder
  // and open CORS (2026-11-29). `directBrowser` used to send the page there and
  // the stub saved as a success while the proxied preview played fine.
  it('never sends the browser to a recipe-built URL', () => {
    const recipe = { ...base, directBrowser: true }
    expect(directFetch(recipe)).toEqual({ isAttachment: false })
    expect(directSaveUrl(recipe)).toBeUndefined()
  })

  it('reports a tunnel as an attachment', () => {
    expect(directFetch({ ...base, tunnel: true })).toEqual({
      url: 'https://cdn.example/raw/clip.mp4',
      isAttachment: true,
    })
  })
})

/**
 * A private Instagram post is not a server fault, and answering it with 500
 * made a healthy day of people pasting private links read as seventeen
 * server errors in Cloudflare's dashboard — burying anything real.
 */
describe('handleDownload failure statuses', () => {
  async function statusFor(url: string): Promise<number> {
    const request = new Request('https://example.com/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    const response = await handleDownload(request)
    return response.status
  }

  // PostHog 01a1d386, 27 Nov 2026: a no-UA client POSTed an empty body and
  // request.json()'s "Unexpected end of JSON input" was answered as a 500.
  it.each(['', 'not json', 'null', '[]'])('rejects body %j as a client error', async (body) => {
    for (const handler of [handleDownload, handleImages]) {
      const request = new Request('https://example.com/api/x', { method: 'POST', body })
      expect((await handler(request)).status).toBe(400)
    }
  })

  it('rejects a missing url as a client error', async () => {
    expect(await statusFor('')).toBe(400)
  })

  it('rejects a string that is not a url as a client error', async () => {
    // Rejected by validateUrl before any extractor runs, so this case makes no
    // network call. Anything that does reach an extractor is covered by the
    // resolveFailure cases below instead.
    expect(await statusFor('not a url at all')).toBe(400)
  })
})

describe('a video published only as a playlist', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('goes to the page raw, picture and sound, with no proxy around it', async () => {
    const playlist = 'https://media-public.pix.in/public/hls/2026/12/25/a/master_h264.m3u8'
    vi.stubGlobal('fetch', async () =>
      new Response(`<meta property="og:title" content="Clip"/><meta property="og:video:url" content="${playlist}"/>`, {
        headers: { 'Content-Type': 'text/html' },
      }),
    )
    const response = await handleDownload(
      new Request('https://example.com/api/download', {
        method: 'POST',
        body: JSON.stringify({ url: 'https://public.app/video/sp_playlist1' }),
      }),
    )
    const body = await response.json()
    expect(body.downloadUrl).toBe(playlist)
    // Through /api/audio the MP3 button saved the playlist's own text: 256 bytes, 2026-12-27.
    expect(body.audioUrl).toBe(playlist)
    expect(body.metadata.directVideoUrl).toBeUndefined()
  })
})

describe('resolveFailure', () => {
  it('carries the Cobalt refusal hint to the browser', async () => {
    const response = resolveFailure(new Error('private'), 'x', { cobaltRefused: true })
    expect(await response.json()).toMatchObject({ success: false, cobaltRefused: true })
    expect(await resolveFailure(new Error('private'), 'x').json()).not.toHaveProperty(
      'cobaltRefused',
    )
  })

  it('calls a deliberate extraction failure unprocessable, not broken', () => {
    expect(resolveFailure(new Error('This post is private'), 'x').status).toBe(422)
  })

  it('keeps 500 for a genuine bug, so it still shows up as one', () => {
    // What reading a property of undefined throws. If this ever became 422,
    // real exceptions would hide among the private-link noise.
    expect(resolveFailure(new TypeError('undefined is not an object'), 'x').status).toBe(500)
  })

  it('calls an upstream that never answered a gateway timeout', () => {
    const aborted = new Error('The operation was aborted')
    aborted.name = 'AbortError'
    expect(resolveFailure(aborted, 'x').status).toBe(504)
  })

  it('treats a site that blocks us as content, not a fault', () => {
    class OriginBlockedError extends Error {
      name = 'OriginBlockedError'
    }
    const blocked = new OriginBlockedError('example.com blocks automated requests')
    expect(resolveFailure(blocked, 'x').status).toBe(422)
  })

  it('treats a site that briefly stops answering as content, not a Worker fault', () => {
    class SiteNotAnsweringError extends Error {
      name = 'SiteNotAnsweringError'
    }
    const down = new SiteNotAnsweringError('threads.com is temporarily unavailable')
    expect(resolveFailure(down, 'x').status).toBe(422)
  })

  it('keeps the extractor message, which the client turns into its banner', async () => {
    const response = resolveFailure(new Error('This post is private'), 'fallback')
    await expect(response.json()).resolves.toEqual({
      success: false,
      error: 'This post is private',
    })
  })

  it('falls back when something that is not an Error is thrown', async () => {
    const response = resolveFailure('a bare string', 'fallback')
    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({ success: false, error: 'fallback' })
  })
})

/**
 * The gallery route names the file the browser will save and picks the proxy
 * that will serve it. Both used to be hard-coded to "image", which is how a
 * carousel's clip reached the disk as a `.jpg` nothing would play.
 */
describe('handleImages', () => {
  it('names a still by the extension in its own address', async () => {
    const urls = [
      'https://i.redd.it/a.png',
      'https://preview.redd.it/b.gif?width=9&s=1',
      'https://pbs.twimg.com/media/c?format=jpg&name=orig',
      // Instagram keeps the upload's extension and serves a JPEG.
      'https://scontent.cdninstagram.com/v/d.png?stp=dst-jpg_e35',
    ]
    const response = await handleImages(
      new Request('https://x.test/api/images', { method: 'POST', body: JSON.stringify({ imageUrls: urls, title: 'a post' }) }),
    )
    const { images } = (await response.json()) as { images: { filename: string; ext: string }[] }
    expect(images.map((i) => i.ext)).toEqual(['png', 'gif', 'jpg', 'jpg'])
    expect(images[1].filename).toBe('a-post_02.gif')
  })

  const post = (body: unknown) =>
    handleImages(
      new Request('https://x.test/api/images', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    )

  it('sends a clip through the video proxy and names it .mp4', async () => {
    const response = await post({
      title: 'Three clips!',
      items: [
        { url: 'https://cdn.example/a.jpg', kind: 'image' },
        { url: 'https://cdn.example/b.mp4', kind: 'video' },
      ],
    })
    const body = (await response.json()) as {
      images: Array<{ url: string; filename: string; ext: string }>
    }

    expect(body.images[0].url).toBe(
      `/api/image?url=${encodeURIComponent('https://cdn.example/a.jpg')}`,
    )
    expect(body.images[0].filename).toBe('three-clips_01.jpg')
    expect(body.images[1].url).toBe(
      `/api/video?url=${encodeURIComponent('https://cdn.example/b.mp4')}`,
    )
    expect(body.images[1].filename).toBe('three-clips_02.mp4')
    expect(body.images[1].ext).toBe('mp4')
  })

  /** An entry can arrive already wrapped in either display proxy. */
  it('unwraps a URL that is already proxied rather than double-proxying it', async () => {
    const raw = 'https://cdn.example/b.mp4'
    const response = await post({
      items: [{ url: `/api/video?url=${encodeURIComponent(raw)}`, kind: 'video' }],
    })
    const body = (await response.json()) as { images: Array<{ url: string }> }
    expect(body.images[0].url).toBe(`/api/video?url=${encodeURIComponent(raw)}`)
  })

  /** The shape every caller sent before a gallery could hold a clip. */
  it('still accepts a plain imageUrls array as all-stills', async () => {
    const response = await post({
      imageUrls: ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'],
    })
    const body = (await response.json()) as {
      images: Array<{ filename: string; kind: string }>
    }
    expect(body.images).toHaveLength(2)
    expect(body.images[0].kind).toBe('image')
    expect(body.images[1].filename.endsWith('.jpg')).toBe(true)
  })

  it('rejects an empty request rather than answering with nothing', async () => {
    expect((await post({ items: [] })).status).toBe(400)
    expect((await post({})).status).toBe(400)
  })
})
