/**
 * The direct-save decision, on its own so both consumers can import it without
 * the apiRoutes import graph (which must never grow a cycle — see the header
 * of src/lib/apiRoutes.ts; the Telegram webhook imports Downloader and this,
 * but not the route table).
 *
 * A Cobalt tunnel streams with `Content-Disposition: attachment` from any
 * address. Anything else has no attachment form and stays on the proxy,
 * recipe-built URLs (siteRules.ts) included: their CDN answers a cross-site
 * browser with a placeholder clip and open CORS, which saves as a success.
 */

import { errorMessage, failureCode } from './analyticsErrors'
import { isPlaylistUrl } from './mediaFetch'
import type { VideoData } from './types'

/**
 * An http tunnel URL cannot be handed a browser to save: it would report an
 * http self-URL, and an https page navigating to that is a mixed-content
 * navigation which displays the file instead of downloading it.
 */
export function asDirectTunnel(url: string | undefined): string | undefined {
  if (!url || url.startsWith('/')) return undefined
  return url.replace(/^http:\/\//i, 'https://')
}

export function directSaveUrl(
  videoData: Pick<VideoData, 'tunnel' | 'downloadUrl'>,
): string | undefined {
  if (videoData.tunnel) return asDirectTunnel(videoData.downloadUrl)
  return undefined
}

/**
 * CDN hosts measured on 2026-11-19 to answer a cross-origin ranged GET from our
 * page with `Access-Control-Allow-Origin` and the full file, with no referer,
 * from an address other than the one that resolved the link. The page can
 * fetch these itself with a progress bar: about as fast as our proxy or faster
 * (fbcdn 3.1 vs 2.0 MB/s, Instagram 1.9 vs 1.2 MB/s), and the bytes never cross
 * the Worker. A failed read still falls back to the proxy in the client.
 * ponytail: a hand-kept list; a host that drops CORS only costs one failed
 * fetch before the proxy retry. Add a host only after measuring its headers.
 */
const CORS_CDN_HOSTS = [
  /\.fbcdn\.net$/,
  /\.cdninstagram\.com$/,
  /^video\.twimg\.com$/,
  // tikwm's TikTok URLs (v16-notes, v19): `*` CORS and full reads, 2026-11-19.
  /\.tiktokcdn-us\.com$/,
  // The Public app's older MP4 posts: `*` CORS on ranged reads, 2026-12-27.
  /^media-public\.pix\.in$/,
  // Douyin's two file hosts: `*` CORS on ranged reads, 8 of 8 files, from an address
  // other than the one that resolved them, 2026-12-27. They refuse our Referer (403).
  /\.douyinvod\.com$/,
  /\.zjcdn\.com$/,
  // RedNote's video hosts: `*` CORS on ranged reads, our Referer accepted, 2027-01-02.
  /\.rednotecdn\.com$/,
  // ShareChat's file host echoes our origin on ranged reads, 2027-01-02.
  /^cdn4\.sharechat\.com$/,
]

function isCorsCdn(url: string | undefined): boolean {
  if (!url) return false
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && CORS_CDN_HOSTS.some((host) => host.test(hostname))
  } catch {
    return false
  }
}

/**
 * The URL the web page should read the video from before trying our proxy: an
 * attachment URL when there is one, else a CDN URL the page is allowed to
 * fetch cross-origin. Only the first kind may be handed to a navigation —
 * that is what `isAttachment` says; a raw CDN file navigated to plays inline
 * instead of saving.
 */
export function directFetch(
  videoData: Pick<VideoData, 'tunnel' | 'downloadUrl'>,
): { url?: string; isAttachment: boolean } {
  const attachment = directSaveUrl(videoData)
  if (attachment) return { url: attachment, isAttachment: true }
  if (!isPlaylistUrl(videoData.downloadUrl) && isCorsCdn(videoData.downloadUrl)) return { url: videoData.downloadUrl, isAttachment: false }
  return { isAttachment: false }
}

/** Our byte-streaming proxies, which answer inline unless asked otherwise. */
const INLINE_PROXY = /^\/api\/(video|audio)\?/

/** Every route of ours that can answer `Content-Disposition: attachment`. */
const SAVING_ROUTE = /^\/api\/(video|audio|youtube|tiktok)\?/

/**
 * A proxy URL that saves instead of playing: `dl` carries the name to save
 * under (see `contentDisposition` in mediaProxy.ts). Routes that already
 * answer as attachments are returned untouched.
 */
export function asAttachment(proxiedUrl: string, filename: string): string {
  if (!INLINE_PROXY.test(proxiedUrl)) return proxiedUrl
  return `${proxiedUrl}&dl=${encodeURIComponent(filename)}`
}

/**
 * The URL to hand the browser's download manager so the transfer no longer
 * depends on this page: it streams to disk and outlives the tab, the window
 * and the installed app. An attachment tunnel goes as it is (the bytes skip
 * our Worker); anything else goes through our proxy in its saving form. Null
 * when there is nothing to hand over.
 */
/**
 * The tab ran out of memory holding the file: V8's "Array buffer allocation
 * failed", Firefox's "out of memory" / "allocation size overflow", or a length
 * past the engine's buffer cap. The download manager streams to disk, so the
 * same file still saves from there (2026-12-11: a long Vimeo video on
 * /vimeo-downloader failed this way through the in-page proxy path).
 */
export function isOutOfMemory(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /array buffer allocation failed|out of memory|allocation size overflow|invalid array buffer length/i.test(
    error.message,
  )
}

/**
 * Where an in-page transfer the browser could not hold goes instead, or null: the tab
 * ran out of memory, or the device lost the finished file before it was saved.
 */
export function memoryHandoffUrl(
  error: unknown,
  source: { direct?: string; isAttachment?: boolean; proxied?: string },
  filename: string,
): string | null {
  const lost = isOutOfMemory(error) || failureCode(errorMessage(error)) === 'device'
  return lost ? handoffUrl(source, filename) : null
}

export function handoffUrl(
  source: { direct?: string; isAttachment?: boolean; proxied?: string },
  filename: string,
): string | null {
  if (source.isAttachment && source.direct) return source.direct
  // Only routes known to answer as a saved file. Anything else handed to a
  // navigation would open or play instead, which reads as a download that
  // silently never happened.
  if (source.proxied && SAVING_ROUTE.test(source.proxied)) {
    return asAttachment(source.proxied, filename)
  }
  return null
}
