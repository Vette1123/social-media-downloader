'use client'

import {
  beginDownload,
  contentProps,
  trackBatchCanceled,
  trackBatchFinished,
  trackBatchStarted,
  trackCaughtError,
  trackFeatureUsed,
  trackPlaylistImported,
  trackRetryClicked,
} from '@/lib/analytics'
import { failureTitle, saveFailure } from '@/lib/errorMessages'
import { d, useDeepWords } from '@/lib/i18nDeep'
import { useT } from '@/lib/i18nStore'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { ProNudge } from '@/components/ProNudge'
import { Surface } from '@/components/Surface'
import {
  MAX_BATCH_URLS,
  parseBatchInput,
  runBatch,
  type BatchItem,
} from '@/lib/batchQueue'
import {
  categorizeResult,
  displayOrder,
  isCancelled,
  isRetryableFailure,
  isZippable,
  rowStatusColorClass,
  rowStatusText,
  type SaveState,
} from '@/lib/batchPresentation'
import { buildDownloadFilename } from '@/lib/filename'
import { saveBlob, saveMedia } from '@/lib/blobSaver'
import { resolve, type ResolveResult } from '@/lib/resolve'
import {
  usePendingBatchLinks,
  usePendingCollectionImport,
} from '@/lib/batchHandoff'
import {
  useCanRunQueue,
  useFilenameTemplate,
  useProToken,
  useTier,
} from '@/lib/entitlements'
import { CheckIcon, SpinnerIcon } from '@/components/icons'
import { batchSaveSources } from '@/lib/batchSave'
import { partsOf, zipBatch } from '@/lib/batchZip'
import { linksToRun, takeBatchLinks, withLink, withoutLink } from '@/lib/batchHandoff'
import { onTouch, promptWatch, startBrowserDownload } from '@/lib/browserDownload'
import { useIsIOSLike } from '@/lib/clientEnv'
import { getHeld, holdFiles, releaseHeld, roomToHold, useHeld } from '@/lib/batchHeld'
import { correctExtension } from '@/lib/mediaFormat'
import { fetchMedia, fetchPart, okOrThrow } from '@/lib/mediaFetch'
import { isDailyLimit } from '@/lib/resolveAnswer'
import { fileFromBlob, shareFiles } from '@/lib/shareFile'
import { addSent, arrivalAnswers, arrivalQuestion, dropSent, getAnswer, missingAdvice, savedNote, setAnswer, useSent } from '@/lib/batchDelivery'
import { queueHintKey, recordFreeRun } from '@/lib/proSignals'
import { canSaveToFolder, pickFolder, saveToFolder } from '@/lib/folderSave'
import { markSaved, markViewOnly, unmarkSaved } from '@/lib/history'

/**
 * Pro's headline feature: paste up to MAX_BATCH_URLS links and resolve them as
 * a queue (see `src/lib/batchQueue.ts` for the driver). Delivery is
 * deliberately not "always ZIP" — a client-side archive of fifty videos would
 * exhaust memory on the phones this audience uses:
 *  - Videos go one by one to the browser's download manager, the same hand-off
 *    the single card's Background button uses (see `src/lib/batchSave.ts`).
 *  - Image and audio results collect into a single ZIP, saved when the run
 *    ends, built with the same lazily-imported JSZip the single-link gallery
 *    already uses.
 *
 * The pure routing/labeling logic (`categorizeResult`, `isCancelled`,
 * `rowStatusText`, `rowStatusColorClass`) lives in `@/lib/batchPresentation`,
 * not here — it needs to be unit-testable, and this file cannot be (no jsdom
 * in this repo's Vitest config).
 */

// Batch is one format for the whole run, not per-item — the queue has no UI
// real estate for fifty individual toggles, and this is the choice that
// actually matters: TikTok/Instagram creators are exactly the audience this
// feature targets, and audio-only extraction is a common thing to want in
// bulk. Threaded straight into `resolve()`'s existing `format` option.
type BatchFormat = 'video' | 'audio'

// Between two hand-offs: browsers drop downloads started in the same instant.
const HANDOFF_GAP_MS = 600

const ANSWER_BUTTON = 'btn-ghost btn-press min-h-11 flex-1 basis-32 rounded-xl px-[min(1rem,5vw)] py-2 text-sm font-medium sm:flex-none sm:basis-auto'

const noSubscribe = () => () => {}

const GHOST =
  'btn-ghost btn-press min-h-9 rounded-xl px-[min(1rem,5vw)] py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Save one finished video. `onLateFail` fires if the browser's download manager
 * was handed the file and got an error page instead.
 */
async function saveVideoResult(
  result: ResolveResult,
  url: string,
  options: {
    template?: string
    canHandOff: boolean
    /** Write here instead of handing over; the only save a page can verify. */
    dir: FileSystemDirectoryHandle | null
    signal?: AbortSignal
    /** Keep the file for the share sheet instead of saving it now. */
    hold?: (file: File) => void
    onFail: (error: unknown) => void
    onLateFail: () => void
    /** The browser may be asking the visitor something; resolves once it is not. */
    promptSettled: () => Promise<void>
  },
): Promise<boolean> {
  const meta = result.metadata
  const filename = buildDownloadFilename({
    platform: meta?.platform,
    author: meta?.author,
    title: meta?.title,
    ext: 'mp4',
    template: options.template,
  })
  const transfer = beginDownload('batch_video', contentProps(meta, url))
  try {
    const sources = batchSaveSources(meta, result.downloadUrl, filename, options.canHandOff)
    if (sources.handoff && !options.dir) {
      startBrowserDownload(sources.handoff, options.onLateFail)
      transfer.completed({ delivery: 'background' })
      await new Promise((resume) => setTimeout(resume, HANDOFF_GAP_MS))
      await options.promptSettled()
      return true
    }
    if (sources.fetch.length === 0) throw new Error('No download link')
    let lastError: unknown
    for (const source of sources.fetch) {
      try {
        const viaProxy = source === result.downloadUrl
        // A third-party CDN gets the single download's referrer rule; our own
        // proxy keeps the referrer the zone's rules expect.
        const response = await okOrThrow(
          await fetchMedia(source, {
            signal: options.signal,
            ...(viaProxy ? {} : { referrerPolicy: 'no-referrer' as const }),
          }),
        )
        if (options.dir) {
          const size = await saveToFolder(options.dir, filename, response)
          transfer.completed({ size_bytes: size, delivery: viaProxy ? 'proxy' : 'direct' })
          return true
        }
        const blob = await response.blob()
        if (options.hold) options.hold(await namedFile(blob, filename))
        else await saveMedia(blob, filename)
        transfer.completed({ size_bytes: blob.size, delivery: viaProxy ? 'proxy' : 'direct' })
        return true
      } catch (error) {
        lastError = error
        if (options.signal?.aborted) break
      }
    }
    throw lastError
  } catch (error) {
    if (options.signal?.aborted) {
      transfer.canceled()
      return false
    }
    transfer.failed(error)
    options.onFail(error)
    return false
  }
}

/** A fetched body under the name its bytes justify. */
async function namedFile(blob: Blob, filename: string): Promise<File> {
  if (blob.size === 0) throw new Error('Empty file')
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
  return fileFromBlob(blob, correctExtension(filename, head))
}

/**
 * Every photo or track of one item; null unless all of them arrived.
 */
async function fetchParts(
  item: BatchItem,
  onFail: (error: unknown) => void,
  template?: string,
  signal?: AbortSignal,
): Promise<File[] | null> {
  const meta = item.result?.metadata
  const parts = partsOf(item)
  if (parts.length === 0) return null
  const files: File[] = []
  try {
    for (const { url, ...name } of parts) {
      const filename = buildDownloadFilename({
        platform: meta?.platform,
        author: meta?.author,
        title: meta?.title,
        template,
        ...name,
      })
      files.push(await namedFile(await fetchPart(url, name.ext, { signal }), filename))
    }
    return files
  } catch (error) {
    if (signal?.aborted) return null
    trackCaughtError('batch:hold_item', error)
    onFail(error)
    return null
  }
}

function StatusIcon({ item, save }: { item: BatchItem; save?: SaveState }) {
  if (item.status === 'done') {
    if (categorizeResult(item.result) === 'none') {
      return (
        <span aria-hidden className='shrink-0 text-white/50'>
          –
        </span>
      )
    }
    if (save === 'sent' || save === 'ready') {
      return (
        <span aria-hidden className='w-3.5 shrink-0 text-center text-white/60'>
          ↓
        </span>
      )
    }
    if (save === 'saved') return <CheckIcon className='h-3.5 w-3.5 shrink-0 text-emerald-300' />
  }
  if (item.status === 'resolving' || (item.status === 'done' && save !== 'failed')) {
    return <SpinnerIcon className='h-3.5 w-3.5 shrink-0 text-cyan-300' />
  }
  if (save === 'failed' || (item.status === 'failed' && !isCancelled(item))) {
    return (
      <span aria-hidden className='w-3.5 shrink-0 text-center font-bold text-red-300'>
        !
      </span>
    )
  }
  return null
}

// Where the pasted list survives a reload. A fifty-link queue resolved over
// several minutes should not die because the tab refreshed.
const BATCH_DRAFT_KEY = 'smd:batch:draft'
// How many parallel resolve lanes the queue runs. Local by design — extractors
// rate-limit by IP, and that IP is whoever is using it, not a synced account.
const LANES_KEY = 'smd:batch-lanes'
export const LANE_CHOICES = [1, 2, 3] as const

function loadBatchDraft(): string {
  try {
    return window.sessionStorage.getItem(BATCH_DRAFT_KEY) ?? ''
  } catch {
    return ''
  }
}

function loadLanes(): number {
  try {
    const raw = Number(window.localStorage.getItem(LANES_KEY))
    return (LANE_CHOICES as readonly number[]).includes(raw) ? raw : 2
  } catch {
    return 2
  }
}

export function BatchPanel() {
  useDeepWords()
  const t = useT()
  const tier = useTier()
  // Everyone gets one run a day and supporters run it any time.
  const canRun = useCanRunQueue()
  const filenameTemplate = useFilenameTemplate()
  const proToken = useProToken()

  const [rawInput, setRawInput] = useState(loadBatchDraft)
  const [format, setFormat] = useState<BatchFormat>('video')
  const [items, setItems] = useState<BatchItem[]>([])
  const [isRunning, setIsRunning] = useState(false)
  const [isZipping, setIsZipping] = useState(false)
  const [note, setNote] = useState('')
  const [playlistUrl, setPlaylistUrl] = useState('')
  // A collection link handed over from the paste bar; see lib/batchHandoff.
  const pendingImport = usePendingCollectionImport()
  // A list of links handed over from the Recent panel; see lib/batchHandoff.
  const pendingLinks = usePendingBatchLinks()
  const canHandOff = !useIsIOSLike()
  const folderOffered = useSyncExternalStore(noSubscribe, canSaveToFolder, () => false)
  // Handed to the browser and not confirmed yet, this visit or an earlier one.
  const sent = useSent()
  const dirRef = useRef<FileSystemDirectoryHandle | null>(null)
  const noteRef = useRef<HTMLParagraphElement>(null)
  // What became of each resolved row's file. The ref is the truth async code
  // reads; the state is what renders.
  const [saves, setSaves] = useState<Record<string, SaveState>>({})
  const savesRef = useRef<Record<string, SaveState>>({})
  // Saves happen one after another: in parallel they competed for memory and
  // bandwidth, and none of them finished.
  const saveChainRef = useRef<Promise<void>>(Promise.resolve())
  // Links sent while a run was going, which run right after it.
  const waitingRef = useRef<string[]>([])
  const runningRef = useRef(false)
  // A free run counts from its first link that comes through, so a run where
  // everything failed costs nothing. Once per run: one that crosses midnight
  // must not spend tomorrow's.
  const countsRef = useRef(false)
  /** Links back in the box because the visitor said their files never came. */
  const [missingUrls, setMissingUrls] = useState<string[]>([])
  const actionsRef = useRef<HTMLDivElement>(null)
  // Files still being written. A row reads "done" the moment its link
  // resolves, while the bytes are still arriving: a refresh then lost every
  // one of them without a word.
  const [savingCount, setSavingCount] = useState(0)
  // The last hand-off applied, so a re-render cannot overwrite typing.
  const [seededFrom, setSeededFrom] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [isImporting, setIsImporting] = useState(false)
  // Resolve lanes. Three is the ceiling on purpose: every lane hammers the
  // same third-party extractors from one IP, and past three the failure rate
  // climbs faster than the throughput does.
  const [lanes, setLanes] = useState<number>(loadLanes)

  const chooseLanes = useCallback((next: number) => {
    setLanes(next)
    try {
      window.localStorage.setItem(LANES_KEY, String(next))
    } catch {
      // storage disabled — the choice just does not outlive the tab.
    }
  }, [])

  // Persist edits as they happen. Writing to sessionStorage is synchronizing
  // with an external system — exactly what effects are for; no state changes.
  useEffect(() => {
    try {
      window.sessionStorage.setItem(BATCH_DRAFT_KEY, rawInput)
    } catch {
      // private mode / disabled storage — a draft is not worth an error.
    }
  }, [rawInput])

  // Finish order per url, so finished rows sink to the bottom in the order
  // they finished instead of staying wherever they were pasted.
  const settledRef = useRef<Map<string, number>>(new Map())
  const abortRef = useRef<AbortController | null>(null)
  const runStartedAtRef = useRef<number | null>(null)

  // Auto-height fallback. `field-sizing: content` on the textarea does this
  // natively in Chromium/WebKit with zero JS; this only fires on engines that
  // lack it, and setting an inline height there is safe precisely because
  // field-sizing is unsupported (an inline height would otherwise beat it).
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = textareaRef.current
    if (!el || CSS.supports('field-sizing', 'content')) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [rawInput])

  const held = useHeld()
  // No download manager to hand files to: fetch them, then save in one press.
  const holding = !canHandOff

  const parsedUrls = useMemo(() => parseBatchInput(rawInput), [rawInput])

  const unsavedZippable = useMemo(
    () =>
      items.filter(
        (item) =>
          item.status === 'done' &&
          saves[item.url] !== 'saved' &&
          saves[item.url] !== 'sent' &&
          !held.has(item.url) &&
          !holding &&
          isZippable(categorizeResult(item.result)),
      ),
    [held, holding, items, saves],
  )

  // Mirror of the rendered list, so a retry can merge incoming rows into what
  // is on screen without a functional setState (whose updater must stay pure —
  // the auto-save below is a side effect).
  const itemsRef = useRef<BatchItem[]>([])

  // `publish` must keep a stable identity — every other callback here depends
  // on it — so the template is read through a ref rather than captured. That is
  // also the more correct read: a row that finishes after the shape was edited
  // should be named the new way, not the way it was when the run started.
  const templateRef = useRef(filenameTemplate)
  useEffect(() => {
    templateRef.current = filenameTemplate
  }, [filenameTemplate])

  const setSave = useCallback((url: string, state: SaveState | undefined) => {
    const next = { ...savesRef.current }
    if (state) next[url] = state
    else delete next[url]
    savesRef.current = next
    setSaves(next)
  }, [])

  // Our daily limit, when that is why a run's saves failed, for the line that ends it.
  const enderRef = useRef<unknown>(undefined)
  const noteEnder = useCallback((error: unknown) => {
    if (isDailyLimit(error)) enderRef.current = error
  }, [])

  const queueHold = useCallback(
    (item: BatchItem, signal: AbortSignal | undefined) => {
      const { result, url } = item
      if (!result) return
      setSave(url, 'saving')
      setSavingCount((n) => n + 1)
      saveChainRef.current = saveChainRef.current.then(async () => {
        await roomToHold(signal)
        let files: File[] | null = null
        if (!signal?.aborted) {
          if (categorizeResult(result) === 'video') {
            await saveVideoResult(result, url, {
              template: templateRef.current,
              canHandOff: false,
              dir: null,
              signal,
              hold: (file) => {
                files = [file]
              },
              promptSettled: async () => {},
              onFail: noteEnder,
              onLateFail: () => {},
            }).catch(() => false)
          } else {
            files = await fetchParts(item, noteEnder, templateRef.current, signal)
          }
        }
        if (files) holdFiles(url, files)
        setSave(url, files ? 'ready' : 'failed')
        setSavingCount((n) => n - 1)
      })
    },
    [noteEnder, setSave],
  )

  const noteSaved = useCallback(
    (url: string, at: number) => {
      dropSent([url])
      setSave(url, 'saved')
      // Recent counts what was never saved, and the box holds what is left.
      markSaved(url, at)
      setRawInput((text) => withoutLink(text, url))
    },
    [setSave],
  )

  /** A file is out of the page. Saved if that is known, sent if it is not. */
  const noteOut = useCallback(
    (url: string, at: number) => {
      if (dirRef.current) {
        noteSaved(url, at)
        return
      }
      addSent(url)
      setSave(url, 'sent')
    },
    [noteSaved, setSave],
  )

  const promptRef = useRef<ReturnType<typeof promptWatch> | null>(null)
  const promptSettled = useCallback(async (signal?: AbortSignal) => {
    let asked = false
    await promptRef.current?.settled(() => {
      asked = true
      setNote(d('Your browser is asking about a file. Answer it to continue.'))
    }, signal)
    if (asked) setNote('')
  }, [])

  const queueVideoSave = useCallback(
    (item: BatchItem, signal: AbortSignal | undefined) => {
      const { result, url } = item
      if (!result) return
      setSave(url, 'saving')
      setSavingCount((n) => n + 1)
      saveChainRef.current = saveChainRef.current.then(async () => {
        const at = Date.now()
        const saved =
          !signal?.aborted &&
          (await saveVideoResult(result, url, {
            template: templateRef.current,
            canHandOff,
            dir: dirRef.current,
            signal,
            promptSettled: () => promptSettled(signal),
            onFail: noteEnder,
            onLateFail: () => {
              unmarkSaved(url, at)
              dropSent([url])
              setSave(url, 'failed')
            },
          }).catch(() => false))
        // A hand-off that has already come back as an error page stays failed.
        if (!saved) setSave(url, 'failed')
        else if (savesRef.current[url] !== 'failed') noteOut(url, at)
        setSavingCount((n) => n - 1)
      })
    },
    [canHandOff, noteEnder, noteOut, promptSettled, setSave],
  )

  const publish = useCallback(
    (incoming: BatchItem[]) => {
      const before = new Map(itemsRef.current.map((it) => [it.url, it.status]))
      const byUrl = new Map(incoming.map((n) => [n.url, n]))
      const next = displayOrder(
        itemsRef.current.map((it) => byUrl.get(it.url) ?? it),
        settledRef.current,
      )
      itemsRef.current = next
      setItems(next)
      for (const item of incoming) {
        const justDone = before.get(item.url) !== 'done' && item.status === 'done'
        if (justDone && countsRef.current) {
          countsRef.current = false
          recordFreeRun()
        }
        if (justDone && holding && !dirRef.current && categorizeResult(item.result) !== 'none') {
          queueHold(item, abortRef.current?.signal)
        } else if (justDone && categorizeResult(item.result) === 'video') {
          queueVideoSave(item, abortRef.current?.signal)
        }
        if (justDone && categorizeResult(item.result) === 'none') markViewOnly(item.url)
      }
    },
    [holding, queueHold, queueVideoSave],
  )

  /** One honest sentence when a run ends: wall time plus the scoreboard. */
  const summarizeRun = useCallback(() => {
    const startedAt = runStartedAtRef.current
    if (!startedAt) return null
    const saveOf = (it: BatchItem) => savesRef.current[it.url]
    const done = itemsRef.current.filter((it) => saveOf(it) === 'saved').length
    const failed = itemsRef.current.filter(
      (it) => saveOf(it) === 'failed' || (it.status === 'failed' && !isCancelled(it)),
    ).length
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    const out = itemsRef.current.filter((it) => saveOf(it) === 'sent').length
    const ready = itemsRef.current.filter((it) => saveOf(it) === 'ready').length
    const parts = [savedNote(done)]
    if (ready > 0) parts.push(d('{n} ready to save', { n: ready }))
    if (out > 0) parts.push(d('{n} sent', { n: out }))
    if (failed > 0) parts.push(failed === 1 ? d('1 failed') : d('{n} failed', { n: failed }))
    parts.push(seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`)
    return parts.join(' · ')
  }, [])

  /** Counted from the rows themselves, so a retry reports the whole queue. */
  const reportBatchEnd = useCallback(() => {
    const rows = itemsRef.current
    trackBatchFinished({
      surface: 'batch_panel',
      count: rows.length,
      ok: rows.filter((row) => row.status === 'done').length,
      failed: rows.filter((row) => row.status === 'failed').length,
    })
  }, [])

  /** Put every finished photo and track in one ZIP, and mark what went in. */
  const saveZip = useCallback(async (zipCandidates: BatchItem[]) => {
    if (zipCandidates.length === 0) return
    setIsZipping(true)
    setSavingCount((n) => n + 1)
    const transfer = beginDownload('batch_zip', {}, { count: zipCandidates.length })
    const saved = new Set<string>()
    let size = 0
    try {
      const ender = await zipBatch(
        zipCandidates,
        async (blob, part, urls) => {
          const title = part === 1 ? 'batch' : `batch ${part}`
          const name = buildDownloadFilename({ title, ext: 'zip', template: templateRef.current })
          if (dirRef.current) await saveToFolder(dirRef.current, name, new Response(blob))
          else saveBlob(blob, name)
          size += blob.size
          for (const url of urls) {
            saved.add(url)
            noteOut(url, Date.now())
          }
        },
        { template: templateRef.current },
      )
      noteEnder(ender)
      if (saved.size === 0) throw ender ?? new Error('No file could be added to the ZIP')
      setNote(d('{n} photo/audio item(s) saved as a ZIP.', { n: saved.size }))
      transfer.completed({ size_bytes: size, delivery: 'zip' })
    } catch (error) {
      transfer.failed(error)
      setNote(saveFailure(error, d('Could not build the ZIP — try again.')).text)
    } finally {
      // A later archive failing leaves the earlier ones, and their posts, saved.
      for (const item of zipCandidates) if (!saved.has(item.url)) setSave(item.url, 'failed')
      setIsZipping(false)
      setSavingCount((n) => n - 1)
    }
  }, [noteEnder, noteOut, setSave])

  /**
   * Work through these links, then through anything sent meanwhile. Rows
   * already on screen stay when `keepRows` says so.
   */
  const run = useCallback(
    async (
      urls: string[],
      options: { keepRows: boolean; isRetry?: boolean; dir?: FileSystemDirectoryHandle | null },
    ) => {
      if (runningRef.current || urls.length === 0) return
      runningRef.current = true
      const controller = new AbortController()
      abortRef.current = controller
      setNote('')
      enderRef.current = undefined
      setIsRunning(true)
      runStartedAtRef.current = Date.now()
      // Trying the failed links again belongs to the run they failed in, and is
      // what counts it when nothing had come through until then.
      const isFreeRun = tier !== 'pro' && !options.isRetry
      if (!options.isRetry) countsRef.current = isFreeRun
      dirRef.current = options.dir ?? null
      // Known to be allowed: a desktop window losing focus is then just that.
      const noPrompt = options.dir || (getAnswer() === 'yes' && !onTouch())
      promptRef.current = noPrompt ? null : promptWatch()
      if (!options.keepRows) {
        settledRef.current = new Map()
        savesRef.current = {}
        itemsRef.current = []
      }
      let todo = urls
      let isRetry = options.isRetry
      requestAnimationFrame(() =>
        actionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      )
      try {
        while (todo.length > 0) {
          const inThisRun = new Set(todo)
          for (const url of todo) {
            setSave(url, undefined)
            settledRef.current.delete(url)
          }
          const fresh: BatchItem[] = todo.map((url) => ({ url, status: 'queued' }))
          itemsRef.current = [
            ...fresh,
            ...itemsRef.current.filter((it) => !inThisRun.has(it.url)),
          ]
          setItems(itemsRef.current)
          trackBatchStarted({
            surface: 'batch_panel',
            count: todo.length,
            format,
            lanes,
            ...(isRetry ? { is_retry: true } : {}),
            ...(isFreeRun ? { is_free_run: true } : {}),
          })
          await runBatch(
            todo,
            (url, signal) => resolve(url, { format, proToken, signal, source: 'batch' }),
            publish,
            controller.signal,
            lanes,
          )
          // The files, not just the links: the run is over when they are out.
          await saveChainRef.current
          // A slow file raises the prompt late, after its row was passed.
          await promptSettled(controller.signal)
          if (!controller.signal.aborted && (!holding || options.dir)) {
            await saveZip(
              itemsRef.current.filter(
                (it) =>
                  inThisRun.has(it.url) &&
                  it.status === 'done' &&
                  isZippable(categorizeResult(it.result)),
              ),
            )
          }
          await promptSettled(controller.signal)
          reportBatchEnd()
          todo = waitingRef.current
          waitingRef.current = []
          isRetry = false
        }
        const advice = !options.dir && canHandOff && format === 'video' ? d('Check your browser’s downloads.') : ''
        setNote([summarizeRun(), saveFailure(enderRef.current, advice).text].filter(Boolean).join(' — '))
      } finally {
        runningRef.current = false
        setIsRunning(false)
        abortRef.current = null
      }
    },
    [canHandOff, format, holding, lanes, proToken, promptSettled, publish, reportBatchEnd, saveZip, setSave, summarizeRun, tier],
  )

  // With the daily run used, only its own links whose files never arrived.
  const newUrls = useMemo(
    () => (canRun ? parsedUrls : parsedUrls.filter((url) => missingUrls.includes(url))),
    [canRun, missingUrls, parsedUrls],
  )

  const handleStart = useCallback(
    () => run(newUrls, { keepRows: false, isRetry: !canRun }),
    [canRun, newUrls, run],
  )

  /** Links sent from Recent: run now, or straight after the run in progress. */
  const runSent = useCallback(
    (requested: readonly string[]) => {
      const busy = new Set(waitingRef.current)
      if (runningRef.current) {
        for (const it of itemsRef.current) {
          const underWay = it.status === 'queued' || it.status === 'resolving'
          if (underWay || ['saving', 'ready'].includes(savesRef.current[it.url])) busy.add(it.url)
        }
      }
      const todo = linksToRun(requested, busy)
      if (runningRef.current) waitingRef.current.push(...todo)
      else void run(todo, { keepRows: true })
      actionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
    [run],
  )

  /**
   * Re-run only the failed rows a retry can help (see isRetryableFailure).
   * Cancelled ones are deliberately excluded —
   * the visitor said stop; a retry button must not override them. Done rows
   * are left exactly as they are (their files already saved), which is why
   * the update path merges rather than replaces.
   */
  const failedUrls = useMemo(
    () =>
      items
        .filter((it) => isRetryableFailure(it, saves[it.url]))
        .map((it) => it.url),
    [items, saves],
  )

  const handleRetryFailed = useCallback(() => {
    if (isRunning || failedUrls.length === 0) return
    trackRetryClicked({ surface: 'batch_failed' })
    void run(failedUrls, { keepRows: true, isRetry: true, dir: dirRef.current })
  }, [failedUrls, isRunning, run])

  /** Everything still to save, written straight into a folder. */
  const handleFolder = useCallback(async () => {
    trackFeatureUsed('batch_folder')
    try {
      const dir = await pickFolder()
      if (!dir) return
      const todo = [...new Set([...failedUrls, ...newUrls])].slice(0, MAX_BATCH_URLS)
      await run(todo, { keepRows: failedUrls.length > 0, dir, isRetry: !canRun || newUrls.length === 0 })
    } catch {
      setNote(d('That folder could not be used. Pick another one.'))
    }
  }, [canRun, failedUrls, newUrls, run])

  /** The last word on a card that is about to go: focus moves to it with the card. */
  const sayLast = useCallback((text: string) => {
    flushSync(() => setNote(text))
    noteRef.current?.focus({ preventScroll: true })
  }, [])

  /** One press for everything fetched. Called straight from the click: the sheet needs it. */
  const handleHeld = useCallback(async () => {
    const entries = [...getHeld()]
    const urls = entries.map(([url]) => url)
    const files = entries.flatMap(([, list]) => list)
    const transfer = beginDownload('batch_share', {}, { count: files.length })
    const outcome = await shareFiles(files)
    if (outcome === 'shared') {
      for (const url of urls) noteSaved(url, Date.now())
      releaseHeld(urls)
      sayLast(savedNote(urls.length))
      transfer.completed({ delivery: 'share' })
      return
    }
    if (outcome === 'dismissed') {
      transfer.canceled()
      return
    }
    // No sheet for these files: one archive, one prompt, and then the question.
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      for (const [i, file] of files.entries()) zip.file(`${i + 1}-${file.name}`, file)
      const name = buildDownloadFilename({ title: 'batch', ext: 'zip', template: templateRef.current })
      saveBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), name)
      for (const url of urls) {
        addSent(url)
        setSave(url, 'sent')
      }
      releaseHeld(urls)
      transfer.completed({ delivery: 'zip' })
    } catch (error) {
      transfer.failed(error)
      setNote(d('Could not build the ZIP — try again.'))
    }
  }, [noteSaved, sayLast, setSave])

  /** The visitor says whether the files they were sent are there. */
  const handleArrived = useCallback(
    (all: boolean) => {
      setAnswer(all ? 'yes' : 'no')
      if (all) {
        for (const url of sent) noteSaved(url, Date.now())
        sayLast(savedNote(sent.length))
        return
      }
      const onScreen = new Set(itemsRef.current.map((it) => it.url))
      for (const url of sent) if (onScreen.has(url)) setSave(url, 'failed')
      const others = sent.filter((url) => !onScreen.has(url))
      setRawInput((text) => others.reduce(withLink, text))
      setMissingUrls(parseBatchInput(others.join('\n')))
      dropSent(sent)
      // One archive, not many downloads: nothing to allow, only to try again.
      if (holding) {
        setNote('')
        return
      }
      sayLast(missingAdvice(sent.length, folderOffered))
    },
    [folderOffered, holding, noteSaved, sayLast, sent, setSave],
  )

  const handleCancel = useCallback(() => {
    trackBatchCanceled({ count: itemsRef.current.length })
    waitingRef.current = []
    abortRef.current?.abort()
  }, [])

  /**
   * Expand a YouTube playlist into watch URLs and drop them into the well.
   * The server does the expanding (one page fetch, Pro-gated); this only
   * dedupes against what is already queued, respects the batch cap, and
   * reports honestly when the playlist was longer than the queue.
   */
  const handleImportPlaylist = useCallback(async () => {
    const link = playlistUrl.trim()
    if (!link || isImporting) return
    setIsImporting(true)
    setNote('')
    try {
      const response = await fetch('/api/playlist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(proToken ? { 'X-Pro-Token': proToken } : {}),
        },
        body: JSON.stringify({ url: link }),
      })
      const data = (await response.json().catch(() => null)) as
        | { success: boolean; error?: string; videos?: Array<{ url: string }> }
        | null
      if (!response.ok || !data?.success) {
        trackPlaylistImported({ count: 0, ok: false })
        setNote(data?.error ? failureTitle(data.error) : d('Could not expand that playlist.'))
        return
      }
      trackPlaylistImported({ count: data.videos?.length ?? 0, ok: true })
      const existing = new Set(parsedUrls)
      const fresh = (data.videos ?? [])
        .map((v) => v.url)
        .filter((u) => !existing.has(u))
      const slots = MAX_BATCH_URLS - parsedUrls.length
      if (slots <= 0) {
        setNote(d('Batch is full — {max} links max.', { max: MAX_BATCH_URLS }))
        return
      }
      const accepted = fresh.slice(0, slots)
      if (accepted.length === 0) {
        setNote(d('Those videos are already in the batch.'))
        return
      }
      setRawInput((prev) =>
        prev.trim() ? `${prev.replace(/\s+$/, '')}\n${accepted.join('\n')}` : accepted.join('\n'),
      )
      setPlaylistUrl('')
      const leftOut = fresh.length - accepted.length
      setNote(
        d(accepted.length === 1 ? 'Imported 1 video.' : 'Imported {n} videos.', { n: accepted.length }) +
          (leftOut > 0
            ? ` ${d('{n} more than the {max}-link limit were left out.', { n: leftOut, max: MAX_BATCH_URLS })}`
            : ''),
      )
    } catch (error) {
      trackCaughtError('playlist_import', error)
      setNote(d('Network error while importing the playlist.'))
    } finally {
      setIsImporting(false)
    }
  }, [isImporting, parsedUrls, playlistUrl, proToken])

  const handleSaveAll = useCallback(async () => {
    if (unsavedZippable.length === 0 || isZipping) return
    setNote('')
    trackFeatureUsed('batch_save_all', { count: unsavedZippable.length })
    await saveZip(unsavedZippable)
  }, [isZipping, saveZip, unsavedZippable])

  /**
   * A collection pasted into the main bar arrives here.
   *
   * `linkAdvice` recognises a playlist, board or subreddit the moment it is
   * pasted, and the useful answer to that is not an error message — it is this
   * panel.
   *
   * Applied during render rather than in an effect. `setState` inside an effect
   * is banned here (see lib/prefs.ts for what it costs), and this is the case
   * React documents the pattern for: state derived from something outside that
   * changed. `seededFrom` is what stops it re-applying over something the
   * visitor has since typed.
   */
  if (pendingImport !== null && pendingImport !== seededFrom) {
    setSeededFrom(pendingImport)
    setPlaylistUrl(pendingImport)
  }

  // Scrolled into view because the panel is below the fold on most screens:
  // filling a field nobody can see looks exactly like nothing happening. A DOM
  // call, not state, so it belongs in an effect.
  useEffect(() => {
    if (!seededFrom) return
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [seededFrom])

  // Sending links here is asking for them to be saved, so the run starts.
  useEffect(() => {
    if (pendingLinks && takeBatchLinks(pendingLinks)) runSent(pendingLinks.urls)
  }, [pendingLinks, runSent])

  // Ask before a refresh or a close throws away files that are still arriving.
  useEffect(() => {
    if (savingCount === 0 && held.size === 0) return
    const ask = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [held, savingCount])

  return (
    <Surface
      ref={panelRef}
      id='batch'
      elevation='raised'
      className='animate-section-in mt-4 scroll-mt-24 p-[min(1rem,5vw)]'
    >
      <div className='flex flex-wrap items-center justify-between gap-x-2'>
        <h2 className='text-sm font-semibold text-white/85'>{t('batchTitle')}</h2>
        <span className='text-xs text-white/50'>
          {d('{count}/{max} links', { count: parsedUrls.length, max: MAX_BATCH_URLS })}
        </span>
      </div>

      {/* The well is a Surface, not a hand-rolled border+fill, so the focus ring
          is the same `--surface-line` tween the paste bar uses. Growth is
          `field-sizing: content` (the effect above only covers engines without
          it), so the box is exactly as tall as the pasted list up to max-h. */}
      <Surface
        radius='xl'
        className='mt-2 transition-colors duration-200 focus-within:[--surface-line:rgba(34,211,238,0.55)] focus-within:shadow-[0_0_18px_-6px_rgba(34,211,238,0.35)]'
      >
        <textarea
          ref={textareaRef}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={t(queueHintKey(tier === 'pro', canRun), { max: MAX_BATCH_URLS })}
          aria-label={d('Batch links')}
          disabled={isRunning}
          className='field-sizing-content block max-h-64 min-h-24 w-full resize-none overflow-y-auto rounded-xl bg-transparent p-3 text-sm leading-relaxed text-white caret-cyan-300 outline-none selection:bg-cyan-400/25 placeholder:text-white/50 disabled:opacity-60'
        />
      </Surface>

      {/* Playlist import — the reason a queue beats a paste box for YouTube
          viewers: one link becomes up to MAX_BATCH_URLS rows without anyone
          copying fifty URLs by hand. Supporters only: the server does the
          expanding, and asks for their token. */}
      {tier === 'pro' && <Surface
        radius='xl'
        className='mt-2 transition-colors duration-200 focus-within:[--surface-line:rgba(34,211,238,0.55)]'
      >
        <div className='flex flex-wrap items-center gap-2 p-1.5'>
          <input
            value={playlistUrl}
            onChange={(e) => setPlaylistUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleImportPlaylist()
              }
            }}
            placeholder={d('Playlist, subreddit, board, or channel link — expand into the queue')}
            aria-label={d('Collection link')}
            disabled={isRunning || isImporting}
            className='min-w-0 flex-1 basis-20 rounded-lg bg-transparent px-2 py-1.5 text-xs text-white caret-cyan-300 outline-none placeholder:text-ellipsis placeholder:text-white/50 disabled:opacity-60'
          />
          <button
            type='button'
            onClick={() => void handleImportPlaylist()}
            disabled={isRunning || isImporting || !playlistUrl.trim()}
            className='max-w-full shrink-0 truncate rounded-lg border border-white/10 bg-white/[0.03] px-[min(0.75rem,3vw)] py-1.5 text-xs font-medium text-white/70 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-50'
          >
            {isImporting ? d('Importing…') : d('Import')}
          </button>
        </div>
      </Surface>}

      {/* Resolve lanes — the one knob that trades speed against extractor
          rate limits, so it lives beside the format choice and explains
          itself on hover rather than in a paragraph. */}
      <div className='mt-2 flex flex-wrap items-center gap-2 text-xs'>
        <span
          className='text-white/50'
          title={d('Parallel downloads. More is faster until an extractor starts refusing the extra traffic from your IP.')}
        >
          {d('Speed')}
        </span>
        <div
          role='group'
          aria-label={d('Parallel resolve lanes')}
          className='inline-flex flex-wrap justify-center rounded-3xl border border-white/10 bg-white/[0.03] p-0.5'
        >
          {LANE_CHOICES.map((n) => (
            <button
              key={n}
              type='button'
              onClick={() => {
                trackFeatureUsed('batch_lanes', { count: n })
                chooseLanes(n)
              }}
              disabled={isRunning}
              aria-pressed={lanes === n}
              title={`${n} lane${n === 1 ? '' : 's'}`}
              className={`rounded-full px-[min(0.75rem,2.5vw)] py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                lanes === n ? 'bg-cyan-400/90 text-[#04171b]' : 'text-white/55 hover:text-white'
              }`}
            >
              {n}×
            </button>
          ))}
        </div>
      </div>

      {/* One format for the whole batch — see the BatchFormat comment above
          for why this isn't per-item. */}
      <div className='mt-2 flex flex-wrap items-center gap-2 text-xs'>
        <span className='text-white/50'>{d('Format')}</span>
        <div
          role='group'
          aria-label={d('Batch download format')}
          className='inline-flex flex-wrap justify-center rounded-3xl border border-white/10 bg-white/[0.03] p-0.5'
        >
          {(['video', 'audio'] as const).map((f) => (
            <button
              key={f}
              type='button'
              onClick={() => {
                trackFeatureUsed('batch_format', { action: f })
                setFormat(f)
              }}
              disabled={isRunning}
              aria-pressed={format === f}
              className={`rounded-full px-[min(0.75rem,2.5vw)] py-1 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                format === f ? 'bg-cyan-400/90 text-[#04171b]' : 'text-white/55 hover:text-white'
              }`}
            >
              {f === 'video' ? d('Video') : d('Audio (MP3)')}
            </button>
          ))}
        </div>
      </div>

      <div ref={actionsRef} className='mt-3 flex flex-wrap items-center gap-2'>
        {(canRun || isRunning || newUrls.length > 0) && (
          <button
            type='button'
            onClick={() => void handleStart()}
            disabled={isRunning || newUrls.length === 0}
            className='btn-grad btn-press min-h-9 rounded-xl px-[min(1rem,5vw)] py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50'
          >
            {isRunning ? d('Saving…') : d('Start batch')}
          </button>
        )}

        {folderOffered && !isRunning && (canRun || newUrls.length > 0 || failedUrls.length > 0) && (
          <button
            type='button'
            onClick={() => void handleFolder()}
            disabled={newUrls.length === 0 && failedUrls.length === 0}
            className={GHOST}
          >
            {d('Save to a folder')}
          </button>
        )}

        {isRunning && (
          <button
            type='button'
            onClick={handleCancel}
            className={GHOST}
          >
            {d('Cancel')}
          </button>
        )}

        {failedUrls.length > 0 && !isRunning && (
          <button
            type='button'
            onClick={() => handleRetryFailed()}
            className={GHOST}
          >
            {d('Retry failed ({n})', { n: failedUrls.length })}
          </button>
        )}

        {unsavedZippable.length > 0 && !isRunning && (
          <button
            type='button'
            onClick={() => void handleSaveAll()}
            disabled={isZipping}
            className={GHOST}
          >
            {isZipping ? d('Zipping…') : d('Save all ({n})', { n: unsavedZippable.length })}
          </button>
        )}
      </div>

      {note && (
        <p ref={noteRef} tabIndex={-1} role='status' className='mt-2 text-xs text-white/60 outline-none'>
          {note}
        </p>
      )}

      {held.size > 0 && (
        <div className='mt-3 rounded-xl border border-cyan-300/25 bg-cyan-300/[0.06] p-3'>
          <p className='text-sm font-medium text-white/90'>{d('Ready to save')}</p>
          <p className='mt-0.5 text-xs text-white/60'>
            {d('Press the button, then choose Save to Files or Photos.')}
          </p>
          <button
            type='button'
            onClick={() => void handleHeld()}
            className='btn-grad btn-press mt-2 min-h-11 w-full rounded-xl px-4 text-sm font-semibold sm:w-auto'
          >
            {d('Save all ({n})', { n: held.size })}
          </button>
        </div>
      )}

      {sent.length > 0 && !isRunning && (
        <div
          data-arrival
          role='group'
          aria-labelledby='batch-arrival'
          className='animate-section-in mt-3 flex flex-col gap-2 rounded-xl border border-cyan-300/25 bg-cyan-300/[0.06] p-3 sm:flex-row sm:items-center sm:justify-between'
        >
          <p id='batch-arrival' aria-live='polite' className='min-w-0 text-balance text-sm font-medium text-white/90'>
            {arrivalQuestion(sent.length)}
          </p>
          <div className='flex shrink-0 flex-wrap gap-2'>
            <button type='button' onClick={() => handleArrived(true)} className={ANSWER_BUTTON}>
              {arrivalAnswers(sent.length).yes}
            </button>
            <button type='button' onClick={() => handleArrived(false)} className={ANSWER_BUTTON}>
              {arrivalAnswers(sent.length).no}
            </button>
          </div>
        </div>
      )}

      {/* After the question about the files, never above it: did they arrive
          comes before asking for anything. */}
      {!canRun && !isRunning && newUrls.length === 0 && (
        <ProNudge
          id='free-run-used'
          tone='attached'
          dismissible={false}
          action={t('seeHow')}
          lede={d('Today’s free run is used. The next one is ready tomorrow, and supporters run the queue any time.')}
        />
      )}

      {items.length > 0 && (
        <ul className='mt-3 flex flex-col gap-1.5'>
          {items.map((item) => (
            <li
              key={item.url}
              className='animate-section-in flex min-h-12 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs sm:min-h-0'
            >
              <StatusIcon item={item} save={saves[item.url]} />
              {/* Once a link resolves, the row reads as content (its title),
                  not plumbing (its URL) — same rule the Recent list follows. */}
              <span
                dir='auto'
                title={item.result?.metadata?.title || item.url}
                className='line-clamp-2 min-w-0 flex-1 text-start leading-4 text-white/70 [overflow-wrap:anywhere] sm:line-clamp-1'
              >
                {item.result?.metadata?.title || item.url}
              </span>
              {/* The status keeps one width, so a new word never re-wraps the title. */}
              {/* A failure is a sentence: it takes its own line under the title. */}
              <span
                className={`font-medium ${
                  item.status === 'failed' && !isCancelled(item) ? 'basis-full ps-[22px]' : 'min-w-[5.5rem] shrink-0 text-end'
                } ${rowStatusColorClass(item, saves[item.url])}`}
              >
                {rowStatusText(item, saves[item.url])}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p className='mt-3 text-xs text-white/50'>
        {format === 'video'
          ? d('Videos go to your browser’s downloads and keep going if you close the app. If the browser asks, allow multiple downloads. Photos save as one ZIP.')
          : d('Audio tracks save as one ZIP when the queue is done. A link with nothing downloadable (e.g. a playable-only embed) is marked as such, not as a failure.')}
      </p>
    </Surface>
  )
}
