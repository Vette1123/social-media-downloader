'use client'

/**
 * The site's only account affordance: a small control pinned to the top-right
 * of every page.
 *
 * Deliberately not a header bar. This site has never had one — every page is a
 * standalone layout tuned to a 96 mobile Lighthouse score — and introducing one
 * to hold a single link would be a far larger visual change than the feature
 * warrants.
 *
 * Signed out it is the site's primary gradient button, because it is the only
 * call to action on an otherwise anonymous page. Signed in it is a quiet dark
 * pill carrying the visitor's own Google avatar, because at that point it is
 * navigation and should not compete with the downloader.
 *
 * Both halves paint with no network request. `smd_account` says *whether*
 * someone is signed in, and the localStorage profile cache says *who* — so a
 * page view still invokes no Worker at all, which is the constraint the whole
 * accounts design is built around. The slot is fixed-size and renders empty
 * until hydration, so there is no "Sign in" flash for a signed-in visitor and
 * no layout shift for anyone.
 */

import Link from '@/components/IntentLink'
import { usePathname } from 'next/navigation'
import { useLocalePath, useT } from '@/lib/i18nStore'
import { stripLocale } from '@/lib/localeRoutes'
import { useRef, useState } from 'react'
import { trackFeatureUsed } from '@/lib/analytics'
import { Avatar } from '@/components/Avatar'
import { MailIcon, PinIcon, PinOffIcon } from '@/components/icons'
import {
  type CachedProfile,
  cachedProfile,
  hasAccountHint,
  signInLink,
  useAccount,
} from '@/lib/account'
import { useHydrated, useOnPageVisible, usePeekOnScroll } from '@/lib/clientEnv'
import { SUPPORT_PRICES } from '@/config/support'
import { HABIT_THRESHOLD, useProSignals } from '@/lib/proSignals'

/** First name, or the local part of the address. Never the whole email: this
 *  sits over page content at 12px and a long address would push the pill wide
 *  enough to cover the layout underneath it. */
function shortLabel(profile: CachedProfile | null): string {
  const name = profile?.name?.trim()
  if (name) return name.split(/\s+/)[0]
  const email = profile?.email ?? ''
  const local = email.split('@')[0]
  return local || 'Account'
}

const PIN_KEY = 'smd_pin_account'

function readPinned(): boolean {
  try {
    return window.localStorage.getItem(PIN_KEY) === '1'
  } catch {
    return false
  }
}

function writePinned(pinned: boolean): void {
  try {
    if (pinned) window.localStorage.setItem(PIN_KEY, '1')
    else window.localStorage.removeItem(PIN_KEY)
  } catch {
    // Private mode. The choice lasts for this page view instead of for the
    // device, which is the only thing lost.
  }
}

export function AccountControl() {
  const hydrated = useHydrated()
  const live = useAccount()
  // Not `window.location.pathname`: this component lives in the root layout, so
  // it survives client-side navigation and a value read once at mount would go
  // stale the moment someone moved between pages.
  const pathname = usePathname()
  // Read once, synchronously, on the first client render. The store itself is
  // not seeded from this: only the server may decide what an account *is*, and
  // this is a paint hint for the corner of the screen.
  const [cached, setCached] = useState(cachedProfile)
  // Safe as a lazy initialiser despite reading localStorage: this runs on the
  // server too (where it catches and returns false), and nothing below renders
  // until `hydrated`, so the value cannot reach the markup React compares.
  const [pinned, setPinned] = useState(readPinned)
  const slot = useRef<HTMLDivElement>(null)

  // Costs no request. Sign-in may have happened in another tab — or, on
  // Android, in the installed app, which shares this browser's cookie jar and
  // localStorage — and both of the things this control paints from are written
  // there. Re-reading them on the way back is the difference between a stale
  // "Sign in" button and the visitor's own avatar.
  useOnPageVisible(() => setCached(cachedProfile()))

  usePeekOnScroll(slot, !pinned)

  function togglePinned(): void {
    // The write stays out of the updater: React may call an updater twice, and
    // a side effect inside one runs twice with it.
    const next = !pinned
    setPinned(next)
    writePinned(next)
    trackFeatureUsed('pin_account', { action: next ? 'pin' : 'unpin' })
  }

  return (
    // `.corner-slot` carries the top/right offsets, because they are notch-
    // aware and paired with the clearance `.app-bg` reserves for this control —
    // and shared with the home button in the opposite corner, so the two stay
    // on one line. Taller on phones so the tap target is a thumb, not a cursor.
    <div
      ref={slot}
      className='corner-slot corner-slot--right pointer-events-none fixed z-50 flex h-10 max-w-[calc(100vw-1.5rem)] items-center justify-end gap-1.5 sm:h-9'
    >
      {hydrated && (
        <>
          {/* Left of the account pill, and only for people who have an account
              to get back to. An anonymous visitor gets the auto-hide and a
              single button, rather than a preference about a button. */}
          {(live.signedIn ?? hasAccountHint()) && (
            <PinToggle pinned={pinned} onToggle={togglePinned} />
          )}
          <ProPill live={live} cached={cached} pathname={pathname} />
          <Control live={live} cached={cached} pathname={pathname} />
        </>
      )}
    </div>
  )
}

/**
 * The one permanent pointer at the support page.
 *
 * Two states, and the second one is the whole idea. At rest it is a quiet
 * outlined pill reading "Support" — permanently there, so there is always one
 * findable answer to "how do I chip in", and small enough not to compete with
 * the account control beside it. Once the visitor has resolved
 * `HABIT_THRESHOLD` links in a day it earns a sentence, because at that point
 * it is asking someone the site has demonstrably just helped rather than
 * begging at a stranger.
 *
 * It never appears for someone who already has the extras. The count is local
 * and never leaves the device (see proSignals).
 *
 * The expanded copy is hidden below `sm`, where this control shares a fixed
 * slot with the pin toggle and the account pill and there is genuinely no room
 * — a phone gets the quiet pill in both states rather than a wrapped header.
 */
function ProPill({
  live,
  cached,
  pathname,
}: {
  live: ReturnType<typeof useAccount>
  cached: CachedProfile | null
  pathname: string
}) {
  const { today } = useProSignals()
  const t = useT()
  const to = useLocalePath()

  // Mirrors Control: a settled answer wins, the cache answers for the common
  // page view that never called the Worker. Anyone who might be Pro is left
  // alone — showing a subscriber a "get Pro" pill for one frame is worse than
  // showing nobody anything.
  const pro = live.signedIn ? live.pro : cached?.pro
  if (pro) return null
  // A link to the page you are reading is furniture, and on /pro it would sit
  // directly above the donate button it points at.
  if (stripLocale(pathname) === '/pro') return null

  const earned = today >= HABIT_THRESHOLD

  return (
    // `.icon-lift` rather than an ad-hoc cyan hover: this is a chip, and the
    // accent ring is the shared language for one (see globals.css).
    <Link
      href={to('/pro')}
      data-pro-cta='account_control'
      title={t('supportProject')}
      className='icon-lift pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-full border border-cyan-300/35 bg-cyan-400/10 py-1.5 pe-[min(0.75rem,4vw)] ps-[min(0.625rem,4vw)] text-xs font-semibold whitespace-nowrap text-cyan-200 backdrop-blur'
    >
      <MailIcon className='h-3.5 w-3.5 shrink-0' />
      <span className='truncate'>{t('supportShort')}</span>
      {earned && (
        <span className='hidden font-medium text-cyan-100/80 sm:inline'>
          · {t('supportEarned', { n: today, price: SUPPORT_PRICES.monthly })}
        </span>
      )}
    </Link>
  )
}

/**
 * Phones only. On a wider viewport the control never covers anything, so it
 * never hides, so there is nothing to pin and no reason to spend a button
 * saying so.
 */
function PinToggle({ pinned, onToggle }: { pinned: boolean; onToggle: () => void }) {
  const Icon = pinned ? PinIcon : PinOffIcon
  const t = useT()
  const label = pinned ? t('pinOff') : t('pinOn')
  return (
    <button
      type='button'
      onClick={onToggle}
      aria-pressed={pinned}
      aria-label={label}
      title={label}
      className={`btn-press pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur sm:hidden ${
        pinned
          ? 'border-cyan-300/40 bg-cyan-400/15 text-cyan-200'
          : 'border-white/10 bg-black/50 text-white/50'
      }`}
    >
      <Icon className='h-3.5 w-3.5' aria-hidden />
    </button>
  )
}

function Control({
  live,
  cached,
  pathname,
}: {
  live: ReturnType<typeof useAccount>
  cached: CachedProfile | null
  pathname: string
}) {
  const t = useT()
  const to = useLocalePath()
  // A settled `signedIn` always wins; the hint cookie answers for the common
  // case where nothing on this page has called the Worker at all.
  const signedIn = live.signedIn ?? hasAccountHint()

  if (!signedIn) {
    const link = signInLink(pathname)
    return (
      // A plain anchor, not next/link. `/api/auth/google` is a Worker route
      // that does not exist in the static export, so the client router treats
      // it as a missing page and swallows the navigation instead of letting
      // the browser follow the redirect to Google.
      //
      // The control sits on every page, so it is the one entry point that has
      // to come back to where it was used — being dropped on the homepage from
      // a platform landing page loses the visitor's place for no reason.
      // Pathname only, deliberately: the query string is where a failed
      // sign-in's `?signin=expired` lives, and carrying that through a
      // *successful* retry would land the visitor on their account under an
      // error notice about the attempt that just worked. The destination is
      // added on click, not in the HTML: see signInLink.
      <a
        {...link}
        // Named, not only spread, so the anchor reads as a link to lint and to a reviewer.
        href={link.href}
        onClick={(event) => {
          link.onClick(event)
          trackFeatureUsed('sign_in_link')
        }}
        className='btn-grad btn-press pointer-events-auto shrink-0 rounded-full px-4 py-2 text-xs font-semibold sm:py-1.5'
      >
        {t('signIn')}
      </a>
    )
  }

  const profile: CachedProfile | null = live.signedIn
    ? { email: live.email, name: live.name, picture: live.picture, pro: live.pro }
    : cached

  return (
    <Link
      href={to('/account')}
      onClick={() => trackFeatureUsed('account_menu')}
      title={profile?.email ?? t('yourAccount')}
      aria-label={profile?.email ? `Account: ${profile.email}` : t('yourAccount')}
      className='btn-press pointer-events-auto group flex items-center gap-2 rounded-full border border-white/10 bg-black/50 p-1.5 backdrop-blur hover:border-white/25 sm:p-1 sm:ps-3'
    >
      <span className='hidden max-w-[8rem] truncate text-xs font-medium text-white/70 transition-colors group-hover:text-white sm:block'>
        {shortLabel(profile)}
      </span>
      {profile?.pro && (
        <span className='grad-fill hidden rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tracking-wide uppercase sm:block'>
          Pro
        </span>
      )}
      {/* The ring is the only thing marking Pro on small screens, where the
          label and the chip are both hidden. */}
      <span
        className={`flex rounded-full p-[1.5px] ${profile?.pro ? 'grad-fill' : 'bg-white/15'}`}
      >
        <Avatar identity={profile} size={28} />
      </span>
    </Link>
  )
}
