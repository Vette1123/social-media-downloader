'use client'

/**
 * What is known about files handed to the browser.
 *
 * A page cannot tell a download that landed from one the browser is holding
 * behind its "download multiple files?" prompt or has blocked: measured in
 * Chrome, page events, resource timing and the server's own log are identical
 * for all three. So a hand-off is "sent", and only the visitor's answer turns
 * it into "saved". Every run asks: a yes given last week says nothing about a
 * site setting changed since, or about a file that broke on its way.
 * Files written to a chosen folder (`folderSave`) are exact and never come here.
 */

import { useSyncExternalStore } from 'react'
import { d } from './i18nDeep'
import { markSaved } from './history'
import { canUseLocalStorage } from './storageAccess'

const SENT_KEY = 'smd:batch:sent'
const ANSWER_KEY = 'smd:batch:arrives'

export type ArrivalAnswer = 'yes' | 'no' | null

const NONE: readonly string[] = []
let sent: readonly string[] | null = null
const listeners = new Set<() => void>()

function readSent(): readonly string[] {
  if (!canUseLocalStorage()) return NONE
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SENT_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : NONE
  } catch {
    return NONE
  }
}

export function arrivalQuestion(n: number): string {
  return n === 1
    ? d('Is the file in your downloads?')
    : d('Are all {n} links’ files in your downloads?', { n })
}

/** Links whose file was handed over and not confirmed yet; outlives the tab. */
export function getSent(): readonly string[] {
  sent ??= readSent()
  return sent
}

function setSent(next: readonly string[]): void {
  sent = next
  try {
    window.localStorage.setItem(SENT_KEY, JSON.stringify(next))
  } catch {
    // Storage off: the question still works in this tab.
  }
  for (const listener of listeners) listener()
}

export function addSent(url: string): void {
  if (!getSent().includes(url)) setSent([...getSent(), url])
}

export function dropSent(urls: readonly string[]): void {
  if (getSent().some((u) => urls.includes(u))) setSent(getSent().filter((u) => !urls.includes(u)))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSent(): readonly string[] {
  return useSyncExternalStore(subscribe, getSent, () => NONE)
}

export function getAnswer(): ArrivalAnswer {
  if (!canUseLocalStorage()) return null
  try {
    const value = window.localStorage.getItem(ANSWER_KEY)
    return value === 'yes' || value === 'no' ? value : null
  } catch {
    return null
  }
}

export function setAnswer(answer: 'yes' | 'no'): void {
  try {
    window.localStorage.setItem(ANSWER_KEY, answer)
  } catch {
    // Storage off: it is asked again next time, which is the safe side.
  }
}

/**
 * Whether the visitor must be asked before these files count as saved. A lone
 * file is never held or blocked, unless earlier ones were.
 */
export function mustAsk(run: { sent: number; asked: boolean; answer: ArrivalAnswer }): boolean {
  if (run.sent === 0) return false
  if (run.asked || run.answer === 'no') return true
  return run.sent > 1
}

/**
 * Tick a link saved outside the batch, unless files are in doubt: after a
 * Block the browser drops even a save the visitor clicked.
 */
export function noteDelivered(url: string, at: number): void {
  const answer = getAnswer()
  if (answer === 'no' || getSent().length > 0) addSent(url)
  else markSaved(url, at)
}
