/**
 * Posts of Douyin, TikTok's sister app in China (v.douyin.com/<code>, douyin.com/video/<id>).
 *
 * douyin.com itself answers a script page with no post in it. The page its Share
 * button leads to, iesdouyin.com/share/video/<id>, carries the whole post as JSON,
 * for videos and photo posts alike, to any phone browser with no login
 * (measured from the Worker, 2026-12-27: 7 of 7 videos, 2 of 2 photo posts).
 *
 * Pure parsing, no fetch: downloader.ts does the requests.
 */

export const DOUYIN_POST_NOT_FOUND =
  'This Douyin post was not found. It was deleted, or its author limits who can see it.'
export const DOUYIN_NOT_A_POST =
  'This Douyin link opens a profile, a sound or a LIVE, not a single post. Open the video in Douyin, tap Share, then copy the link.'

function parse(url: string): URL | null {
  try {
    return new URL(url.trim())
  } catch {
    return null
  }
}

/** Any address of the site, its share pages included. */
export function isDouyinLink(url: string): boolean {
  return /(?:^|\.)(?:ies)?douyin\.com$/i.test(parse(url)?.hostname ?? '')
}

/** The post an address names: in its path, or in `modal_id` when it opened over a profile or a search. */
export function douyinPostId(url: string): string | null {
  const parsed = parse(url)
  if (!parsed || !isDouyinLink(url)) return null
  const inPath = /^\/(?:share\/)?(?:video|note|slides)\/(\d{8,})/.exec(parsed.pathname)?.[1]
  return inPath ?? /^\d{8,}$/.exec(parsed.searchParams.get('modal_id') ?? '')?.[0] ?? null
}

/** What the app's Share button copies; it redirects to the post's share page. */
export function isDouyinShareLink(url: string): boolean {
  const parsed = parse(url)
  return parsed?.hostname.toLowerCase() === 'v.douyin.com' && parsed.pathname.length > 1
}

/** A retired code is sent to the home page. */
export function isDouyinHome(url: string): boolean {
  return isDouyinLink(url) && parse(url)?.pathname === '/'
}

/** The share page holds the post for a phone; a desktop browser is sent to douyin.com. */
export const DOUYIN_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

export const douyinSharePage = (id: string) => `https://www.iesdouyin.com/share/video/${id}/`

/**
 * Answers 302 to a signed file that lives about an hour. The page's own address says
 * `playwm`; without the `wm` it is the file the author uploaded, at up to 1080p.
 */
export const douyinPlayUrl = (videoId: string, quality: '540p' | '1080p') =>
  `https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(videoId)}&ratio=${quality}&line=0`

export interface DouyinPost {
  id: string
  title: string
  author: string
  cover: string
  duration: number
  /** Empty for a photo post, whose `video` holds only its music. */
  videoId: string
  photos: string[]
}

interface ShareItem {
  aweme_id?: string
  desc?: string
  author?: { nickname?: string }
  video?: { play_addr?: { uri?: string }; cover?: { url_list?: string[] }; duration?: number }
  images?: Array<{ url_list?: string[] }> | null
}

interface ShareState {
  loaderData?: Record<string, { videoInfoRes?: { item_list?: ShareItem[]; filter_list?: unknown[] } } | null>
}

/** The list repeats one photo as WebP on several hosts, then as a JPEG, which every phone can open. */
const photoUrl = (urls: string[] = []) => urls.find((u) => /\.jpe?g\?/.test(u)) ?? urls[0] ?? ''

/** The post in a share page, `'gone'` when the page says there is none, null when it holds no answer. */
export function parseDouyinShare(html: string): DouyinPost | 'gone' | null {
  const json = /window\._ROUTER_DATA\s*=\s*(\{[\s\S]*?\})\s*<\/script>/.exec(html)?.[1]
  if (!json) return null
  let state: ShareState
  try {
    state = JSON.parse(json)
  } catch {
    return null
  }
  const answer = Object.values(state.loaderData ?? {}).find((page) => page?.videoInfoRes)?.videoInfoRes
  const item = answer?.item_list?.[0]
  if (!item) return answer?.filter_list?.length ? 'gone' : null
  const photos = (item.images ?? []).map((image) => photoUrl(image.url_list)).filter(Boolean)
  return {
    id: item.aweme_id ?? '',
    title: item.desc?.trim() || 'Douyin video',
    author: item.author?.nickname ?? 'Douyin',
    cover: photos[0] ?? photoUrl(item.video?.cover?.url_list),
    duration: Math.round((item.video?.duration ?? 0) / 1000),
    videoId: photos.length > 0 ? '' : (item.video?.play_addr?.uri ?? ''),
    photos,
  }
}
