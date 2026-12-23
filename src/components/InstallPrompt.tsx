'use client'

import { trackPwaInstallable, trackPwaPrompted } from '@/lib/analytics'
import { useEffect, useState } from 'react'
import { useT } from '@/lib/i18nStore'
import { createPortal } from 'react-dom'
import { CloseIcon, DownloadIcon, ExternalLinkIcon } from '@/components/icons'
import { Surface } from '@/components/Surface'
import {
  INSTALL_DISMISS_KEY,
  INSTALL_SLOT_ID,
  useInstallOfferable,
  useIsIOSSafari,
} from '@/lib/clientEnv'

// Chrome fires this before showing its install UI; capturing it lets us trigger
// the native install prompt from our own button instead.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

/**
 * The slot at the end of the hero, once a card can go into it without moving anything on
 * screen. The card pushes down all that follows, so on a phone it waits until the slot is
 * below the fold: the section after it held 108 of about 230 poor phone CLS readings in a week.
 */
function useClearSlot(wanted: boolean): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const target = document.getElementById(INSTALL_SLOT_ID)
    if (!wanted || !target) return
    // From `sm` the card floats, so it moves nothing wherever the page is scrolled. In rem like
    // Tailwind's own `sm`: in px the two disagree once the browser's font size is raised.
    const floats = window.matchMedia('(min-width: 40rem)').matches
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!floats && entry.isIntersecting) return
        setSlot(target)
        watch.disconnect()
      },
      // Everything above the screen counts as on it, so "not intersecting" means "below".
      // Without it, a jump from under the slot back to the top crosses nothing and is missed.
      { rootMargin: '100000px 0px 0px 0px' },
    )
    watch.observe(target)
    return () => watch.disconnect()
  }, [wanted])

  return slot
}

/**
 * Kept outside the component, which unmounts while a result shows: Chrome fires its event once per
 * page, and a card closed before a download must stay closed after it.
 */
const visit: { offer: BeforeInstallPromptEvent | null; closed: boolean } = { offer: null, closed: false }

// A quiet, on-brand nudge to install the PWA. Installing is what registers the
// app as an Android Share Target, so a user can share a link straight from the
// TikTok/Instagram/YouTube app into this one — no browser, no copy-paste.
//
// Android/Chrome: capture beforeinstallprompt and drive a one-tap Install button.
// iOS Safari: no beforeinstallprompt and no share-target support, so we show the
// manual "Add to Home Screen" hint (the home-screen icon + one-tap Paste is the
// iOS flow). Hidden entirely once installed (standalone) or dismissed.
//
// Portalled to the end of the hero, because this arrives after first paint:
// Chrome fires beforeinstallprompt around hydration, and under the paste bar the
// card pushed everything down 112px. There it is below the fold on a phone, and
// useClearSlot waits when a visitor has already scrolled that far. It must not float
// on a phone: on a short screen a fixed card sits on top of the paste bar. From `sm`
// it floats bottom-left, because the hero's end is on screen there. The wrapper holds
// the positioning since .surface is unlayered CSS and its `position: relative` beats
// a utility.
export function InstallPrompt() {
  const t = useT()
  // "Can we offer an install here at all" and "is this iOS Safari" are fixed
  // properties of the browser, read without an effect — see lib/clientEnv.
  const offerable = useInstallOfferable()
  const isIOS = useIsIOSSafari()
  const [deferred, setDeferred] = useState(visit.offer)
  const [closed, setClosed] = useState(visit.closed)

  const close = () => {
    visit.closed = true
    setClosed(true)
  }

  useEffect(() => {
    if (!offerable) return
    // Subscribing to an external system and calling setState from its callback
    // is the supported shape — unlike setting state in the effect body.
    const onPrompt = (e: Event) => {
      e.preventDefault()
      visit.offer = e as BeforeInstallPromptEvent
      setDeferred(visit.offer)
      trackPwaInstallable()
    }
    const onInstalled = () => {
      visit.closed = true
      setClosed(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [offerable])

  // iOS Safari never fires beforeinstallprompt, so the manual Add-to-Home-Screen
  // hint is the only offer available there. Everywhere else we stay silent until
  // Chrome hands us the event — showing an Install button that can't install is
  // worse than showing nothing.
  const wanted = offerable && !closed && (isIOS || deferred !== null)
  const slot = useClearSlot(wanted)
  if (!wanted || !slot) return null

  const install = async () => {
    if (!deferred) return
    await deferred.prompt()
    const { outcome } = await deferred.userChoice
    trackPwaPrompted({ outcome })
    close()
  }

  const dismiss = () => {
    trackPwaPrompted({ outcome: isIOS ? 'ios_hint_closed' : 'closed' })
    close()
    try {
      window.localStorage.setItem(INSTALL_DISMISS_KEY, '1')
    } catch {
      // ignore — session-only dismissal is fine.
    }
  }

  return createPortal(
    <div className='animate-section-in mt-6 sm:fixed sm:bottom-[max(1rem,env(safe-area-inset-bottom))] sm:start-4 sm:z-40 sm:mt-0 sm:w-96 sm:max-w-[calc(100vw-2rem)]'>
      <Surface
        tone='accent'
        className='@container flex flex-wrap items-center gap-3 p-3 shadow-2xl sm:flex-nowrap sm:pe-9'
      >
        <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#17171d] to-[#0a0a0c] ring-1 ring-cyan-400/40'>
          <DownloadIcon className='h-5 w-5 text-cyan-300' />
        </span>

        {/* The basis is what the text needs beside the icon: with large system text it drops below it.
            On a phone only the title makes room for the close button, so Install spans the card.
            13.25rem is icon + gap + basis: under that the title is below the button, not beside it. */}
        <div className='min-w-0 grow basis-40'>
          <p className='pe-6 text-sm font-medium text-white @max-[13.25rem]:pe-0 sm:pe-0'>
            {t('installTitle')}
          </p>
          {/* iOS has nothing to tap here: Safari's own toolbar holds the Share
              button, and navigator.share() opens a sheet without "Add to Home
              Screen". So the glyph sits inline in the instruction, as text — a
              bordered "Share" pill here looked like a button and drew dead clicks. */}
          <p className='mt-0.5 text-xs text-white/60'>
            {isIOS && (
              <ExternalLinkIcon
                aria-hidden='true'
                className='me-1 inline h-3.5 w-3.5 align-[-3px] text-cyan-300'
              />
            )}
            {isIOS ? t('installIos') : t('installAndroid')}
          </p>
        </div>

        {!isIOS && (
          <button
            type='button'
            onClick={install}
            className='btn-grad btn-press w-full shrink-0 rounded-xl px-2 py-2 text-sm font-semibold sm:w-auto sm:px-4'
          >
            {t('installAction')}
          </button>
        )}

        <button
          type='button'
          onClick={dismiss}
          aria-label={t('installDismiss')}
          className='absolute top-2 end-2 flex h-6 w-6 items-center justify-center rounded-md text-white/50 transition-colors before:absolute before:-inset-2 sm:before:-inset-1 hover:bg-white/10 hover:text-white/70'
        >
          <CloseIcon className='h-3.5 w-3.5' />
        </button>
      </Surface>
    </div>,
    slot,
  )
}
