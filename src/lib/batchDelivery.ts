'use client'

/**
 * What is known about files handed to the browser.
 *
 * A page cannot tell a download that landed from one the browser is holding
 * behind its "download multiple files?" prompt or has blocked: measured in
 * Chrome, page events, resource timing and the server's own log are identical
 * for all three. So a hand-off is "sent", and only the visitor's answer turns
 * it into "saved". Every run asks, even for one file: a yes given last week says nothing about a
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

/** One file is spoken of as one file. */
export function arrivalAnswers(n: number): { yes: string; no: string } {
  return n === 1
    ? { yes: d('Yes, it’s there'), no: d('No, it’s missing') }
    : { yes: d('Yes, mark as saved'), no: d('No, something is missing') }
}

/** What to do about missing files, for a browser that can write to a folder or not. */
export function missingAdvice(n: number, folder: boolean): string {
  if (folder && n === 1) return d('Try again, or press “Save to a folder” to choose where it goes.')
  if (folder) return d('Press “Save to a folder”: your browser cannot hold those files back.')
  if (n === 1) return d('Allow downloads for this site in your browser’s settings, reload the page, then try again.')
  return d('Allow multiple downloads for this site in your browser’s settings, reload the page, then try again.')
}

export function savedNote(n: number): string {
  return n === 1 ? d('1 link saved') : d('{n} links saved', { n })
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
 * Tick a link saved outside the batch, unless files are in doubt: after a
 * Block the browser drops even a save the visitor clicked.
 */
export function noteDelivered(url: string, at: number): void {
  const answer = getAnswer()
  if (answer === 'no' || getSent().length > 0) addSent(url)
  else markSaved(url, at)
}
