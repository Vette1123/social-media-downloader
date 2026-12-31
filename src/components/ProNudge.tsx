'use client'

import Link from '@/components/IntentLink'
import { Surface } from '@/components/Surface'
import { CloseIcon } from '@/components/icons'
import { useEffect, useRef } from 'react'
import { trackFeatureUsed, trackProNudgeShown } from '@/lib/analytics'
import { useTier } from '@/lib/entitlements'
import { useLocalePath, useT } from '@/lib/i18nStore'
import { MAX_BATCH_URLS } from '@/lib/batchQueue'
import { dismissNudge, HABIT_THRESHOLD, useProSignals } from '@/lib/proSignals'
import { useSeen } from '@/lib/useSeen'

/**
 * The one shape every in-product ask takes.
 *
 * There are two places worth making the case — the moment someone pastes more
 * links than the one-at-a-time flow handles, and the moment a download finishes
 * — and they were always going to be the same component. Two hand-rolled
 * banners would have drifted in wording, spacing and dismissal behaviour within
 * a week, and the wording is the part with a constraint on it.
 *
 * **Nothing here may claim the extras reach more than the plain site does.**
 * They change how much standing-over-it the same work needs: a queue instead of
 * one at a time, a ZIP instead of twelve files, the priority resolver first, no
 * sponsor card. A nudge that says "unlock" or implies otherwise is the clause
 * that got the store closed — and it stays banned now that there is no store,
 * because it would be equally untrue.
 */

export interface ProNudgeProps {
  /** Stable id, used to remember a dismissal. Never reuse one for new copy. */
  id: string
  /** The observation — what the visitor is doing right now. */
  lede: React.ReactNode
  /** The button. Names the job, not the plan: "Run as a queue" beats "Get Pro". */
  action: string
  /** Where the button goes. Defaults to the pitch page. */
  href?: string
  /** The button does the job right here. Not an ask, so supporters see it too. */
  onAction?: () => void
  /**
   * `inline` sits inside the flow; `attached` reads as a footnote to the thing above it.
   * `row` is the last line of a card that is already there, so it brings no card of its own and
   * its link stays quieter than that card's main button.
   */
  tone?: 'inline' | 'attached' | 'row'
  dismissible?: boolean
}

const ROW_ACTION =
  'inline-flex min-h-11 shrink-0 items-center self-start text-start text-sm font-medium text-cyan-300 underline-offset-4 transition-colors hover:text-cyan-200 hover:underline sm:self-auto'

const ACTION =
  'btn-grad btn-press inline-flex min-h-11 shrink-0 items-center self-start rounded-xl px-4 py-2 text-start text-sm font-semibold sm:self-auto sm:whitespace-nowrap'

export function ProNudge({
  id,
  lede,
  action,
  href,
  onAction,
  tone = 'inline',
  dismissible = true,
}: ProNudgeProps) {
  const tier = useTier()
  const { dismissed } = useProSignals()
  const to = useLocalePath()
  const t = useT()
  const isForTier = tier !== 'pro' || onAction !== undefined
  const visible = isForTier && !(dismissible && dismissed.includes(id))

  useEffect(() => {
    if (visible && tier !== 'pro') trackProNudgeShown({ nudge: id })
  }, [id, tier, visible])
  const ref = useRef<HTMLDivElement>(null)
  useSeen(ref, 'nudge_seen', id, undefined, visible)

  // Self-hiding, so no call site needs a conditional — the same contract
  // BatchPanel already has. Someone who already supports this must never be
  // asked again.
  if (!visible) return null

  const actionClass = tone === 'row' ? ROW_ACTION : ACTION
  const content = (
    <>
      {/* Room for the dismiss button, which is pinned to the corner and would
          otherwise sit on top of the last word of the first line. */}
      <p
        className={`min-w-0 flex-1 text-sm text-pretty text-white/75 ${
          dismissible ? 'pe-7 sm:pe-0' : ''
        }`}
      >
        {lede}
      </p>

      {onAction ? (
        <button type='button' onClick={onAction} className={actionClass}>
          {action}
        </button>
      ) : (
        <Link href={href ?? to('/pro')} data-pro-cta={`nudge_${id}`} className={actionClass}>
          {action}
        </Link>
      )}

      {/* Pinned to the corner on a phone, where the stacked layout leaves it
          nowhere sensible inline; an ordinary last item in the row from `sm`,
          where parking it over the CTA's corner would be worse. One element
          either way — the lowest-value control here must never become two
          buttons that both dismiss. */}
      {dismissible && (
        <button
          type='button'
          onClick={() => {
            trackFeatureUsed('nudge_dismiss', { action: id })
            dismissNudge(id)
          }}
          aria-label={t('dismiss')}
          className={`absolute top-0 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/40 transition-colors hover:bg-white/10 hover:text-white/80 sm:static ${
            // A row has no padding of its own: pull the target out so the icon meets the card's edge.
            tone === 'row' ? '-end-3.5 sm:-me-3.5' : 'end-0'
          }`}
        >
          <CloseIcon className='h-4 w-4' />
        </button>
      )}
    </>
  )

  // Stacked on a phone, side by side from `sm`. Never `flex-wrap`: with a
  // shrink-0 button the row does not wrap, it squeezes the sentence into a
  // four-word-wide column beside the button.
  const layout = 'animate-section-in relative flex flex-col sm:flex-row sm:items-center sm:gap-4'
  const freeOnly = onAction ? undefined : true

  if (tone === 'row') {
    return (
      <div ref={ref} data-free-only={freeOnly} className={`${layout} gap-1 border-t border-white/[0.08] pt-4`}>
        {content}
      </div>
    )
  }
  return (
    <Surface
      ref={ref}
      data-free-only={freeOnly}
      tone='accent'
      radius={tone === 'attached' ? '2xl' : '3xl'}
      className={`${layout} gap-3 p-4 ${tone === 'attached' ? 'mt-2' : 'mt-3'}`}
    >
      {content}
    </Surface>
  )
}

/**
 * One line in the hero card, above the paste bar.
 *
 * Deliberately a line of text rather than a card: the hero's job is the paste
 * bar, and a second panel above it would be asking somebody who has not been
 * helped yet.
 *
 * It leads with what is free, because that is both true and the reason the rest
 * of the sentence is believable — and because "free, no account, no limits" is
 * the entire pitch for the site itself, not a lead-in to a price.
 *
 * From the third link of the day it names what they are doing instead: this line
 * brings more people to /pro than any other ask, and the asks that name a habit
 * are the ones that get pressed. Until today's free run is used it points at the
 * queue on this page, and at /pro after. Shorter than the first line in every
 * language, so the swap after hydration moves nothing.
 */
export function ProHeroLine() {
  const tier = useTier()
  const t = useT()
  const to = useLocalePath()
  const { today, freeRunUsed } = useProSignals()
  if (tier === 'pro') return null
  const habit = today >= HABIT_THRESHOLD
  // inline-block moves down whole, and breaks inside only when wider than the line.
  const link = 'inline-block font-medium text-cyan-300 underline-offset-4 transition-colors hover:text-cyan-200 hover:underline'

  return (
    <p data-free-only className='mb-7 text-xs text-white/50 md:text-sm'>
      {habit ? t('proHeroHabit', { n: today }) : t('proHeroFree')}{' '}
      {habit && !freeRunUsed ? (
        <a href='#batch' onClick={() => trackFeatureUsed('free_run_offer', { action: 'hero' })} className={link}>
          {t('proHeroFreeRun', { max: MAX_BATCH_URLS })}
        </a>
      ) : (
        <Link href={to('/pro')} data-pro-cta={habit ? 'hero_habit' : 'hero_line'} className={link}>
          {habit ? t('proHeroHabitLink', { max: MAX_BATCH_URLS }) : t('proHeroLink')}
        </Link>
      )}
    </p>
  )
}
