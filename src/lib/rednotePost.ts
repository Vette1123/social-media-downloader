/**
 * Notes of RedNote (Xiaohongshu, 小红书): rednote.com, xiaohongshu.com and the short
 * links its app copies (xhslink.com, xhslink.cn, r.rednote.com).
 *
 * The note is JSON in the page's `__INITIAL_STATE__`, in one of two shapes. The desktop
 * page lists an H.264 file with no logo, but a Cloudflare address is sent to a login
 * page, so our page relay reads it (2027-01-02: 6 of 6 notes, under 1.1 s). The phone
 * page opens from Cloudflare about half the time; its H.264 file has the RedNote logo and
 * the author's name burned in, and its H.265 file does not.
 *
 * Pure parsing, no fetch: downloader.ts does the requests.
 */

export const REDNOTE_POST_NOT_FOUND =
  'This RedNote post was not found. It was deleted, or its author limits who can see it.'
/** The desktop page shows no post, and the phone page did not open: a phone-only post reads like this too. */
export const REDNOTE_UNSURE =
  'RedNote did not show us this post. It may be private or deleted, or open only in the RedNote app. Try the link again in a minute.'
export const REDNOTE_NOT_A_POST =
  'This RedNote link opens a profile, not a single post. Open the post in RedNote, tap Share, then copy the link.'

/** The phone page holds the note; a desktop browser without the relay gets a login page. */
export const REDNOTE_PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1'

/** Any address of the site, its short links included. */
export function isRednoteLink(url: string): boolean {
  try {
    return /(?:^|\.)(?:rednote\.com|xiaohongshu\.com|xhslink\.(?:com|cn))$/i.test(new URL(url.trim()).hostname)
  } catch {
    return false
  }
}

export interface RednotePost {
  id: string
  title: string
  author: string
  description: string
  cover: string
  duration: number
  /** Empty for a photo post. */
  videoUrl: string
  videoBytes?: number
  /** Empty for a video post, whose one picture is its cover. */
  photos: Array<{ url: string; preview: string }>
}

interface Stream {
  masterUrl?: string
  size?: number
  streamDesc?: string
}

interface Note {
  noteId?: string
  type?: string
  title?: string
  desc?: string
  user?: { nickname?: string; nickName?: string }
  imageList?: Array<{ fileId?: string; url?: string; urlDefault?: string }>
  video?: {
    media?: { stream?: Record<string, Stream[] | undefined>; video?: { duration?: number } }
  }
}

interface PageState {
  note?: { noteDetailMap?: Record<string, { note?: Note } | null> }
  noteData?: { data?: { noteData?: Note } }
  user?: { userPageData?: { basicInfo?: unknown } | null }
  profile?: { loadedUserId?: string }
}

const https = (url = '') => url.replace(/^http:/, 'https:')

/** The page's state is a JavaScript literal: JSON, but for `undefined` and `new Set([])`. */
function readState(html: string): PageState | null {
  const start = html.indexOf('window.__INITIAL_STATE__=')
  const end = html.indexOf('</script>', start)
  if (start < 0 || end < 0) return null
  const json = html
    .slice(html.indexOf('=', start) + 1, end)
    .trim()
    .replace(/;$/, '')
    .replace(/(?<=[:,[])(?:undefined|new (?:Set|Map)\((?:\[[^\]]*\])?\))(?=[,}\]])/g, 'null')
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

/** H.264 plays everywhere, so it wins unless it is the copy with the logo (`MINI_APP`). */
function videoFile(streams: Record<string, Stream[] | undefined>): Stream | undefined {
  const h264 = (streams.h264 ?? []).filter((s) => s.masterUrl)
  const h265 = (streams.h265 ?? []).filter((s) => s.masterUrl)
  return h264.find((s) => !s.streamDesc?.startsWith('MINI_APP')) ?? h265[0] ?? h264[0]
}

/** The file the author uploaded, as a JPEG. The page's own address adds a logo and shrinks it. */
const fullPhoto = (fileId: string) => `https://ci.xiaohongshu.com/${fileId}?imageView2/format/jpeg`

/**
 * The note in a page; `'gone'` when the page opened with no note in it, `'profile'` when
 * it is somebody's profile, null when the page is the login wall, which has no state, or unreadable.
 */
export function parseRednotePage(html: string): RednotePost | 'gone' | 'profile' | null {
  const state = readState(html)
  if (!state) return null
  const details = Object.values(state.note?.noteDetailMap ?? {}).map((entry) => entry?.note)
  const note = [...details, state.noteData?.data?.noteData].find((n) => n?.noteId)
  if (!note) {
    if (state.user?.userPageData?.basicInfo || state.profile?.loadedUserId) return 'profile'
    return state.note || state.noteData ? 'gone' : null
  }
  // The site writes a tag as `#name[话题]#`; people write `#name`.
  const description = (note.desc ?? '').replace(/#([^#[\]\n]+)\[话题\]#/g, '#$1 ').trim()
  const video = videoFile(note.video?.media?.stream ?? {})
  const pictures = (note.imageList ?? []).flatMap((image) => {
    const preview = https(image.urlDefault || image.url)
    const url = image.fileId ? fullPhoto(image.fileId) : preview
    return url ? [{ url, preview: preview || url }] : []
  })
  return {
    id: note.noteId ?? '',
    title: note.title?.trim() || description.split('\n')[0] || 'RedNote post',
    author: note.user?.nickname || note.user?.nickName || 'RedNote',
    description,
    cover: pictures[0]?.preview ?? '',
    duration: note.video?.media?.video?.duration ?? 0,
    videoUrl: https(video?.masterUrl),
    videoBytes: video?.size,
    photos: note.type === 'video' ? [] : pictures,
  }
}
