'use client'

import { useMemo, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { CheckIcon, CloseIcon, DownloadIcon, SpinnerIcon } from '@/components/icons'
import {
  describeProgress,
  getProgressServerSnapshot,
  getProgressSnapshot,
  READOUT_SEPARATOR,
  subscribeProgress,
} from '@/lib/downloadProgress'
import { useT } from '@/lib/i18nStore'

/**
 * The download progress UI, in two pieces that never change size.
 *
 * It used to be a separate block (bar, text line, Cancel) that replaced a
 * one-line hint the moment a download started and vanished when it ended. That
 * moved the page twice per download and, on a typical 2 MB clip, flashed for
 * under a second. Now the button that started the transfer becomes its bar,
 * and the line under the buttons is a fixed-height slot whose two faces
 * (hint / readout + Cancel) crossfade in place.
 */

interface TransferButtonProps {
  busy: boolean
  /** 0–100 once the size is known; null while the transfer is still starting. */
  pct: number | null
  /** What the button says while busy without a percentage yet. */
  waitingLabel: string
  /** What the button says with a percentage. */
  progressLabel: (pct: number) => string
  /** The resting face: icon + label. */
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  /** Look and size only (btn-grad / btn-ghost, padding, radius). */
  className: string
}

export function TransferButton({
  busy,
  pct,
  waitingLabel,
  progressLabel,
  children,
  onClick,
  disabled,
  className,
}: TransferButtonProps) {
  const label = pct === null ? waitingLabel : progressLabel(pct)
  // Two copies of the busy face: light text on the track, dark text on the
  // fill. The fill is clipped to the percentage, so the text changes colour
  // exactly where the bar's edge crosses it.
  const face = (
    <span className='relative flex min-w-0 items-center gap-2 tabular-nums'>
      {pct === null && <SpinnerIcon className='h-4 w-4 flex-shrink-0' />}
      {/* The label never re-centres while it counts: the cell is as wide as
          its longest form, and the live text sits in the same cell. Without a
          count, that room would only push the spinner away from its words. */}
      <span className='grid min-w-0 max-[359px]:text-xs max-[359px]:leading-5'>
        {pct !== null && (
          <span aria-hidden className='invisible col-start-1 row-start-1 truncate'>
            {progressLabel(100)}
          </span>
        )}
        <span className='col-start-1 row-start-1 truncate'>{label}</span>
      </span>
    </span>
  )
  const fillStyle = { '--xfer-pct': pct ?? 0 } as CSSProperties
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy}
      data-busy={busy}
      className={`xfer relative overflow-hidden ${className}`}
    >
      {busy ? (
        <>
          {pct === null && <span className='xfer-sheen' aria-hidden />}
          {face}
          <span aria-hidden className='xfer-fill grad-fill' style={fillStyle}>
            {face}
          </span>
        </>
      ) : (
        children
      )}
    </button>
  )
}

/**
 * The line under the download buttons. Same height idle and busy: the hint
 * and the readout share one grid cell and only their opacity changes.
 */
export function TransferStatus({
  busy,
  pct,
  onCancel,
  onBackground,
  note,
  idleAction,
  work,
}: {
  busy: boolean
  pct: number | null
  /** What is running, and what the percentage measures, when it is not the transfer itself. */
  work?: string
  onCancel: () => void
  /** Hand the transfer to the browser's download manager, when it can be. */
  onBackground?: () => void
  /**
   * How the last transfer ended ("Video saved", "Download canceled"). Shown
   * here, at the button that caused it, instead of in a banner above the
   * card that grew and pushed the result down.
   */
  note?: { tone: 'saved' | 'info'; text: string }
  /** A follow-up beside the note, e.g. "Send to an app". */
  idleAction?: { label: string; onClick: () => void }
}) {
  const detail = useSyncExternalStore(
    subscribeProgress,
    getProgressSnapshot,
    getProgressServerSnapshot,
  )
  const t = useT()
  const words = useMemo(
    () => ({
      seconds: (n: number) => t('etaSeconds', { n }),
      minutes: (n: number) => t('etaMinutes', { n }),
    }),
    [t],
  )
  const readout = work
    ? workText(work, pct)
    : readoutText(busy, pct, describeProgress(detail, undefined, words), t)
  return (
    // A phone gets two rows: the numbers on their own line, so nothing is cut,
    // and two full-size buttons under them. A wide screen fits it all on one.
    <div className='grid h-17 items-center text-xs sm:h-9'>
      <IdleFace on={!busy} note={note} action={idleAction} hint={t('clickToDownload')} />
      <div
        data-on={busy}
        className='xfer-layer flex h-full min-w-0 flex-col justify-between sm:flex-row sm:items-center sm:gap-4'
      >
        <span
          role='progressbar'
          aria-label={work ?? t('downloadingBtn')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
          className='flex h-4 min-w-0 items-center justify-between gap-3 whitespace-nowrap tabular-nums text-white/60 sm:justify-start'
        >
          {/* Each segment isolated: in Arabic, "1.2 MB / 8.4 MB" next to
              RTL words otherwise reorders its own numbers. */}
          {readout.split(READOUT_SEPARATOR).map((part, i, all) => (
            <bdi key={i} className={readoutPartClass(i, all.length)}>
              {part}
            </bdi>
          ))}
        </span>
        {/* Cancel owns the transfer: for a long file stopping is the
            second-most-likely action, and pressing Download again undoes it. */}
        <span className='flex flex-shrink-0 gap-2'>
          {/* Only offered when the browser's download manager can take the
              file over without losing anything the page would have added. */}
          {onBackground && (
            <button
              type='button'
              onClick={onBackground}
              title={t('keepInBackgroundHint')}
              className={`xfer-background btn-press ${STATUS_BUTTON}`}
            >
              <DownloadIcon className='xfer-background-icon h-4 w-4 flex-shrink-0' aria-hidden />
              {t('keepInBackground')}
            </button>
          )}
          <button
            type='button'
            onClick={onCancel}
            className={`btn-ghost btn-press ${STATUS_BUTTON}`}
          >
            <CloseIcon className='h-3.5 w-3.5 flex-shrink-0 opacity-70' aria-hidden />
            {t('cancelDownload')}
          </button>
        </span>
      </div>
    </div>
  )
}

const STATUS_BUTTON =
  'flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-[min(0.75rem,4vw)] font-semibold sm:h-9 sm:flex-none'

/** Size first and brightest. Of three figures the speed is the one a phone drops. */
function readoutPartClass(index: number, count: number): string {
  if (index === 0) return 'font-semibold text-white/85'
  return index === 1 && count > 2 ? 'max-[430px]:hidden' : ''
}

function IdleFace({
  on,
  note,
  action,
  hint,
}: {
  on: boolean
  note?: { tone: 'saved' | 'info'; text: string }
  action?: { label: string; onClick: () => void }
  hint: string
}) {
  const button = action && (
    <button
      type='button'
      onClick={action.onClick}
      className='btn-press flex-shrink-0 rounded-lg border border-white/25 px-3 py-1 font-semibold text-white/85 transition-colors hover:bg-white/10'
    >
      {action.label}
    </button>
  )
  if (!note) {
    return (
      <div data-on={on} className='xfer-layer flex h-full min-w-0 items-center justify-center'>
        {button ?? <p className='line-clamp-2 text-center leading-4 text-white/50'>{hint}</p>}
      </div>
    )
  }
  const saved = note.tone === 'saved'
  return (
    <div
      data-on={on}
      className={`xfer-layer flex h-full min-w-0 items-center gap-3 ${button ? 'justify-between' : 'justify-center'}`}
    >
      {/* key: a new outcome replays the entrance, the same text doesn't. */}
      <p
        key={note.text}
        className={`animate-section-in flex min-w-0 items-center gap-1.5 ${saved ? 'text-emerald-300' : 'text-white/60'}`}
      >
        {saved && <CheckIcon className='h-3.5 w-3.5 flex-shrink-0' aria-hidden />}
        <span className='line-clamp-2 leading-4'>{note.text}</span>
      </p>
      {button}
    </div>
  )
}

function workText(work: string, pct: number | null): string {
  return pct === null ? work : `${work} ${pct}%`
}

function readoutText(
  busy: boolean,
  pct: number | null,
  bytes: string,
  t: ReturnType<typeof useT>,
): string {
  if (!busy) return ''
  if (pct === null) return t('preparingDownload')
  return bytes || t('progressLine', { pct })
}
