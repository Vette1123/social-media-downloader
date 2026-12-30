import { sniffContainer } from './mediaFormat'
import { refusalError } from './resolveAnswer'

/** An HLS playlist: a list of short segments, not a file anyone can keep. */
export function isPlaylistUrl(url: string | undefined): boolean {
  return !!url && !url.startsWith('/') && /\.m3u8(?:\?|#|$)/i.test(url)
}

export function contentLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
}

/**
 * The playlist's sharpest variant, or its lightest for Data saver. Null when the text
 * is itself a segment list.
 */
export function pickVariant(master: string, baseUrl: string, lightest = false): string | null {
  const lines = contentLines(master)
  let best: string | null = null
  let bestScore = -Infinity
  for (const [i, line] of lines.entries()) {
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue
    const uri = lines.slice(i + 1).find((l) => !l.startsWith('#'))
    if (!uri) continue
    const size = /RESOLUTION=(\d+)x(\d+)/i.exec(line)
    const bandwidth = Number(/[:,]BANDWIDTH=(\d+)/i.exec(line)?.[1] ?? 0)
    // Pixels decide; bandwidth only separates two variants of one size.
    const weight = (size ? Number(size[1]) * Number(size[2]) : 0) + bandwidth / 1e12
    const score = lightest ? -weight : weight
    if (score <= bestScore) continue
    bestScore = score
    best = new URL(uri, baseUrl).href
  }
  return best
}

/**
 * The response, or a throw on a refusal, with the status where `isTransientError` and
 * `isStaleLinkError` (retry.ts) look for it. `otherwise` names a refusal by our own
 * route: a bare "HTTP 403" is filed as a media host's, which nobody is told about.
 */
export async function okOrThrow(response: Response, otherwise?: string): Promise<Response> {
  if (response.ok) return response
  // Only a 429's page says anything we act on: our own daily limit, or a host's rate limit.
  if (response.status === 429) throw refusalError(429, await response.text().catch(() => ''), otherwise)
  await response.body?.cancel().catch(() => {})
  throw refusalError(response.status, '', otherwise)
}

export async function fetchOk(url: string, init: RequestInit = {}, otherwise?: string): Promise<Response> {
  return okOrThrow(await fetch(url, init), otherwise)
}

/**
 * `fetch` for a media URL: a file as it is, a playlist as the finished MP4. A
 * `Response` either way, so the single save, the batch queue and the folder save
 * hold no HLS code of their own. The joiner loads only when a playlist shows up.
 * `soundOnly` asks a playlist for its audio track alone; a file is what it is.
 */
export async function fetchMedia(
  url: string,
  init: RequestInit = {},
  onProgress?: (pct: number) => void,
  soundOnly = false,
): Promise<Response> {
  if (!isPlaylistUrl(url)) return fetch(url, init)
  const { joinPlaylist } = await import('./hlsClip')
  return joinPlaylist(url, init, onProgress, soundOnly)
}

/**
 * The MP3 button's file when the source only had a video: its sound, without the
 * picture. Most sites hand over one MP4 for both buttons, and renaming that to `.m4a`
 * saved the whole video under an audio name. Sound that arrived as sound, and a file
 * the muxer cannot read, come back as they are: a bigger file beats a lost one.
 */
export async function soundOf(blob: Blob): Promise<Blob> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  if (sniffContainer(head) !== 'iso') return blob
  try {
    const { dropPicture } = await import('./hlsClip')
    return await dropPicture(blob)
  } catch (error) {
    console.warn('Could not take the sound out of this video:', error)
    return blob
  }
}

/**
 * One photo or track of a batch, as the file to keep; a track is its sound alone.
 * The ZIP and the iPhone hold both come through here. Throws when the host refuses it.
 */
export async function fetchPart(url: string, ext: string, init: RequestInit = {}): Promise<Blob> {
  const isTrack = ext === 'mp3'
  const response = await okOrThrow(await fetchMedia(url, init, undefined, isTrack))
  const blob = await response.blob()
  return isTrack ? soundOf(blob) : blob
}
