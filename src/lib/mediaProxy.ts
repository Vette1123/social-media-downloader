/**
 * The media proxy routes (/api/image, /api/video, /api/audio, /api/thumb),
 * implemented against the platform `Request`/`Response` types instead of
 * `NextRequest`/`NextResponse`.
 *
 * Why they live here rather than in the route files: on Cloudflare these are
 * dispatched by the Worker entrypoint (cloudflare/worker.ts) *before* Next's
 * server is initialized. That initialization is lazy and gets billed to
 * whichever request triggers it, which measured at 76-98 ms of CPU against a
 * 10 ms free-plan budget — and it recurs, because every new isolate pays it
 * again. Since none of these four handlers need routing, rendering, or any
 * other part of Next, skipping it entirely keeps them at a few ms.
 *
 * The App Router routes in src/app/api/* are thin wrappers over these same
 * functions, so local `next dev` and any non-Cloudflare host behave identically
 * and there is exactly one implementation to maintain.
 */

import { soundStream } from './mp4Sound'
import { getMediaReferer, pageOriginReferer, resolveRangeResponse } from './proxyHeaders'
import { isTransientError, withRetry } from './retry'
import { fetchWithNodeFallback } from './upstreamFetch'

// Several of these CDNs serve different (or no) content to non-browser clients.
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
const VIDEO_ACCEPT =
  'video/webm,video/ogg,video/*;q=0.9,application/ogg;q=0.7,audio/*;q=0.6,*/*;q=0.5'
const AUDIO_ACCEPT = 'video/webm,video/ogg,video/*;q=0.9,*/*;q=0.5'

// Caps the /api/thumb payload. Two reasons, and the second is the binding one:
// a huge source image would bloat localStorage, and base64-encoding it is the
// single most CPU-expensive thing any of these handlers does — a real risk
// against the Worker free plan's 10 ms budget, where everything else here is
// pass-through streaming that costs ~nothing. The real inputs are platform
// cover images (TikTok's are ~360px, 20-40 KB), so this bound is well clear of
// what actually arrives while cutting the worst case by more than half.
const MAX_THUMB_BYTES = 120_000

/**
 * Upstream request headers, including the Referer that hotlink-gated CDNs need:
 * the platform's own when getMediaReferer knows the host, else the origin of
 * the page the media came from (the proxy URL's `ref`, set by toMediaUrl).
 * `ref` is reduced to an origin here too, so a hand-built URL can never put
 * anything but a scheme and host into the header.
 */
export function upstreamHeaders(
  url: string,
  accept: string,
  extra?: Record<string, string>,
  pageRef?: string | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: accept,
    ...extra,
  }
  const referer = getMediaReferer(url) || pageOriginReferer(pageRef)
  if (referer) headers['Referer'] = referer
  return headers
}

// Headers as a plain record only: spreading a `Headers` instance or a pairs array (both valid
// HeadersInit) would silently drop every header.
function json(data: unknown, init?: Omit<ResponseInit, 'headers'> & { headers?: Record<string, string> }): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
}

function isHttpUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error'
}

/**
 * `Content-Disposition` for a streamed file.
 *
 * Inline by default: the page plays these URLs and reads them with fetch().
 * `saveAs` (the request's `dl` parameter) turns the answer into a saved file
 * for the one caller that cannot name it itself — a navigation handed to the
 * browser's download manager, which is how a download outlives the tab. The
 * name is the caller's, so it is stripped of everything that could end the
 * header or walk a path; the plain `filename` stays ASCII and `filename*`
 * carries the real one (Arabic titles are ordinary here).
 */
export function contentDisposition(filename: string, saveAs?: string | null): string {
  if (saveAs === undefined || saveAs === null) return `inline; filename="${filename}"`
  const name =
    saveAs
      // oxlint-disable-next-line no-control-regex -- control characters are exactly what must go
      .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, '')
      .replace(/^\.+/, '')
      .trim()
      .slice(0, 150) || filename
  const ascii = name.replace(/[^\x20-\x7e]/g, '_')
  const encoded = encodeURIComponent(name).replace(
    /['()]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/** Shared CORS/streaming headers for the byte-streaming proxies. */
function streamingHeaders(
  contentType: string,
  filename: string,
  saveAs?: string | null,
): Record<string, string> {
  return {
    'Content-Type': contentType,
    'Content-Disposition': contentDisposition(filename, saveAs),
    'Cache-Control': 'no-cache',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Accept-Ranges': 'bytes',
    'Access-Control-Expose-Headers':
      'Content-Length, Content-Range, X-Estimated-Content-Length',
  }
}

/**
 * Pass an upstream's size *estimate* through to the client.
 *
 * Cobalt tunnels are chunked: they send no Content-Length, only their own
 * `estimated-content-length`. It can't be re-emitted as a real Content-Length —
 * it's an estimate, and a Content-Length that doesn't match the body is a
 * malformed response — so it travels under its own name and the download UI
 * uses it purely to draw a percentage.
 */
function attachEstimatedLength(
  target: Record<string, string>,
  upstream: Response,
) {
  if (target['Content-Length']) return
  const estimated = upstream.headers.get('estimated-content-length')
  if (estimated) target['X-Estimated-Content-Length'] = estimated
}

/**
 * The file extension for an image type, for the rare response the video proxy
 * is honest about rather than relabelling. Unknown types get `jpg`, which is
 * what a social CDN serves when it serves anything.
 */
export function extensionForImageType(contentType: string): string {
  if (contentType.includes('png')) return 'png'
  if (contentType.includes('webp')) return 'webp'
  if (contentType.includes('gif')) return 'gif'
  if (contentType.includes('avif')) return 'avif'
  if (contentType.includes('heic')) return 'heic'
  return 'jpg'
}

/**
 * A timestamped download name. Takes the clock as an argument because the
 * Worker entrypoint may run this at module-evaluation-adjacent times where a
 * caller wants a stable value in tests.
 */
function timestampedName(prefix: string, extension: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  return `${prefix}-${timestamp}.${extension}`
}

/**
 * What a proxy answers when the upstream host would not hand the file over.
 * An upstream 4xx (an expired signed link, a deleted post) is passed through, so
 * the client sees what really happened. Anything else (a 5xx, Cloudflare's 530,
 * a dropped connection) is a 502: the origin failed, not this Worker, and it
 * must not read as a 500 of ours in Error Tracking.
 */
function upstreamFailure(upstreamStatus: number | undefined, what: string): Response {
  const passThrough =
    upstreamStatus !== undefined &&
    upstreamStatus >= 400 &&
    upstreamStatus < 500 &&
    upstreamStatus !== 429
  return json(
    { error: `Failed to fetch ${what}${upstreamStatus ? `: ${upstreamStatus}` : ''}` },
    { status: passThrough ? upstreamStatus : 502 },
  )
}

/** Thrown when the upstream fetch itself fails, as opposed to this handler. */
class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

/**
 * Fetches the upstream file, retrying once on a transient failure (429/5xx or a
 * dropped connection): a cold CDN edge otherwise becomes a red banner on the
 * first tap. Definitive 4xx answers are returned as-is, never retried. A fetch
 * that throws, or a 5xx that outlasts the retry, becomes an UpstreamError.
 */
async function fetchUpstream(url: string, headers: Record<string, string>): Promise<Response> {
  try {
    return await withRetry(
      async () => {
        const res = await fetchWithNodeFallback(url, {
          headers,
          redirect: 'follow',
          // On a MISS, Cloudflare's cache answers a mid-file range by reading the
          // file from byte 0: a seek to 40 MB got no bytes in 28 s (2026-11-29).
          ...(headers.Range ? { cache: 'no-store' as const } : {}),
        })
        if (res.ok || res.status === 206 || (res.status < 500 && res.status !== 429)) return res
        await res.body?.cancel().catch(() => {})
        const err = new Error(`upstream ${res.status}`) as Error & {
          response?: { status?: number }
        }
        err.response = { status: res.status }
        throw err
      },
      { retries: 1, isRetryable: isTransientError },
    )
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status
    throw new UpstreamError(errorMessage(error), status)
  }
}

/**
 * The proxy serves third-party bytes on our own origin, so only image types
 * pass (octet-stream too: some CDNs label photos that way). Anything else,
 * text/html above all, would be someone else's page and script running as
 * socialdownloader.space.
 */
function isImageType(contentType: string): boolean {
  const type = contentType.split(';')[0].trim().toLowerCase()
  return type.startsWith('image/') || type === 'application/octet-stream' || type === 'binary/octet-stream'
}

/**
 * Types that are a page or an API answer rather than media. The video and audio
 * proxies relabel what they receive, because a tunnel declares
 * `application/octet-stream` for everything; an HTML error page must not get
 * that treatment, or it saves as a video. Only media types pass.
 */
const PAGE_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'application/json',
  'text/xml',
  'application/xml',
])

function isPageType(contentType: string): boolean {
  const type = contentType.split(';')[0].trim().toLowerCase()
  return PAGE_TYPES.has(type)
}

/** Even an allowed type stays inert when opened directly: an image/svg+xml
 * document can carry script, and the sandbox CSP keeps it from running. */
const SAME_ORIGIN_SAFE = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
}

/**
 * Streams a remote image same-origin.
 *
 * Instagram's scontent/fbcdn hosts omit CORS headers, so the browser cannot
 * fetch them directly for the carousel ZIP — they have to come through here.
 */
export async function handleImageProxy(request: Request): Promise<Response> {
  try {
    const imageUrl = new URL(request.url).searchParams.get('url')

    if (!imageUrl) {
      return json({ error: 'Image URL is required' }, { status: 400 })
    }
    if (!isHttpUrl(imageUrl)) {
      return json({ error: 'Invalid image URL format' }, { status: 400 })
    }

    const response = await fetchUpstream(imageUrl, upstreamHeaders(imageUrl, IMAGE_ACCEPT))
    if (!response.ok) return upstreamFailure(response.status, 'image')

    const type = response.headers.get('content-type') || 'image/jpeg'
    if (!isImageType(type)) {
      await response.body?.cancel().catch(() => {})
      return json({ error: 'Not an image' }, { status: 415 })
    }

    const headers: Record<string, string> = {
      'Content-Type': type,
      ...SAME_ORIGIN_SAFE,
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET',
    }
    const contentLength = response.headers.get('content-length')
    if (contentLength) headers['Content-Length'] = contentLength

    // Pass the body through as a stream — never buffer it into memory.
    return new Response(response.body, { status: 200, headers })
  } catch (error) {
    if (error instanceof UpstreamError) return upstreamFailure(error.status, 'image')
    return json(
      { error: 'Failed to fetch image: ' + errorMessage(error) },
      { status: 500 },
    )
  }
}

/**
 * Streams video bytes, normalizing the broken `206`-without-`Content-Range`
 * responses that Cobalt tunnels return (browsers reject those for playback).
 *
 * This is a last-resort fallback: the app prefers handing the browser a direct
 * tunnel URL so the bytes never transit the Worker at all.
 */
export async function handleVideoProxy(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams
    const videoUrl = params.get('url')

    if (!videoUrl) {
      return json({ error: 'Video URL is required' }, { status: 400 })
    }
    if (!isHttpUrl(videoUrl)) {
      return json({ error: 'Invalid video URL format' }, { status: 400 })
    }

    const rangeHeader = request.headers.get('range')
    const headers = upstreamHeaders(videoUrl, VIDEO_ACCEPT, {
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'identity',
      // Forwarded so the browser can seek.
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    }, params.get('ref'))

    const response = await fetchUpstream(videoUrl, headers)
    if (!response.ok && response.status !== 206) {
      return upstreamFailure(response.status, 'video')
    }

    const upstreamType = (response.headers.get('content-type') ?? '')
      .toLowerCase()
      .split(';')[0]
      .trim()
    if (isPageType(upstreamType)) {
      await response.body?.cancel().catch(() => {})
      return json({ error: 'Upstream served a page, not video' }, { status: 415 })
    }

    const ranged = await resolveRangeResponse(response, rangeHeader, (retry) =>
      // Through fetchUpstream, so a drop here is a 502 like the first fetch's.
      fetchUpstream(videoUrl, { ...headers, Range: retry }),
    )

    // `video/mp4` is forced because most of these sources declare nothing
    // useful (a tunnel says `application/octet-stream` for everything) and a
    // browser will not build a player without a type it recognises.
    //
    // The one thing it must never do is force it onto a *picture*. An upstream
    // that says `image/…` is believed and passed through with the extension to
    // match: that combination is how a reel reached people as an `.mp4` that
    // was a JPEG, and while the extractors now refuse such a stream twice over,
    // this is the last place it could still be relabelled on the way out. See
    // lessons/2026-09-06-the-tunnel-that-served-a-jpeg.md.
    const isPicture = upstreamType.startsWith('image/')
    const saveAs = params.get('dl')
    const responseHeaders = streamingHeaders(
      isPicture ? upstreamType : 'video/mp4',
      isPicture
        ? timestampedName('social-image', extensionForImageType(upstreamType))
        : timestampedName('social-video', 'mp4'),
      // A picture keeps its own name even when saved: the caller asked for
      // an `.mp4`, and that relabelling is the bug described above.
      isPicture && saveAs !== null ? '' : saveAs,
    )
    if (ranged.contentLength) responseHeaders['Content-Length'] = ranged.contentLength
    if (ranged.contentRange) responseHeaders['Content-Range'] = ranged.contentRange
    attachEstimatedLength(responseHeaders, response)

    return new Response(ranged.body, {
      status: ranged.status,
      headers: responseHeaders,
    })
  } catch (error) {
    if (error instanceof UpstreamError) return upstreamFailure(error.status, 'video')
    return json(
      { error: 'Failed to fetch video: ' + errorMessage(error) },
      { status: 500 },
    )
  }
}

const MP4_TYPE = /^(?:audio|video)\/(?:mp4|m4a|x-m4a|quicktime)$/

/**
 * Streams audio bytes. Works both for real MP3 sources (slideshow music) and
 * for MP4 streams, where browsers extract the audio track themselves.
 */
export async function handleAudioProxy(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams
    const audioUrl = params.get('url')

    if (!audioUrl) {
      return json(
        { success: false, error: 'Video URL is required' },
        { status: 400 },
      )
    }
    if (!isHttpUrl(audioUrl)) {
      return json({ success: false, error: 'Invalid audio URL format' }, { status: 400 })
    }

    const rangeHeader = request.headers.get('range')
    const headers = upstreamHeaders(audioUrl, AUDIO_ACCEPT, {
      'Accept-Language': 'en-US,en;q=0.5',
      'Accept-Encoding': 'identity',
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    }, params.get('ref'))

    const response = await fetchUpstream(audioUrl, headers)
    if (!response.ok && response.status !== 206) {
      return upstreamFailure(response.status, 'audio')
    }

    const upstreamType = (response.headers.get('content-type') ?? '')
      .toLowerCase()
      .split(';')[0]
      .trim()
    if (isPageType(upstreamType)) {
      await response.body?.cancel().catch(() => {})
      return json(
        { success: false, error: 'Upstream served a page, not audio' },
        { status: 415 },
      )
    }

    const ranged = await resolveRangeResponse(response, rangeHeader, (retry) =>
      // Through fetchUpstream, so a drop here is a 502 like the first fetch's.
      fetchUpstream(audioUrl, { ...headers, Range: retry }),
    )

    // A source with one MP4 for both buttons is that MP4 here too, picture and all, and the
    // page takes the picture out (soundOf). A save the browser's download manager took over
    // (`dl`) has no page left to do that, so it goes out as the sound alone.
    // Judged by its bytes: a relay (Dailymotion's) sends its MP4 with no type to go by.
    const sound =
      upstreamType !== 'audio/mpeg' && ranged.body && ranged.status === 200 && params.has('dl')
        ? await soundStream(ranged.body as ReadableStream<Uint8Array<ArrayBuffer>>)
        : null
    const isMp4 = sound?.isMp4 || MP4_TYPE.test(upstreamType)
    const responseHeaders = streamingHeaders(
      isMp4 ? 'audio/mp4' : 'audio/mpeg',
      timestampedName('social-audio', isMp4 ? 'm4a' : 'mp3'),
      isMp4 ? params.get('dl')?.replace(/\.mp3$/i, '.m4a') : params.get('dl'),
    )
    if (ranged.contentLength) responseHeaders['Content-Length'] = ranged.contentLength
    if (ranged.contentRange) responseHeaders['Content-Range'] = ranged.contentRange
    if (sound?.isSound) {
      // The upstream file's size does not hold here, nor a place in it to resume from.
      delete responseHeaders['Content-Length']
      if (sound.length) responseHeaders['Content-Length'] = String(sound.length)
      responseHeaders['Accept-Ranges'] = 'none'
    } else {
      attachEstimatedLength(responseHeaders, response)
    }

    return new Response(sound?.body ?? ranged.body, {
      status: ranged.status,
      headers: responseHeaders,
    })
  } catch (error) {
    if (error instanceof UpstreamError) return upstreamFailure(error.status, 'audio')
    return json({ success: false, error: 'Failed to extract audio' }, { status: 500 })
  }
}

/**
 * Server-side thumbnail snapshot for the Recent list — the fallback for when
 * the client's canvas capture fails. Returns a self-contained data URL so the
 * stored thumbnail survives the signed CDN URL expiring.
 *
 * Every failure path returns `{ dataUrl: null }` with a 200: the client treats
 * that as "use the branded platform tile instead", and a thumbnail is never
 * important enough to surface an error for.
 */
export async function handleThumb(request: Request): Promise<Response> {
  try {
    const imageUrl = new URL(request.url).searchParams.get('url')
    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
      return json({ dataUrl: null }, { status: 200 })
    }

    const response = await fetch(imageUrl, {
      headers: upstreamHeaders(imageUrl, IMAGE_ACCEPT),
      redirect: 'follow',
    })
    if (!response.ok) return json({ dataUrl: null })

    const contentType = response.headers.get('content-type') || 'image/jpeg'
    if (!contentType.startsWith('image/')) return json({ dataUrl: null })

    const declared = Number(response.headers.get('content-length')) || 0
    if (declared > MAX_THUMB_BYTES) {
      // Drop the body rather than leaving the stream dangling.
      await response.body?.cancel().catch(() => {})
      return json({ dataUrl: null })
    }

    const bytes = new Uint8Array(await response.arrayBuffer())
    // Re-check after download — some CDNs omit content-length.
    if (bytes.length === 0 || bytes.length > MAX_THUMB_BYTES) {
      return json({ dataUrl: null })
    }

    const dataUrl = `data:${contentType};base64,${toBase64(bytes)}`
    return json({ dataUrl }, { headers: { 'Cache-Control': 'public, max-age=86400' } })
  } catch {
    return json({ dataUrl: null })
  }
}

/**
 * Base64 without Buffer, so this module stays free of Node built-ins and can be
 * bundled into the Worker entrypoint as-is.
 *
 * Chunked because `String.fromCharCode(...bytes)` on a 300 KB array blows the
 * argument limit.
 */
function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/**
 * Pathname -> handler, consumed by the Worker entrypoint so these never reach
 * Next. Keep in sync with the route files under src/app/api/.
 */
export const MEDIA_PROXY_HANDLERS: Record<
  string,
  (request: Request) => Promise<Response>
> = {
  '/api/image': handleImageProxy,
  '/api/video': handleVideoProxy,
  '/api/audio': handleAudioProxy,
  '/api/thumb': handleThumb,
}
