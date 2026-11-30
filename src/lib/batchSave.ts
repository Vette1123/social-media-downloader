import { handoffUrl } from './directSave'

/**
 * How a batch item's video reaches the disk.
 *
 * The browser's download manager wherever it can take the file: it streams to
 * disk, shows its own progress and outlives the tab. Reading eight whole videos
 * into this page's memory at once is what used to run for minutes, save
 * nothing, and die together when the page was left.
 *
 * `fetch` is the in-page path for a device with no such manager (iOS) or a URL
 * no route of ours can serve as an attachment.
 */
export function batchSaveSources(
  meta: { directVideoUrl?: string; directIsAttachment?: boolean } | undefined,
  proxied: string | undefined,
  filename: string,
  canHandOff: boolean,
): { handoff: string | null; fetch: string[] } {
  const direct = meta?.directVideoUrl
  const handoff = canHandOff
    ? handoffUrl({ direct, isAttachment: meta?.directIsAttachment, proxied }, filename)
    : null
  return { handoff, fetch: [direct, proxied].filter((u): u is string => Boolean(u)) }
}
