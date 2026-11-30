'use client'

/**
 * Batch files waiting for one press on iPhone and iPad.
 *
 * Safari there has no download manager: every file the page saves raises its
 * own prompt, closing it looks like saving it, and the files behind it are
 * lost (measured in the iOS Simulator: 1 false tick, 7 rows failed of 8). So
 * the files are fetched first and handed to the share sheet together. It
 * reports back, so a row is ticked only once the sheet says it was completed.
 * Module state: closing the panel must not drop what was fetched.
 */

import { useSyncExternalStore } from 'react'

/** Past this, fetching waits for a press: an iPhone tab is killed for more. */
export const HELD_LIMIT_BYTES = 300 * 1024 * 1024

export type HeldFiles = ReadonlyMap<string, readonly File[]>

const NONE: HeldFiles = new Map()
let held: HeldFiles = NONE
const listeners = new Set<() => void>()

function set(next: HeldFiles): void {
  held = next
  for (const listener of listeners) listener()
}

export function getHeld(): HeldFiles {
  return held
}

export function holdFiles(url: string, files: readonly File[]): void {
  set(new Map(held).set(url, files))
}

export function releaseHeld(urls: readonly string[]): void {
  set(new Map([...held].filter(([url]) => !urls.includes(url))))
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useHeld(): HeldFiles {
  return useSyncExternalStore(subscribe, getHeld, () => NONE)
}

function full(): boolean {
  let bytes = 0
  for (const files of held.values()) for (const file of files) bytes += file.size
  return bytes >= HELD_LIMIT_BYTES
}

/** Resolves once there is room for another file, or the run is cancelled. */
export function roomToHold(signal?: AbortSignal): Promise<void> {
  if (!full() || signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      if (full() && !signal?.aborted) return
      stop()
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const stop = subscribe(done)
    signal?.addEventListener('abort', done)
  })
}
