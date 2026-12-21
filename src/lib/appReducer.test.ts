import { describe, expect, it } from 'vitest'
import {
  appReducer,
  autoOpensPreview,
  initialState,
  isResolvingOrDownloading,
  MAIN_BUTTON_LABELS,
  mainButtonLabel,
  mayRevealRecent,
  emptyBoxDownload,
  chipRetryLink,
  transferNote,
  retryTarget,
  unsavedBarState,
  type ImageData,
} from './appReducer'

const base = {
  platform: 'tiktok' as const,
  hasVideo: true,
  hasEmbed: false,
  isCarousel: false,
}

describe('autoOpensPreview', () => {
  it('stays shut on a phone-width screen', () => {
    expect(autoOpensPreview({ ...base, compact: true })).toBe(false)
  })

  it('opens for a known platform with a downloadable video', () => {
    expect(autoOpensPreview(base)).toBe(true)
  })

  it('opens for a generic link the server verified as media', () => {
    // The server only returns a generic downloadUrl after confirming it serves
    // a file and not a web page, so by this point "is it really video" is
    // answered — staying shut would cost every long-tail site a click.
    expect(autoOpensPreview({ ...base, platform: 'generic' })).toBe(true)
  })

  it('stays shut when the platform is missing', () => {
    expect(autoOpensPreview({ ...base, platform: undefined })).toBe(false)
  })

  it('stays shut for an embed, which would load the third-party player', () => {
    expect(
      autoOpensPreview({ ...base, platform: 'youtube', hasEmbed: true }),
    ).toBe(false)
  })

  it('stays shut for a carousel, which has no video to preview', () => {
    expect(autoOpensPreview({ ...base, isCarousel: true })).toBe(false)
  })

  it('stays shut when there is nothing to play', () => {
    expect(autoOpensPreview({ ...base, hasVideo: false })).toBe(false)
  })

  it('keeps unknown payload shapes shut even when every other signal says open', () => {
    // Guards the ordering: `undefined` (an older/foreign result shape) must
    // not be rescued by hasVideo.
    expect(
      autoOpensPreview({
        platform: undefined,
        hasVideo: true,
        hasEmbed: false,
        isCarousel: false,
      }),
    ).toBe(false)
  })
})

/**
 * The status banner used to infer green/red/neutral from emoji markers inside
 * the message text — a parse of our own copy, re-implemented per reader. The
 * kind now travels with the message, so these pin what the reducer guarantees:
 * kind survives a dispatch verbatim, and the reducer's own success is flagged
 * as resolve-done (`success`), never as file-on-disk (`saved`) — the Recent
 * stamp must not fire for a link that was merely pasted.
 */
describe('the typed message channel', () => {
  it('stores kind and text verbatim', () => {
    const state = appReducer(initialState, {
      type: 'SET_MESSAGE',
      payload: { kind: 'info', text: 'Preparing your download…' },
    })
    expect(state.message).toEqual({
      kind: 'info',
      text: 'Preparing your download…',
    })
  })

  it('clears to null on reset', () => {
    const messaged = appReducer(initialState, {
      type: 'SET_MESSAGE',
      payload: { kind: 'error', text: 'nope' },
    })
    expect(
      appReducer(messaged, { type: 'RESET_DOWNLOAD_STATE' }).message,
    ).toBeNull()
  })

  it('a finished resolve is a success, not a save', () => {
    const state = appReducer(initialState, {
      type: 'SET_DOWNLOAD_SUCCESS',
      payload: {
        originalUrl: 'https://www.tiktok.com/@a/video/1',
        metadata: {
          title: 't',
          author: 'a',
          duration: 0,
          thumbnail: '',
          platform: 'tiktok',
        },
      },
    })
    expect(state.message?.kind).toBe('success')
    // The text is mapped per-locale at render (displayMessage), so the
    // reducer always sets the English constant.
    expect(state.message?.text).toBe('Content processed successfully!')
  })
})

/**
 * The banner's second gate. An `error` message alone cannot distinguish a
 * settled failure from a running commentary — the in-flight kinds arrive as
 * `info` — so the retry offer also asks whether anything is still in flight.
 * Without this, every transfer in progress renders a button offering to
 * restart itself.
 */
describe('mainButtonLabel', () => {
  const idle = {
    loading: false,
    downloading: false,
    downloadingAudio: false,
    downloadingImages: false,
  }

  it('says Download only when nothing is running', () => {
    expect(mainButtonLabel(idle)).toBe('downloadBtn')
  })

  it('says Processing while a link resolves', () => {
    expect(mainButtonLabel({ ...idle, loading: true })).toBe('processing')
  })

  it('says Downloading through every transfer, never a dimmed Download', () => {
    for (const flag of ['downloading', 'downloadingAudio', 'downloadingImages'] as const) {
      expect(mainButtonLabel({ ...idle, [flag]: true }), flag).toBe('downloadingBtn')
    }
  })
})

describe('isResolvingOrDownloading', () => {
  const idle = {
    loading: false,
    downloading: false,
    downloadingAudio: false,
    downloadingImages: false,
  }

  it('is false only when nothing at all is running', () => {
    expect(isResolvingOrDownloading(idle)).toBe(false)
  })

  it.each([
    'loading',
    'downloading',
    'downloadingAudio',
    'downloadingImages',
  ] as const)('is true while %s is set', (flag) => {
    expect(isResolvingOrDownloading({ ...idle, [flag]: true })).toBe(true)
  })

  it('suppresses the retry offer under an in-flight info status', () => {
    // Exactly the banner's condition: kind error on screen, but something
    // still running underneath (a proxied transfer after a stall).
    const state = { ...idle, downloading: true }
    const showRetry = (msg: { kind: string } | null) =>
      msg?.kind === 'error' && !isResolvingOrDownloading(state)
    expect(showRetry({ kind: 'error' })).toBe(false)
  })

  it('offers the retry once a failure has settled', () => {
    const showRetry = (msg: { kind: string } | null) =>
      msg?.kind === 'error' && !isResolvingOrDownloading(idle)
    expect(showRetry({ kind: 'error' })).toBe(true)
    expect(showRetry({ kind: 'info' })).toBe(false)
    expect(showRetry({ kind: 'saved' })).toBe(false)
  })
})

/**
 * The gallery opens by itself for a post that has one, and it used to open with
 * nothing ticked — so its own action read "Download selected (0)", disabled,
 * and the panel did nothing until the visitor found the "All" button.
 */
describe('a resolved carousel', () => {
  const resolved = (images: ImageData[]) =>
    appReducer(initialState, {
      type: 'SET_DOWNLOAD_SUCCESS',
      payload: {
        downloadUrl: '',
        audioUrl: '',
        originalUrl: 'https://www.instagram.com/p/x/',
        metadata: {
          title: 't',
          author: 'a',
          duration: 0,
          thumbnail: '',
          images,
        },
      },
    })

  it('arrives with every slide selected', () => {
    const state = resolved([
      { id: '1', url: 'a.jpg', thumbnail: 'a.jpg', selected: false },
      { id: '2', url: 'b.mp4', thumbnail: 'b.jpg', selected: false, kind: 'video' },
    ])
    expect(state.videoMetadata?.images?.every((i) => i.selected)).toBe(true)
    expect(state.showImageGallery).toBe(true)
  })

  it('carries the kind through so the gallery knows what each slide is', () => {
    const state = resolved([
      { id: '1', url: 'a.jpg', thumbnail: 'a.jpg', selected: false },
      { id: '2', url: 'b.mp4', thumbnail: 'b.jpg', selected: false, kind: 'video' },
    ])
    expect(state.videoMetadata?.images?.map((i) => i.kind)).toEqual([
      undefined,
      'video',
    ])
  })

  it('leaves a plain video result alone', () => {
    const state = resolved([])
    expect(state.showImageGallery).toBe(false)
  })
})

describe('what a retry re-runs', () => {
  /**
   * The bug this exists for. `RESET_DOWNLOAD_STATE` clears `originalUrl` at the
   * start of every attempt, so a resolve that failed leaves it empty — and the
   * banner's retry button, whose entire reason for existing is a failed
   * resolve, was gated on it and therefore never rendered.
   */
  it('falls back to the attempted link when the resolve failed', () => {
    expect(retryTarget({ originalUrl: '', url: 'https://x.com/i/status/1' }))
      .toBe('https://x.com/i/status/1')
  })

  /**
   * After a *download* failure there is a result on screen, and re-resolving
   * its link is what gets fresh URLs for an expired tunnel — so the result's
   * own link wins over whatever is left in the field.
   */
  it('prefers the resolved link when there is one', () => {
    expect(retryTarget({ originalUrl: 'https://a.test/p/1', url: 'typing…' }))
      .toBe('https://a.test/p/1')
  })

  it('offers nothing to retry when there is nothing', () => {
    expect(retryTarget({ originalUrl: '', url: '' })).toBe('')
    expect(retryTarget({ originalUrl: '', url: '   ' })).toBe('')
  })
})

describe('SET_PROGRESS', () => {
  it('returns the same state when the percentage has not moved', () => {
    // Chunks arrive hundreds of times per megabyte; a fresh object each time
    // re-rendered the whole downloader for a number nobody could see change.
    const at42 = appReducer(initialState, { type: 'SET_PROGRESS', payload: 42 })
    expect(appReducer(at42, { type: 'SET_PROGRESS', payload: 42 })).toBe(at42)
    expect(appReducer(at42, { type: 'SET_PROGRESS', payload: 43 }).progress).toBe(43)
  })
})

describe('MAIN_BUTTON_LABELS', () => {
  it('reserves room for every label the main button can show', () => {
    const flags = [false, true]
    for (const loading of flags)
      for (const downloading of flags)
        for (const downloadingAudio of flags)
          for (const downloadingImages of flags)
            expect(MAIN_BUTTON_LABELS).toContain(
              mainButtonLabel({
                loading,
                downloading,
                downloadingAudio,
                downloadingImages,
              }),
            )
  })
})

describe('mayRevealRecent', () => {
  it('stays hidden when the first save lands while a result is on screen', () => {
    expect(mayRevealRecent({ historyCount: 1, hasResult: true, url: '' })).toBe(false)
  })
  it('appears once the visitor types the next link', () => {
    expect(mayRevealRecent({ historyCount: 1, hasResult: true, url: 'https://x' })).toBe(true)
  })
  it('appears when no result is on screen', () => {
    expect(mayRevealRecent({ historyCount: 3, hasResult: false, url: '' })).toBe(true)
  })
  it('never appears with an empty history', () => {
    expect(mayRevealRecent({ historyCount: 0, hasResult: false, url: 'https://x' })).toBe(false)
  })
})

describe('unsavedBarState', () => {
  it('shows for two or more unsaved links when there is no result', () => {
    expect(unsavedBarState({ count: 1, hasResult: false, kept: false }))
      .toEqual({ show: false, kept: false })
    expect(unsavedBarState({ count: 2, hasResult: false, kept: false }))
      .toEqual({ show: true, kept: false })
  })

  it('keeps the bar up while the result stays when a save drops the count to one', () => {
    const shown = unsavedBarState({ count: 2, hasResult: true, kept: false })
    expect(shown).toEqual({ show: true, kept: true })
    expect(unsavedBarState({ count: 1, hasResult: true, kept: shown.kept }))
      .toEqual({ show: true, kept: true })
  })

  it('does not start showing for a lone unsaved link beside a result', () => {
    expect(unsavedBarState({ count: 1, hasResult: true, kept: false }))
      .toEqual({ show: false, kept: false })
  })

  it('resumes the >1 rule once the result clears or history empties', () => {
    expect(unsavedBarState({ count: 1, hasResult: false, kept: true }))
      .toEqual({ show: false, kept: false })
    expect(unsavedBarState({ count: 0, hasResult: true, kept: true }))
      .toEqual({ show: false, kept: false })
  })
})

describe('transferNote', () => {
  const SHORT = 'Saved'
  it('shows the short saved line, not the long banner sentence', () => {
    const msg = { kind: 'saved' as const, text: 'Video downloaded successfully! 🎉' }
    expect(transferNote(msg, msg.text, SHORT)).toEqual({ tone: 'saved', text: SHORT })
  })
  it('passes a status such as a cancel through as info', () => {
    const msg = { kind: 'info' as const, text: 'Download canceled' }
    expect(transferNote(msg, msg.text, SHORT)).toEqual({ tone: 'info', text: 'Download canceled' })
  })
  it('has nothing to add after a resolve or an error', () => {
    expect(transferNote({ kind: 'success', text: 'x' }, 'x', SHORT)).toBeUndefined()
    expect(transferNote({ kind: 'error', text: 'x' }, 'x', SHORT)).toBeUndefined()
    expect(transferNote(null, '', SHORT)).toBeUndefined()
  })
})

describe('emptyBoxDownload', () => {
  const meta = { title: 't' } as unknown as NonNullable<typeof initialState.videoMetadata>
  it('downloads the result on screen instead of asking for a link', () => {
    expect(emptyBoxDownload({ videoMetadata: meta, downloadUrl: 'v', audioUrl: 'a' })).toBe('video')
    expect(emptyBoxDownload({ videoMetadata: meta, downloadUrl: '', audioUrl: 'a' })).toBe('audio')
  })
  it('asks for a link with nothing on screen, or for a gallery', () => {
    expect(emptyBoxDownload({ videoMetadata: null, downloadUrl: '', audioUrl: '' })).toBeNull()
    expect(emptyBoxDownload({ videoMetadata: meta, downloadUrl: '', audioUrl: '' })).toBeNull()
  })
})

describe('chipRetryLink', () => {
  const failed = {
    ...initialState,
    originalUrl: 'https://www.tiktok.com/@a/video/1',
    message: { kind: 'error' as const, text: 'Could not fetch' },
  }

  it('re-runs the failed link', () => {
    expect(chipRetryLink(failed)).toBe('https://www.tiktok.com/@a/video/1')
  })

  it('stays a no-op without a failure on screen', () => {
    expect(chipRetryLink({ ...failed, message: null })).toBeNull()
    expect(
      chipRetryLink({ ...failed, message: { kind: 'saved', text: 'Saved' } }),
    ).toBeNull()
  })

  it('never restarts work that is running, or retries nothing', () => {
    expect(chipRetryLink({ ...failed, loading: true })).toBeNull()
    expect(chipRetryLink({ ...failed, originalUrl: '', url: '  ' })).toBeNull()
  })
})
