'use client'

import { useDeepWords, d } from '@/lib/i18nDeep'
import { useHydrated } from '@/lib/clientEnv'
import {
  analyzeVideoWatermarks,
  removeVideoWatermarks,
  watermarkRemovalSupported,
  type WatermarkAnalysis,
} from '@/lib/watermarkVideo'
import type { NormBox } from '@/lib/watermarkEngine'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon, SpinnerIcon } from './icons'

interface WatermarkRemoverProps {
  /** Load the current video bytes (the App's fresh-link recovery handles stale URLs). */
  loadBlob: (signal: AbortSignal) => Promise<Blob>
  /** Save the cleaned file through the normal download path. */
  onSave: (blob: Blob) => Promise<void> | void
  onClose: () => void
}

type Stage = 'loading' | 'ready' | 'processing' | 'done' | 'error'
type ErrorKind = 'load' | 'process' | null

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true
  return error instanceof Error && error.name === 'AbortError'
}

const MAX_BOXES = 12

function errorMessageText(kind: ErrorKind): string {
  if (!watermarkRemovalSupported()) {
    return d('This browser cannot remove watermarks from video. Try Chrome or Edge on a computer.')
  }
  if (kind === 'process') {
    return d('Could not process this video. Try a shorter clip or another browser.')
  }
  return d('Could not load this video.')
}

function readyHintText(boxCount: number, detectedCount: number): string {
  if (boxCount > 0) return d('Drag over any watermark the detector missed.')
  if (detectedCount > 0) {
    return d('Check the detected overlays, or drag over any watermark the detector missed.')
  }
  return d('No watermark was found automatically. Move the slider to a frame that shows it, then drag a box over it.')
}

export function WatermarkRemover({ loadBlob, onSave, onClose }: WatermarkRemoverProps) {
  useDeepWords()
  const mounted = useHydrated()

  const [stage, setStage] = useState<Stage>('loading')
  const [errorKind, setErrorKind] = useState<ErrorKind>(null)
  const [progress, setProgress] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null)
  const [analysis, setAnalysis] = useState<WatermarkAnalysis | null>(null)
  const [auto, setAuto] = useState(true)
  const [frame, setFrame] = useState(0)
  const [boxes, setBoxes] = useState<NormBox[]>([])
  const [draft, setDraft] = useState<NormBox | null>(null)
  const [resultBlob, setResultBlob] = useState<Blob | null>(null)
  const [resultUrl, setResultUrl] = useState('')
  const [saving, setSaving] = useState(false)

  const dialogRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pointerStart = useRef<{ id: number; x: number; y: number } | null>(null)
  const processAbortRef = useRef<AbortController | null>(null)
  const loaderRef = useRef(loadBlob)

  useEffect(() => {
    loaderRef.current = loadBlob
  }, [loadBlob])

  // Move focus into the dialog on mount and give it back on close.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus()
    return () => {
      previous?.focus()
    }
  }, [])

  // Fetch + analyze the video whenever a new attempt starts. State resets live
  // in the retry handler; this effect only launches the async work.
  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    void (async () => {
      try {
        const blob = await loaderRef.current(controller.signal)
        if (cancelled) return
        setSourceBlob(blob)
        const result = await analyzeVideoWatermarks(
          blob,
          (fraction) => {
            if (!cancelled) setProgress(fraction)
          },
          controller.signal,
        )
        if (cancelled) return
        setAnalysis(result)
        setProgress(0)
        setStage('ready')
      } catch (error) {
        if (cancelled || isAbortError(error)) return
        console.error('Watermark analysis failed:', error)
        setErrorKind('load')
        setStage('error')
      }
    })()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [attempt])

  // Release the cleaned-video preview URL whenever it changes or unmounts.
  useEffect(() => {
    if (!resultUrl) return
    return () => URL.revokeObjectURL(resultUrl)
  }, [resultUrl])

  // Abort any in-flight encode when the dialog unmounts.
  useEffect(() => {
    return () => {
      processAbortRef.current?.abort()
    }
  }, [])

  const requestClose = useCallback(() => {
    processAbortRef.current?.abort()
    onClose()
  }, [onClose])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || saving) return
      if (stage === 'processing') {
        processAbortRef.current?.abort()
        return
      }
      requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stage, saving, requestClose])

  // Repaint the preview frame and its overlay rectangles.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !analysis) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const preview = analysis.previews[frame]
    ctx.putImageData(preview, 0, 0)
    const drawBox = (box: NormBox, color: string, dash: number[], fill: string) => {
      const x = box.x * preview.width
      const y = box.y * preview.height
      const w = box.w * preview.width
      const h = box.h * preview.height
      ctx.fillStyle = fill
      ctx.fillRect(x, y, w, h)
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(1.5, preview.width / 360)
      ctx.setLineDash(dash)
      ctx.strokeRect(x, y, w, h)
    }
    if (auto) {
      for (const box of analysis.pinned) drawBox(box, '#22d3ee', [7, 5], 'rgba(34,211,238,0.10)')
      for (const mark of analysis.moving) {
        const spot = mark.spots[frame]
        if (!spot) continue
        const box = {
          x: spot.x / analysis.width,
          y: spot.y / analysis.height,
          w: spot.w / analysis.width,
          h: spot.h / analysis.height,
        }
        drawBox(box, '#fbbf24', [7, 5], 'rgba(251,191,36,0.10)')
      }
    }
    for (const box of boxes) drawBox(box, '#fb7185', [], 'rgba(251,113,133,0.20)')
    if (draft) drawBox(draft, '#fb7185', [4, 3], 'rgba(251,113,133,0.16)')
    ctx.setLineDash([])
  }, [analysis, auto, boxes, draft, frame, stage])

  const pointOnCanvas = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    }
  }

  const startBox = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // A second finger must not restart the box the first one is drawing.
    if (stage !== 'ready' || pointerStart.current) return
    const point = pointOnCanvas(e)
    if (!point) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointerStart.current = { id: e.pointerId, ...point }
    setDraft({ x: point.x, y: point.y, w: 0, h: 0 })
  }

  const moveBox = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = pointerStart.current
    if (!start || start.id !== e.pointerId) return
    const point = pointOnCanvas(e)
    if (!point) return
    setDraft({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    })
  }

  const finishBox = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = pointerStart.current
    if (!start || start.id !== e.pointerId) return
    pointerStart.current = null
    const point = pointOnCanvas(e)
    setDraft(null)
    if (!point) return
    const box = {
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x),
      h: Math.abs(point.y - start.y),
    }
    if (box.w < 0.012 || box.h < 0.012) return
    setBoxes((previous) => (previous.length >= MAX_BOXES ? previous : [...previous, box]))
  }

  const cancelBox = () => {
    pointerStart.current = null
    setDraft(null)
  }

  const startRemoval = async () => {
    if (!analysis || !sourceBlob || stage !== 'ready') return
    const controller = new AbortController()
    processAbortRef.current = controller
    setErrorKind(null)
    setProgress(0)
    setStage('processing')
    try {
      const cleaned = await removeVideoWatermarks(
        sourceBlob,
        analysis,
        { auto, boxes },
        (fraction) => setProgress(fraction),
        controller.signal,
      )
      const url = URL.createObjectURL(cleaned)
      setResultBlob(cleaned)
      setResultUrl(url)
      setStage('done')
    } catch (error) {
      if (isAbortError(error)) {
        setProgress(0)
        setStage('ready')
        return
      }
      console.error('Watermark removal failed:', error)
      setErrorKind('process')
      setStage('error')
    } finally {
      processAbortRef.current = null
    }
  }

  const retry = () => {
    processAbortRef.current?.abort()
    setStage('loading')
    setErrorKind(null)
    setProgress(0)
    setAnalysis(null)
    setSourceBlob(null)
    setResultBlob(null)
    setResultUrl('')
    setBoxes([])
    setFrame(0)
    setDraft(null)
    setAttempt((n) => n + 1)
  }

  const saveResult = async () => {
    if (!resultBlob || saving) return
    setSaving(true)
    try {
      await onSave(resultBlob)
      onClose()
    } catch (error) {
      console.error('Saving cleaned video failed:', error)
      setSaving(false)
    }
  }

  if (!mounted) return null

  const closeOnBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && !saving) requestClose()
  }

  const detectedCount = analysis ? analysis.pinned.length + analysis.moving.length : 0
  const nothingToRemove = boxes.length === 0 && (!auto || detectedCount === 0)
  const errorText = errorMessageText(errorKind)

  return createPortal(
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a backdrop click; Escape (the window keydown above) is its keyboard path
    <div
      ref={dialogRef}
      tabIndex={-1}
      className='fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 outline-none backdrop-blur-md sm:p-6'
      onClick={closeOnBackdrop}
      role='dialog'
      aria-modal='true'
      aria-labelledby='watermark-remover-title'
    >
      <div className='flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[#0b1417] shadow-2xl ring-1 ring-white/10'>
        <div className='flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5'>
          <h2 id='watermark-remover-title' className='text-base font-semibold text-white'>
            {d('Remove watermark')}
          </h2>
          <button
            type='button'
            onClick={requestClose}
            disabled={saving}
            className='flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white ring-1 ring-white/15 transition-colors hover:bg-white/20 disabled:opacity-50'
            aria-label={d('Close')}
          >
            <CloseIcon className='h-4 w-4' />
          </button>
        </div>

        <div className='min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5'>
          {(stage === 'loading' || stage === 'processing') && (
            <div className='flex flex-col items-center gap-4 py-8 text-center'>
              <SpinnerIcon className='h-8 w-8 text-cyan-300' />
              <p role='status' className='text-sm font-medium text-white'>
                {stage === 'loading'
                  ? d('Analyzing video…')
                  : d('Removing overlays…')}
              </p>
              <div
                className='h-2 w-full max-w-sm overflow-hidden rounded-full bg-white/10'
                role='progressbar'
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
              >
                <div
                  className='h-full rounded-full bg-cyan-400 transition-[width] duration-200'
                  style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
                />
              </div>
              <p className='text-xs text-white/55'>
                {stage === 'loading'
                  ? d('Preparing video…')
                  : d('Keep this tab open while the video is processed.')}
              </p>
              {stage === 'processing' && (
                <button
                  type='button'
                  onClick={() => processAbortRef.current?.abort()}
                  className='btn-ghost btn-press rounded-xl px-5 py-2 text-sm font-semibold'
                >
                  {d('Cancel')}
                </button>
              )}
            </div>
          )}

          {stage === 'ready' && analysis && (
            <div className='space-y-4'>
              <div className='overflow-hidden rounded-xl bg-black ring-1 ring-white/10'>
                <canvas
                  ref={canvasRef}
                  width={analysis.width}
                  height={analysis.height}
                  onPointerDown={startBox}
                  onPointerMove={moveBox}
                  onPointerUp={finishBox}
                  onPointerCancel={cancelBox}
                  className='mx-auto block h-auto max-h-[50dvh] w-auto max-w-full touch-none cursor-crosshair select-none'
                  aria-label={d('Video frame preview')}
                />
              </div>

              {analysis.previews.length > 1 && (
                <input
                  type='range'
                  min={0}
                  max={analysis.previews.length - 1}
                  value={frame}
                  onChange={(e) => setFrame(Number(e.target.value))}
                  className='block h-6 w-full cursor-pointer accent-cyan-400'
                  aria-label={d('Position in the video')}
                />
              )}

              <p className='text-sm text-white/70'>
                {readyHintText(boxes.length, detectedCount)}
              </p>

              <label className='flex items-center gap-3 rounded-xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10'>
                <input
                  type='checkbox'
                  checked={auto && detectedCount > 0}
                  disabled={detectedCount === 0}
                  onChange={(e) => setAuto(e.target.checked)}
                  className='h-4 w-4 accent-cyan-400'
                />
                <span className='flex-1 text-sm text-white/85'>
                  {d('Remove detected overlays')}
                </span>
                <span className='text-xs text-white/50'>
                  {d('{n} detected', { n: detectedCount })}
                </span>
              </label>

              {boxes.length > 0 && (
                <div className='flex flex-wrap items-center gap-2'>
                  {boxes.map((_, index) => (
                    <button
                      key={index}
                      type='button'
                      onClick={() => setBoxes((previous) => previous.filter((__, i) => i !== index))}
                      className='flex items-center gap-1 rounded-full bg-rose-500/20 px-3 py-1 text-xs font-medium text-rose-200 ring-1 ring-rose-400/40 transition-colors hover:bg-rose-500/30'
                      aria-label={d('Remove box {n}', { n: index + 1 })}
                    >
                      {d('Box {n}', { n: index + 1 })}
                      <CloseIcon className='h-3 w-3' />
                    </button>
                  ))}
                </div>
              )}

              <div className='flex flex-wrap justify-end gap-3 pt-1'>
                <button
                  type='button'
                  onClick={requestClose}
                  className='btn-ghost btn-press rounded-xl px-4 py-2.5 text-sm font-semibold'
                >
                  {d('Cancel')}
                </button>
                <button
                  type='button'
                  onClick={() => void startRemoval()}
                  disabled={nothingToRemove}
                  className='btn-grad btn-press rounded-xl px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50'
                >
                  {d('Start removal')}
                </button>
              </div>
            </div>
          )}

          {stage === 'done' && resultUrl && (
            <div className='space-y-4'>
              <div className='overflow-hidden rounded-xl bg-black ring-1 ring-white/10'>
                {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- preview of the cleaned user video, which has no caption track */}
                <video
                  src={resultUrl}
                  controls
                  playsInline
                  preload='metadata'
                  className='block max-h-[55dvh] w-full bg-black object-contain'
                />
              </div>
              <p className='text-sm text-white/70'>{d('Cleaned video preview')}</p>
              <div className='flex flex-wrap justify-end gap-3'>
                <button
                  type='button'
                  onClick={() => {
                    setStage('ready')
                    setResultBlob(null)
                    setResultUrl('')
                  }}
                  disabled={saving}
                  className='btn-ghost btn-press rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50'
                >
                  {d('Back')}
                </button>
                <button
                  type='button'
                  onClick={() => void saveResult()}
                  disabled={saving}
                  className='btn-grad btn-press rounded-xl px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60'
                >
                  {saving ? d('Saving…') : d('Save cleaned video')}
                </button>
              </div>
            </div>
          )}

          {stage === 'error' && (
            <div className='flex flex-col items-center gap-4 py-8 text-center'>
              <p role='alert' className='text-sm text-rose-200'>
                {errorText}
              </p>
              <div className='flex gap-3'>
                <button
                  type='button'
                  onClick={requestClose}
                  className='btn-ghost btn-press rounded-xl px-4 py-2.5 text-sm font-semibold'
                >
                  {d('Close')}
                </button>
                <button
                  type='button'
                  onClick={retry}
                  className='btn-grad btn-press rounded-xl px-5 py-2.5 text-sm font-semibold'
                >
                  {d('Try again')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
