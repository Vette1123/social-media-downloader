/**
 * An HLS clip as one MP4, joined in the visitor's browser.
 *
 * Some hosts publish a video only as a playlist of short MPEG-TS segments (the Public
 * app, measured 2026-12-27). The segments are H.264 and AAC already, so nothing is
 * re-encoded: they are fetched side by side, laid end to end and rewrapped by
 * mediabunny, which the watermark tool already ships in its own lazy chunk.
 *
 * Loaded on demand by mediaFetch.ts, the one door every in-page save goes through.
 *
 * ponytail: the clip is held in memory and must be MPEG-TS with one muxed track pair,
 * unencrypted. A host with CMAF, separate audio or AES keys is refused below, not
 * guessed at; mediabunny's own HLS reader is the upgrade path (it handles them, but
 * fetched one segment at a time: 16 s for a clip that takes 1 s this way).
 */

import { contentLines, fetchOk, pickVariant } from './mediaFetch'

/** Every segment of a finished MPEG-TS playlist, in order. Throws for a kind this cannot join. */
export function segmentUrls(playlist: string, baseUrl: string): string[] {
  const lines = contentLines(playlist)
  if (!lines[0]?.startsWith('#EXTM3U')) throw new Error('Not a playlist')
  if (!lines.includes('#EXT-X-ENDLIST')) throw new Error('This is a live stream, not a finished video')
  const unsupported = lines.find(
    (l) => l.startsWith('#EXT-X-MAP') || l.startsWith('#EXT-X-BYTERANGE') || /^#EXT-X-KEY:(?!.*METHOD=NONE)/.test(l),
  )
  if (unsupported) throw new Error(`Unsupported playlist: ${unsupported.split(':')[0]}`)
  const urls = lines.filter((l) => !l.startsWith('#')).map((l) => new URL(l, baseUrl).href)
  if (urls.length === 0) throw new Error('Empty playlist')
  return urls
}

/** Browsers open six connections to one HTTP/1.1 host; more would only queue. */
const PARALLEL = 6
const TRIES = 3

async function fetchSegments(
  urls: string[],
  init: RequestInit,
  onProgress?: (pct: number) => void,
): Promise<ArrayBuffer[]> {
  const parts: ArrayBuffer[] = []
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < urls.length) {
      const index = next++
      for (let attempt = 1; ; attempt++) {
        try {
          parts[index] = await (await fetchOk(urls[index], init)).arrayBuffer()
          break
        } catch (error) {
          // One lost segment is a hole in the video, so the clip fails instead.
          if (init.signal?.aborted || attempt === TRIES) throw error
        }
      }
      done++
      onProgress?.(Math.round((done / urls.length) * 95))
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, urls.length) }, worker))
  return parts
}

/** `soundOnly` leaves the picture out: the MP3 button's file, 2 MB instead of 38. */
async function toMp4(segments: ArrayBuffer[], soundOnly: boolean): Promise<ArrayBuffer> {
  const { BlobSource, BufferTarget, Conversion, Input, MPEG_TS, Mp4OutputFormat, Output } = await import('mediabunny')
  const input = new Input({ formats: [MPEG_TS], source: new BlobSource(new Blob(segments)) })
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const conversion = await Conversion.init({ input, output, video: { discard: soundOnly } })
  // A track dropped for any other reason would save a silent or black video as a success.
  const lost = conversion.discardedTracks.some((t) => t.reason !== 'discarded_by_user')
  if (!conversion.isValid || lost) throw new Error('This stream cannot be joined into one file')
  await conversion.execute()
  if (!target.buffer) throw new Error('Empty file')
  return target.buffer
}

export async function joinPlaylist(
  url: string,
  init: RequestInit,
  onProgress?: (pct: number) => void,
  soundOnly = false,
): Promise<Response> {
  const first = await (await fetchOk(url, init)).text()
  const variant = pickVariant(first, url)
  const list = variant ? await (await fetchOk(variant, init)).text() : first
  const segments = await fetchSegments(segmentUrls(list, variant ?? url), init, onProgress)
  const file = await toMp4(segments, soundOnly)
  return new Response(file, {
    headers: { 'content-type': soundOnly ? 'audio/mp4' : 'video/mp4', 'content-length': String(file.byteLength) },
  })
}
