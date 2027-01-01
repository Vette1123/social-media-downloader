/**
 * A video on v.redd.it, from its own file list (`DASHPlaylist.mpd`).
 *
 * People paste v.redd.it/<id>, the address in a player. It names no post, and Reddit tells
 * nobody whose it is, so these links failed for everyone (#160). The file list is public, and
 * one reading of it covers every name Reddit has used: DASH_9_6_M (2018, silent), DASH_480
 * with `audio` (2019), CMAF_720.mp4 with CMAF_AUDIO_128.mp4 (2026).
 *
 * Pure parsing, no fetch: downloader.ts does the request.
 */
import { isoSeconds } from './isoDuration'

/** The id in v.redd.it/<id> or reddit.com/video/<id>, the page it leads to. */
export function redditFileId(url: string): string | null {
  return /^(?:https?:\/\/)?(?:v\.redd\.it|(?:www\.)?reddit\.com\/video)\/(\w+)/i.exec(url.trim())?.[1] ?? null
}

export const redditFileList = (id: string) => `https://v.redd.it/${id}/DASHPlaylist.mpd`

export interface RedditFile {
  videoUrl: string
  /** Empty for a silent video. */
  audioUrl: string
  duration: number
}

interface Track {
  file: string
  height: number
  bandwidth: number
}

const numberIn = (attributes: string, name: string) =>
  Number(new RegExp(`\\b${name}="(\\d+)"`).exec(attributes)?.[1] ?? 0)

/** Tallest first, then the one with the most data. */
const byQuality = (a: Track, b: Track) => b.height - a.height || b.bandwidth - a.bandwidth

/**
 * The tallest picture and the best sound in the list, or null when it names no video.
 *
 * Never a smaller one for the data saver: vxreddit keeps one joined file per video id, so the
 * first size anybody asks for is the size everybody gets (measured 2027-01-02).
 */
export function parseRedditFileList(id: string, xml: string): RedditFile | null {
  const tracks = [...xml.matchAll(/<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/g)]
    .map(([, attributes, body]) => ({
      // A bare file name only, so a changed list cannot point anywhere but v.redd.it.
      file: /<BaseURL>([\w.-]+)<\/BaseURL>/.exec(body)?.[1] ?? '',
      height: numberIn(attributes, 'height'),
      bandwidth: numberIn(attributes, 'bandwidth'),
    }))
    // Captions have no height either, and must not pass for the sound.
    .filter((track) => track.file && !/\.(?:vtt|srt|ttml)$/i.test(track.file))
    .sort(byQuality)
  const url = (track?: Track) => (track ? `https://v.redd.it/${id}/${track.file}` : '')
  const picture = tracks.find((track) => track.height > 0)
  if (!picture) return null
  return {
    videoUrl: url(picture),
    audioUrl: url(tracks.find((track) => track.height === 0)),
    duration: isoSeconds(/mediaPresentationDuration="([^"]+)"/.exec(xml)?.[1]),
  }
}
