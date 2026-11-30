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

/** One press of "send to the queue". `id` tells two presses of the same list apart. */
export interface BatchLinksRequest {
  id: number
  text: string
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
 * Ask the batch panel to work through this list of links.
 *
 * A second channel rather than a second use of the first, because the two land
 * in different fields: a collection goes to the importer, which expands it, and
 * a list goes straight into the queue's own well. Sharing one slot would mean
 * every reader guessing which kind it had.
 *
 * Every press is a new request, even with the same list. Dropping a repeat
 * left a dead button: the panel had been scrolled away, or its run had ended,
 * and pressing again did nothing. `mergeLinks` is what keeps a repeat from
 * doubling the list instead.
 */
export function requestBatchLinks(urls: readonly string[]): void {
  const text = urls.join('\n')
  if (!text) return
  lastRequestId += 1
  pendingLinks = { id: lastRequestId, text }
  for (const listener of linkListeners) listener()
}

/**
 * The queue's well after sent links are added: after what is already there,
 * never replacing it, and without repeating a link it already holds.
 */
export function mergeLinks(current: string, incoming: string): string {
  const held = new Set(current.split('\n').map((line) => line.trim()))
  const fresh = incoming.split('\n').filter((line) => line && !held.has(line))
  if (fresh.length === 0) return current.trim() ? current : incoming
  return current.trim() ? [current.trimEnd(), ...fresh].join('\n') : fresh.join('\n')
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
