'use client'

import dynamic from 'next/dynamic'
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Surface } from '@/components/Surface'
import {
  appReducer,
  initialState,
  isResolvingOrDownloading,
  MAIN_BUTTON_LABELS,
  mainButtonLabel,
  mayRevealRecent,
  emptyBoxDownload,
  transferNote,
  retryTarget,
  chipRetryLink,
  unsavedBarState,
  type AppMessage,
  type VideoMetadata,
} from '@/lib/appReducer'
import {
  CheckIcon,
  ChevronDownIcon,
  ClipboardIcon,
  ClockIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FacebookIcon,
  getImagePlaceholderBase64,
  InstagramIcon,
  MusicIcon,
  PlayIcon,
  SpinnerIcon,
  TikTokIcon,
  TrashIcon,
  TwitterXIcon,
  YouTubeIcon,
} from '@/components/icons'
import { InstallPrompt } from '@/components/InstallPrompt'
import { PastDueBanner } from '@/components/PastDueBanner'
import { PromoSlot } from '@/components/PromoSlot'
import { ProNudge } from '@/components/ProNudge'
import { MAX_BATCH_URLS, parseBatchInput, pastTheCap } from '@/lib/batchQueue'
import {
  attachedNudgeDue,
  attachedNudgeKind,
  recordResolve,
  thanksCount,
  useProSignals,
} from '@/lib/proSignals'
import {
  afterPaint,
  blurAfterPaint,
  formatDate,
  nowMs,
  useHasFinePointer,
  motionScrollBehavior,
  useHydrated,
  useIsIOSLike,
} from '@/lib/clientEnv'
import { persistPrefs, setFormat, setKeepWatermarks, setQuality, usePrefs } from '@/lib/prefs'
import { PASTE_INPUT_ID } from '@/lib/featureCard'
import { createFailureStreak } from '@/lib/failureStreak'
import {
  clipboardReadDenied,
  emptySubmitReadsClipboard,
  pasteDeniedKey,
} from '@/lib/pasteChip'
import { buildDownloadFilename, formatBytes } from '@/lib/filename'
import { parseYouTubeId } from '@/lib/validator'
import { ThumbnailButton } from '@/components/ThumbnailButton'
import { ShareButton } from '@/components/ShareButton'
import { AudioPreview } from '@/components/AudioPreview'
import {
  audioPreviewLabel,
  shouldOfferAudioPreview,
} from '@/lib/audioPreview'
import { namedAuthor } from '@/lib/byline'
import { embedNotice, embedSite } from '@/lib/embedNotice'
import Link from '@/components/IntentLink'
import { CopyLinkButton } from '@/components/CopyLinkButton'
import { d, dKnown, useDeepWords } from '@/lib/i18nDeep'
import { failureLine, failureRetry, failureTitle, offersVideoInstead, saveFailure } from '@/lib/errorMessages'
import { useLocale, useT, useLocalePath } from '@/lib/i18nStore'
import {
  clearPlatformQuality,
  effectiveQuality,
  getStoredQualityMap,
  rememberPlatformQuality,
  removeQuality,
  type QualityMap,
} from '@/lib/platformQuality'
import {
  clearPlatformFormat,
  effectiveFormat,
  getStoredFormatMap,
  rememberPlatformFormat,
  removeFormat,
  type FormatMap,
} from '@/lib/platformFormat'
import { detectPlatform, extractLink, linkTokens, linksIn, type SupportedPlatform } from '@/lib/validator'
import {
  beginDownload,
  contentProps,
  trackBatchFinished,
  trackBatchStarted,
  trackCaughtError,
  trackFeatureUsed,
  trackLinkRejected,
  trackRetryClicked,
  trackShared,
  type LinkSource,
} from '@/lib/analytics'
import { narrationKey, resolveNarration } from '@/lib/resolveNarration'
import {
  MISSES_SHOWN,
  missesHeading,
  missesRetryLabel,
  shortLink,
} from '@/lib/missedLinks'
import { resolve } from '@/lib/resolve'
import { resolveTikTokInBrowser } from '@/lib/tikwmClient'
import { wantsTikwmFallback } from '@/lib/tunnelFallback'
import {
  getProgressSnapshot,
  reportProgress,
  worthHandingOff,
} from '@/lib/downloadProgress'
import { handoffUrl, isOutOfMemory, memoryHandoffUrl } from '@/lib/directSave'
import { fetchMedia, fetchOk, isPlaylistUrl, okOrThrow, soundOf } from '@/lib/mediaFetch'
import { guardClean } from '@/lib/cleanGuard'
import { arrivalQuestion, dropSent, noteDelivered, useSent } from '@/lib/batchDelivery'
import { startBrowserDownload } from '@/lib/browserDownload'
import { TransferButton, TransferStatus } from '@/components/TransferProgress'
import {
  useAudioTags,
  useAutoSave,
  useClipboardWatch,
  useWatermarkRemoval,
  useFilenameTemplate,
  useProToken,
  useSaveBoth,
  useCanRunQueue,
  useTier,
} from '@/lib/entitlements'
import {
  addHistory,
  clearHistory,
  exportHistory,
  getHistorySnapshot,
  getHistoryServerSnapshot,
  importHistory,
  isLeftToSave,
  unmarkSaved,
  removeHistory,
  setHistoryThumbnail,
  subscribeHistory,
  type HistoryEntry,
} from '@/lib/history'
import { rememberRecentHeight } from '@/lib/recentReserve'
import { saveBlob, saveMedia } from '@/lib/blobSaver'
import { isStaleLinkError, isTransientError, withRetry } from '@/lib/retry'
import { endsTheRun, galleryFailure, gallerySaveOutcome, imageSaveStep } from '@/lib/imageSaves'
import { canShareFile, fileFromBlob, shareFile } from '@/lib/shareFile'
import { audioTagsFor } from '@/lib/audioTags'
import { slideshowRenderOffered } from '@/lib/nativeMedia'
import { bytesFromDataUrl, tagMp3 } from '@/lib/id3'
import {
  forgetSaved,
  getSavedServerSnapshot,
  getSavedSnapshot,
  noteShareFailed,
  rememberSaved,
  subscribeSaved,
} from '@/lib/lastSaved'
import { autoSaveTarget } from '@/lib/autoSave'
import { clipboardDecision } from '@/lib/clipboardWatch'
import { savedAgo, savedBeforeOpening } from '@/lib/savedAgo'
import { carriesText, droppedLink, isEditableTarget } from '@/lib/linkDrop'
import { linkAdvice, type LinkAdvice } from '@/lib/linkAdvice'
import {
  requestBatchLinks,
  requestCollectionImport,
  usePendingBatchLinks,
  usePendingCollectionImport,
} from '@/lib/batchHandoff'
import { previewAspectRatio } from '@/lib/previewAspect'

// Pull the first http(s) URL out of arbitrary shared text. Android's share sheet
// often hands a link inside `text` wrapped in a caption ("check this out <url>"),
// so we scan for the first URL token rather than assume the whole string is one.
function extractFirstUrl(s: string): string | null {
  if (!s) return null
  return linkTokens(s)[0] ?? null
}

// How big a body we're willing to hold in memory to show a percentage. Past
// this we hand the file to the browser's own download manager instead, which
// streams to disk at no memory cost — a 300 MB blob is a tab crash on mobile.
// Cover art written into an MP3's tags. 640px is what a phone's lock screen
// and a car head unit actually display; larger only inflates every file.
const COVER_ART_PX = 640
const COVER_ART_QUALITY = 0.82

const MAX_IN_MEMORY_DOWNLOAD_BYTES = 80 * 1024 * 1024

// A transfer we project to take longer than this also goes to the download
// manager. Reading it ourselves is what buys the percentage, but it costs the
// two things the browser's own downloader gives for free: bytes landing on disk
// as they arrive, and a transfer that survives leaving the page. For a couple of
// minutes that trade is worth it; for a 40-minute one it is not — and a slow
// public tunnel instance can easily make a long video that.
const MAX_STREAM_SECONDS = 120

/**
 * How many refused clipboard reads before the watcher stops asking.
 *
 * Firefox refuses `clipboard-read` outright and Safari wants a gesture, so a
 * rejection is the ordinary case on two engines out of three. Retrying on every
 * tab focus for the rest of the session would be noise nobody can act on.
 */
const CLIPBOARD_DENIAL_LIMIT = 3

// Don't judge the rate off the first few chunks — TLS ramp-up and the
// instance's own startup make the opening seconds unrepresentative.
const RATE_SAMPLE_AFTER_MS = 5000

// Total size of a response body, in bytes, or 0 when it can't be known.
//
// Cobalt tunnels are chunked and send no Content-Length at all; they publish
// `estimated-content-length` instead and expose it via CORS. Our own media
// proxy re-emits that as `x-estimated-content-length` when the upstream had
// nothing better. An estimate is fine here: the percentage is clamped to 99
// until the stream actually ends.
function responseSize(response: Response): number {
  const headers = response.headers
  const declared =
    headers.get('content-length') ||
    headers.get('estimated-content-length') ||
    headers.get('x-estimated-content-length')
  return Number(declared) || 0
}

// Stream a download response, reporting progress as it lands. Emits a 0–100
// percentage when the response declares a size; otherwise emits null
// (indeterminate) and lets the browser buffer. Buffering the chunks here is no
// heavier than response.blob(), which also holds the whole body in memory — it
// just lets us surface a real progress bar on big mobile downloads.
async function streamToBlob(
  response: Response,
  onProgress: (pct: number | null) => void,
  bail?: (received: number, total: number, elapsedMs: number) => boolean,
): Promise<Blob> {
  const total = responseSize(response)
  const type = response.headers.get('content-type') || ''
  if (!response.body || !total) {
    onProgress(null)
    const blob = await response.blob()
    onProgress(100)
    return blob
  }
  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  const startedAt = nowMs()
  let received = 0
  onProgress(0)
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        chunks.push(value)
        received += value.length
        onProgress(Math.min(99, Math.round((received / total) * 100)))
        // The MB/rate readout rides a module store rather than the reducer —
        // see lib/downloadProgress. Cleared in finally, never throttled there.
        reportProgress({ received, total, startedAt })
        if (bail?.(received, total, nowMs() - startedAt)) {
          await reader.cancel().catch(() => {})
          throw new StreamBailout()
        }
      }
    }
    onProgress(100)
    return new Blob(chunks, type ? { type } : undefined)
  } finally {
    reportProgress(null)
  }
}

/** Thrown by `streamToBlob` when its `bail` predicate asks it to stop. */
class StreamBailout extends Error {}

/**
 * Anything thrown by a fetch/stream the visitor (or unmount) aborted, in the
 * two shapes JS produces. A cancel is user intent, not site failure — it must
 * never retry (withRetry would, given half a chance) and never render as a red
 * banner.
 */
function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

/**
 * Fetch a media URL into a blob, retrying transient failures.
 *
 * The first tap after a cold PWA open often loses the race to the radio or
 * hits a one-shot upstream 5xx; without a retry that surfaces as the red
 * "Failed to download" banner and the visitor has to press again. Non-2xx
 * answers carry their status so `isTransientError` can tell a definitive
 * 404/private post (fail fast) from a flaky 429/5xx (worth one more try).
 * An aborted transfer (`signal`) is deliberately not retryable: the caller
 * asked for it to stop.
 */
async function fetchMediaBlob(
  url: string,
  onProgress: (pct: number | null) => void,
  signal?: AbortSignal,
  soundOnly = false,
): Promise<Blob> {
  return withRetry(
    async () => {
      // A playlist is read and joined piece by piece and reports its own progress.
      if (isPlaylistUrl(url)) return (await fetchMedia(url, { signal }, onProgress, soundOnly)).blob()
      return streamToBlob(await fetchOk(url, { signal }), onProgress)
    },
    {
      retries: 2,
      isRetryable: (e) => !isAbortError(e) && isTransientError(e),
    },
  )
}

/**
 * True once the measured rate says this transfer won't finish in a reasonable
 * time. Waits for a stable sample before judging.
 */
function isTooSlowToStream(
  received: number,
  total: number,
  elapsedMs: number,
): boolean {
  if (elapsedMs < RATE_SAMPLE_AFTER_MS || received === 0) return false
  const projectedMs = (elapsedMs / received) * total
  return projectedMs > MAX_STREAM_SECONDS * 1000
}

// isResolvingOrDownloading now lives in lib/appReducer, next to the typed
// AppMessage kind - the banner's retry offer needs the same predicate the
// promo slot does, and one copy keeps them from drifting apart.

// Capture a self-contained snapshot of a thumbnail. Loads the image through our
// same-origin /api/image proxy (which sets CORS + the right Referer for
// hotlink-gated CDNs), downscales it onto a canvas, and returns a JPEG data URL.
// Storing the pixels means Recent thumbnails never go blank later when a signed
// CDN URL expires or blocks hotlinking.
// Returns '' on any failure so the caller can fall back to a platform tile.
//
// Two callers at two sizes: a ~96px tile for the Recent list, and cover art for
// an MP3's tags. Re-encoding through the canvas is what makes the second one
// possible at all — thumbnails arrive as WebP as often as JPEG, and an ID3
// picture frame has to declare one type and mean it.
async function snapshotImage(
  srcUrl: string,
  max = 96,
  quality = 0.72,
): Promise<string> {
  if (!srcUrl || typeof document === 'undefined') return ''
  const src = srcUrl.startsWith('/')
    ? srcUrl
    : `/api/image?url=${encodeURIComponent(srcUrl)}`
  return new Promise((resolve) => {
    const img = document.createElement('img')
    img.crossOrigin = 'anonymous'
    const timer = window.setTimeout(() => resolve(''), 8000)
    img.onload = () => {
      window.clearTimeout(timer)
      try {
        const scale =
          Math.min(max / img.naturalWidth, max / img.naturalHeight, 1) || 1
        const w = Math.max(1, Math.round(img.naturalWidth * scale))
        const h = Math.max(1, Math.round(img.naturalHeight * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve('')
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', quality))
      } catch {
        resolve('') // tainted canvas / decode failure — fall back to a tile
      }
    }
    img.onerror = () => {
      window.clearTimeout(timer)
      resolve('')
    }
    img.src = src
  })
}

// Capture a persistent thumbnail for the Recent list. Tries the client canvas
// snapshot first (compact, downscaled), and falls back to the server /api/thumb
// route when the canvas path fails — an old browser that taints the canvas, a
// decode error, or a CDN the browser can't send the right Referer to. Either
// way the returned value is a self-contained data URL, so the Recent thumbnail
// survives the source URL expiring. Returns '' when nothing worked (→ tile).
async function captureThumbnail(srcUrl: string): Promise<string> {
  if (!srcUrl) return ''
  const snap = await snapshotImage(srcUrl)
  if (snap) return snap
  // Server fallback needs the original remote URL, not our proxy wrapper.
  const proxyPrefix = '/api/image?url='
  const raw = srcUrl.startsWith(proxyPrefix)
    ? decodeURIComponent(srcUrl.slice(proxyPrefix.length))
    : srcUrl
  if (!/^https?:\/\//i.test(raw)) return ''
  try {
    const res = await fetch(`/api/thumb?url=${encodeURIComponent(raw)}`)
    if (res.ok) {
      const data = (await res.json()) as { dataUrl?: string | null }
      if (typeof data?.dataUrl === 'string' && data.dataUrl) return data.dataUrl
    }
  } catch {
    // network/parse failure — fall through to the tile.
  }
  return ''
}

/**
 * Which URL (if any) to hand to the browser's download manager after a direct
 * stream didn't finish.
 *
 * The manager needs a URL that downloads rather than displays, i.e. one served
 * as an attachment:
 *   - a cobalt tunnel already is one, so it can be used as-is;
 *   - a raw CDN URL is not, but our own proxy re-serves it with the right
 *     disposition — worth the egress only when the alternative is holding a
 *     very large file in a tab's memory.
 * An ordinary failure returns null: retrying through the proxy in-page is
 * better there, because it keeps the progress bar.
 */
function downloadManagerUrl(
  outcome: DirectDownloadOutcome,
  directUrl: string,
  isAttachment: boolean | undefined,
  proxiedUrl: string,
  filename: string,
): string | null {
  if (isAttachment) return directUrl
  // In its saving form: the bare proxy URL answers inline, and a hidden
  // iframe handed that plays the clip unseen instead of downloading it.
  if (outcome === 'too-big') return handoffUrl({ proxied: proxiedUrl }, filename)
  return null
}

/**
 * The links in Recent that were resolved but never saved.
 *
 * Only meaningful because the list now records the difference. It is a job the
 * queue takes in one tap; with today's free run used it is the clearest possible
 * statement of what the queue is for, at the moment they can see the pile.
 */
function UnsavedRow({ urls }: { urls: string[] }) {
  const t = useT()
  const to = useLocalePath()
  const canRun = useCanRunQueue()
  const label = t('unsavedCount', { count: urls.length })

  return (
    <div className='mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] py-1.5 pe-1.5 ps-3'>
      <span className='min-w-0 flex-1 basis-28 text-xs tabular-nums text-white/65'>
        {label}
        {/* Said before the press, because the press is what uses the run. */}
        {canRun && (
          <span data-free-only className='block text-white/50'>
            {t('freeOnceADay')}
          </span>
        )}
      </span>
      {canRun ? (
        <button
          type='button'
          onClick={() => {
            trackFeatureUsed('send_to_queue', { action: 'links', count: urls.length })
            requestBatchLinks(urls)
          }}
          className='btn-ghost btn-press ms-auto flex min-h-9 flex-wrap items-center justify-center gap-1.5 rounded-lg px-[min(0.75rem,3vw)] py-1.5 text-center text-xs font-semibold sm:shrink-0 sm:flex-nowrap sm:whitespace-nowrap'
        >
          <DownloadIcon className='h-3.5 w-3.5 shrink-0' aria-hidden />
          {t('unsavedGetAll')}
        </button>
      ) : (
        <Link
          href={to('/pro')}
          data-pro-cta='result_card'
          className='ms-auto rounded-md px-1.5 py-0.5 text-[11px] text-cyan-300/80 underline-offset-4 transition-colors hover:text-cyan-200 hover:underline'
        >
          {t('unsavedOffer')}
        </Link>
      )}
    </div>
  )
}

/**
 * What to offer somebody who pasted a playlist, board or subreddit.
 *
 * A supporter gets the thing itself: the link goes to the batch queue, which
 * expands it into rows. Everybody else gets told that is what it would do,
 * because this is the one moment where the feature and the need are the same
 * shape — the visitor is holding a collection and the queue is the answer to
 * holding a collection. Making that case anywhere else is advertising; making
 * it here is help.
 */
function CollectionAction({
  url,
  onHandOff,
}: {
  url: string
  onHandOff: () => void
}) {
  useDeepWords()
  const to = useLocalePath()
  const tier = useTier()

  if (tier !== 'pro') {
    return (
      <Link
        href={to('/pro')}
        data-pro-cta='home'
        className='card-hover shrink-0 self-start rounded-xl border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-200 sm:self-auto'
      >
        {d('Supporters can queue it →')}
      </Link>
    )
  }

  return (
    <button
      type='button'
      onClick={() => {
        trackFeatureUsed('send_to_queue', { action: 'collection' })
        requestCollectionImport(url)
        onHandOff()
      }}
      className='btn-grad btn-press shrink-0 self-start rounded-xl px-3 py-2 text-xs font-semibold sm:self-auto'
    >
      {d('Send it to the queue')}
    </button>
  )
}

/**
 * The paste bar's ring colour.
 *
 * One token, three reasons to light it: an invalid link (red), a link being
 * dragged over the page (cyan, lit now), and focus (cyan, lit on
 * `focus-within`). Dragging borrows the focus ring rather than introducing a
 * drop overlay, because a link arriving and the caret arriving mean the same
 * thing to the visitor: this is where it goes.
 */
function pasteBarAccent(hasError: boolean, dragging: boolean): string {
  if (hasError) return '[--surface-line:rgba(248,113,113,0.6)]'
  if (dragging) return '[--surface-line:rgba(34,211,238,0.6)]'
  return 'focus-within:[--surface-line:rgba(34,211,238,0.6)]'
}

/** One checkbox for both tiers: the marker attribute decides which copy shows before hydration. */
function WatermarkToggle({
  checked,
  onToggle,
  label,
  ...marker
}: {
  checked: boolean
  onToggle: (on: boolean) => void
  label: string
  'data-pro-only'?: boolean
  'data-free-only'?: boolean
}) {
  return (
    <label
      {...marker}
      className='mx-auto mt-2 flex min-h-9 w-fit cursor-pointer items-center gap-2 text-xs text-white/65 transition-colors hover:text-white'
    >
      <input
        type='checkbox'
        data-watermark-toggle
        checked={checked}
        onChange={(event) => onToggle(event.target.checked)}
        className='h-4 w-4 shrink-0 accent-cyan-400'
      />
      {label}
    </label>
  )
}

/** Whatever a rejected promise turned out to be carrying. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : ''
}

/**
 * Whether the browser is certain there is no connection.
 *
 * Only ever asked in the negative: `navigator.onLine === true` means an
 * interface is up, which a captive portal and a dead uplink both satisfy.
 */
function browserIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/**
 * One banner message from a raw failure — the four copies of this that had
 * drifted apart across two handlers, plus the connection check none of them
 * made. `repeats` is how many times in a row this link has failed: from the
 * second, a failure retrying cannot fix says so and stops offering the retry.
 */
function explain(raw: string | undefined, url?: string, repeats = 1): AppMessage {
  const context = { online: !browserIsOffline() }
  return {
    kind: 'error',
    text: failureLine(raw, url, context, repeats),
    retry: failureRetry(raw, url, context, repeats),
    videoInstead: offersVideoInstead(raw),
  }
}

/**
 * The line under the player.
 *
 * Vimeo and Dailymotion only get here with nothing to save. For YouTube there
 * are three outcomes, not two. The middle one is new and is the whole reason this
 * is a function rather than an inline ternary: YouTube now bot-blocks video
 * extraction from datacenter addresses for most videos, but its iPhone client
 * still hands over the audio track — so the common result is an embed you
 * cannot save as video and CAN save as an MP3. Telling that visitor "direct
 * download isn't available" would be pointing away from the working button
 * sitting right underneath.
 */
function embedCaption(embedUrl: string | undefined, hasVideo: boolean, hasAudio: boolean): string {
  const site = embedSite(embedUrl)
  if (site !== 'YouTube') {
    return d('{site} only streams this video, so there is no file to save. You can watch it here.', { site })
  }
  if (hasVideo) return d('Preview via YouTube — use the buttons below to download.')
  if (hasAudio) {
    return d('Playing via YouTube. The video itself can’t be saved from here, but the audio can — grab the MP3 below.')
  }
  return d('Playing via YouTube — direct download isn’t available for this video.')
}

// Save an already-fetched body under our own filename: shared helper
// (src/lib/blobSaver.ts), same technique this file used to hand-roll.

// Pull a tunnel download through fetch() so we can report real progress, then
// save it. The bytes still go browser→instance directly — the point of the
// direct path is keeping them out of our Worker, and this preserves that; it
// only replaces the hidden-iframe navigation (which is unobservable) with a
// stream we can measure. Cobalt tunnels send `Access-Control-Allow-Origin: *`,
// so the read is allowed.
//
// Why three outcomes rather than a boolean: the right fallback differs. A body
// too big (or too slow) to hold in memory should go to the browser's download
// manager, which streams to disk; an outright failure should be retried through
// the proxy, which can still show a progress bar. Giving up costs only the bytes
// read so far — these URLs can all be opened again.
/** Loaded on the first download only: it carries a video muxer. */
const loadVideoCleaner = () => import('@/lib/watermarkVideo')

type DirectDownloadOutcome = 'saved' | 'too-big' | 'failed'

async function downloadDirectWithProgress(
  url: string,
  filename: string,
  onProgress: (pct: number | null) => void,
  // What to do with the finished bytes. Defaulted rather than required so the
  // only reason to pass it is the one the component has: it also wants to keep
  // the file around for the share sheet, and to write tags into an MP3 — which
  // is why this is awaited and its result ignored.
  deliver: (blob: Blob, filename: string) => unknown = saveMedia,
  signal?: AbortSignal,
): Promise<DirectDownloadOutcome> {
  let oversize = false
  try {
    // Referrer stripped: a cross-origin fetch always carries ours, and some
    // origins answer a stranger's referrer with a stub file instead of the
    // real one — worse than failing, because it would save as a success. With
    // no referrer such an origin also sends no CORS header, so the read fails
    // and the caller falls through to the navigation handoff, which gets the
    // full file. Cobalt tunnels ignore the referrer either way.
    const response = await fetch(url, { referrerPolicy: 'no-referrer', signal })
    if (!response.ok || !response.body) return 'failed'
    if (responseSize(response) > MAX_IN_MEMORY_DOWNLOAD_BYTES) {
      await response.body.cancel().catch(() => {})
      return 'too-big'
    }
    const blob = await streamToBlob(response, onProgress, (...args) => {
      const slow = isTooSlowToStream(...args)
      if (slow) oversize = true
      return slow
    })
    await deliver(blob, filename)
    return 'saved'
  } catch (error) {
    // Cross-origin block, an expired URL, a dropped connection, our own
    // bailout on a slow transfer, or a tab out of memory — only the last two
    // want the download manager; the bailout flagged itself on the way out.
    return oversize || isOutOfMemory(error) ? 'too-big' : 'failed'
  }
}

/**
 * A phone-width screen, where an auto-opened preview stands between the
 * download buttons and everything under the result. Read at resolve time:
 * it only decides the preview's starting state.
 */
function isCompactViewport(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
}

/** A banner that confirms something finished, as opposed to an error or a status. */
function isDoneMessage(message: AppMessage | null): boolean {
  return message?.kind === 'success' || message?.kind === 'saved'
}

/**
 * The status banner's text. Messages dispatched inside this component were
 * already localized at their call sites; the reducer sets one English
 * constant of its own ('Content processed successfully!'), which is mapped
 * here rather than by threading a locale through the pure reducer.
 */
function displayMessage(t: (key: Parameters<ReturnType<typeof useT>>[0]) => string, message: AppMessage): string {
  if (message.text === 'Content processed successfully!') return t('msgProcessed')
  return message.text
}

const PLATFORM_DISPLAY: Record<string, string> = {
  tiktok: 'TikTok',
  twitter: 'X',
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  pinterest: 'Pinterest',
  reddit: 'Reddit',
  threads: 'Threads',
  snapchat: 'Snapchat',
  twitch: 'Twitch',
  vimeo: 'Vimeo',
  soundcloud: 'SoundCloud',
  dailymotion: 'Dailymotion',
  linkedin: 'LinkedIn',
  // Any other host. Recent titles read "Web video" rather than falling back to
  // "Saved link", so the list stays content-shaped for long-tail saves too.
  generic: 'Web',
}

// Never store a raw URL or "Untitled" as a Recent title — fall back to a clean
// "<Platform> video" label so the list reads like content, not plumbing.
function friendlyTitle(rawTitle: string | undefined, platform?: string): string {
  const t = (rawTitle || '').trim()
  if (t && !/^https?:\/\//i.test(t) && !/^untitled$/i.test(t)) return t
  const name = platform ? PLATFORM_DISPLAY[platform] : ''
  return name ? `${name} video` : 'Saved link'
}

// Branded fallback tile for a Recent entry with no usable snapshot. IG/FB/YT
// icons are full-colour badges that fill the tile; the rest render as a glyph on
// a neutral chip.
function PlatformTile({ platform }: { platform?: HistoryEntry['platform'] }) {
  const badges: Partial<
    Record<string, React.ComponentType<{ className?: string }>>
  > = {
    instagram: InstagramIcon,
    facebook: FacebookIcon,
    youtube: YouTubeIcon,
  }
  const glyphs: Partial<
    Record<string, React.ComponentType<{ className?: string }>>
  > = {
    tiktok: TikTokIcon,
    twitter: TwitterXIcon,
  }
  const Badge = platform ? badges[platform] : undefined
  if (Badge) return <Badge className='h-full w-full' />
  const Glyph = (platform && glyphs[platform]) || ExternalLinkIcon
  return (
    <span className='flex h-full w-full items-center justify-center bg-white/[0.06] text-white/55'>
      <Glyph className='h-4 w-4' />
    </span>
  )
}

// The lightbox is the ONLY component that genuinely needs the motion library
// (drag/swipe + AnimatePresence). It's buried deep behind "Show images" → tap a
// thumbnail, so it is never in the critical path. Lazy-loading it splits the
// ~69KB motion chunk out of the initial bundle — it only downloads the first
// time a user actually opens a carousel image. A cheap inline placeholder keeps
// the layout stable while the chunk streams in.
const ImageLightbox = dynamic(
  () => import('@/components/ImageLightbox').then((m) => m.ImageLightbox),
  {
    ssr: false,
    loading: () => null,
  },
)

// The largest thing this file imports, so it downloads only once it is opened.
const BatchPanel = dynamic(
  () => import('@/components/BatchPanel').then((m) => m.BatchPanel),
  { ssr: false, loading: () => null },
)

/**
 * The batch queue's place on the page: a one-line bar until it is wanted.
 *
 * The full panel is a lazy chunk, so it can only appear after the JS lands, and
 * its height depends on wrapped, translated text that also arrives late; held
 * open on load it pushed everything below it down on every supporter's refresh.
 * The bar is in the static HTML, one fixed-height line, so it is there from the
 * first paint and never moves anything. Everyone sees it: supporters run the
 * queue any time, everybody else once a day. The panel opens on a press, or when
 * Recent or the paste bar hands it links — both the visitor's own action.
 */
function BatchSlot() {
  // For arrivalQuestion only: what shows at first paint is in t().
  useDeepWords()
  const t = useT()
  const canRun = useCanRunQueue()
  const pendingLinks = usePendingBatchLinks()
  const pendingImport = usePendingCollectionImport()
  const sent = useSent()
  const [open, setOpen] = useState(false)
  if (!open && (pendingLinks !== null || pendingImport !== null)) setOpen(true)

  if (open) return <BatchPanel />
  return (
    <button
      type='button'
      id='batch'
      onClick={() => setOpen(true)}
      aria-expanded={false}
      className='card-hover btn-press mt-4 flex min-h-12 w-full scroll-mt-24 flex-wrap items-center gap-x-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-[min(1rem,5vw)] py-2.5 text-start'
    >
      <span className='flex min-w-0 flex-1 basis-28 flex-col gap-x-3 sm:flex-row sm:items-center'>
        <span className='shrink-0 text-sm font-semibold text-white/85'>{t('batchTitle')}</span>
        <span className='min-w-0 flex-1 text-xs text-balance text-white/50'>
          {/* The same slot asks about files sent on an earlier visit. */}
          {sent.length > 0 ? (
            arrivalQuestion(sent.length)
          ) : (
            <>
              <span data-pro-only>{t('batchHint', { max: MAX_BATCH_URLS })}</span>
              {/* Both in one cell, so the bar is as tall as the longer one: which
                  one is true is only known after the page has painted. */}
              <span data-free-only className='grid *:[grid-area:1/1]'>
                <span className={canRun ? '' : 'invisible'}>
                  {t('batchHintFree', { max: MAX_BATCH_URLS })}
                </span>
                <span className={canRun ? 'invisible' : ''}>{t('batchFreeUsed')}</span>
              </span>
            </>
          )}
        </span>
      </span>
      <ChevronDownIcon className='ms-auto h-4 w-4 shrink-0 text-white/50' aria-hidden />
    </button>
  )
}

// YouTube results only; everything else never renders it.
const SubtitlePicker = dynamic(
  () => import('@/components/SubtitlePicker').then((m) => m.SubtitlePicker),
  { ssr: false, loading: () => null },
)

// Shown the instant "Download" is hit, filling the results column with a
// shaped placeholder so the card doesn't pop in cold ~1.5s later. Its outline
// matches the real result (thumbnail + title, a toggle, a tile grid, and the
// two download buttons) so the swap to real content reads as fill-in, not a
// late appearance.
/**
 * The line above the skeleton, saying what the wait is for.
 *
 * A pulsing shape says "something is happening" and nothing else, which is not
 * the question somebody has at eight seconds. The wording lives in
 * lib/resolveNarration, where the rule that every line has to be *true* is
 * written down; all this does is keep time.
 *
 * One second is the whole resolution needed — the copy changes twice in the
 * life of a resolve — and the interval dies with the component, so it never
 * outlives the wait it is describing.
 */
function ResolveNarration({
  platform,
}: {
  platform: SupportedPlatform | null
}) {
  const [elapsed, setElapsed] = useState(0)
  const locale = useLocale()
  const t = useT()
  useEffect(() => {
    const startedAt = nowMs()
    const timer = window.setInterval(() => setElapsed(nowMs() - startedAt), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <p
      role='status'
      aria-live='polite'
      className='animate-fade-in-up text-center text-xs text-white/60'
    >
      {locale === 'en'
        ? resolveNarration(platform, elapsed)
        : t(narrationKey(elapsed))}
    </p>
  )
}

/**
 * Mounts its children one frame late, so the tap that caused them paints its own
 * feedback first. On a mid-range phone the skeleton was about a third of the wait
 * between tapping Download and seeing the button react.
 *
 * `now` skips the wait. Use it when the children take the place of something on
 * screen: a frame with neither collapses the page and throws it back.
 */
function AfterPaint({ now, children }: { now: boolean; children: React.ReactNode }) {
  const [painted, setPainted] = useState(now)
  useEffect(() => afterPaint(() => setPainted(true)), [])
  return painted ? children : null
}

// One pulse on the wrapper, not one per block: they always pulsed in step, so it
// looks the same, and a phone draws one layer instead of thirteen.
function ResultsSkeleton() {
  return (
    <Surface aria-hidden elevation='raised' className='animate-fade-in-up p-[min(1rem,5vw)]'>
      <div className='animate-pulse space-y-4 motion-reduce:animate-none'>
        <div className='flex items-start gap-3'>
          <div className='h-16 w-16 shrink-0 rounded-lg bg-white/[0.07] md:h-20 md:w-20' />
          <div className='flex-1 space-y-2 pt-1'>
            <div className='h-4 w-3/4 rounded bg-white/[0.07]' />
            <div className='h-3 w-2/5 rounded bg-white/[0.06]' />
            <div className='h-3 w-1/4 rounded bg-white/[0.05]' />
          </div>
        </div>
        <div className='h-11 w-full rounded-xl bg-white/[0.05]' />
        <div className='grid grid-cols-3 gap-3'>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className='aspect-square rounded-xl bg-white/[0.05]' />
          ))}
        </div>
        <div className='grid grid-cols-2 gap-3'>
          <div className='h-11 rounded-xl bg-white/[0.06]' />
          <div className='h-11 rounded-xl bg-white/[0.05]' />
        </div>
      </div>
    </Surface>
  )
}

/**
 * A gallery tile that fails to load, once.
 *
 * These are signed CDN URLs behind our own proxy, and a carousel asks for every
 * one of them at the same moment — a post whose slides load individually can
 * still drop two of them to a throttle. Observed live: three slides requested
 * together, one arrived, and the other two sat as grey placeholders while the
 * exact same URLs answered 200 a second later.
 *
 * So the first failure is retried once with a cache-busting parameter, and only
 * the second falls back. A clip falls back to a plain dark tile rather than the
 * picture placeholder, which would put a "no image" graphic under a play badge.
 */
function retryThumbnailOnce(kind?: 'image' | 'video') {
  return (event: React.SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget
    if (img.dataset.retried) {
      if (kind === 'video') img.style.visibility = 'hidden'
      else img.src = getImagePlaceholderBase64()
      return
    }
    img.dataset.retried = '1'
    const separator = img.src.includes('?') ? '&' : '?'
    img.src = `${img.src}${separator}r=1`
  }
}

export function DownloaderApp() {
  useDeepWords()
  const [state, dispatch] = useReducer(appReducer, initialState)
  const containerRef = useRef<HTMLDivElement>(null)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  /** What the watermark cleaner is doing with a video that has already arrived. */
  const [cleaning, setCleaning] = useState<'checking' | 'removing' | null>(null)
  // The loaded result thumbnail's size, keyed by its src: the preview box is
  // drawn at this shape so it never resizes (lib/previewAspect).
  const [thumbSize, setThumbSize] = useState<{ src: string; w: number; h: number } | null>(null)
  const [urlError, setUrlErrorText] = useState<string | null>(null)
  // Every failed attempt counts, even with the same words: pressing Download on
  // an empty box (or Paste on an empty clipboard) a second time used to set an
  // identical error, so nothing on screen moved and it read as a dead button
  // (PostHog dead clicks, 2026-11). The counter keys the message, which replays
  // its entrance, and the caret goes where the link belongs.
  const [urlErrorAttempt, setUrlErrorAttempt] = useState(0)
  // The Paste chip while the clipboard read is pending. On iOS that wait is the
  // system "Paste" bubble, often seconds; without a visible change the chip
  // read as dead (PostHog: 5 of 16 dead Paste clicks were reads still pending).
  const [pasting, setPasting] = useState(false)
  // A remembered clipboard denial (Chromium) makes the chip a dead button.
  const [pasteBlocked, setPasteBlocked] = useState(false)
  // Bumped by a fresh resolve; the effect below scrolls once the result has
  // committed. It used to wait a guessed 500 ms, which on a fast answer left
  // the card sitting below the fold for half a second before the page moved.
  const [resultScroll, setResultScroll] = useState(0)
  // Set when a result lands and kept with it: another quality, or a link opened in another tab,
  // must not add or remove the line on a card somebody is using.
  const [thanks, setThanks] = useState(0)
  useEffect(() => {
    if (resultScroll === 0) return
    const section = containerRef.current?.querySelector<HTMLElement>('.results-section')
    section?.scrollIntoView({ behavior: motionScrollBehavior(), block: 'start' })
    // Keyboard users: the next Tab lands on the card's buttons, not back in
    // the paste bar above it. The live region still announces the status.
    section?.focus({ preventScroll: true })
  }, [resultScroll])
  useEffect(() => {
    void clipboardReadDenied().then(setPasteBlocked)
  }, [])
  const setUrlError = (text: string | null) => {
    setUrlErrorText(text)
    if (text === null) return
    setUrlErrorAttempt((n) => n + 1)
  }
  /**
   * What a pasted link turned out to be, when it turned out not to be a post.
   *
   * Held apart from `urlError` because it is not an error: nothing failed, the
   * link is fine, it just names a person or a playlist rather than a file. It
   * gets its own panel with the one action that helps, which for a collection
   * is the batch queue rather than a sentence.
   */
  const [pasteAdvice, setPasteAdvice] = useState<LinkAdvice | null>(null)
  /**
   * The file this visitor just saved, kept so it can be sent somewhere.
   *
   * On a phone, saving is only half of what somebody came to do — the other
   * half is putting the file in a chat. The share sheet does that, but only
   * from inside a live click: Safari's user activation expires in seconds, so
   * sharing at the end of a download is already too late. Holding the bytes
   * means the button that appears afterwards shares instantly, still inside
   * its own gesture.
   *
   * Lives in a module store rather than component state because the auto-save
   * effect starts a download on its own, and a `useState` written from there is
   * the cascading-render shape React's lint rule stops. See lib/lastSaved.
   */
  const lastSaved = useSyncExternalStore(
    subscribeSaved,
    getSavedSnapshot,
    getSavedServerSnapshot,
  )
  /**
   * The links from the last multi-link paste that did not resolve.
   *
   * They used to be dropped on the floor: the run reported "Saved 14 of 20"
   * and nothing else, which is a number somebody then has to turn back into
   * links by comparing it against a Recent list. Usually the answer is "the
   * two private ones", and that is only knowable if the links are shown.
   */
  const [batchMisses, setBatchMisses] = useState<string[]>([])
  /**
   * Drop the current result — the reducer's half and the held file with it.
   *
   * One function rather than the three bare dispatches this replaces: the held
   * bytes are as much a part of "the current result" as its title is, and
   * forgetting them in one of the three places would keep up to 80 MB alive for
   * the rest of the session and offer to share it from the next card.
   */
  const resetResult = useCallback(() => {
    dispatch({ type: 'RESET_DOWNLOAD_STATE' })
    forgetSaved()
    setBatchMisses([])
  }, [])
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (urlErrorAttempt > 0) inputRef.current?.focus()
  }, [urlErrorAttempt])
  const pasteBarRef = useRef<HTMLDivElement>(null)
  // Persisted in localStorage and mutated from several places, so it is read
  // from the history store rather than mirrored into component state — the
  // mutators below notify it and this re-renders. See lib/history.
  const history = useSyncExternalStore(
    subscribeHistory,
    getHistorySnapshot,
    getHistoryServerSnapshot,
  )
  const [showAllHistory, setShowAllHistory] = useState(false)
  // Sticky across visits, so they live in an external store that reads
  // localStorage on the first client render — see lib/prefs.
  const prefs = usePrefs()
  const { quality, format } = prefs
  // Batch progress while resolving a pasted list of links; null when idle.
  const [batch, setBatch] = useState<{
    done: number
    total: number
    saved: number
  } | null>(null)
  // Which rendition the result-card re-pick is currently fetching (null = idle).
  const [repicking, setRepicking] = useState<'hd' | 'sd' | 'audio' | null>(null)
  // How many links are sitting in the field right now. The same parser the
  // batch runner uses, so "two links" here means exactly what it will mean when
  // Download is pressed — and memoised because this runs on every keystroke.
  const pastedLinks = useMemo(() => parseBatchInput(state.url).length, [state.url])

  const [historyQuery, setHistoryQuery] = useState('')
  // Recent search filter. Client-side over at most 30 rows; empty query means
  // "everything", so the ordinary Recent flow is untouched.
  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase()
    if (!q) return history
    return history.filter((h) =>
      [h.title, h.url, h.author].some((v) => (v ?? '').toLowerCase().includes(q)),
    )
  }, [history, historyQuery])
  // What the list actually renders. Collapsed shows the five most recent;
  // "View all" and any active filter both show the filtered set — a filter
  // that only searched the visible five would be a filter in name only.
  const visibleHistory = useMemo(
    () =>
      showAllHistory || historyQuery.trim()
        ? filteredHistory
        : history.slice(0, 5),
    [filteredHistory, history, historyQuery, showAllHistory],
  )
  // Recent's first appearance waits for a calm moment (see mayRevealRecent);
  // once shown it stays, so a later save only grows a list already there.
  // Latched during render, React's "state from previous renders" pattern.
  const [recentRevealed, setRecentRevealed] = useState(false)
  const recentWanted = mayRevealRecent({
    historyCount: history.length,
    hasResult: state.videoMetadata !== null,
    url: state.url,
  })
  if (recentWanted && !recentRevealed) setRecentRevealed(true)
  if (history.length === 0 && recentRevealed) setRecentRevealed(false)
  const showRecent = history.length > 0 && (recentRevealed || recentWanted)
  // Recent is not in the static HTML (it lives in localStorage), so until
  // hydration an empty slot holds its last measured height; see recentReserve.
  const hydrated = useHydrated()
  // A list already stored at boot appears with the page instead of fading in on
  // every refresh. The fade is for a list that starts during this visit.
  const [recentFadesIn] = useState(
    () => typeof window === 'undefined' || getHistorySnapshot().length === 0,
  )
  const recentRef = useRef<HTMLDivElement>(null)
  // Only the collapsed list is measured: that is what the next visit boots into.
  const recentCollapsed = !showAllHistory && !historyQuery.trim()
  useEffect(() => {
    const el = recentRef.current
    if (!showRecent || !recentCollapsed || !el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() =>
      rememberRecentHeight(window.innerWidth, el.offsetHeight),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [showRecent, recentCollapsed])

  // iPhone/iPad Safari: downloads land in Files, not the camera roll, so we show
  // a one-line "save to Photos" hint on video results. Set once on mount.
  // Read straight from the browser rather than via an effect — see lib/clientEnv.
  const isIOS = useIsIOSLike()
  // A laptop, not a phone. Gates focus moves that would raise a keyboard.
  const finePointer = useHasFinePointer()
  const tapKeepsField = !finePointer && state.url.trim() !== ''
  const didInit = useRef(false)
  // Pro token, sent as X-Pro-Token so the server tries the operator's own
  // resolvers first for a subscriber's request — see lib/entitlements.
  const proToken = useProToken()
  // A supporter's saved-filename shape, or undefined for the built-in one.
  const filenameTemplate = useFilenameTemplate()
  // Whether a resolved link starts saving without a second tap.
  const tier = useTier()
  const autoSave = useAutoSave()
  // Free visitors tick it for the video in front of them; a supporter's choice is remembered.
  const [cleanThisVisit, setCleanThisVisit] = useState(false)
  const supporterCleans = useWatermarkRemoval()
  const removeWatermarks = tier === 'pro' ? supporterCleans : cleanThisVisit
  const cleaningLabel = cleaning
    ? d(cleaning === 'checking' ? 'Checking for a watermark…' : 'Removing watermark…')
    : undefined
  // Whether the card offers the video and the MP3 in one tap.
  const saveBothAllowed = useSaveBoth()
  // Whether a saved MP3 carries its title, artist and cover art.
  const tagAudio = useAudioTags()
  // Core-flow copy follows the chosen language (footer picker); deep copy —
  // hints, FAQ, legal — stays English by design. See lib/i18n.ts.
  const t = useT()
  // The per-day resolve count already lives in the pro-signal store — reused
  // to keep the attached Pro ask rare (attachedNudgeDue), not as a second
  // counter for the same behaviour.
  const { today: resolvesToday, freeRunUsed } = useProSignals()
  const canRunQueue = useCanRunQueue()
  // The same choice as a tag, for the Intl formatters that do their own wording.
  const locale = useLocale()
  // Bumped when a per-platform quality override changes, so the hint under
  // the quality toggle repaints (storage itself is not reactive). The map
  // snapshot lives in state; resolveOne reads storage fresh at call time.
  const [platformQualityMap, setPlatformQualityMap] = useState<QualityMap>(() =>
    typeof window === 'undefined' ? {} : getStoredQualityMap(),
  )
  // The same, for the video/MP3 choice. See lib/platformFormat.
  const [platformFormatMap, setPlatformFormatMap] = useState<FormatMap>(() =>
    typeof window === 'undefined' ? {} : getStoredFormatMap(),
  )

  // Thin aliases: the store already persists and notifies, so these exist only
  // to keep the call sites in this file reading the same as before.
  // Same-link failure count: the second identical failure stops offering a
  // futile retry. useState keeps one instance without a render-time ref read.
  const [failureStreak] = useState(createFailureStreak)
  const countFailure = (link: string) => failureStreak.count(link)

  const changeQuality = setQuality
  const changeFormat = setFormat
  const toggleWatermarks = (on: boolean) => {
    setKeepWatermarks(!on)
    void persistPrefs({ ...prefs, keepWatermarks: !on || undefined })
  }

  /**
   * The name every file saved from this card gets.
   *
   * Seven call sites repeated the same three metadata lookups, differing only
   * in the extension — so adding a supporter's filename template would have
   * meant remembering it seven times, and the one that got missed would have
   * quietly withheld the feature from someone paying for it. One function
   * knows the shape now; callers name the extension and nothing else.
   */
  const nameFile = useCallback(
    (ext: string, extra?: { index?: number; total?: number }) =>
      buildDownloadFilename({
        platform: state.videoMetadata?.platform,
        author: state.videoMetadata?.author,
        title: state.videoMetadata?.title,
        ext,
        template: filenameTemplate,
        ...extra,
      }),
    [
      filenameTemplate,
      state.videoMetadata?.platform,
      state.videoMetadata?.author,
      state.videoMetadata?.title,
    ],
  )

  // Resolve one link against the API. Shared by the single-link flow, batch
  // mode, and the result-card re-pick. `opts` overrides the current format/
  // quality prefs so the re-pick can request a different rendition without
  // waiting for a setState round-trip. Returns the parsed response (or throws
  // on network failure). The pipeline itself lives in lib/resolve so the batch
  // queue can run it without importing this component.
  const resolveOne = (
    target: string,
    opts?: {
      quality?: 'hd' | 'sd'
      format?: 'video' | 'audio'
      source?: LinkSource
    },
  ) =>
    resolve(target, {
      type: state.downloadType,
      source: opts?.source,
      // An explicit re-pick wins; otherwise a platform's remembered choice
      // (set by an earlier re-pick on that platform's result); otherwise the
      // global pref. Same three-step rule for both knobs — see
      // lib/platformMemory.
      quality:
        opts?.quality ??
        effectiveQuality(quality, detectPlatform(target) as SupportedPlatform, getStoredQualityMap()),
      format:
        opts?.format ??
        effectiveFormat(format, detectPlatform(target) as SupportedPlatform, getStoredFormatMap()),
      proToken,
    })

  // A signed media URL can die between the resolve and the Save tap (an
  // expired CDN signature answers 403/404/410), and fetching the same URL again
  // can never work. Resolve the same post once more and fetch the fresh link;
  // anything else, or a second failure, surfaces as before.
  const fetchFreshMediaBlob = async (
    url: string,
    kind: 'video' | 'audio',
    signal: AbortSignal,
  ): Promise<Blob> => {
    const onProgress = (p: number | null) =>
      dispatch({ type: 'SET_PROGRESS', payload: p })
    try {
      return await fetchMediaBlob(url, onProgress, signal, kind === 'audio')
    } catch (error) {
      const target = state.originalUrl
      if (isAbortError(error) || !isStaleLinkError(error) || !target) throw error
      const data = await resolveOne(target, { source: 'refresh' })
      const fresh = kind === 'audio' ? data.audioUrl : data.downloadUrl
      if (!data.success || !fresh || fresh === url) throw error
      return fetchMediaBlob(fresh, onProgress, signal, kind === 'audio')
    }
  }

  // Prepend the link to Recent at resolve time, then capture the thumbnail off
  // the main flow and fill it in. Waiting for the snapshot before writing the
  // row grew an already-visible Recent list a second after the result had
  // scrolled into place, pushing the result down a row (0.09 CLS on a phone).
  // Written in the same render as the result, the list settles where the
  // scroll lands and nothing moves later. The row always shows an image (even
  // after the source URL expires) once the snapshot lands.
  const rememberInHistory = async (
    target: string,
    // Optional because a resolve response is typed with `metadata?` — every
    // read below was already `meta?.…`, so undefined has always been handled.
    meta:
      | {
          title?: string
          author?: string
          platform?: HistoryEntry['platform']
          thumbnail?: string
        }
      | undefined,
  ) => {
    const fallback = meta?.thumbnail || ''
    addHistory({
      url: target,
      title: friendlyTitle(meta?.title, meta?.platform),
      author: meta?.author || '',
      platform: meta?.platform,
      thumbnail: fallback,
      ts: nowMs(),
    })
    try {
      const snap = await captureThumbnail(fallback)
      if (snap && snap !== fallback) setHistoryThumbnail(target, snap)
    } catch {
      // The row is already saved; a failed snapshot keeps its fallback image.
    }
  }

  // Re-resolve the current result at a different rendition (HD / Data saver /
  // MP3) without making the user re-paste. Keeps the card on screen (no reset),
  // updates the saved prefs so the top toggles stay in sync, and swaps in the
  // fresh result. `repicking` marks the pending chip so the control can show a
  // spinner and lock out double-taps.
  const reResolve = async (
    nextFormat: 'video' | 'audio',
    nextQuality: 'hd' | 'sd',
  ) => {
    const target = state.originalUrl
    if (!target || repicking) return
    // Persist the new prefs so the paste-bar toggles and next resolve match.
    if (nextFormat !== format) changeFormat(nextFormat)
    if (nextQuality !== quality) changeQuality(nextQuality)
    setRepicking(nextFormat === 'audio' ? 'audio' : nextQuality)
    setUrlError(null)
    try {
      const data = await resolveOne(target, {
        quality: nextQuality,
        format: nextFormat,
        source: 'repick',
      })
      trackFeatureUsed('quality_repick', {
        action: nextFormat === 'audio' ? 'audio' : nextQuality,
        outcome: data.success ? 'ok' : 'failed',
      })
      if (data.success) {
        dispatch({
          type: 'SET_DOWNLOAD_SUCCESS',
          payload: {
            downloadUrl: data.downloadUrl,
            audioUrl: data.audioUrl,
            // A successful resolve always carries metadata; the response type
            // marks it optional because the failure branch has none.
            metadata: data.metadata as VideoMetadata,
            originalUrl: target,
            compact: isCompactViewport(),
          },
        })
        void rememberInHistory(target, data.metadata)
        failureStreak.reset()
        // A deliberate pick on a result is taste for that platform, not for
        // that post — remembered locally so the next link from it resolves the
        // same way. Both knobs, because "MP3 from YouTube, video from TikTok"
        // is as ordinary a habit as "data saver on my phone", and on YouTube it
        // is no longer even a preference: the MP3 is the whole of what a link
        // there can give.
        const pickedOn = detectPlatform(target) as SupportedPlatform
        rememberPlatformFormat(pickedOn, nextFormat)
        setPlatformFormatMap(getStoredFormatMap())
        if (nextFormat === 'video') {
          rememberPlatformQuality(pickedOn, nextQuality)
          setPlatformQualityMap(getStoredQualityMap())
        }
      } else {
        dispatch({
        type: 'SET_MESSAGE',
        payload: explain(data.error, target, countFailure(target)),
      })
      }
    } catch (err) {
      trackFeatureUsed('quality_repick', {
        action: nextFormat === 'audio' ? 'audio' : nextQuality,
        outcome: 'failed',
      })
      dispatch({
        type: 'SET_MESSAGE',
        payload: explain(errorText(err), target, countFailure(target)),
      })
    } finally {
      setRepicking(null)
    }
  }

  // `overrideUrl` lets the paste button, the PWA share target, and the recent
  // list kick off a resolve without waiting for a state round-trip through the
  // input. When omitted we use whatever's in the field.
  // handleProcess runs before the download handlers are declared; this ref
  // reaches them (assigned in an effect below their declarations).
  const startDownloadRef = useRef<
    ((kind: 'video' | 'audio') => Promise<unknown>) | null
  >(null)
  // The empty-box Download reads the clipboard through the Paste chip's path,
  // declared after this; same reach-forward as startDownloadRef.
  const handlePasteRef = useRef<
    ((via: 'empty_submit_paste') => Promise<void>) | null
  >(null)
  const handleProcess = async (
    overrideUrl?: string,
    source: LinkSource = 'typed',
    // Set by "Save the video instead": the prefs it just changed have not
    // reached this render's closure yet.
    formatOverride?: 'video' | 'audio',
  ) => {
    // The button is disabled while busy, but Enter, the paste chip and the
    // Recent list are not: a second resolve mid-transfer raced the first, and
    // its `finally` cleared `loading` under the one still running.
    if (isResolvingOrDownloading(state)) return
    // An error left by the last tap is not about this one.
    setUrlError(null)
    const typed = (overrideUrl ?? state.url).trim()
    // Shared text with a link in it, or a link with no scheme, is still a link.
    const target = extractLink(typed) ?? typed
    if (!target) {
      // A result is on screen and the box cleared itself after resolving it:
      // "Download" means that result (see emptyBoxDownload).
      const pending = overrideUrl === undefined ? emptyBoxDownload(state) : null
      if (pending && !isResolvingOrDownloading(state)) {
        trackFeatureUsed('empty_box_download', { action: pending })
        containerRef.current
          ?.querySelector('.results-section')
          ?.scrollIntoView({ behavior: motionScrollBehavior(), block: 'start' })
        void startDownloadRef.current?.(pending)
        return
      }
      trackLinkRejected({ platform: 'none', reason: 'empty' })
      if (
        overrideUrl === undefined &&
        emptySubmitReadsClipboard(!!navigator.clipboard?.readText, pasteBlocked)
      ) {
        void handlePasteRef.current?.('empty_submit_paste')
        return
      }
      setUrlError(t('errorEmpty'))
      return
    }

    // Batch: a pasted list of links resolves each in turn (see processBatch).
    // The paste button / share target pass a single overrideUrl and skip this.
    if (overrideUrl === undefined) {
      // The whole text: `target` is already down to its first link.
      const urls = parseBatchInput(typed)
      if (urls.length > 1) {
        void processBatch(urls, pastTheCap(typed))
        return
      }
    }

    if (overrideUrl !== undefined) {
      dispatch({ type: 'SET_URL', payload: overrideUrl })
    }

    // A profile, a playlist or a site's front page cannot be a post, and that
    // is knowable here without a single request. Sending one anyway spent four
    // extractors to arrive at "Could not download this generic content. The
    // post may be private, region-locked, unavailable, or not supported" —
    // every clause of which is wrong for instagram.com/nasa, and which told
    // somebody who pasted a playlist no while the batch queue was sitting
    // underneath saying yes.
    // Text with no parseable host is not a link at all: say so inline, with no
    // request. `resolve` refuses it too, for the callers that skip this form.
    if (detectPlatform(target) === 'unknown') {
      trackLinkRejected({ platform: 'unknown', reason: 'not_a_url' })
      dispatch({ type: 'SET_URL', payload: target })
      setUrlError(t('errorNotLink'))
      return
    }

    const advice = linkAdvice(target)
    if (advice) {
      trackLinkRejected({
        platform: detectPlatform(target),
        reason: 'not_a_post',
        link: target,
      })
      setPasteAdvice(advice)
      dispatch({ type: 'SET_URL', payload: target })
      return
    }
    setPasteAdvice(null)

    // Nothing worth spending a request on: the browser already knows this one
    // cannot leave the device. Waiting out a timeout to say so tells the
    // visitor less, later — and the guess it eventually produced was usually
    // about the post rather than about the wifi.
    if (browserIsOffline()) {
      trackLinkRejected({ platform: detectPlatform(target), reason: 'offline' })
      resetResult()
      dispatch({ type: 'SET_URL', payload: target })
      dispatch({
        type: 'SET_MESSAGE',
        payload: explain('', target),
      })
      return
    }

    dispatch({ type: 'SET_LOADING', payload: true })
    resetResult()

    try {
      const data = await resolveOne(target, { source, format: formatOverride })

      if (data.success) {
        dispatch({
          type: 'SET_DOWNLOAD_SUCCESS',
          payload: {
            downloadUrl: data.downloadUrl,
            audioUrl: data.audioUrl,
            // See reResolve: success implies metadata, the type does not.
            metadata: data.metadata as VideoMetadata,
            originalUrl: target,
            compact: isCompactViewport(),
          },
        })

        // Remember it locally (one-tap re-open), off the main flow.
        void rememberInHistory(target, data.metadata)
        setThanks(thanksCount(recordResolve(), 1))
        failureStreak.reset()

        dispatch({ type: 'SET_URL', payload: '' })

        setResultScroll((n) => n + 1)
      } else {
        dispatch({
        type: 'SET_MESSAGE',
        payload: explain(data.error, target, countFailure(target)),
      })
      }
    } catch (err) {
      console.error('Processing error:', err)
      dispatch({
        type: 'SET_MESSAGE',
        payload: explain(errorText(err), target, countFailure(target)),
      })
    } finally {
      dispatch({ type: 'SET_LOADING', payload: false })
    }
  }

  // Resolve a pasted list of links one at a time (sequential keeps load light on
  // the public extractor). Each success is saved to Recent; the last one also
  // fills the result card so there's something to act on immediately, and a
  // summary line reports how many landed.
  const processBatch = async (urls: string[], rest: string) => {
    setUrlError(null)
    resetResult()
    dispatch({ type: 'SET_LOADING', payload: true })
    setBatch({ done: 0, total: urls.length, saved: 0 })
    trackBatchStarted({ surface: 'multi_paste', count: urls.length })

    let saved = 0
    let today = 0
    let last: { data: unknown; target: string } | null = null
    // Which ones did not make it. Collected rather than counted, because "6
    // failed" leaves somebody to work out *which* six by comparing a summary
    // against a Recent list — and the answer is usually "the two private ones",
    // which is only visible if the links themselves are shown.
    const missed: string[] = []

    for (let i = 0; i < urls.length; i++) {
      setBatch({ done: i, total: urls.length, saved })
      try {
        const data = await resolveOne(urls[i], { source: 'multi_paste' })
        if (data.success) {
          saved++
          void rememberInHistory(urls[i], data.metadata)
          today = recordResolve()
          last = { data, target: urls[i] }
        } else {
          missed.push(urls[i])
        }
      } catch {
        // Keep going through the rest of the batch — but not silently.
        missed.push(urls[i])
      }
    }

    setBatch(null)
    setBatchMisses(missed)
    trackBatchFinished({
      surface: 'multi_paste',
      count: urls.length,
      ok: saved,
      failed: missed.length,
    })
    dispatch({ type: 'SET_LOADING', payload: false })

    if (last) {
      setThanks(thanksCount(today, saved))
      const data = last.data as {
        downloadUrl?: string
        audioUrl?: string
        metadata: VideoMetadata
      }
      dispatch({
        type: 'SET_DOWNLOAD_SUCCESS',
        payload: {
          downloadUrl: data.downloadUrl,
          audioUrl: data.audioUrl,
          metadata: data.metadata,
          originalUrl: last.target,
          compact: isCompactViewport(),
        },
      })
    }
    dispatch({ type: 'SET_URL', payload: rest })
    dispatch({
      type: 'SET_MESSAGE',
      payload: {
        kind: saved > 0 ? 'success' : 'error',
        text:
          saved > 0
            ? d('Saved {saved} of {total} links to Recent — tap any to download. 🎉', { saved, total: urls.length })
            : d('Couldn’t resolve any of those {total} links. Check they’re public post URLs and try again.', { total: urls.length }),
      },
    })
  }

  /** Several links stay in the box, under the offer to take them all. */
  const keepList = (text: string): boolean => {
    const links = linksIn(text)
    if (links.length < 2) return false
    setUrlError(null)
    dispatch({ type: 'SET_URL', payload: links.join(' ') })
    inputRef.current?.scrollIntoView({ behavior: motionScrollBehavior(), block: 'nearest' })
    return true
  }

  // One-tap paste: read the clipboard, and if it holds a link, resolve it
  // immediately. Falls back to filling the field (or focusing it, when the
  // browser blocks programmatic clipboard reads) so the user is never stuck.
  const handlePaste = async (
    via: 'paste_chip' | 'empty_submit_paste' = 'paste_chip',
  ) => {
    if (!navigator.clipboard?.readText) {
      inputRef.current?.focus()
      setUrlError(t(pasteDeniedKey(finePointer)))
      return
    }
    setPasting(true)
    try {
      const text = await navigator.clipboard.readText()
      if (keepList(text)) {
        trackFeatureUsed(via, { outcome: 'list' })
        return
      }
      const found = extractFirstUrl(text)
      if (found) {
        trackFeatureUsed(via, { outcome: 'link' })
        void handleProcess(found, via === 'paste_chip' ? 'paste_chip' : 'empty_submit')
      } else if (text.trim()) {
        trackFeatureUsed(via, { outcome: 'not_a_link' })
        dispatch({ type: 'SET_URL', payload: text.trim() })
        inputRef.current?.focus()
        setUrlError(t('errorNotLink'))
      } else {
        trackFeatureUsed(via, { outcome: 'empty' })
        inputRef.current?.focus()
        setUrlError(d('Your clipboard is empty. Copy a link first.'))
      }
    } catch {
      trackFeatureUsed(via, { outcome: 'denied' })
      inputRef.current?.focus()
      setUrlError(t(pasteDeniedKey(finePointer)))
      void clipboardReadDenied().then(setPasteBlocked)
    } finally {
      setPasting(false)
    }
  }

  useEffect(() => {
    handlePasteRef.current = handlePaste
  })

  const handleClearHistory = () => {
    trackFeatureUsed('history_clear', { count: history.length })
    clearHistory()
  }

  // Recent list portability: the history is local-only by design, so export /
  // import are how it moves between a phone and a laptop. Export writes the
  // exact stored JSON; import merges (newest wins) and the store notifies.
  const handleExportHistory = () => {
    trackFeatureUsed('history_export', { count: history.length })
    saveBlob(
      new Blob([exportHistory()], { type: 'application/json' }),
      'social-downloader-history.json',
    )
  }

  const importFileRef = useRef<HTMLInputElement>(null)
  const [historyNote, setHistoryNote] = useState('')
  const historyNoteTimer = useRef<number | null>(null)

  // The note is transient feedback — it says what one click just did, then
  // gets out of the way. Without the timer it sat under the list until a
  // reload, long after it stopped describing anything.
  const showHistoryNote = useCallback((text: string) => {
    setHistoryNote(text)
    if (historyNoteTimer.current !== null) {
      window.clearTimeout(historyNoteTimer.current)
    }
    historyNoteTimer.current = window.setTimeout(() => setHistoryNote(''), 6000)
  }, [])

  const handleImportHistoryFile = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const result = importHistory(await file.text())
      if (result === null) {
        trackFeatureUsed('history_import', { outcome: 'bad_file' })
        showHistoryNote(t('importBadFile'))
        return
      }
      trackFeatureUsed('history_import', { outcome: 'ok', count: result.added })
      showHistoryNote(
        result.added > 0
          ? t('importedLinks', { n: result.added })
          : t('importNothingNew'),
      )
    } catch (error) {
      trackCaughtError('history_import', error)
      showHistoryNote(t('importUnreadable'))
    }
  }

  // Runs once on mount to honour a PWA share-target / deep link (?url= /
  // ?text=). Sharing a link straight from the TikTok/IG/YouTube app lands here —
  // we auto-resolve it and strip the query so a refresh doesn't fire it again.
  // (The recent list needs no hydration step; it reads itself — see lib/history.)
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    try {
      const params = new URLSearchParams(window.location.search)
      const shared = params.get('url') || params.get('text') || ''
      const found = extractFirstUrl(shared)
      if (found) {
        window.history.replaceState(null, '', window.location.pathname)
        // Deferred rather than called inline. handleProcess dispatches straight
        // away, and doing that in the effect body makes the mount render
        // cascade into a second one before the first has committed. A microtask
        // runs it after commit, so the empty state paints and then flips to
        // loading — which is also what a share-target hand-off should look like.
        void Promise.resolve().then(() => handleProcess(found, 'share_target'))
      }
    } catch {
      // no-op — malformed query, just show the normal empty state.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Paste anywhere on the page and the link resolves.
   *
   * The clipboard arrives on the event itself, so unlike the Paste chip (which
   * calls `navigator.clipboard.readText()`) this needs no permission and works
   * in Firefox, where read access is refused outright. It defers to any field
   * the visitor is actually typing in, and to a selection they may be copying
   * out of, so it only ever fires on a paste that had nowhere else to go.
   */
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return
      if (!window.getSelection()?.isCollapsed) return
      const text = event.clipboardData?.getData('text') ?? ''
      const found = extractFirstUrl(text)
      if (!found) return
      event.preventDefault()
      trackFeatureUsed('paste_anywhere')
      if (keepList(text)) return
      void handleProcess(found, 'paste_anywhere')
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Watch the clipboard: copy a link anywhere, come back, and it is resolving.
   *
   * Reads only when the tab is focused, which is not a policy choice — the
   * Clipboard API rejects otherwise, and a page that could read the clipboard
   * in the background is a page nobody should leave open. Focus is also exactly
   * the right moment: it is the instant the visitor comes back from wherever
   * they copied the link.
   *
   * Chrome grants `clipboard-read` for the site once and remembers it; Firefox
   * refuses it outright, and Safari only allows a read tied to a gesture. So a
   * rejection is the normal case on two of three engines, and it must cost
   * nothing: three quiet failures and the watcher stops asking for the rest of
   * the session. The Paste chip still works everywhere, because a click is the
   * gesture those engines want.
   */
  const clipboardWatch = useClipboardWatch()
  const lastClipboard = useRef<string | null>(null)
  const clipboardDenials = useRef(0)

  useEffect(() => {
    if (!clipboardWatch || !navigator.clipboard?.readText) return

    const check = async () => {
      if (document.visibilityState !== 'visible') return
      if (clipboardDenials.current >= CLIPBOARD_DENIAL_LIMIT) return
      let text: string
      try {
        text = await navigator.clipboard.readText()
      } catch {
        clipboardDenials.current += 1
        return
      }
      clipboardDenials.current = 0
      const decision = clipboardDecision({
        text,
        lastSeen: lastClipboard.current,
        currentUrl: state.originalUrl,
        busy: isResolvingOrDownloading(state),
      })
      lastClipboard.current = decision.seen
      if (decision.resolve) {
        trackFeatureUsed('clipboard_watch')
        if (keepList(text)) return
        void handleProcess(decision.resolve, 'clipboard_watch')
      }
    }

    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipboardWatch, state])

  /**
   * Escape starts over: the card clears and the cursor is back in the field.
   *
   * The loop this is for is copy, paste, save, copy, paste, save — and between
   * two of those the previous result is just something to get past. Escape is
   * the one key nobody has to be told about, and it is already what the
   * lightbox and the confirm dialog use, so it means the same thing everywhere
   * on the page. Those two claim it first (they stop propagation), which is
   * right: the top layer wins.
   *
   * Returns whether it did anything, because the field's own handler needs to
   * know: Escape in a field that still has text should clear the text, and only
   * an already-empty field falls through to clearing the card.
   */
  const clearResult = useCallback((): boolean => {
    if (!state.originalUrl && !state.message) return false
    if (isResolvingOrDownloading(state)) return false
    resetResult()
    setUrlError(null)
    return true
  }, [state, resetResult])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // A field handles its own Escape; the URL field's is on the input below,
      // and every other field on the page should keep the key for itself.
      if (isEditableTarget(event.target)) return
      if (!clearResult()) return
      trackFeatureUsed('result_cleared', { action: 'escape' })
      if (finePointer) inputRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [clearResult, finePointer])

  /**
   * After a save, the cursor goes back to the field for the next link.
   *
   * Only where there is a real pointer and a real keyboard. On a phone,
   * focusing an input raises the on-screen keyboard over the result that was
   * just saved — turning a courtesy into an ambush — which is what
   * `useHasFinePointer` is for.
   */
  const lastFocusedMessage = useRef('')

  // One AbortController per media transfer (video, audio, slideshow, gallery).
  // Owned here so the progress row's Cancel button can stop whatever is
  // running, with BatchPanel's abortRef as the precedent. Never reused across
  // transfers: a stale controller must not cancel a fresh one.
  const cancelRef = useRef<AbortController | null>(null)

  /** Pressed from the progress row. The transfer's catch path polls its
   *  controller's `signal.aborted` to report a cancel distinctly from a
   *  failure — and to skip the proxy fallback it would otherwise retry. */
  const cancelTransfer = useCallback(() => {
    cancelRef.current?.abort()
  }, [])

  /**
   * Moving a running download out of the page.
   *
   * An in-page transfer lives in this tab's memory, so closing the tab, the
   * window or the installed app loses it. The browser's own download manager
   * does not have that problem: it streams to disk and keeps going. The page
   * path stays the default because it is the better one while the page is
   * open (a real progress bar, our filename, MP3 tags, the share sheet); this
   * is the way out for somebody who wants to leave before it finishes.
   *
   * `handoffRef` marks an abort as a handoff rather than a cancel. The
   * transfer that owns the controller reads it where it would otherwise
   * report "canceled", because only it knows which source it is on.
   */
  const handoffRef = useRef<'button' | 'hidden' | null>(null)
  const [canBackground, setCanBackground] = useState(false)

  /** Every transfer starts here: a fresh controller, and whether this one
   *  can be moved to the download manager without losing anything. */
  const beginTransfer = (backgroundable: boolean): AbortController => {
    const controller = new AbortController()
    cancelRef.current = controller
    handoffRef.current = null
    setCanBackground(backgroundable)
    return controller
  }

  const moveToBackground = useCallback((via: 'button' | 'hidden') => {
    if (!cancelRef.current || cancelRef.current.signal.aborted) return
    handoffRef.current = via
    cancelRef.current.abort()
  }, [])

  // iOS has no download manager a page can hand a file to: a navigation to an
  // attachment there opens a preview or a prompt that a backgrounded page
  // never gets answered. It keeps the in-page path, unchanged.
  const canHandOff = !isIOS

  const mediaBusy = state.downloading || state.downloadingAudio
  const anyTransferBusy = mediaBusy || state.downloadingImages

  // A phone that leaves the app mid-download: the page may be frozen, or
  // swiped away, with no later moment to act in. Going hidden is the last
  // one, so the transfer is handed over there — unless it is about to finish
  // by itself, which would only throw away what the page adds. Desktop tabs
  // keep running in the background, so they are left alone.
  useEffect(() => {
    if (!canBackground || !mediaBusy || finePointer) return
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return
      if (worthHandingOff(getProgressSnapshot(), nowMs())) moveToBackground('hidden')
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [canBackground, mediaBusy, finePointer, moveToBackground])

  // Closing the tab or window mid-transfer loses the bytes read so far. The
  // browser's own "leave site?" prompt is the only thing a page can put in
  // front of that, and it is only armed while something is actually running.
  useEffect(() => {
    if (!anyTransferBusy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [anyTransferBusy])

  useEffect(() => {
    const message = state.message
    if (!finePointer) return
    // success = resolve finished, saved = file on disk: both bring the card to
    // its done state, and both hand the cursor back for the next link.
    if (!message || (message.kind !== 'success' && message.kind !== 'saved'))
      return
    if (isResolvingOrDownloading(state)) return
    if (lastFocusedMessage.current === message.text) return
    lastFocusedMessage.current = message.text
    inputRef.current?.focus({ preventScroll: true })
  }, [finePointer, state])

  /**
   * Stamp the Recent row once a file has actually reached the disk.
   *
   * One effect over the card's state rather than a call in each of the eight
   * completion paths (video direct, video proxied, audio direct, audio proxied,
   * slideshow, ZIP, per-image, download-manager hand-off). Eight call sites is
   * eight chances to forget one, and the forgotten one would quietly claim a
   * link had never been saved.
   *
   * `saved` is deliberately narrower than `success`: a finished resolve is a
   * success too, and a link somebody merely pasted is exactly what this must
   * not mark.
   */
  const lastSavedMessage = useRef<typeof state.message>(null)

  useEffect(() => {
    const message = state.message
    if (!state.originalUrl) return
    if (!message || message.kind !== 'saved') return
    // By identity: the same words again are a new save, and after Recent was
    // cleared its row has to be ticked again.
    if (lastSavedMessage.current === message) return
    lastSavedMessage.current = message
    noteDelivered(state.originalUrl, nowMs())
  }, [state.message, state.originalUrl])

  /**
   * Drop a link onto the page and it resolves.
   *
   * Counted rather than toggled: `dragleave` fires every time the pointer
   * crosses into a child element, so a boolean flickers off the moment the link
   * passes over the Download button. The counter only reaches zero when the
   * drag has genuinely left the card.
   */
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)

  const onDragEnter = (event: React.DragEvent) => {
    if (!carriesText(event.dataTransfer)) return
    dragDepth.current += 1
    setDragging(true)
  }

  // Only a drag that could hold a link makes this a drop target. Calling
  // preventDefault on everything would claim dropped *files* too, and the
  // handler has nothing to do with one — the browser's own behaviour (open it)
  // is better than silently eating the drop.
  const onDragOver = (event: React.DragEvent) => {
    if (carriesText(event.dataTransfer)) event.preventDefault()
  }

  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  const onDrop = (event: React.DragEvent) => {
    dragDepth.current = 0
    setDragging(false)
    const found = droppedLink(event.dataTransfer)
    if (!found) return
    event.preventDefault()
    void handleProcess(found, 'dropped')
  }

  /**
   * Write a finished download to disk and hold on to it for the share sheet.
   *
   * The single delivery point for every media save in this component, so the
   * "send it somewhere" button cannot end up offered for one kind of file and
   * missing for another — which is exactly what happened while the anchor dance
   * was hand-rolled in three places instead of living in `saveMedia`.
   */
  const deliver = async (blob: Blob, filename: string) => {
    // The name is corrected against the bytes first, so what is offered to the
    // share sheet is the file that actually reached the disk — same name, same
    // type — rather than the one the button guessed before it arrived.
    const saved = await saveMedia(blob, filename)
    rememberSaved(fileFromBlob(blob, saved))
  }

  /**
   * Deliver a video, without its watermark when the checkbox is ticked. A
   * video without one, or one this browser cannot process, is saved as the
   * original bytes.
   */
  const deliverVideo = async (blob: Blob, filename: string, signal: AbortSignal) => {
    if (!removeWatermarks) {
      await deliver(blob, filename)
      return
    }
    // Said before the search starts: the file is here, and a button that still
    // reads "Downloading… 100%" looks stuck.
    setCleaning('checking')
    dispatch({ type: 'SET_PROGRESS', payload: null })
    const onProgress = (fraction: number) => {
      setCleaning('removing')
      dispatch({ type: 'SET_PROGRESS', payload: Math.round(fraction * 100) })
    }
    let cleaned: Blob | null = null
    try {
      try {
        cleaned = await guardClean(async (cleanSignal, alive) => {
          const { canCleanVideos, cleanVideo } = await loadVideoCleaner()
          if (!canCleanVideos()) return null
          return cleanVideo(
            blob,
            (fraction) => {
              alive()
              onProgress(fraction)
            },
            cleanSignal,
            alive,
          )
        }, signal)
      } catch (error) {
        // Only the visitor's own cancel stops the save. A stuck decoder, a broken
        // chunk or any other cleaner failure still saves the original bytes.
        if (signal.aborted) throw error
        console.error('Watermark removal failed, saving the original:', error)
      }
      if (cleaned) trackFeatureUsed('watermark_removed', { action: 'auto' })
      await deliver(cleaned ?? blob, filename)
    } finally {
      setCleaning(null)
    }
  }

  /**
   * Cover art for an MP3's tags, re-encoded from the card's own thumbnail.
   *
   * Same canvas path the Recent list uses, at a size a music player will
   * actually show. Going through the canvas is not just resizing: thumbnails
   * arrive as WebP as often as JPEG, and a picture frame has to declare one
   * type and be telling the truth.
   */
  const coverArt = async (): Promise<Uint8Array | undefined> => {
    const src = state.videoMetadata?.thumbnail
    if (!src) return undefined
    const dataUrl = await snapshotImage(src, COVER_ART_PX, COVER_ART_QUALITY)
    return bytesFromDataUrl(dataUrl) ?? undefined
  }

  /**
   * Deliver audio, with its title, artist and cover written into it first.
   *
   * An extracted MP3 arrives anonymous: dropped into a music library it is a
   * filename under nothing. Everything needed to fix that is already on the
   * card, which is why this is a supporter feature about the evening saved
   * rather than about the file — the bytes are identical either way, and
   * `tagMp3` hands back the original untouched whenever the audio is not
   * really an MP3 (the YouTube fallback re-serves an AAC track) or there is
   * nothing worth writing.
   */
  const deliverAudio = async (source: Blob, filename: string) => {
    const blob = await soundOf(source)
    if (!tagAudio) {
      await deliver(blob, filename)
      return
    }
    const tags = audioTagsFor(state.videoMetadata, state.originalUrl)
    const coverJpeg = await coverArt()
    await deliver(await tagMp3(blob, { ...tags, coverJpeg }), filename)
  }

  // The post's own title, so the sheet's draft message says what the file is
  // rather than repeating the filename the OS already shows.
  const shareTitle = state.videoMetadata?.title || 'Download'

  /**
   * Whether to offer the share sheet at all.
   *
   * Asked of the real file, because support depends on the browser, the OS and
   * the file's type together — a desktop browser with `navigator.share` may
   * still refuse an MP4, and a static feature check would put a button there
   * that does nothing. Safe during prerender and on the first client render:
   * the store holds nothing until something has actually been downloaded, so
   * both renders agree on no button.
   */
  const canSendToApp =
    !!lastSaved.file &&
    canShareFile(
      lastSaved.file,
      shareTitle,
      typeof navigator === 'undefined' ? undefined : navigator,
    )

  const handleSendToApp = async () => {
    const file = lastSaved.file
    if (!file) return
    const outcome = await shareFile(file, shareTitle)
    trackShared({
      surface: 'send_to_app',
      method: 'file_share',
      outcome: outcome === 'shared' ? 'done' : outcome,
    })
    // A dismissal is a decision, not a fault — only a real failure gets said
    // out loud, and it stays said until the next save replaces the file.
    if (outcome === 'failed') noteShareFailed()
  }

  /**
   * Give the file to the browser and tick its Recent row at once: the app may
   * be closed the next second, and a tick waiting for later would be lost. If
   * an error page comes back instead of a file, the tick is taken back.
   */
  const giveToBrowser = (url: string) => {
    const link = state.originalUrl
    const at = nowMs()
    startBrowserDownload(url, () => {
      unmarkSaved(link, at)
      dropSent([link])
      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'error', text: d('Could not save') },
      })
    })
    noteDelivered(link, at)
  }

  /**
   * Hand a transfer the page could not finish to the browser's own downloader,
   * which streams to disk instead of holding the file in a tab. The navigation
   * is opaque to us, so release after a short beat with a confirmation rather
   * than a completion.
   */
  const browserTakesOver = (
    url: string,
    transfer: { completed(extra?: { delivery?: string }): void },
    busyFlag: 'SET_DOWNLOADING' | 'SET_DOWNLOADING_AUDIO',
  ) => {
    giveToBrowser(url)
    transfer.completed({ delivery: 'browser' })
    window.setTimeout(() => {
      dispatch({ type: busyFlag, payload: false })
      dispatch({ type: 'SET_PROGRESS', payload: null })
      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'info', text: t('msgDownloadStarted') },
      })
    }, 2800)
  }

  /**
   * Finish a transfer that was moved out of the page, if this abort was one.
   * False means it was an ordinary cancel and the caller reports that.
   */
  const handedOff = (
    url: string | null,
    transfer: { completed(extra?: { delivery?: string }): void },
    busyFlag: 'SET_DOWNLOADING' | 'SET_DOWNLOADING_AUDIO',
  ): boolean => {
    const via = handoffRef.current
    handoffRef.current = null
    if (!via || !url) return false
    giveToBrowser(url)
    transfer.completed({ delivery: 'background' })
    trackFeatureUsed('background_download', { action: via })
    dispatch({ type: busyFlag, payload: false })
    dispatch({ type: 'SET_PROGRESS', payload: null })
    dispatch({
      type: 'SET_MESSAGE',
      payload: { kind: 'info', text: t('msgBackgrounded') },
    })
    return true
  }

  /** What is on the result card, as the download events record it. */
  const content = () => contentProps(state.videoMetadata, state.originalUrl)

  /** Resolves true once the video has gone out (saved, or handed to the
   * browser's downloader); false on a cancel or a failure. */
  const handleVideoDownload = async (): Promise<boolean> => {
    if (!state.downloadUrl) return false

    // Direct path: a Cobalt tunnel downloads browser→Cobalt, skipping our proxy
    // (saves the function's egress). No progress bar — the browser's own
    // download manager takes over instantly.
    const direct = state.videoMetadata?.directVideoUrl
    const cancelled = () => cancelRef.current?.signal.aborted === true
    const canceledNote = () =>
      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'info', text: t('downloadCanceled') },
      })
    // Where the bytes come from. A TikTok tunnel that fails swaps all three for
    // tikwm's answer, so the handoff and the proxy retry below never go back to
    // the dead tunnel.
    let source = {
      direct: direct ?? '',
      isAttachment: state.videoMetadata?.directIsAttachment,
      proxied: state.downloadUrl,
    }
    const signal = beginTransfer(
      canHandOff && handoffUrl(source, nameFile('mp4')) !== null,
    ).signal
    const transfer = beginDownload('video', content())
    // Fetched beside the video, so it is ready when the bytes are.
    if (removeWatermarks) void loadVideoCleaner().catch(() => {})
    const backgrounded = () =>
      handedOff(handoffUrl(source, nameFile('mp4')), transfer, 'SET_DOWNLOADING')
    let delivery = 'direct'
    if (direct) {
      const filename = nameFile('mp4')
      const onProgress = (p: number | null) => dispatch({ type: 'SET_PROGRESS', payload: p })
      // The direct path reported no size, so its speed could not be measured
      // (2026-11-19 TikTok audit). The saved blob says it.
      let savedBytes: number | undefined
      const deliverSized = (blob: Blob, name: string) => {
        savedBytes = blob.size
        return deliverVideo(blob, name, signal)
      }
      // The instance resolves server-side before the first byte, so nothing
      // moves for a moment after the click. Hold the button in a spinning
      // "preparing" state until the stream starts reporting.
      dispatch({ type: 'SET_DOWNLOADING', payload: true })
      dispatch({ type: 'SET_PROGRESS', payload: null })
      let outcome = await downloadDirectWithProgress(direct, filename, onProgress, deliverSized, signal)
      if (!cancelled() && wantsTikwmFallback(outcome, state.videoMetadata)) {
        const alt = await resolveTikTokInBrowser(state.originalUrl, quality).catch(() => null)
        const altDirect = alt?.metadata.directVideoUrl
        if (alt && altDirect && !cancelled()) {
          dispatch({ type: 'SET_PROGRESS', payload: null })
          outcome = await downloadDirectWithProgress(altDirect, filename, onProgress, deliverSized, signal)
          source = { direct: altDirect, isAttachment: false, proxied: alt.downloadUrl }
          delivery = 'tikwm_fallback'
        }
      }
      if (cancelled()) {
        if (backgrounded()) return true
        // A cancel is not a failure — falling through would hand the browser
        // the very file the visitor just told us to stop, or restart the whole
        // transfer through the proxy.
        dispatch({ type: 'SET_DOWNLOADING', payload: false })
        dispatch({ type: 'SET_PROGRESS', payload: null })
        canceledNote()
        transfer.canceled()
        return false
      }
      if (outcome === 'saved') {
        transfer.completed({ delivery, size_bytes: savedBytes })
        dispatch({ type: 'SET_DOWNLOADING', payload: false })
        dispatch({ type: 'SET_PROGRESS', payload: null })
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'saved', text: t('msgVideoDone') },
        })
        dispatch({ type: 'SET_URL', payload: '' })
        return true
      }
      const handoff = downloadManagerUrl(
        outcome,
        source.direct,
        source.isAttachment,
        source.proxied,
        filename,
      )
      if (handoff) {
        browserTakesOver(handoff, transfer, 'SET_DOWNLOADING')
        return true
      }
      // Nothing to hand off to — retry through the proxy below, which still
      // shows a progress bar.
    }

    dispatch({ type: 'SET_DOWNLOADING', payload: true })
    dispatch({ type: 'SET_PROGRESS', payload: 0 })

    try {
      const blob = await fetchFreshMediaBlob(source.proxied, 'video', signal)
      await deliverVideo(blob, nameFile('mp4'), signal)
      transfer.completed({ size_bytes: blob.size, delivery: 'proxy' })

      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'saved', text: t('msgVideoDone') },
      })
      dispatch({ type: 'SET_URL', payload: '' })
      return true
    } catch (error) {
      console.error('Download failed:', error)
      const fromDisk = memoryHandoffUrl(error, source, nameFile('mp4'))
      if (isAbortError(error)) {
        if (backgrounded()) return true
        transfer.canceled()
        canceledNote()
      } else if (fromDisk) {
        browserTakesOver(fromDisk, transfer, 'SET_DOWNLOADING')
        return true
      } else {
        transfer.failed(error)
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'error', ...saveFailure(error, d('Failed to download video file')) },
        })
      }
      return false
    } finally {
      dispatch({ type: 'SET_DOWNLOADING', payload: false })
      dispatch({ type: 'SET_PROGRESS', payload: null })
    }
  }

  const handleSlideshowRender = async () => {
    const images = state.videoMetadata?.images
    const rawMusicUrl = state.videoMetadata?.rawMusicUrl
    if (!images || images.length === 0) return

    cancelRef.current = beginTransfer(false)
    const transfer = beginDownload('slideshow', content())
    dispatch({ type: 'SET_DOWNLOADING', payload: true })
    dispatch({
      type: 'SET_MESSAGE',
      payload: {
        kind: 'info',
        text: d('Rendering slideshow video... this takes ~30 seconds.'),
      },
    })

    try {
      const response = await fetch('/api/slideshow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrls: images.map((img) => img.url),
          audioUrl: rawMusicUrl,
          perImageSeconds: 3,
        }),
        signal: cancelRef.current.signal,
      })

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err.error || d('Failed to render slideshow'))
      }

      const blob = await streamToBlob(response, (p) =>
        dispatch({ type: 'SET_PROGRESS', payload: p }),
      )
      await deliver(blob, nameFile('mp4'))
      transfer.completed({ size_bytes: blob.size, delivery: 'proxy' })

      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'saved', text: t('msgSlideshowDone') },
      })
      dispatch({ type: 'SET_URL', payload: '' })
    } catch (error) {
      console.error('Slideshow render failed:', error)
      if (isAbortError(error)) {
        transfer.canceled()
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'info', text: t('downloadCanceled') },
        })
      } else {
        transfer.failed(error)
        dispatch({
          type: 'SET_MESSAGE',
          payload: {
            kind: 'error',
            text:
              error instanceof Error
                ? d('Slideshow render failed: {reason}', { reason: failureTitle(error.message) })
                : d('Failed to render slideshow video'),
          },
        })
      }
    } finally {
      dispatch({ type: 'SET_DOWNLOADING', payload: false })
      dispatch({ type: 'SET_PROGRESS', payload: null })
    }
  }

  const handleAudioDownload = async () => {
    if (!state.audioUrl) return

    // Direct path: a Cobalt audio tunnel (MP3) downloads browser→Cobalt,
    // bypassing our proxy. Only set when the audio source is itself a tunnel
    // (the "→ MP3" flow); re-serving a video stream as audio keeps the proxy.
    const direct = state.videoMetadata?.directAudioUrl
    const cancelled = () => cancelRef.current?.signal.aborted === true
    const canceledNote = () =>
      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'info', text: t('downloadCanceled') },
      })
    const source = {
      direct: direct ?? '',
      isAttachment: state.videoMetadata?.directIsAttachment,
      proxied: state.audioUrl,
    }
    // Tags and cover art are written into the file by this page. A handoff
    // would save the bare MP3, so a tagged download stays in the page.
    const signal = beginTransfer(
      canHandOff && !tagAudio && handoffUrl(source, nameFile('mp3')) !== null,
    ).signal
    const transfer = beginDownload('audio', content())
    const backgrounded = () =>
      handedOff(handoffUrl(source, nameFile('mp3')), transfer, 'SET_DOWNLOADING_AUDIO')
    if (direct) {
      // Same as the video path: stream it so the bar is real, and fall back to
      // the browser's download manager when the stream can't be read.
      const filename = nameFile('mp3')
      dispatch({ type: 'SET_DOWNLOADING_AUDIO', payload: true })
      dispatch({ type: 'SET_PROGRESS', payload: null })
      const outcome = await downloadDirectWithProgress(
        direct,
        filename,
        (p) => dispatch({ type: 'SET_PROGRESS', payload: p }),
        deliverAudio,
        signal,
      )
      if (cancelled()) {
        if (backgrounded()) return
        dispatch({ type: 'SET_DOWNLOADING_AUDIO', payload: false })
        dispatch({ type: 'SET_PROGRESS', payload: null })
        canceledNote()
        transfer.canceled()
        return
      }
      if (outcome === 'saved') {
        transfer.completed({ delivery: 'direct' })
        dispatch({ type: 'SET_DOWNLOADING_AUDIO', payload: false })
        dispatch({ type: 'SET_PROGRESS', payload: null })
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'saved', text: t('msgAudioDone') },
        })
        dispatch({ type: 'SET_URL', payload: '' })
        return
      }
      const handoff = downloadManagerUrl(
        outcome,
        direct,
        state.videoMetadata?.directIsAttachment,
        state.audioUrl,
        filename,
      )
      if (handoff) {
        browserTakesOver(handoff, transfer, 'SET_DOWNLOADING_AUDIO')
        return
      }
    }

    dispatch({ type: 'SET_DOWNLOADING_AUDIO', payload: true })
    dispatch({ type: 'SET_PROGRESS', payload: 0 })

    try {
      const blob = await fetchFreshMediaBlob(state.audioUrl, 'audio', signal)
      await deliverAudio(blob, nameFile('mp3'))
      transfer.completed({ size_bytes: blob.size, delivery: 'proxy' })

      dispatch({
        type: 'SET_MESSAGE',
        payload: { kind: 'saved', text: t('msgAudioDone') },
      })
      dispatch({ type: 'SET_URL', payload: '' })
    } catch (error) {
      console.error('Audio download failed:', error)
      const fromDisk = memoryHandoffUrl(error, source, nameFile('mp3'))
      if (isAbortError(error)) {
        if (backgrounded()) return
        transfer.canceled()
        canceledNote()
      } else if (fromDisk) {
        browserTakesOver(fromDisk, transfer, 'SET_DOWNLOADING_AUDIO')
      } else {
        transfer.failed(error)
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'error', ...saveFailure(error, d('Failed to download audio file')) },
        })
      }
    } finally {
      dispatch({ type: 'SET_DOWNLOADING_AUDIO', payload: false })
      dispatch({ type: 'SET_PROGRESS', payload: null })
    }
  }

  /**
   * Auto-save: a supporter's result starts downloading on its own.
   *
   * Driven by an effect rather than called at the resolve site, because there
   * are four of those (the paste bar, the share-target hand-off, the recent
   * list and a quality re-pick) and the one that got forgotten would silently
   * withhold the feature. The card's own state is the single signal.
   *
   * `savedFor` is what keeps it to once per result. Without it the effect would
   * re-fire on every render while the card is on screen, and a re-pick would
   * re-arm it — which is right, because the visitor asked for a different file,
   * and is why this tracks the URL rather than a boolean.
   */
  useEffect(() => {
    startDownloadRef.current = (kind) =>
      kind === 'video' ? handleVideoDownload() : handleAudioDownload()
  })

  const autoSavedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!autoSave) return
    const target = state.originalUrl
    if (!target || autoSavedFor.current === target) return
    if (isResolvingOrDownloading(state)) return
    const what = autoSaveTarget({
      format,
      hasVideo: !!state.downloadUrl,
      hasAudio: !!state.audioUrl,
      isGallery: (state.videoMetadata?.images?.length ?? 0) > 0,
    })
    if (!what) return
    autoSavedFor.current = target
    // Auto-save starts a download (an external action) once per resolved link.
    // oxlint-disable-next-line react/set-state-in-effect
    if (what === 'video') void handleVideoDownload()
    else void handleAudioDownload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, format, state])

  // A re-pick asks for a different file from the same link, so auto-save has to
  // be allowed to fire again for it.
  useEffect(() => {
    if (repicking) autoSavedFor.current = null
  }, [repicking])

  const handleImageDownload = async () => {
    if (!state.videoMetadata?.images) return

    const selectedImages = state.videoMetadata.images.filter(
      (img) => img.selected,
    )

    if (selectedImages.length === 0) {
      dispatch({
        type: 'SET_MESSAGE',
        payload: {
          kind: 'error',
          text: d('Pick at least one of the {noun} first', { noun: galleryNoun }),
        },
      })
      return
    }

    dispatch({ type: 'SET_DOWNLOADING_IMAGES', payload: true })
    cancelRef.current = beginTransfer(false)
    const transfer = beginDownload(
      state.downloadImagesAsZip ? 'zip' : 'images',
      content(),
      { selected: selectedImages.length },
    )

    try {
      // Kind travels with the URL: the route names a clip `.mp4` and sends it
      // through the video proxy, where a still gets `.jpg` and the image proxy.
      const items = selectedImages.map((img) => ({
        url: img.url,
        kind: img.kind ?? 'image',
      }))

      if (state.downloadImagesAsZip) {
        dispatch({ type: 'SET_PROGRESS', payload: 0 })
        const response = await fetchOk('/api/images', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            items,
            title: state.videoMetadata.title,
          }),
          signal: cancelRef.current.signal,
        }, 'Failed to resolve image URLs')

        const data = await response.json()
        if (!data.success || !data.images) {
          throw new Error('Invalid response from server')
        }
        const entries = data.images as Array<{
          url: string
          filename: string
        }>

        // The archive is built here rather than on the server: the browser is
        // already the destination for every one of these bytes, so zipping
        // server-side meant paying to hold the whole carousel in memory and
        // stream it a second time. JSZip is pulled in on demand so it stays out
        // of the initial bundle — most visits never build an archive.
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()

        let completed = 0
        const noteProgress = () => {
          completed += 1
          // Reserve the last tenth of the bar for assembling the archive.
          dispatch({
            type: 'SET_PROGRESS',
            payload: Math.round((completed / entries.length) * 90),
          })
        }

        let zipped = 0
        let drop: unknown
        await Promise.all(
          entries.map(async (entry) => {
            const signal = cancelRef.current?.signal
            try {
              const imageResponse = await fetchOk(entry.url, { signal })
              zip.file(entry.filename, await imageResponse.arrayBuffer())
              zipped += 1
            } catch (error) {
              // A cancel must tear the whole archive build down, not become a
              // "-failed.txt" note inside a file the visitor just stopped.
              if (isAbortError(error)) throw error
              console.error(`Failed to fetch ${entry.filename}:`, error)
              trackCaughtError('download:zip_item', error)
              if (endsTheRun(error)) drop = error
              // Mirror the previous behaviour: a failed image leaves a note in
              // the archive rather than silently shrinking it.
              zip.file(
                `${entry.filename}-failed.txt`,
                `Failed to download: ${entry.url}`,
              )
            } finally {
              noteProgress()
            }
          }),
        )

        // STORE, not the DEFLATE default: these entries are JPEGs, which are
        // already compressed. Deflating them walks every byte for a fraction of
        // a percent, and on a large carousel that is the difference between an
        // instant archive and a visibly frozen tab.
        const blob = await zip.generateAsync(
          { type: 'blob', compression: 'STORE' },
          (meta) =>
            dispatch({
              type: 'SET_PROGRESS',
              payload: 90 + Math.round(meta.percent * 0.1),
            }),
        )
        const zipOutcome = gallerySaveOutcome(zipped, entries.length)
        // An archive of nothing but "-failed.txt" notes is a failure, not a save.
        if (zipOutcome === 'none') throw galleryFailure(entries.length, drop)
        await deliver(blob, nameFile('zip'))
        transfer.completed({ size_bytes: blob.size, delivery: 'zip' })

        dispatch({
          type: 'SET_MESSAGE',
          payload: {
            kind: 'saved',
            text:
              zipOutcome === 'all'
                ? d('{n} {noun} downloaded as ZIP! 🗜️', { n: zipped, noun: galleryNoun })
                : d('Saved {k} of {n} {noun} as ZIP. Paste the post again to retry the rest.', { k: zipped, n: entries.length, noun: galleryNoun }),
          },
        })
        if (zipOutcome === 'all') dispatch({ type: 'SET_URL', payload: '' })
      } else {
        const response = await fetchOk('/api/images', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ items }),
          signal: cancelRef.current.signal,
        }, 'Failed to get image download URLs')

        const data = await response.json()

        if (!data.success || !data.images) {
          throw new Error('Invalid response from server')
        }

        const totalImages = data.images.length
        let saved = 0
        let drop: unknown
        for (let i = 0; i < data.images.length; i++) {
          if (cancelRef.current.signal.aborted) {
            transfer.canceled()
            return
          }
          const imageData = data.images[i]
          try {
            const imageResponse = await fetch(imageData.url, {
              signal: cancelRef.current.signal,
            })
            // Our daily limit ends the run; any other refusal skips this one photo.
            if (imageResponse.status === 429) await okOrThrow(imageResponse)
            if (!imageResponse.ok) continue

            const blob = await imageResponse.blob()
            const filename = nameFile(
              // The route already worked out what each entry is; naming a clip
              // `.jpg` here was how a carousel's video reached the disk as a
              // file nothing would play.
              imageData.ext || 'jpg',
              { index: i + 1, total: totalImages },
            )
            // Only a one-item selection is offered to the share sheet. A run of
            // saves has no single "the file" to send, and quietly offering the
            // last one would send the wrong picture confidently.
            const keep = totalImages === 1 ? deliver : saveMedia
            await keep(blob, filename)
            saved += 1

            const step = imageSaveStep(i, totalImages)
            if (totalImages > 1) dispatch({ type: 'SET_PROGRESS', payload: step.pct })
            if (step.pauseMs) {
              await new Promise((resolve) => setTimeout(resolve, step.pauseMs))
            }
          } catch (error) {
            // The save loop's per-item tolerance stops at a cancel: carrying on
            // would keep writing files after the visitor asked it to stop.
            if (isAbortError(error)) {
              transfer.canceled()
              return
            }
            console.error('Failed to download individual image:', error)
            trackCaughtError('download:image_item', error)
            // The rest would fail the same way, one event each.
            // gallerySaveOutcome below still says how many made it.
            if (endsTheRun(error)) {
              drop = error
              break
            }
          }
        }
        if (cancelRef.current.signal.aborted) {
          transfer.canceled()
          return
        }
        const outcome = gallerySaveOutcome(saved, totalImages)
        if (outcome === 'none') throw galleryFailure(totalImages, drop)
        transfer.completed({ delivery: 'images' })
        dispatch({
          type: 'SET_MESSAGE',
          payload: {
            kind: 'saved',
            text:
              outcome === 'all'
                ? t('msgImagesDone', { n: saved })
                : d('Saved {k} of {n} {noun}. Paste the post again to retry the rest.', { k: saved, n: totalImages, noun: galleryNoun }),
          },
        })
        if (outcome === 'all') dispatch({ type: 'SET_URL', payload: '' })
      }
    } catch (error) {
      console.error('Image download failed:', error)
      if (isAbortError(error)) {
        transfer.canceled()
        dispatch({
          type: 'SET_MESSAGE',
          payload: { kind: 'info', text: t('downloadCanceled') },
        })
      } else {
        transfer.failed(error)
        dispatch({
          type: 'SET_MESSAGE',
          payload: {
            kind: 'error',
            ...saveFailure(
              error,
              d('Could not save those {noun}. The links may have expired: paste the post again to refresh them.', { noun: galleryNoun }),
            ),
          },
        })
      }
    } finally {
      dispatch({ type: 'SET_DOWNLOADING_IMAGES', payload: false })
      dispatch({ type: 'SET_PROGRESS', payload: null })
    }
  }

  // A carousel can mix stills and clips, so the gallery cannot call everything
  // in it an image. "Items" only appears when there is actually a clip among
  // them — an all-photo post keeps the word people expect.
  const galleryHasVideo = (state.videoMetadata?.images ?? []).some(
    (item) => item.kind === 'video',
  )
  const galleryNoun = galleryHasVideo ? d('items') : d('images')

  /**
   * Whether "Save both" is worth offering.
   *
   * Three conditions, and all three are about there being two real files: a
   * video stream, a separate audio track, and not a carousel (whose gallery is
   * a selection rather than a file). Supporter-gated because what it removes is
   * the second tap and the wait between them, never access to anything — the
   * same rule every other entitlement here follows. See config/pro.ts.
   */
  const canSaveBoth =
    saveBothAllowed &&
    !!state.downloadUrl &&
    !!state.audioUrl &&
    !state.videoMetadata?.isPhotoCarousel &&
    (state.videoMetadata?.images?.length ?? 0) === 0

  const attachedNudge = attachedNudgeKind(resolvesToday, freeRunUsed)

  /**
   * Save the video, then the MP3.
   *
   * Sequential, not parallel. Both handlers drive the same single progress bar
   * and the same `downloading` flags, so firing them together would race the
   * readout into nonsense — and browsers throttle concurrent downloads from one
   * origin anyway, so the wall-clock saving would be nil.
   */
  const handleSaveBoth = async () => {
    trackFeatureUsed('save_both')
    // Only after a video that went out: a cancel or a failure stops here, or
    // the MP3 would start anyway and paint over the "canceled" banner.
    if (await handleVideoDownload()) await handleAudioDownload()
  }

  /**
   * Re-run the links a multi-link paste could not resolve.
   *
   * A single leftover goes through the ordinary single-link path rather than
   * the queue: it produces a result card and a real error message, where the
   * batch summary would only be able to say "Saved 0 of 1".
   */
  const retryMisses = () => {
    trackRetryClicked({ surface: 'batch_misses' })
    const links = batchMisses
    if (links.length === 1) void handleProcess(links[0], 'retry')
    else void processBatch(links, state.url)
  }

  // Whether this result is worth offering a listen for, and what to call the
  // track. Both derived here so the JSX below stays a condition and a render.
  const offerAudioPreview =
    !!state.audioUrl &&
    shouldOfferAudioPreview({
      hasAudio: !!state.audioUrl,
      hasVideo: !!state.downloadUrl,
      hasEmbed: !!state.videoMetadata?.embedUrl,
      isCarousel: !!state.videoMetadata?.isPhotoCarousel,
      imageCount: state.videoMetadata?.images?.length ?? 0,
    })
  // Said on the card itself, not inside the collapsed preview: see lib/embedNotice.
  const limitNotice = embedNotice({
    hasEmbed: !!state.videoMetadata?.embedUrl,
    hasVideo: !!state.downloadUrl,
    hasAudio: !!state.audioUrl,
  })
  const audioLabel = audioPreviewLabel(
    state.videoMetadata,
    state.videoMetadata?.title,
  )
  // Absent rather than 'Unknown' — see lib/byline.
  const resultAuthor = namedAuthor(state.videoMetadata?.author)
  const thumbnailSrc = state.videoMetadata?.thumbnail
  const previewAspect = useMemo(
    () =>
      thumbSize && thumbnailSrc && thumbSize.src.endsWith(thumbnailSrc)
        ? previewAspectRatio(thumbSize.w, thumbSize.h)
        : previewAspectRatio(),
    [thumbSize, thumbnailSrc],
  )

  // What a retry would re-run. Empty when there is nothing to retry — which,
  // until this was derived rather than read straight off `originalUrl`, was
  // every failed resolve. See lib/appReducer.
  const retryLink = retryTarget(state)

  // A format/quality chip: picks its value, or — pressed while already
  // selected with a failure on screen — retries (see chipRetryLink).
  const pressChip = (active: boolean, pick: () => void) => {
    if (!active) return pick()
    const link = chipRetryLink(state)
    if (!link) return
    trackRetryClicked({ surface: 'active_chip' })
    void handleProcess(link, 'retry')
  }

  /**
   * "Saved 2 hours ago", when this exact link has been downloaded before.
   *
   * Recomputed against the current time on every render rather than memoised on
   * the entry: the phrase is a function of *now*, and a memo keyed on the row
   * would keep saying "this minute" for an hour. The list is capped at thirty,
   * so the lookup is free.
   */
  /** Recent rows that were resolved but never downloaded, newest first. */
  const unsavedLinks = useMemo(
    () => history.filter(isLeftToSave).map((entry) => entry.url),
    [history],
  )
  // A save can drop the bar from two unsaved links to one. Removing it then
  // shrank Recent and pulled the result up; hold it while that result stays.
  const [unsavedBarKept, setUnsavedBarKept] = useState(false)
  const unsavedBar = unsavedBarState({
    count: unsavedLinks.length,
    hasResult: state.videoMetadata !== null,
    kept: unsavedBarKept,
  })
  if (unsavedBar.kept !== unsavedBarKept) setUnsavedBarKept(unsavedBar.kept)

  // When the result on screen was opened, so a save made from it doesn't
  // suddenly add "saved just now" to its header. Latched per link in render.
  const [resultOpened, setResultOpened] = useState({ url: '', at: 0 })
  if (state.loading) {
    if (resultOpened.url) setResultOpened({ url: '', at: 0 })
  } else if (state.originalUrl && resultOpened.url !== state.originalUrl) {
    setResultOpened({ url: state.originalUrl, at: nowMs() })
  }
  // The fixed line under the download buttons exists whenever there is
  // something to download; it also carries how the last transfer ended.
  const hasTransferSlot = !!(
    state.downloadUrl ||
    state.audioUrl ||
    (state.videoMetadata?.images?.length ?? 0) > 0
  )
  const savedNote = (() => {
    if (!state.originalUrl) return null
    const savedAt = history.find((e) => e.url === state.originalUrl)?.savedAt
    if (!savedBeforeOpening(savedAt, resultOpened.at)) return null
    const ago = savedAgo(savedAt, nowMs(), locale)
    return ago ? t('savedAgo', { ago }) : t('savedOn', { date: formatDate(savedAt) })
  })()

  const toggleImageGallery = () => {
    dispatch({ type: 'TOGGLE_IMAGE_GALLERY' })
  }

  const toggleImageSelection = (imageId: string) => {
    dispatch({ type: 'TOGGLE_IMAGE_SELECTION', payload: imageId })
  }

  const selectAllImages = (selected: boolean) => {
    dispatch({ type: 'SELECT_ALL_IMAGES', payload: selected })
  }

  const togglePreview = () => {
    dispatch({ type: 'TOGGLE_PREVIEW' })
  }

  // Keyboard-aware paste bar — the web equivalent of RN's KeyboardAvoidingView.
  // The soft keyboard doesn't reflow the page; it shrinks the *visual* viewport
  // and overlays the bottom, so a paste bar sitting low in the hero ends up
  // hidden behind it. visualViewport.height is the real post-keyboard height:
  // if the bar's bottom sits below the visible band, scroll the page up by
  // exactly that overlap (+ breathing room) so it rises above the keys.
  //
  // Measure the whole PASTE BAR, not just the input: on mobile the Download
  // button stacks *below* the field (flex-col), so scrolling only the input
  // into view left the button — the thing the user actually taps — still
  // buried under the keyboard. getBoundingClientRect() on the container spans
  // input + button, so both clear the keys.
  const keepInputAboveKeyboard = useCallback(() => {
    const bar = pasteBarRef.current
    const vv = window.visualViewport
    if (!bar || !vv) return
    const rect = bar.getBoundingClientRect()
    const visibleBottom = vv.height + vv.offsetTop
    const overshoot = rect.bottom - visibleBottom + 24
    if (overshoot > 0) {
      window.scrollBy({ top: overshoot, behavior: 'smooth' })
    }
  }, [])

  // The keyboard slide-up fires a visualViewport 'resize' — recentre then, when
  // the final height is known, but only while our field holds focus.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const onResize = () => {
      if (document.activeElement === inputRef.current) keepInputAboveKeyboard()
    }
    vv.addEventListener('resize', onResize)
    return () => vv.removeEventListener('resize', onResize)
  }, [keepInputAboveKeyboard])

  return (
    <div
      ref={containerRef}
      className='mx-auto w-full max-w-2xl'
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <PastDueBanner />
      {/* Paste bar — the hero action. Input + CTA share one focus-ring pill. */}
      <Surface
        ref={pasteBarRef}
        elevation='raised'
        className={`flex flex-col gap-2 p-2 sm:flex-row ${pasteBarAccent(
          !!urlError,
          dragging,
        )}`}
      >
        {/* A container, so the chip can drop its word when large text leaves the field no room. */}
        <div className='@container relative flex min-w-0 flex-1 items-center'>
          <input
            /* Empty, it follows the page, so the Arabic placeholder starts on the right.
               A link reads left to right in every language. */
            dir={state.url ? 'auto' : undefined}
            ref={inputRef}
            id={PASTE_INPUT_ID}
            type='url'
            inputMode='url'
            enterKeyHint='go'
            autoCapitalize='none'
            autoCorrect='off'
            autoComplete='off'
            spellCheck={false}
            placeholder={t('pastePlaceholder')}
            value={state.url}
            onChange={(e) => {
              if (urlError) setUrlError(null)
              dispatch({ type: 'SET_URL', payload: e.target.value })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleProcess()
                return
              }
              // Escape undoes one step, and the field is the first step. This
              // matters more than it sounds: after a save the cursor is put
              // back here, so without this the key that clears the card is
              // swallowed by the field at exactly the moment somebody would
              // reach for it.
              if (e.key !== 'Escape') return
              if (state.url) {
                dispatch({ type: 'SET_URL', payload: '' })
                setUrlError(null)
                return
              }
              clearResult()
            }}
            onFocus={() => {
              // Fallback for browsers that raise the keyboard without a
              // visualViewport 'resize' — nudge after the slide-up settles.
              window.setTimeout(keepInputAboveKeyboard, 300)
            }}
            aria-invalid={urlError ? 'true' : 'false'}
            aria-describedby={urlError ? 'url-error' : undefined}
            /* Reserve room for the Paste chip only while it's shown (empty
               field); once a link is typed the chip is gone, so reclaim the
               width. The right-edge fade mask feathers an overflowing URL out
               instead of clipping it on a hard vertical edge, and only a URL:
               an Arabic placeholder starts at that edge.
               The chip and its padding are both at the logical end. They agree
               because the chip only shows while the field is empty, and an empty
               field has the page's direction. */
            className={`min-w-0 flex-1 rounded-xl bg-transparent py-3 ps-4 text-base text-white placeholder-white/50 outline-none ${
              state.url || pasteBlocked
                ? 'pe-3'
                : 'pe-[4.75rem] @max-[13rem]:pe-12 @max-[6rem]:placeholder:text-transparent'
            } ${
              state.url
                ? '[mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] [-webkit-mask-image:linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)]'
                : ''
            }`}
          />
          {/* One-tap paste — only while the field is empty, so it never overlaps
              a link the user is typing. Reads the clipboard and auto-resolves. */}
          {!state.url && !pasteBlocked && (
            <button
              type='button'
              onClick={() => void handlePaste()}
              aria-label={t('pasteAria')}
              aria-busy={pasting}
              className={`card-hover absolute end-1.5 flex items-center gap-1 rounded-lg border px-3 py-2 text-xs font-medium hover:text-white active:scale-95 md:px-2.5 md:py-1.5 ${pasting ? 'border-cyan-400/40 bg-cyan-400/10 text-white' : 'border-white/10 bg-white/[0.06] text-white/70'}`}
            >
              {/* Same box either way, so the swap cannot nudge the field. */}
              {pasting ? (
                <SpinnerIcon className='h-3.5 w-3.5' />
              ) : (
                <ClipboardIcon className='h-3.5 w-3.5' />
              )}
              <span className='@max-[13rem]:sr-only'>{t('paste')}</span>
            </button>
          )}
        </div>
        <button
          /* On touch, a press with a link typed must not take focus: that closes
             the keyboard in the frame the tap waits for. The field lets go right
             after it. An empty box keeps the plain press, because that tap reads
             the clipboard and Safari's Paste bubble must not see a late blur. */
          onMouseDown={(e) => {
            if (tapKeepsField && document.activeElement === inputRef.current) e.preventDefault()
          }}
          onClick={() => {
            void handleProcess()
            if (tapKeepsField) blurAfterPaint(inputRef.current)
          }}
          disabled={isResolvingOrDownloading(state)}
          className='btn-grad btn-press group relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl px-6 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 md:text-base'
        >
          <span
            className='pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/40 to-transparent transition-transform duration-1000 ease-out group-hover:translate-x-full'
            aria-hidden
          />
          {/* Every label this button can wear, stacked in one cell with only
              the current one visible: the button is always as wide as its
              longest label, so "Download" → "Downloading..." no longer
              squeezes the input beside it mid-transfer, in any language. */}
          <span className='relative grid'>
            {MAIN_BUTTON_LABELS.map((key) => (
              <span
                key={key}
                aria-hidden={key !== mainButtonLabel(state)}
                className={`col-start-1 row-start-1 flex items-center justify-center ${
                  key === mainButtonLabel(state) ? '' : 'invisible [&_svg]:animate-none'
                }`}
              >
                {key !== 'downloadBtn' && (
                  <SpinnerIcon className='-ms-1 me-2 h-4 w-4 md:h-5 md:w-5' />
                )}
                {t(key)}
              </span>
            ))}
          </span>
        </button>
      </Surface>

      {urlError && (
        <p
          key={urlErrorAttempt}
          id='url-error'
          role='alert'
          className='animate-section-in mt-2 flex items-start gap-1.5 text-xs text-red-300 md:text-sm'
        >
          <span aria-hidden>⚠</span>
          {urlError}
        </p>
      )}

      {/* Not an error, so not red and not an alert: the link is fine, it just
          names a person or a playlist. Neutral surface, the fact, and the one
          action that helps — which for a collection is the queue itself, and
          for a supporter is one tap away. */}
      {pasteAdvice && (
        <Surface
          radius='xl'
          className='animate-section-in mt-2 flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-3'
        >
          <div className='min-w-0 flex-1'>
            <p className='text-sm font-medium text-white/85'>
              {dKnown(pasteAdvice.title)}
            </p>
            <p className='mt-0.5 text-xs text-white/55'>{dKnown(pasteAdvice.hint)}</p>
          </div>
          {pasteAdvice.kind === 'collection' && (
            <CollectionAction
              url={state.url}
              onHandOff={() => setPasteAdvice(null)}
            />
          )}
        </Surface>
      )}

      {/* A pasted list goes to the queue in one press. Without a run left it
          resolves one at a time into Recent and leaves every download to be
          tapped by hand, so that is the moment to make the case. Someone
          holding one link never sees either. */}
      {pastedLinks > 1 && canRunQueue && (
        <ProNudge
          id='paste-free-run'
          tone='attached'
          dismissible={false}
          action={t('unsavedGetAll')}
          onAction={() => {
            trackFeatureUsed('send_to_queue', { action: 'paste', count: pastedLinks })
            requestBatchLinks(parseBatchInput(state.url))
            dispatch({ type: 'SET_URL', payload: pastTheCap(state.url) })
          }}
          lede={
            <>
              <strong className='font-semibold text-white'>
                {t('pastedLinks', { n: pastedLinks })}
              </strong>{' '}
              {tier !== 'pro' && t('pastedLinksFree')}
            </>
          }
        />
      )}
      {pastedLinks > 1 && !canRunQueue && (
        <ProNudge
          id='paste-run-used'
          tone='attached'
          action={t('seeHow')}
          lede={
            <>
              <strong className='font-semibold text-white'>
                {t('pastedLinks', { n: pastedLinks })}
              </strong>{' '}
              {t('pastedLinksHint')}
            </>
          }
        />
      )}

      {/* The one line under the bar does double duty while a link is being
          dragged, rather than a drop overlay covering the card. The bar's own
          accent ring is already the "this is where the link goes" signal (it is
          the same ring focus uses), so a second full-screen layer would only
          hide the thing it is pointing at. */}
      <p className='mt-3 text-center text-xs text-white/50'>
        {dragging ? (
          <span className='text-cyan-300/80'>{t('dropHint')}</span>
        ) : (
          t('heroHint')
        )}
      </p>

      {/* Format + quality preferences — applied on the next resolve. Format
          picks video vs. audio-only (MP3); quality affects sources with a
          quality knob (most videos) and is irrelevant for audio, so it's hidden
          in audio mode. */}
      <div className='mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs'>
        {/* Large text on a narrow phone wraps the label off its buttons, then the
            buttons themselves. rounded-3xl draws the same pill on one line and
            still holds its shape on two. */}
        <div className='flex flex-wrap items-center justify-center gap-2'>
          <span className='text-white/65'>{t('format')}</span>
          <div
            role='group'
            aria-label={t('formatAria')}
            className='inline-flex flex-wrap justify-center rounded-3xl border border-white/10 bg-white/[0.03] p-0.5'
          >
            {(['video', 'audio'] as const).map((f) => (
              <button
                key={f}
                type='button'
                onClick={() => pressChip(format === f, () => changeFormat(f))}
                aria-pressed={format === f}
                className={`rounded-full px-3.5 py-1.5 font-medium transition-colors md:px-3 md:py-1 ${
                  format === f
                    ? 'bg-cyan-400/90 text-[#04171b]'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {f === 'video' ? t('videoBtn') : t('formatAudio')}
              </button>
            ))}
          </div>
        </div>

        {format === 'video' && (
          <div className='flex flex-col gap-1'>
            <div className='flex flex-wrap items-center justify-center gap-2'>
              <span className='text-white/65'>{t('quality')}</span>
              <div
                role='group'
                aria-label={t('qualityAria')}
                className='inline-flex flex-wrap justify-center rounded-3xl border border-white/10 bg-white/[0.03] p-0.5'
              >
                {(['hd', 'sd'] as const).map((q) => (
                  <button
                    key={q}
                    type='button'
                    onClick={() => pressChip(quality === q, () => changeQuality(q))}
                    aria-pressed={quality === q}
                    className={`rounded-full px-3.5 py-1.5 font-medium transition-colors md:px-3 md:py-1 ${
                      quality === q
                        ? 'bg-cyan-400/90 text-[#04171b]'
                        : 'text-white/55 hover:text-white'
                    }`}
                  >
                    {q === 'hd' ? 'HD' : t('dataSaver')}
                  </button>
                ))}
              </div>
              {/* A re-pick on a result is remembered per platform; when the
                  link in the field belongs to one, say so and offer the way
                  back — otherwise the override would look like a broken
                  toggle. The version counter exists because the memory lives
                  in storage, not state: clearing must repaint this line. */}
              {(() => {
                const platform = detectPlatform(state.url || state.originalUrl)
                if (platform === 'unknown') return null
                const rememberedQuality = platformQualityMap[platform]
                const rememberedFormat = platformFormatMap[platform]
                if (!rememberedQuality && !rememberedFormat) return null
                const label = PLATFORM_DISPLAY[platform] ?? platform
                // Both knobs on one line, in the order the toggles above sit,
                // and only the ones actually remembered. One reset clears the
                // pair: two adjacent "reset" links a few characters apart is a
                // thing to misclick, not a feature.
                //
                // "Video" is listed as well as "MP3", even though video is the
                // shipped default: the memory overrides the *global* toggle, so
                // for somebody whose global is MP3 a remembered "Video" is the
                // whole reason this platform behaves differently. Printing only
                // the non-default would leave that person reading "TikTok: HD"
                // and wondering where the video came from.
                const remembered = [
                  rememberedFormat === 'audio' ? 'MP3' : null,
                  rememberedFormat === 'video' ? t('videoBtn') : null,
                  rememberedQuality === 'hd' ? 'HD' : null,
                  rememberedQuality === 'sd' ? t('dataSaver') : null,
                ].filter(Boolean)
                return (
                  <span className='text-[11px] text-white/60'>
                    {label}: {remembered.join(' · ')} ·{' '}
                    <button
                      type='button'
                      onClick={() => {
                        trackFeatureUsed('quality_reset', { action: platform })
                        clearPlatformQuality(platform)
                        clearPlatformFormat(platform)
                        setPlatformQualityMap((m) => removeQuality(m, platform))
                        setPlatformFormatMap((m) => removeFormat(m, platform))
                      }}
                      className='underline underline-offset-2 transition-colors hover:text-white/70'
                    >
                      {t('reset')}
                    </button>
                  </span>
                )
              })()}
            </div>
          </div>
        )}
      </div>

      {/* In the static HTML under the supporter mark, like the batch bar below: rendered
          on `tier`, it arrived at hydration and pushed that bar and Recent down 44 px. */}
      {format === 'video' && (
        <>
          <WatermarkToggle
            data-pro-only
            /* Ticked in the static HTML, as it is by default: it shows before the tier is known. */
            checked={tier !== 'pro' || removeWatermarks}
            onToggle={toggleWatermarks}
            label={t('removeWatermarks')}
          />
          <WatermarkToggle
            data-free-only
            checked={tier !== 'pro' && cleanThisVisit}
            onToggle={setCleanThisVisit}
            label={t('removeWatermarks')}
          />
        </>
      )}

      {/* Pro-only batch queue: a bar until opened; hidden for everyone else. */}
      <BatchSlot />

      {/* Recent — locally-stored links (never leaves the device). Stays on
          screen alongside a result: it is the way back to an earlier link, and
          hiding it exactly when you have something to compare against is when
          it's least useful. A resolve in flight makes it inert rather than
          removing it, so it can't be re-tapped mid-request and the result
          below doesn't jump when it comes back. Tap to re-resolve. */}
      {!showRecent && !hydrated && (
        <div
          data-recent-slot
          aria-hidden
          className='mt-4'
          style={{ height: 'var(--recent-h)' }}
        />
      )}
      {showRecent && (
        <div
          ref={recentRef}
          data-recent-list
          inert={state.loading}
          className={`ph-no-capture ${recentFadesIn ? 'animate-section-in' : ''} mt-4 transition-opacity duration-200 ${state.loading ? 'opacity-50' : ''}`}
        >
          <div className='mb-2 flex flex-wrap items-center justify-between'>
            <span className='flex items-center gap-1.5 text-xs font-medium text-white/50'>
              <ClockIcon className='h-3.5 w-3.5' />
              {t('recent')}
            </span>
            <div className='flex flex-wrap items-center gap-1'>
              {/* Portability for a local-only list: export writes the stored
                  JSON, import merges a file back in. Text-only buttons, same
                  weight as Clear, so they read as plumbing rather than CTA. */}
              <button
                type='button'
                onClick={handleExportHistory}
                className='rounded-md px-1.5 py-0.5 text-[11px] text-white/50 transition-colors hover:text-white/80'
              >
                {t('export')}
              </button>
              <button
                type='button'
                onClick={() => importFileRef.current?.click()}
                className='rounded-md px-1.5 py-0.5 text-[11px] text-white/50 transition-colors hover:text-white/80'
              >
                {t('importLabel')}
              </button>
              <input
                ref={importFileRef}
                type='file'
                accept='.json,application/json'
                onChange={(e) => void handleImportHistoryFile(e)}
                className='hidden'
                aria-hidden
                tabIndex={-1}
              />
              <button
                type='button'
                onClick={handleClearHistory}
                className='flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-white/50 transition-colors hover:text-white/80'
              >
                <TrashIcon className='h-3 w-3' />
                {t('clear')}
              </button>
            </div>
          </div>
          {history.length > 8 && (
            <input
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              placeholder={t('filterRecent')}
              aria-label={t('filterRecent')}
              className='mb-2 w-full rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-white caret-cyan-300 outline-none placeholder:text-white/50 focus:border-cyan-400/40 focus-visible:ring-2 focus-visible:ring-cyan-400/40'
            />
          )}
          {/* The Recent list now knows which rows are downloaded and which were
              only looked at, and the gap between those two numbers is a real
              piece of work sitting there: links pasted while browsing that
              nobody has saved yet. The queue is what does that work, so the
              count is the offer. */}
          {unsavedBar.show && <UnsavedRow urls={unsavedLinks} />}
          {historyNote && (
            <p className='mb-2 text-end text-xs text-white/55'>
              {historyNote}
            </p>
          )}
          <ul
            className={`space-y-1.5 ${
              showAllHistory ? 'max-h-72 overflow-y-auto pe-1' : ''
            }`}
          >
            {visibleHistory.map((h) => (
              <li key={h.url} className='relative'>
                <button
                  type='button'
                  onClick={() => {
                    trackFeatureUsed('history_reopen')
                    void handleProcess(h.url, 'history')
                  }}
                  className='card-hover group flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-white/[0.06] bg-white/[0.03] py-1.5 pe-9 ps-2 text-start'
                >
                  {/* Branded tile sits underneath; the snapshot (a self-contained
                      data URL) overlays it. If a legacy remote thumb ever fails,
                      onError removes it and the tile shows through. */}
                  <span className='relative h-9 w-9 shrink-0 overflow-hidden rounded-md'>
                    <PlatformTile platform={h.platform} />
                    {h.thumbnail && (
                      <img
                        src={
                          h.thumbnail.startsWith('data:')
                            ? h.thumbnail
                            : `/api/image?url=${encodeURIComponent(h.thumbnail)}`
                        }
                        alt=''
                        className='absolute inset-0 h-full w-full object-cover'
                        loading='lazy'
                        decoding='async'
                        onError={(e) => e.currentTarget.remove()}
                      />
                    )}
                  </span>
                  {/* Under 4rem the title goes below the thumbnail: beside it, large text left it no width at all. */}
                  <span className='min-w-0 flex-1 basis-16'>
                    {/* A title reads in its own language's direction, so the cut falls at its end. */}
                    <span dir='auto' className='block truncate text-xs text-white/80 rtl:text-right'>
                      {h.title}
                    </span>
                    <span className='block truncate text-[11px] text-white/60'>
                      {h.author ||
                        (h.platform ? PLATFORM_DISPLAY[h.platform] : '') ||
                        t('savedLink')}
                    </span>
                  </span>
                  {/* A tick on the rows whose file is already on this device.
                      The list is a mix of "looked at" and "got", and only one
                      of those is worth tapping again. Sized and coloured to be
                      findable while scanning, not to compete with the title. */}
                  {h.savedAt && (
                    <CheckIcon
                      className='h-3.5 w-3.5 shrink-0 text-cyan-300/70'
                      aria-label={t('alreadyDownloaded')}
                    />
                  )}
                </button>
                <button
                  type='button'
                  onClick={() => {
                    trackFeatureUsed('history_remove')
                    removeHistory(h.url)
                  }}
                  aria-label={t('removeRecent', { title: h.title })}
                  className='absolute top-1/2 end-1.5 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md text-white/50 transition-colors hover:bg-white/10 hover:text-white/70'
                >
                  <span aria-hidden className='text-base leading-none'>
                    ×
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {history.length > 5 && (
            <button
              type='button'
              onClick={() => {
                trackFeatureUsed('history_show_all', {
                  action: showAllHistory ? 'collapse' : 'expand',
                })
                setShowAllHistory((v) => !v)
              }}
              className='card-hover mt-2 w-full rounded-lg border border-white/[0.06] py-1.5 text-center text-[11px] font-medium text-white/50 hover:text-white/80'
            >
              {showAllHistory ? t('showLess') : t('viewAll', { n: history.length })}
            </button>
          )}
        </div>
      )}

      {/* Install nudge — secondary, so it sits below the paste bar, controls and
          Recent rather than interrupting the core flow. Installing registers the
          Android share target (share a link straight from TikTok/IG/YouTube). */}
      {!state.videoMetadata && !state.loading && <InstallPrompt />}

      {/* Results — expand directly under the paste bar.
          scroll-mt-24: the success handler calls scrollIntoView({block:'start'}),
          which pins this section flush to the viewport top. On mobile the
          collapsing address bar overlays that strip and eats the card header
          ("top disappears"). scroll-margin-top leaves ~6rem so the header always
          clears the browser chrome. */}
      <div tabIndex={-1} className='results-section ph-no-capture mt-6 space-y-4 scroll-mt-24 outline-none'>
        {(() => {
          // Plain conditional + CSS reveal. key={message.text} remounts on new
          // text so the entrance re-fires as state feedback. No height
          // animation to stall, no 0-height ghost left in the space-y flow.
          const message = state.message
          if (!message) return null
          const { kind, text } = message
          const isError = kind === 'error'
          // With a result on screen, everything but a failure speaks from the
          // card: the card itself confirms a resolve, and the line under the
          // download buttons reports a save or a cancel. The banner above the
          // card added a row and pushed the result down on a phone. Screen
          // readers still hear it from this hidden live region.
          if (
            !isError &&
            state.videoMetadata &&
            (kind === 'success' || hasTransferSlot)
          ) {
            return (
              <p key={text} role='status' aria-live='polite' className='sr-only'>
                {displayMessage(t, message)}
              </p>
            )
          }
          const isDone = kind === 'success' || kind === 'saved'
          return (
            <div
              key={text}
              // A failure interrupts; a confirmation waits its turn. Announcing
              // "this post is private" politely means it queues behind whatever
              // the page was already reading out, and somebody using a screen
              // reader hears the reason for the silence long after the silence.
              // Safe to switch per message because key={text} remounts the
              // element, so no live region ever changes role in place.
              role={isError ? 'alert' : 'status'}
              aria-live={isError ? 'assertive' : 'polite'}
              className={`animate-section-in p-3 rounded-xl text-center text-balance text-sm md:text-base ${
                isError
                  ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                  : isDone
                    ? 'bg-green-500/20 text-green-300 border border-green-500/30'
                    // A status in progress is nobody's failure. The old single
                    // string treated it like one and painted the whole banner
                    // red for "downloading…" - red means stop, so a routine
                    // transfer flashed a disaster.
                    : 'bg-white/5 text-white/80 border border-white/15'
              }`}
            >
              {displayMessage(t, message)}
              {isError && message.retry !== false && !isResolvingOrDownloading(state) && retryLink && (
                // A failed resolve usually means "the source hiccuped", not
                // "give up" — offer the retry where the failure is, instead
                // of making someone scroll up and re-click Process. Gated on
                // isResolvingOrDownloading because an in-flight status is not
                // an error either: without it, every running transfer offers
                // to restart itself.
                <button
                  type='button'
                  onClick={() => {
                    trackRetryClicked({ surface: 'resolve_error' })
                    void handleProcess(retryLink, 'retry')
                  }}
                  className='btn-press mx-auto mt-2 block rounded-lg border border-white/25 px-3 py-1 text-xs font-semibold transition-colors hover:bg-white/10'
                >
                  {t('tryAgain')}
                </button>
              )}
              {isError && message.videoInstead && !isResolvingOrDownloading(state) && retryLink && (
                // The MP3 refusal names its way out; this is that way in one
                // tap. Video becomes the choice for this platform too, so the
                // next link from it doesn't walk into the same refusal.
                <button
                  type='button'
                  onClick={() => {
                    trackRetryClicked({ surface: 'video_instead' })
                    changeFormat('video')
                    const platform = detectPlatform(retryLink) as SupportedPlatform
                    rememberPlatformFormat(platform, 'video')
                    setPlatformFormatMap(getStoredFormatMap())
                    void handleProcess(retryLink, 'retry', 'video')
                  }}
                  className='btn-press mx-auto mt-2 block rounded-lg border border-white/25 px-3 py-1 text-xs font-semibold transition-colors hover:bg-white/10'
                >
                  {d('Save the video instead')}
                </button>
              )}
            </div>
          )
        })()}

        {batchMisses.length > 0 && !isResolvingOrDownloading(state) && (
          // The other half of "Saved 14 of 20". A count is not an answer: the
          // six that failed are usually a couple of private posts and a typo,
          // and which is which is only visible if the links are shown.
          <Surface
            elevation='raised'
            className='animate-section-in space-y-3 p-4'
          >
            <p className='text-sm font-medium text-white/75'>
              {missesHeading(batchMisses.length)}
            </p>
            <ul className='space-y-1 text-xs text-white/50'>
              {batchMisses.slice(0, MISSES_SHOWN).map((url) => (
                <li key={url} className='truncate'>
                  {shortLink(url)}
                </li>
              ))}
              {batchMisses.length > MISSES_SHOWN && (
                <li className='text-white/55'>
                  {d('and {n} more', { n: batchMisses.length - MISSES_SHOWN })}
                </li>
              )}
            </ul>
            <button
              type='button'
              onClick={retryMisses}
              className='btn-press rounded-lg border border-white/25 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-white/10'
            >
              {missesRetryLabel(batchMisses.length)}
            </button>
          </Surface>
        )}

        {/* Batch mode: show a compact per-link progress line instead of the
            single-result skeleton while a pasted list resolves. */}
        {batch && (
          <Surface
            elevation='raised'
            className='animate-section-in space-y-2 p-4'
            role='status'
            aria-live='polite'
          >
            <div className='flex items-center justify-between text-sm text-white/80'>
              <span className='flex items-center gap-2'>
                <SpinnerIcon className='h-4 w-4' />
                {d('Resolving link {n} of {total}…', {
                  n: Math.min(batch.done + 1, batch.total),
                  total: batch.total,
                })}
              </span>
              <span className='text-xs text-white/50'>{d('{n} saved', { n: batch.saved })}</span>
            </div>
            <div className='h-1.5 w-full overflow-hidden rounded-full bg-white/10'>
              <div
                className='h-full rounded-full bg-gradient-to-r from-cyan-400 to-sky-400 transition-[width] duration-200 ease-out'
                style={{
                  width: `${Math.round((batch.done / batch.total) * 100)}%`,
                }}
              />
            </div>
          </Surface>
        )}

        {state.loading && !batch && !state.videoMetadata && (
          <AfterPaint now={state.replacedResult}>
            {/* The platform comes from the link, so this is known before the
                first request and doubles as a receipt that the paste was
                understood. */}
            <ResolveNarration platform={detectPlatform(state.url)} />
            <ResultsSkeleton />
          </AfterPaint>
        )}

          {state.videoMetadata && (
            // CSS entrance (not framer initial:opacity-0). On mobile the main
            // thread is busy decoding carousel images, which starves framer's
            // rAF animation-start and leaves the card stuck at opacity:0 for
            // seconds. animate-card-enter runs on the compositor and never
            // drops below 0.6 opacity, so the card is always visible.
            <Surface elevation='raised' className='animate-card-enter p-[min(1rem,5vw)] space-y-4'>
              <div className='flex items-start space-x-3'>
                {state.videoMetadata.thumbnail && (
                  <img
                    src={state.videoMetadata.thumbnail}
                    alt={t('thumbnailAlt')}
                    loading='lazy'
                    decoding='async'
                    className='w-16 h-16 md:w-20 md:h-20 rounded-lg object-cover flex-shrink-0'
                    onLoad={(e) => {
                      const img = e.currentTarget
                      setThumbSize({ src: img.src, w: img.naturalWidth, h: img.naturalHeight })
                    }}
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                  />
                )}
                <div className='flex-1 min-w-0'>
                  {/* break-words: a source can hand back one unbroken token
                      (base64, a Bangla hashtag run) that no space or hyphen
                      rescues — without it such a token escapes the card.
                      line-clamp-2 keeps any *breaking* worst case to two
                      lines; both guards solve different halves. w-fit keeps a
                      left-to-right title beside the picture on the Arabic page:
                      aligning it right makes Chrome drop the "…". */}
                  <h3 dir='auto' className='w-fit max-w-full break-words text-white font-medium text-sm md:text-base line-clamp-2'>
                    {state.videoMetadata.title}
                  </h3>
                  {resultAuthor && (
                    <p className='break-words line-clamp-2 text-white/70 text-xs md:text-sm mt-1'>
                      {t('byAuthor', { author: resultAuthor })}
                    </p>
                  )}
                  {(state.videoMetadata.duration > 0 ||
                    !!state.videoMetadata.sizeBytes) && (
                    <p className='text-white/50 text-xs mt-1 tabular-nums'>
                      {state.videoMetadata.duration > 0 && (
                        <>
                          {Math.floor(state.videoMetadata.duration / 60)}:
                          {(state.videoMetadata.duration % 60)
                            .toString()
                            .padStart(2, '0')}
                        </>
                      )}
                      {state.videoMetadata.duration > 0 &&
                        !!state.videoMetadata.sizeBytes && (
                          <span className='mx-1.5 text-white/25'>·</span>
                        )}
                      {formatBytes(state.videoMetadata.sizeBytes)}
                    </p>
                  )}
                  {/* "You already have this one." The question somebody working
                      through a folder of posts actually has, and the only place
                      that can answer it is the Recent list, which is local. Shown
                      only when a file really reached the disk — a link that was
                      merely pasted before is not one you have. */}
                  {savedNote && (
                    <p className='mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/55'>
                      <CheckIcon className='h-3 w-3 flex-shrink-0 text-cyan-300/80' />
                      {savedNote}
                    </p>
                  )}
                  {state.originalUrl &&
                    (() => {
                      const platform = state.videoMetadata?.platform
                      const platformConfig: Partial<
                        Record<
                          NonNullable<typeof platform>,
                          {
                            label: string
                            Icon: React.ComponentType<{ className?: string }>
                            color: string
                          }
                        >
                      > = {
                        tiktok: {
                          label: t('viewOn', { site: 'TikTok' }),
                          Icon: TikTokIcon,
                          color: 'text-pink-400 hover:text-pink-300',
                        },
                        twitter: {
                          label: t('viewOn', { site: 'Twitter/X' }),
                          Icon: TwitterXIcon,
                          color: 'text-sky-400 hover:text-sky-300',
                        },
                        instagram: {
                          label: t('viewOn', { site: 'Instagram' }),
                          Icon: InstagramIcon,
                          color: 'text-fuchsia-400 hover:text-fuchsia-300',
                        },
                        facebook: {
                          label: t('viewOn', { site: 'Facebook' }),
                          Icon: FacebookIcon,
                          color: 'text-blue-400 hover:text-blue-300',
                        },
                        youtube: {
                          label: t('viewOn', { site: 'YouTube' }),
                          Icon: YouTubeIcon,
                          color: 'text-red-400 hover:text-red-300',
                        },
                      }
                      const fallback = {
                        label: t('viewOriginal'),
                        Icon: ExternalLinkIcon,
                        color: 'text-cyan-400 hover:text-cyan-300',
                      }
                      const cfg =
                        (platform && platformConfig[platform]) || fallback
                      return (
                        <a
                          href={state.originalUrl}
                          target='_blank'
                          rel='noopener noreferrer'
                          onClick={() =>
                            trackFeatureUsed('source_link', { action: platform || 'unknown' })
                          }
                          className={`inline-flex items-center gap-1 mt-2 text-xs transition-colors underline underline-offset-2 break-all ${cfg.color}`}
                        >
                          <cfg.Icon className='w-3 h-3 flex-shrink-0' />
                          {cfg.label}
                        </a>
                      )
                    })()}
                </div>
              </div>

              {/* Order: what it is, how to get it, then a look at it. The
                  preview used to come first and pushed the download button
                  more than a screen below the header on a phone. */}
              {/* Re-pick rendition — re-resolve the SAME link as HD / Data
                  saver / MP3 without making the user re-paste. Hidden for photo
                  carousels and embed-only results (no single stream to swap). */}
              {(() => {
                const meta = state.videoMetadata
                const hasStream = !!state.downloadUrl || !!state.audioUrl
                const isGallery =
                  meta?.isPhotoCarousel || (meta?.images?.length ?? 0) > 0
                if (!hasStream || isGallery) return null
                const active: 'hd' | 'sd' | 'audio' =
                  format === 'audio' ? 'audio' : quality
                const options: Array<{
                  key: 'hd' | 'sd' | 'audio'
                  label: string
                  onPick: () => void
                }> = [
                  { key: 'hd', label: 'HD', onPick: () => reResolve('video', 'hd') },
                  {
                    key: 'sd',
                    label: t('dataSaver'),
                    onPick: () => reResolve('video', 'sd'),
                  },
                  {
                    key: 'audio',
                    label: 'MP3',
                    onPick: () => reResolve('audio', quality),
                  },
                ]
                return (
                  // Wraps as a whole: in Arabic at 360px the label and "Data
                  // saver" each broke onto two lines inside the row. The choices wrap
                  // inside their pill only when it has a line of its own and is still
                  // too wide: doubled text cut HD and MP3 off a 320 px phone.
                  <div className='flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-xs'>
                    <span className='whitespace-nowrap text-white/65'>{t('getItAs')}</span>
                    <div
                      role='group'
                      aria-label={t('getItAsAria')}
                      className='inline-flex flex-wrap justify-center rounded-[1.25rem] border border-white/10 bg-white/[0.03] p-0.5'
                    >
                      {options.map((o) => {
                        const isActive = active === o.key
                        const isPending = repicking === o.key
                        return (
                          <button
                            key={o.key}
                            type='button'
                            onClick={o.onPick}
                            disabled={repicking !== null}
                            aria-pressed={isActive}
                            className={`flex items-center gap-1 rounded-full px-[min(0.875rem,4.5vw)] py-1.5 text-center font-medium transition-colors disabled:cursor-not-allowed md:px-3 md:py-1 ${
                              isActive
                                ? 'bg-cyan-400/90 text-[#04171b]'
                                : 'text-white/55 hover:text-white disabled:opacity-50'
                            }`}
                          >
                            {isPending && <SpinnerIcon className='h-3 w-3' />}
                            {o.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}

              {limitNotice && (
                <p
                  role='status'
                  className='rounded-xl bg-white/5 px-4 py-3 text-sm leading-relaxed text-white/75 ring-1 ring-inset ring-white/10'
                >
                  {embedCaption(state.videoMetadata?.embedUrl, false, limitNotice === 'audio_only')}
                </p>
              )}

              {/* Download Buttons */}
              {(() => {
                const hasImagesForSlideshow =
                  slideshowRenderOffered(process.env.NEXT_PUBLIC_DEPLOY_TARGET) &&
                  state.videoMetadata?.isPhotoCarousel &&
                  (state.videoMetadata?.images?.length ?? 0) > 0
                const showVideoButton =
                  !!state.downloadUrl || hasImagesForSlideshow
                const showAudioButton = !!state.audioUrl
                const isRendering =
                  !!state.videoMetadata?.isPhotoCarousel && !state.downloadUrl
                if (!showVideoButton && !showAudioButton) return null
                return (
                  <div
                    className={`grid gap-3 ${
                      showVideoButton && showAudioButton
                        ? 'grid-cols-1 md:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {showVideoButton && (
                      <TransferButton
                        onClick={
                          state.downloadUrl
                            ? handleVideoDownload
                            : handleSlideshowRender
                        }
                        busy={state.downloading}
                        pct={state.progress}
                        waitingLabel={
                          cleaningLabel ?? (isRendering ? t('renderingBtn') : t('downloadingBtn'))
                        }
                        progressLabel={(pct) => {
                          if (cleaningLabel) return `${cleaningLabel} ${pct}%`
                          if (isRendering) return `${t('renderingBtn')} ${pct}%`
                          return t('progressLine', { pct })
                        }}
                        disabled={state.downloadingImages}
                        className='btn-grad btn-press group py-3 px-4 disabled:opacity-50 disabled:cursor-not-allowed font-semibold rounded-xl flex items-center justify-center text-sm md:text-base gap-2'
                      >
                        <span
                          className='pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full bg-gradient-to-r from-transparent via-white/40 to-transparent transition-transform duration-1000 ease-out'
                          aria-hidden
                        />
                        <span className='relative flex items-center gap-2'>
                          <DownloadIcon className='flex-shrink-0 h-5 w-5' />
                          <span>
                            {state.videoMetadata?.isPhotoCarousel
                              ? t('videoSlideshowBtn')
                              : t('videoBtn')}
                          </span>
                        </span>
                      </TransferButton>
                    )}

                    {showAudioButton && (
                      <TransferButton
                        onClick={handleAudioDownload}
                        busy={state.downloadingAudio}
                        pct={state.progress}
                        waitingLabel={t('downloadingBtn')}
                        progressLabel={(pct) => t('progressLine', { pct })}
                        disabled={state.downloadingImages}
                        className='btn-ghost btn-press py-3 px-4 disabled:opacity-50 disabled:cursor-not-allowed font-semibold rounded-xl flex items-center justify-center text-sm md:text-base gap-2'
                      >
                        <span className='relative flex items-center gap-2'>
                          <MusicIcon className='flex-shrink-0 h-5 w-5' />
                          <span>
                            {state.videoMetadata?.isPhotoCarousel
                              ? t('downloadAudioBtn')
                              : t('extractAudio')}
                          </span>
                        </span>
                      </TransferButton>
                    )}
                  </div>
                )
              })()}

              {/* Both files, one tap. Only where there are genuinely two files
                  to get — a video AND a separate audio track — and only for
                  supporters, because what it removes is the second tap and the
                  wait between, never access to anything. A carousel is excluded
                  for the same reason auto-save excludes it: the gallery is a
                  selection, not a file. */}
              {canSaveBoth && (
                <button
                  onClick={handleSaveBoth}
                  disabled={isResolvingOrDownloading(state)}
                  className='btn-ghost btn-press w-full rounded-xl px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50'
                >
                  <span className='relative inline-flex items-center gap-2'>
                    <DownloadIcon className='h-4 w-4 flex-shrink-0' />
                    {t('saveBoth')}
                  </span>
                </button>
              )}

              {hasTransferSlot && (
                <TransferStatus
                  busy={
                    state.downloading ||
                    state.downloadingAudio ||
                    state.downloadingImages
                  }
                  pct={state.progress}
                  work={cleaningLabel}
                  onCancel={cancelTransfer}
                  onBackground={
                    canBackground && !cleaning ? () => moveToBackground('button') : undefined
                  }
                  note={
                    state.message
                      ? transferNote(
                          state.message,
                          displayMessage(t, state.message),
                          t('savedShort'),
                        )
                      : undefined
                  }
                  // The other half of a download on a phone. The file is on
                  // the device now, but what somebody came to do is put it in
                  // a chat, and finding it again in Downloads is where people
                  // give up. Rendered only where the OS really takes this file
                  // (lib/shareFile). It lives in this fixed-height slot rather
                  // than under the banner, where it grew the banner by a row
                  // and pushed the whole card down the moment a save finished.
                  idleAction={
                    isDoneMessage(state.message) && canSendToApp
                      ? {
                          label: lastSaved.failed
                            ? t('sendFailed')
                            : t('sendToApp'),
                          onClick: () => void handleSendToApp(),
                        }
                      : undefined
                  }
                />
              )}

              {/* iOS: video downloads land in Files, not the camera roll, so
                  point users at the shortest route to Photos. Only for a real
                  video stream (MP3/Files-only downloads don't need it).

                  Two routes now, and the hint has to name the one that is
                  actually on screen. Before a save there is only the long way
                  round — Files, open, Share, Save Video. Once a file is in hand
                  the share sheet is one tap away in the banner above, and
                  telling somebody to go hunting in Files while that button sits
                  there is teaching the worse path. */}
              {isIOS &&
                !!state.downloadUrl &&
                !state.videoMetadata?.isPhotoCarousel && (
                  <p className='text-center text-[11px] leading-relaxed text-white/50'>
                    {canSendToApp
                      ? t('iosSavedFiles')
                      : t('iosSaveHint')}
                  </p>
                )}

              {/* Preview Toggle (downloadable video or embed-only fallback) */}
              {(state.downloadUrl || state.videoMetadata?.embedUrl) && (
                <button
                  onClick={() => {
                    trackFeatureUsed('preview', {
                      action: state.showPreview ? 'hide' : 'show',
                    })
                    togglePreview()
                  }}
                  className='btn-ghost btn-press w-full py-2.5 px-[min(1rem,5vw)] font-semibold rounded-xl flex items-center justify-center text-sm md:text-base'
                >
                  <span className='relative'>
                    {state.showPreview ? t('hidePreview') : t('showPreview')}
                  </span>
                </button>
              )}

              {/* Video Preview (direct stream). For YouTube we prefer the
                  lightweight embed below so previewing doesn't trigger a full
                  yt-dlp download. */}
              {state.showPreview &&
                state.downloadUrl &&
                !state.videoMetadata?.embedUrl && (
                  <div className='animate-section-in space-y-3'>
                    {/* Deliberately the same-origin /api/video proxy, NOT the
                        direct tunnel the download button uses.

                        A media element requests bytes with a Range header, and
                        Cobalt tunnels answer that with a `206` that omits the
                        mandatory `Content-Range`. Browsers reject such a
                        response outright, so pointing <video> at the tunnel
                        produces a preview that always fails while the download
                        — a plain GET, no Range, clean `200` — works fine.
                        resolveRangeResponse() in lib/proxyHeaders.ts repairs
                        that shape, so going through the proxy is what makes
                        playback (and seeking) work at all.

                        The bandwidth argument still holds for downloads, which
                        is the high-volume path and still goes browser→tunnel
                        direct. A preview costs two extra clicks (Show preview,
                        then play) and preload='none' means nothing is fetched
                        until the user actually presses play. */}
                    <div
                      className='relative max-h-[60dvh] w-full bg-black rounded-xl overflow-hidden ring-1 ring-inset ring-white/10 shadow-lg'
                      style={{ aspectRatio: previewAspect }}
                    >
                      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- a preview of someone else's video: the source publishes no caption track */}
                      <video
                        src={state.downloadUrl}
                        poster={state.videoMetadata?.thumbnail || undefined}
                        controls
                        playsInline
                        className='absolute inset-0 h-full w-full object-contain bg-black'
                        preload='none'
                        onPlay={() => trackFeatureUsed('media_play', { action: 'video' })}
                        onError={(e) => {
                          console.error('Video preview error:', e)
                          dispatch({
                            type: 'SET_MESSAGE',
                            payload: {
                              kind: 'info',
                              text: t('previewUnavailable'),
                            },
                          })
                        }}
                      >
                        {t('videoUnsupported')}
                      </video>
                    </div>
                    <p className='text-white/50 text-xs text-center'>
                      {t('pressPlay')}
                    </p>
                  </div>
                )}

              {/* YouTube embed fallback — playable but not downloadable. Shown
                  when free extraction is blocked so the video stays viewable. */}
              {state.showPreview && state.videoMetadata?.embedUrl && (
                <div className='animate-section-in space-y-3'>
                  <div className='relative bg-black rounded-xl overflow-hidden ring-1 ring-inset ring-white/10 shadow-lg aspect-video'>
                    <iframe
                      src={state.videoMetadata.embedUrl}
                      title={state.videoMetadata.title || d('YouTube video')}
                      allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'
                      allowFullScreen
                      loading='lazy'
                      referrerPolicy='strict-origin-when-cross-origin'
                      className='absolute inset-0 h-full w-full'
                    />
                  </div>
                  {!limitNotice && (
                    <p className='text-white/50 text-xs text-center'>
                      {embedCaption(state.videoMetadata?.embedUrl, !!state.downloadUrl, !!state.audioUrl)}
                    </p>
                  )}
                </div>
              )}

              {/* Hear it before saving it. This used to be carousel-only, which
                  left every audio-only result — now the common one, since a
                  YouTube link resolves to audio and picking MP3 lands in the
                  same place — as a title and a Download button with no way to
                  check it is the right track. See lib/audioPreview for which
                  results get it and why the ones with a video or an embed do
                  not. */}
              {offerAudioPreview && (
                <AudioPreview
                  src={state.audioUrl}
                  title={audioLabel.title}
                  subtitle={audioLabel.subtitle}
                />
              )}

              {/* Image Gallery */}
              {state.videoMetadata?.images &&
                state.videoMetadata.images.length > 0 && (
                  <div className='space-y-3'>
                    <button
                      onClick={() => {
                        trackFeatureUsed('gallery', {
                          action: state.showImageGallery ? 'hide' : 'show',
                        })
                        toggleImageGallery()
                      }}
                      aria-expanded={state.showImageGallery}
                      className='btn-ghost btn-press w-full py-2.5 px-[min(1rem,5vw)] font-semibold rounded-xl flex items-center justify-center text-sm md:text-base'
                    >
                      <span className='relative'>
                        {state.showImageGallery
                          ? d('Hide {noun}', { noun: galleryNoun })
                          : d('Show {noun} ({n})', { noun: galleryNoun, n: state.videoMetadata.images.length })}
                      </span>
                    </button>

                    {state.showImageGallery && (
                      // No height animation — a big image grid is exactly what
                      // starved framer's rAF on mobile and left the gallery
                      // collapsed/invisible. CSS reveal is instant, compositor-
                      // only, and can't be stalled. px-1 gives the selected
                      // tiles' inset cyan ring breathing room from the edge.
                      <div className='animate-section-in space-y-3 px-1'>
                        <div className='flex flex-wrap items-center justify-between gap-2 bg-white/[0.03] border border-white/[0.08] rounded-lg p-3'>
                          <span className='min-w-0 text-white text-sm'>
                            {t('selectToDownload', { noun: galleryNoun })}
                          </span>
                          <div className='flex flex-wrap gap-2'>
                            <button
                              onClick={() => {
                                trackFeatureUsed('gallery_select_all', { action: 'all' })
                                selectAllImages(true)
                              }}
                              className='btn-grad px-3 py-1 text-xs font-semibold rounded-md transition-[box-shadow] duration-200'
                            >
                              {t('selectAll')}
                            </button>
                            <button
                              onClick={() => {
                                trackFeatureUsed('gallery_select_all', { action: 'none' })
                                selectAllImages(false)
                              }}
                              className='btn-ghost px-3 py-1 text-xs font-medium rounded-md transition-colors'
                            >
                              {t('selectNone')}
                            </button>
                          </div>
                        </div>

                        {/* Two across on a phone; one when large text makes the tick
                            and the number, which grow with it, cover a half-width tile. */}
                        <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(5.5rem,calc(50%-0.5rem))),1fr))] sm:grid-cols-3 gap-3'>
                          {state.videoMetadata.images.map((image, index) => (
                            // Wrapper is positioning-only (no ring/overflow) so
                            // badges can overlay; the ring lives on the image
                            // button itself — same element as the rounding, so
                            // the outline aligns pixel-perfect to the corners.
                            // `ring-inset` is essential: an OUTWARD ring is a
                            // box-shadow painted outside the element, and this
                            // grid's collapse wrapper (the height-animated
                            // `overflow-hidden` motion.div) would slice that
                            // outward ring off the left/right edge tiles —
                            // permanently for selected tiles and on hover (when
                            // it thickens 1px→2px). An inset ring renders inside
                            // the element's own box, so no ancestor clip can
                            // ever cut it, in any state.
                            <div key={image.id} className='group relative'>
                              <button
                                type='button'
                                onClick={() => {
                                  trackFeatureUsed('lightbox')
                                  setLightboxIndex(index)
                                }}
                                className={`flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-black/30 ring-inset transition duration-200 ${
                                  image.kind === 'video'
                                    ? 'cursor-pointer'
                                    : 'cursor-zoom-in'
                                } ${
                                  image.selected
                                    ? 'ring-2 ring-cyan-400'
                                    : 'ring-1 ring-white/10 hover:ring-2 hover:ring-white/60'
                                }`}
                                aria-label={
                                  image.kind === 'video'
                                    ? d('Play video {n}', { n: index + 1 })
                                    : d('Open image {n} full size', { n: index + 1 })
                                }
                              >
                                {/* object-contain shows the whole image (never
                                    cropped). No hover scale — scaling a
                                    contained image past the cell would clip it
                                    (overflow-hidden) and look cropped on hover. */}
                                <img
                                  src={image.thumbnail || image.url}
                                  alt={
                                    image.kind === 'video'
                                      ? d('Cover frame of video {n}', { n: index + 1 })
                                      : d('Slide {n}', { n: index + 1 })
                                  }
                                  className='h-full w-full object-contain'
                                  loading='lazy'
                                  decoding='async'
                                  onError={retryThumbnailOnce(image.kind)}
                                />
                                {/* A clip has to look like one before it is
                                    opened: without this a video slide is a
                                    still frame in a grid of stills, and the
                                    only way to find out was to tap it. */}
                                {image.kind === 'video' && (
                                  <span className='pointer-events-none absolute inset-0 flex items-center justify-center'>
                                    <span className='flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/25 backdrop-blur-[2px] transition-transform duration-200 group-hover:scale-110'>
                                      <PlayIcon className='ml-0.5 h-5 w-5' />
                                    </span>
                                  </span>
                                )}
                              </button>

                              <button
                                type='button'
                                onClick={(e) => {
                                  e.stopPropagation()
                                  trackFeatureUsed('image_select', {
                                    action: image.selected ? 'deselect' : 'select',
                                  })
                                  toggleImageSelection(image.id)
                                }}
                                aria-pressed={image.selected}
                                aria-label={
                                  image.selected
                                    ? d('Deselect item {n}', { n: index + 1 })
                                    : d('Select item {n}', { n: index + 1 })
                                }
                                className={`absolute top-1.5 end-1.5 flex h-7 w-7 items-center justify-center rounded-full border-2 backdrop-blur-sm transition-all duration-200 ${
                                  image.selected
                                    ? 'border-cyan-400 bg-cyan-400 text-[#04171b]'
                                    : 'border-white/50 bg-black/40 hover:border-white hover:bg-black/60'
                                }`}
                              >
                                {image.selected && (
                                  <CheckIcon className='h-4 w-4 text-[#04171b]' />
                                )}
                              </button>

                              <div className='pointer-events-none absolute top-1.5 start-1.5 rounded bg-black/60 px-2 py-0.5 text-xs font-medium text-white'>
                                {index + 1}
                              </div>

                              <div className='pointer-events-none absolute inset-x-1.5 bottom-1.5 rounded bg-black/40 px-1.5 py-0.5 text-center text-[10px] text-white/80 opacity-0 transition-opacity group-hover:opacity-100'>
                                {image.kind === 'video'
                                  ? t('clickPlay')
                                  : t('clickPreview')}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className='bg-white/[0.03] border border-white/[0.08] rounded-lg p-3 space-y-3'>
                            <div className='flex items-center space-x-3'>
                              <input
                                type='checkbox'
                                id='downloadAsZip'
                                checked={state.downloadImagesAsZip}
                                onChange={(e) => {
                                  trackFeatureUsed('zip_toggle', {
                                    action: e.target.checked ? 'on' : 'off',
                                  })
                                  dispatch({
                                    type: 'SET_DOWNLOAD_IMAGES_AS_ZIP',
                                    payload: e.target.checked,
                                  })
                                }}
                                className='w-4 h-4 flex-shrink-0 accent-cyan-400 bg-white/10 border-white/30 rounded focus:ring-cyan-400 focus:ring-2'
                              />
                              <label
                                htmlFor='downloadAsZip'
                                className='text-white text-sm'
                              >
                                {t('zipLabel')}
                              </label>
                            </div>
                            <p className='text-white/60 text-xs'>
                              {state.downloadImagesAsZip
                                ? t('zipOn', { noun: galleryNoun })
                                : t('zipOff', { noun: galleryNoun })}
                            </p>
                          </div>

                        <TransferButton
                          onClick={handleImageDownload}
                          busy={state.downloadingImages}
                          pct={state.progress}
                          waitingLabel={t('downloadingBtn')}
                          progressLabel={(pct) => t('progressLine', { pct })}
                          disabled={
                            !state.videoMetadata?.images?.some(
                              (img) => img.selected,
                            )
                          }
                          className='btn-grad w-full py-3 px-[min(1rem,5vw)] disabled:opacity-50 disabled:cursor-not-allowed font-semibold rounded-xl transition-[box-shadow,transform] duration-200 flex items-center justify-center text-sm md:text-base gap-2'
                        >
                          <DownloadIcon className='flex-shrink-0 h-5 w-5' />
                          <span>
                            {t('downloadSelected')} (
                            {state.videoMetadata?.images?.filter(
                              (img) => img.selected,
                            ).length || 0}
                            )
                          </span>
                        </TransferButton>
                      </div>
                    )}
                  </div>
                )}

              {/* Extras row. Share and Copy-link apply to every resolved
                  result, so the row's own condition is "there is a result" —
                  gating it on the thumbnail would have hidden both from every
                  long-tail link that resolves without a cover image. The two
                  conditional members (cover image, caption picker) each render
                  nothing when they do not apply, so the common path gains no
                  noise. On a phone they share lines two by two and an odd last one
                  fills its own; "Copy link" → "Copied" re-flows nothing. The 6rem
                  floor follows the text size: two fixed columns printed the labels
                  over each other on a 320 px phone with doubled text. */}
              {state.originalUrl && (
                <div data-extras className='flex flex-wrap gap-2 max-sm:[&>*]:grow max-sm:[&>*]:basis-[max(6rem,calc(50%-0.5rem))] sm:items-center sm:justify-center'>
                  {state.videoMetadata?.thumbnail && (
                    <ThumbnailButton
                      url={state.videoMetadata.thumbnail}
                      title={state.videoMetadata.title}
                    />
                  )}
                  <ShareButton
                    title={state.videoMetadata?.title || state.originalUrl}
                    url={state.originalUrl}
                  />
                  <CopyLinkButton url={state.originalUrl} />
                  {state.videoMetadata?.platform === 'youtube' &&
                    (() => {
                      const ytId = parseYouTubeId(state.originalUrl)
                      return ytId ? <SubtitlePicker videoId={ytId} /> : null
                    })()}
                </div>
              )}

              {/* Every tenth link of the day, on the result it belongs to: under the
                  buttons, where it is seen, and above none of them. */}
              {state.videoMetadata && !state.loading && thanks > 0 && (
                <ProNudge
                  id='tenth-link'
                  tone='row'
                  action={t('proHeroLink')}
                  lede={d('{count} links today, all free. If this site helps you, supporting it pays for the servers.', { count: thanks })}
                />
              )}
            </Surface>
          )}
        </div>

      {/* Sponsor card — only after a result exists, never while resolving,
          and always below the download controls. It stays through a download:
          unmounting it on start and back on finish moved the page twice. */}
      {state.videoMetadata && !state.loading && (
        <PromoSlot placement='post-result' platform={state.videoMetadata.platform} />
      )}

      {/* Under the result and under our apps' cards, never above either:
          above the result it pushed the download buttons below the fold on a
          phone, and the apps' cards come first by the owner's call. Only
          after a resolve, and only when its turn comes (attachedNudgeDue) — the ask is a plus, so it
          must read as a footnote and not a drumbeat. This is the single
          point in the flow where the visitor has what they came for and is
          not waiting on anything. Keyed to the result, not the message, so a
          save doesn't unmount it and move everything under it. */}
      {state.videoMetadata && !state.loading && thanks === 0 && attachedNudgeDue(resolvesToday) && (
        <div className='mt-4'>
          <ProNudge
            id={attachedNudge}
            tone='attached'
            action={t('seeHow')}
            href={attachedNudge === 'free-run' ? '#batch' : undefined}
            lede={
              <>
                {attachedNudge === 'free-run' &&
                  d('{count} links today, one at a time. Paste up to {max} together instead, free once a day.', { count: resolvesToday, max: MAX_BATCH_URLS })}
                {attachedNudge === 'links-today' &&
                  d('{count} links today, one at a time. Supporters paste up to {max} at once, and each video saves itself.', { count: resolvesToday, max: MAX_BATCH_URLS })}
                {attachedNudge === 'auto-save' &&
                  d('Downloads here stay free. Supporters skip the second tap: a link saves itself as soon as it resolves.')}
              </>
            }
          />
        </div>
      )}


      {lightboxIndex !== null && state.videoMetadata?.images && (
        <ImageLightbox
          images={state.videoMetadata.images}
          activeIndex={lightboxIndex}
          platform={state.videoMetadata.platform}
          author={state.videoMetadata.author}
          title={state.videoMetadata.title}
          filenameTemplate={filenameTemplate}
          onClose={() => setLightboxIndex(null)}
          onPrev={() =>
            setLightboxIndex((i) => {
              const total = state.videoMetadata?.images?.length ?? 0
              if (i === null || total === 0) return i
              return (i - 1 + total) % total
            })
          }
          onNext={() =>
            setLightboxIndex((i) => {
              const total = state.videoMetadata?.images?.length ?? 0
              if (i === null || total === 0) return i
              return (i + 1) % total
            })
          }
        />
      )}
    </div>
  )
}
