/**
 * Posts of the Indian short-video app Public (public.app/video/<id>).
 *
 * The embed page answers any address with the post's own tags: the video as an
 * HLS playlist (most posts), an MP4 (posts from before autumn 2026), or no video and the
 * uploaded photo. It is a quarter of the size of the ordinary page. The video
 * host sends `Access-Control-Allow-Origin: *`, so the page reads the segments
 * itself and joins them (src/lib/hlsClip.ts); nothing crosses our Worker.
 *
 * Pure parsing, no fetch: downloader.ts does the request.
 */

import { decodeEntities, metaContent } from './htmlExtract'

export interface PublicPostRef {
  id: string
  embedUrl: string
}

const HOSTS = new Set(['public.app', 'www.public.app'])
/** What the app's Share button copies; it redirects to the post. */
const SHARE_HOST = 'link.publicapp.co.in'

const POST_PATH = /^\/(?:embed\/)?video\/(sp_[a-z0-9]+)/i

function parse(url: string): URL | null {
  try {
    return new URL(url.trim())
  } catch {
    return null
  }
}

export function publicPostRef(url: string): PublicPostRef | null {
  const parsed = parse(url)
  if (!parsed || !HOSTS.has(parsed.hostname.toLowerCase())) return null
  const id = POST_PATH.exec(parsed.pathname)?.[1]
  return id ? { id, embedUrl: `https://public.app/embed/video/${id}` } : null
}

/** A short link from the app's Share button, which names no post itself. */
export function isPublicShareLink(url: string): boolean {
  const parsed = parse(url)
  return parsed?.hostname.toLowerCase() === SHARE_HOST && parsed.pathname.length > 1
}

/** The post a share link led to: in the address it ended on, or in the page it answered with. */
export function publicPostBehindShare(landedUrl: string, body: string): PublicPostRef | null {
  const direct = publicPostRef(landedUrl)
  if (direct) return direct
  // A deep-link page can carry the post inside another address, percent-encoded.
  const id = /public\.app(?:\/|%2F)video(?:\/|%2F)(sp_[a-z0-9]+)/i.exec(`${landedUrl}\n${body}`)?.[1]
  return id ? publicPostRef(`https://public.app/video/${id}`) : null
}

export const PUBLIC_POST_NOT_FOUND =
  'This Public post was not found. Its author deleted it, or the Public app removed it.'
export const PUBLIC_POST_HAS_NO_MEDIA =
  'This Public post has no video or photo to download. It is text only.'

export interface PublicPostMedia {
  title: string
  author?: string
  /** An `.m3u8` playlist or an `.mp4`. */
  video?: string
  /** The post's photo, or the video's cover. */
  image?: string
}

export function parsePublicEmbed(html: string): PublicPostMedia {
  const title = metaContent(html, 'og:title')
  const author = /"author":\{"@type":"Person","name":"([^"\\]{1,120})"/.exec(html)?.[1]
  const video = metaContent(html, 'og:video:url')
  const image = metaContent(html, 'og:image')
  return {
    title: title?.trim() || 'Public video',
    author: author ? decodeEntities(author) : undefined,
    video: video || undefined,
    image: image || undefined,
  }
}
