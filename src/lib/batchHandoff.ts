'use client'

/**
 * Passing a collection link from the paste bar to the batch queue.
 *
 * The two live in sibling components with no parent state between them, and
 * lifting one up to hold a single string would put a re-render of the whole
 * page behind every keystroke in a field that neither of them owns. The rest of
 * this app answers that question with a tiny external store (prefs, history,
 * download progress), so this is the fourth of the same shape.
 *
 * It exists because `linkAdvice` can now recognise a playlist, a board or a
 * subreddit the moment it is pasted — and the useful thing to do with that is
 * not an error message, it is to hand it to the feature that expands it.
 */

import { useSyncExternalStore } from 'react'

let pending: string | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): string | null {
  return pending
}

/** Nothing is ever pending during a prerender; there has been no paste. */
function getServerSnapshot(): null {
  return null
}

/**
 * Ask the batch panel to expand this collection.
 *
 * The value is left in place rather than cleared on read. Clearing would have
 * to happen from inside the panel's render or an effect — the first is a side
 * effect during render and the second is `setState` in an effect, which this
 * codebase bans for the reason lib/prefs.ts describes. Instead the panel keeps
 * the last seed it applied and ignores a repeat, which is the same guard
 * without the write.
 */
export function requestCollectionImport(url: string): void {
  if (pending === url) return
  pending = url
  emit()
}

/** One press of "download them". `id` tells two presses of the same list apart. */
export interface BatchLinksRequest {
  id: number
  urls: readonly string[]
}

let pendingLinks: BatchLinksRequest | null = null
let lastRequestId = 0
const linkListeners = new Set<() => void>()

export function subscribeBatchLinks(listener: () => void): () => void {
  linkListeners.add(listener)
  return () => {
    linkListeners.delete(listener)
  }
}

export function getPendingBatchLinks(): BatchLinksRequest | null {
  return pendingLinks
}

function getLinksServerSnapshot(): null {
  return null
}

/**
 * Ask the batch panel to download this list of links.
 *
 * A second channel rather than a second use of the first: a collection goes to
 * the importer, which expands it, and a list is run as it is. It never passes
 * through the panel's text box, whose 20-link cap dropped the sent links
 * whenever older ones were still sitting in it.
 *
 * Every press is a new request, even with the same list; `linksToRun` is what
 * keeps a repeat from downloading a file twice.
 */
export function requestBatchLinks(urls: readonly string[]): void {
  if (urls.length === 0) return
  lastRequestId += 1
  pendingLinks = { id: lastRequestId, urls: [...urls] }
  for (const listener of linkListeners) listener()
}

let takenId = 0

/**
 * Claim a request, once. Kept here rather than in the panel because the panel
 * unmounts when the visitor changes page, and a fresh one would otherwise run
 * the last request again.
 */
export function takeBatchLinks(request: BatchLinksRequest): boolean {
  if (request.id <= takenId) return false
  takenId = request.id
  return true
}

/** The requested links that are not already being worked on. */
export function linksToRun(requested: readonly string[], busy: ReadonlySet<string>): string[] {
  return [...new Set(requested)].filter((url) => !busy.has(url))
}

/** The text box once this link's file is saved: what is left to do. */
export function withoutLink(text: string, url: string): string {
  const links = text.split(/[\s,]+/).filter(Boolean)
  return links.includes(url) ? links.filter((link) => link !== url).join('\n') : text
}

/** The text box with a link put back: its file never arrived. */
export function withLink(text: string, url: string): string {
  const links = text.split(/[\s,]+/).filter(Boolean)
  return links.includes(url) ? text : [...links, url].join('\n')
}

export function usePendingBatchLinks(): BatchLinksRequest | null {
  return useSyncExternalStore(
    subscribeBatchLinks,
    getPendingBatchLinks,
    getLinksServerSnapshot,
  )
}

export function usePendingCollectionImport(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
