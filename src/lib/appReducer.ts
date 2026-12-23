/**
 * One gallery slide as the client sees it. `kind` mirrors the server's
 * `types.ts` shape: a carousel can hold clips as well as stills, and absent
 * means image — which is what every entry meant before it could hold one.
 */
export interface ImageData {
  id: string
  url: string
  thumbnail: string
  selected: boolean
  kind?: 'image' | 'video'
}

// Single source of truth lives in validator.ts; re-exported here so existing
// imports from '@/lib/appReducer' keep working.
import type { SupportedPlatform } from './validator'
export type { SupportedPlatform }

export interface VideoMetadata {
  title: string
  author: string
  duration: number
  /** Bytes of the primary stream, when the source said. See types.ts. */
  sizeBytes?: number
  thumbnail: string
  images?: ImageData[]
  platform?: SupportedPlatform
  isPhotoCarousel?: boolean
  musicTitle?: string
  musicAuthor?: string
  rawMusicUrl?: string
  // Present (YouTube fallback) when the video can be played via an embedded
  // player but not downloaded. The UI shows the embed and hides download buttons.
  embedUrl?: string
  // Cobalt-tunnel URLs the browser can download DIRECTLY (Content-Disposition:
  // attachment, streams from any IP), bypassing our /api/video|audio proxy to
  // save the function's egress. When set, the download button navigates the
  // browser straight to this URL; when absent it falls back to the proxied
  // downloadUrl/audioUrl (fetch + progress bar). Preview always uses the proxy.
  directVideoUrl?: string
  directAudioUrl?: string
  // Whether the direct URL is served as `Content-Disposition: attachment`.
  // True for cobalt tunnels, which the browser's download manager can be handed
  // directly. False for a raw CDN URL (a browser-side tikwm resolve), where
  // navigating at it would display the file instead of saving it — so a failed
  // direct download must retry through the proxy rather than an iframe.
  directIsAttachment?: boolean
}

/**
 * What a status line IS, not what its text happens to contain.
 *
 * `message` used to be a plain string whose kind was inferred from emoji
 * markers inside the prose — a parse of our own copy, and every reader
 * (banner classes, screen-reader role, Pro nudge, Recent stamping) ran its
 * own copy of the same sniffing list. The marker list drifted the moment a
 * success string stopped carrying its emoji, so the kind travels with the
 * message now and the string is only ever words.
 *
 * - `info`  neutral status ("Preparing your download…"). Not a failure, so
 *   it must not paint the banner red.
 * - `success` a resolve finished; nothing has landed on disk yet.
 * - `saved` a file actually reached the visitor's disk — narrower than
 *   success, and the Recent stamp and the Pro nudge key off the difference.
 * - `error` a failure; the only kind that interrupts (alert / assertive)
 *   and offers a retry.
 */
export type MessageKind = 'info' | 'success' | 'saved' | 'error'

export interface AppMessage {
  kind: MessageKind
  text: string
  /** False when "Try again" cannot help (see errorMessages.failureRetry). Absent = offer it. */
  retry?: boolean
  /** True when the same link as a video would work (the MP3 supporter refusal). */
  videoInstead?: boolean
}

export interface AppState {
  url: string
  originalUrl: string
  loading: boolean
  downloading: boolean
  downloadingAudio: boolean
  downloadingImages: boolean
  message: AppMessage | null
  downloadUrl: string
  audioUrl: string
  videoMetadata: VideoMetadata | null
  showPreview: boolean
  showImageGallery: boolean
  downloadType: 'video' | 'audio'
  downloadImagesAsZip: boolean
  // Active-download progress: 0–100 when the stream reports a Content-Length,
  // null when indeterminate (chunked response) or no download is running.
  progress: number | null
  /** The last reset cleared a result or a message off the screen. Kept here, not
      in the component: "paste anywhere" submits with its first render's state. */
  replacedResult: boolean
}

export type AppAction =
  | { type: 'SET_URL'; payload: string }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_DOWNLOADING'; payload: boolean }
  | { type: 'SET_DOWNLOADING_AUDIO'; payload: boolean }
  | { type: 'SET_DOWNLOADING_IMAGES'; payload: boolean }
  | { type: 'SET_MESSAGE'; payload: AppMessage }
  | { type: 'SET_DOWNLOAD_URL'; payload: string }
  | { type: 'SET_AUDIO_URL'; payload: string }
  | { type: 'SET_VIDEO_METADATA'; payload: VideoMetadata | null }
  | { type: 'SET_DOWNLOAD_TYPE'; payload: 'video' | 'audio' }
  | { type: 'SET_DOWNLOAD_IMAGES_AS_ZIP'; payload: boolean }
  | { type: 'SET_PROGRESS'; payload: number | null }
  | { type: 'TOGGLE_PREVIEW' }
  | { type: 'TOGGLE_IMAGE_GALLERY' }
  | { type: 'TOGGLE_IMAGE_SELECTION'; payload: string }
  | { type: 'SELECT_ALL_IMAGES'; payload: boolean }
  | { type: 'RESET_DOWNLOAD_STATE' }
  | {
      type: 'SET_DOWNLOAD_SUCCESS'
      payload: {
        downloadUrl?: string
        metadata: VideoMetadata
        audioUrl?: string
        originalUrl: string
        /** Phone-width screen at resolve time (see autoOpensPreview). */
        compact?: boolean
      }
    }

export const initialState: AppState = {
  url: '',
  originalUrl: '',
  loading: false,
  downloading: false,
  downloadingAudio: false,
  downloadingImages: false,
  message: null,
  downloadUrl: '',
  audioUrl: '',
  videoMetadata: null,
  showPreview: false,
  showImageGallery: false,
  downloadType: 'video',
  downloadImagesAsZip: false,
  progress: null,
  replacedResult: false,
}

/**
 * Whether a fresh result opens its player without being asked.
 *
 * Opening it is close to free on the ordinary path: the `<video>` is
 * `preload='none'`, so no media byte moves until the visitor presses play, and
 * the poster is the same URL as the thumbnail already painted in the card
 * above it — a cache hit, not a second fetch. So for a TikTok or an Instagram
 * reel, auto-opening costs nothing and saves a click.
 *
 * Three cases where it stays shut:
 *
 *   - An unknown payload shape (`platform === undefined`). That is an older or
 *     foreign result we genuinely know nothing about.
 *   - An embed (the YouTube fallback). That iframe is not `preload='none'` and
 *     cannot be: mounting it loads a megabyte of third-party player
 *     immediately, for a visitor who is usually about to click Download.
 *   - Carousels, which have no video to preview — the gallery is the content.
 *
 * A `generic` link used to sit in that list too, back when its extractor
 * returned whatever tag it happened to scrape. It no longer does: the server
 * only returns a generic downloadUrl after verifying the URL serves media and
 * not a web page (see verifyStreamReachable), so by the time this decision is
 * made the one thing worth waiting for — "is this actually a video" — has
 * already been answered. Staying shut now costs every long-tail site a click
 * for protection it no longer needs.
 */
export function autoOpensPreview({
  platform,
  hasVideo,
  hasEmbed,
  isCarousel,
  compact = false,
}: {
  platform: SupportedPlatform | undefined
  hasVideo: boolean
  hasEmbed: boolean
  isCarousel: boolean
  /**
   * Phone width. Shut there: a 350 px player under the buttons pushed
   * everything after the result (our own apps' cards) a full screen down,
   * and the header's thumbnail already shows which post this is.
   */
  compact?: boolean
}): boolean {
  if (compact) return false
  if (isCarousel) return false
  if (hasEmbed) return false
  if (!hasVideo) return false
  return platform !== undefined
}

/**
 * True while a link is being resolved or a file is actively transferring —
 * `state.loading` covers only the former; the latter is three independent
 * flags because video/audio/images can each be mid-transfer on their own.
 *
 * Two readers, which is why it lives here rather than in the component: the
 * promo slot (which must stay off-screen for the whole paste-to-download
 * path), and the banner's retry offer. The banner needs it because an `info`
 * status like "Preparing your download…" is not a failure and must not offer
 * a restart mid-transfer — a retry is only ever meaningful once nothing is
 * in flight.
 */
/**
 * What the main button says. It is disabled for every busy state, and a dimmed
 * plain "Download" during a transfer read as a broken button: people kept
 * tapping it (rage and dead clicks on /). Every busy state gets a spinner.
 */
/**
 * Every label the main button can wear. The button reserves the width of the
 * longest, so a label missing here would resize it mid-transfer.
 */
/**
 * How the last transfer ended, for the line under the download buttons. A
 * resolve's own "processed" message has nothing to add there: the card is
 * the confirmation.
 */
export function transferNote(
  message: AppMessage | null,
  text: string,
  savedText: string,
): { tone: 'saved' | 'info'; text: string } | undefined {
  // A save reads as the short "Saved": the full sentence
  // ("Video downloaded successfully! 🎉") truncated beside "Send to an app"
  // on a phone. Screen readers still get the sentence from the live region.
  if (message?.kind === 'saved') return { tone: 'saved', text: savedText }
  if (message?.kind === 'info') return { tone: 'info', text }
  return undefined
}

/**
 * What the main Download button does with an empty box. The box clears
 * itself after a resolve, so a visitor looking at a result and pressing the
 * big "Download" got "Enter a link" and pressed again, four or five times
 * (PostHog rage clicks, 2026-11-10/11, every cluster with a result on
 * screen). With a result there, the button downloads it. A gallery has no
 * single obvious file, so it keeps the prompt.
 */
export function emptyBoxDownload(
  state: Pick<AppState, 'videoMetadata' | 'downloadUrl' | 'audioUrl'>,
): 'video' | 'audio' | null {
  if (!state.videoMetadata) return null
  if (state.downloadUrl) return 'video'
  if (state.audioUrl) return 'audio'
  return null
}

/**
 * Whether the Recent list may appear now. It sits above the results, so a
 * list that first appears while a result is on screen (the very first save
 * adds the first row) pushes that result down under the visitor's eyes. It
 * waits for a moment where nothing below it is being read: no result on
 * screen, or the visitor is typing the next link.
 */
export function mayRevealRecent(input: {
  historyCount: number
  hasResult: boolean
  url: string
}): boolean {
  if (input.historyCount === 0) return false
  return !input.hasResult || input.url.trim() !== ''
}

/**
 * Whether the "not saved yet" bar above Recent is shown, and the latch it
 * carries across renders. Saving the result on screen can drop the count from
 * two to one; removing the bar then shrinks Recent by 42px and pulls the
 * result up under the visitor (0.06 CLS on a returning phone). Once the bar is
 * up alongside a result it stays until that result clears, then the >1 rule
 * resumes. Without a result it is simply shown for two or more unsaved links.
 */
export function unsavedBarState(input: {
  count: number
  hasResult: boolean
  kept: boolean
}): { show: boolean; kept: boolean } {
  if (!input.hasResult) return { show: input.count > 1, kept: false }
  if (input.count === 0) return { show: false, kept: false }
  if (input.count > 1) return { show: true, kept: true }
  return { show: input.kept, kept: input.kept }
}

export const MAIN_BUTTON_LABELS = [
  'downloadBtn',
  'processing',
  'downloadingBtn',
] as const

export function mainButtonLabel(
  state: Pick<
    AppState,
    'loading' | 'downloading' | 'downloadingAudio' | 'downloadingImages'
  >,
): (typeof MAIN_BUTTON_LABELS)[number] {
  if (state.loading) return 'processing'
  if (isResolvingOrDownloading(state)) return 'downloadingBtn'
  return 'downloadBtn'
}

export function isResolvingOrDownloading(
  state: Pick<
    AppState,
    'loading' | 'downloading' | 'downloadingAudio' | 'downloadingImages'
  >,
): boolean {
  return (
    state.loading ||
    state.downloading ||
    state.downloadingAudio ||
    state.downloadingImages
  )
}

/**
 * The link a retry should re-run, or '' when there is nothing to retry.
 *
 * `originalUrl` is the obvious answer and is also the wrong one on its own: it
 * names the link a *result* came from, and a resolve that failed produced no
 * result — `RESET_DOWNLOAD_STATE` clears it at the start of every attempt. So
 * the banner's retry button, which exists precisely for a failed resolve, was
 * reading an empty string on the one path it was written for and never
 * rendered at all.
 *
 * The field still holds the attempted link at that moment (it is only cleared
 * on success), so it is the fallback. Order matters: after a *download* failure
 * there is a result on screen and `originalUrl` is the link worth re-resolving,
 * which is also how an expired tunnel gets fresh URLs.
 */
export function retryTarget(
  state: Pick<AppState, 'originalUrl' | 'url'>,
): string {
  return state.originalUrl || state.url.trim()
}

/**
 * What pressing the ALREADY-selected Video/Audio/HD/Data saver chip does.
 *
 * Every one of 53 dead clicks on these chips (PostHog, 30 days) was on the
 * selected one, and the sessions show why: right after a failed resolve the
 * visitor re-taps their choice to say "again, like this". When a failure is on
 * screen and nothing is running, that tap re-runs the link; otherwise it stays
 * the no-op it always was.
 */
export function chipRetryLink(
  state: Pick<
    AppState,
    | 'message'
    | 'originalUrl'
    | 'url'
    | 'loading'
    | 'downloading'
    | 'downloadingAudio'
    | 'downloadingImages'
  >,
): string | null {
  if (state.message?.kind !== 'error') return null
  if (isResolvingOrDownloading(state)) return null
  return retryTarget(state) || null
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_URL':
      return { ...state, url: action.payload }

    case 'SET_LOADING':
      return { ...state, loading: action.payload }

    case 'SET_DOWNLOADING':
      return { ...state, downloading: action.payload }

    case 'SET_DOWNLOADING_AUDIO':
      return { ...state, downloadingAudio: action.payload }

    case 'SET_DOWNLOADING_IMAGES':
      return { ...state, downloadingImages: action.payload }

    case 'SET_MESSAGE':
      return { ...state, message: action.payload }

    case 'SET_DOWNLOAD_URL':
      return { ...state, downloadUrl: action.payload }

    case 'SET_AUDIO_URL':
      return { ...state, audioUrl: action.payload }

    case 'SET_VIDEO_METADATA':
      return { ...state, videoMetadata: action.payload }

    case 'SET_DOWNLOAD_TYPE':
      return { ...state, downloadType: action.payload }

    case 'SET_DOWNLOAD_IMAGES_AS_ZIP':
      return { ...state, downloadImagesAsZip: action.payload }

    case 'SET_PROGRESS':
      // Dispatched once per network chunk — hundreds per megabyte — while the
      // rounded percentage moves far less often. Same value, same state, so
      // React skips the re-render of the whole app.
      if (state.progress === action.payload) return state
      return { ...state, progress: action.payload }

    case 'TOGGLE_PREVIEW':
      return { ...state, showPreview: !state.showPreview }

    case 'TOGGLE_IMAGE_GALLERY':
      return { ...state, showImageGallery: !state.showImageGallery }

    case 'TOGGLE_IMAGE_SELECTION':
      return {
        ...state,
        videoMetadata: state.videoMetadata
          ? {
              ...state.videoMetadata,
              images: state.videoMetadata.images?.map((img) =>
                img.id === action.payload
                  ? { ...img, selected: !img.selected }
                  : img,
              ),
            }
          : null,
      }

    case 'SELECT_ALL_IMAGES':
      return {
        ...state,
        videoMetadata: state.videoMetadata
          ? {
              ...state.videoMetadata,
              images: state.videoMetadata.images?.map((img) => ({
                ...img,
                selected: action.payload,
              })),
            }
          : null,
      }

    case 'RESET_DOWNLOAD_STATE':
      return {
        ...state,
        message: null,
        downloadUrl: '',
        audioUrl: '',
        originalUrl: '',
        videoMetadata: null,
        showPreview: false,
        showImageGallery: false,
        progress: null,
        replacedResult: Boolean(state.videoMetadata || state.message),
      }

    case 'SET_DOWNLOAD_SUCCESS': {
      const payloadMeta = action.payload.metadata
      const hasImages = !!payloadMeta.images && payloadMeta.images.length > 0
      // Everything in a carousel starts selected. The gallery opens by itself
      // on a post that has one, and it used to open with nothing ticked — so
      // its only action read "Download selected (0)" and was disabled, and
      // every visitor had to find the "All" button before the panel did
      // anything. Somebody who pasted a carousel wants the carousel.
      const meta = hasImages
        ? {
            ...payloadMeta,
            images: payloadMeta.images?.map((img) => ({
              ...img,
              selected: true,
            })),
          }
        : payloadMeta
      return {
        ...state,
        message: { kind: 'success', text: 'Content processed successfully!' },
        downloadUrl: action.payload.downloadUrl || '',
        audioUrl: action.payload.audioUrl || '',
        originalUrl: action.payload.originalUrl,
        videoMetadata: meta,
        showPreview: autoOpensPreview({
          platform: meta.platform,
          hasVideo: !!action.payload.downloadUrl,
          hasEmbed: !!meta.embedUrl,
          isCarousel: meta.isPhotoCarousel || hasImages,
          compact: action.payload.compact,
        }),
        showImageGallery: hasImages,
      }
    }

    default:
      return state
  }
}
