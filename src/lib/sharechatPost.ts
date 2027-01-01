/**
 * Posts of ShareChat (sharechat.com) and the short links its app copies (b.sharechat.com).
 *
 * The page describes its post in JSON-LD and then lists suggested posts with their own
 * video files. The generic scraper took the first of those for a photo post, so a visitor
 * who pasted a picture was handed a stranger's video (2027-01-02, 2 of 2 photo posts).
 *
 * Pure parsing, no fetch: downloader.ts does the request.
 */

export const SHARECHAT_POST_NOT_FOUND =
  'This ShareChat post was not found. It was deleted, or its author limits who can see it.'
export const SHARECHAT_NOT_A_POST =
  'This ShareChat link opens a profile, or a page that is not a single post. Open the post in ShareChat, tap Share, then copy the link.'

/** Any address of the site, its short links included. */
export function isSharechatLink(url: string): boolean {
  try {
    return /(?:^|\.)sharechat\.com$/i.test(new URL(url.trim()).hostname)
  } catch {
    return false
  }
}

/** The id in a post's address; null for a profile, a tag or a chat room. */
export function sharechatPostId(url: string): string | null {
  return /sharechat\.com\/(?:[a-z]+\/)?(?:post|video)\/([\w-]+)/i.exec(url)?.[1] ?? null
}

export interface SharechatPost {
  title: string
  author: string
  cover: string
  duration: number
  /** Empty for a photo post. */
  videoUrl: string
  /** Empty for a video post. */
  photoUrl: string
}

interface MediaObject {
  '@type'?: string
  name?: string
  contentUrl?: string
  thumbnailUrl?: string
  duration?: string
  author?: { name?: string }
}

/** "PT1M6S" in seconds. */
function seconds(iso = ''): number {
  const [, h = 0, m = 0, s = 0] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso) ?? []
  return Number(h) * 3600 + Number(m) * 60 + Number(s)
}

/** The page asks for a picture 360 px wide; the same address without `w` is the full one. */
const fullPhoto = (url: string) => url.replace(/&w=\d+/, '')

/** The post the page itself is about, or null when it names none. */
export function parseSharechatPage(html: string): SharechatPost | null {
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    let media: MediaObject
    try {
      media = JSON.parse(json)
    } catch {
      continue
    }
    const isVideo = media['@type'] === 'VideoObject'
    if (!media.contentUrl || (!isVideo && media['@type'] !== 'ImageObject')) continue
    return {
      title: media.name?.trim() || 'ShareChat post',
      author: media.author?.name?.trim() || 'ShareChat',
      cover: media.thumbnailUrl ?? '',
      duration: seconds(media.duration),
      videoUrl: isVideo ? media.contentUrl : '',
      photoUrl: isVideo ? '' : fullPhoto(media.contentUrl),
    }
  }
  return null
}
