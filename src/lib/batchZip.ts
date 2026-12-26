import type { BatchItem } from './batchQueue'
import { categorizeResult } from './batchPresentation'
import { buildDownloadFilename } from './filename'
import { correctExtension } from './mediaFormat'

/**
 * Past this an archive is handed over and the next one started. JSZip holds
 * every file and then the finished archive, so a phone pays for the bytes twice.
 * ponytail: a fixed size, not a measured one; lower it if phones report crashes.
 */
export const ZIP_PART_BYTES = 150 * 1024 * 1024

/** `name.jpg`, or `name (2).jpg` when an earlier post already took it. */
export function freeEntryName(taken: ReadonlySet<string>, name: string): string {
  const dot = name.lastIndexOf('.')
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${name.slice(0, dot)} (${n})${name.slice(dot)}`
    if (!taken.has(candidate)) return candidate
  }
}

/** The files of one photo or audio item; anything else has none. */
function partsOf(item: BatchItem) {
  const { result } = item
  const kind = categorizeResult(result)
  if (kind === 'image') {
    const images = result?.metadata?.images ?? []
    return images.map((img, i) => ({
      url: img.url,
      // A carousel slide can be a clip. Naming one .jpg is how a video reaches
      // the disk as a file nothing will open — see
      // lessons/2026-09-06-the-tunnel-that-served-a-jpeg.md.
      ext: img.kind === 'video' ? 'mp4' : 'jpg',
      index: i + 1,
      total: images.length,
    }))
  }
  if (kind === 'audio' && result?.audioUrl) return [{ url: result.audioUrl, ext: 'mp3' }]
  return []
}

/**
 * Put every photo and track of a finished run into ZIP archives, handing each
 * one to `onArchive` as soon as it is full: almost always one, more when the run
 * is heavier than ZIP_PART_BYTES. `urls` are the posts whose every file is in by
 * then; only those may be marked as saved.
 */
export async function zipBatch(
  items: readonly BatchItem[],
  onArchive: (blob: Blob, part: number, urls: string[]) => Promise<void> | void,
  options: { template?: string; partBytes?: number } = {},
): Promise<void> {
  const { template, partBytes = ZIP_PART_BYTES } = options
  const { default: JSZip } = await import('jszip')
  let part = 0
  let zip = new JSZip()
  let bytes = 0
  let names = new Set<string>()
  let ready: string[] = []

  const handOver = async () => {
    if (names.size === 0) return
    // STORE, not DEFLATE: these are already-compressed JPEGs/MP3s, so deflating
    // them buys nothing but a frozen tab on a big batch.
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
    part += 1
    await onArchive(blob, part, ready)
    zip = new JSZip()
    bytes = 0
    names = new Set()
    ready = []
  }

  for (const item of items) {
    const parts = partsOf(item)
    const meta = item.result?.metadata
    let added = 0
    for (const { url, ...shape } of parts) {
      try {
        const response = await fetch(url)
        if (!response.ok) continue
        const data = await response.arrayBuffer()
        const name = freeEntryName(
          names,
          correctExtension(
            buildDownloadFilename({
              platform: meta?.platform,
              author: meta?.author,
              title: meta?.title,
              template,
              ...shape,
            }),
            new Uint8Array(data).subarray(0, 16),
          ),
        )
        zip.file(name, data)
        names.add(name)
        bytes += data.byteLength
        added += 1
      } catch {
        // One bad file shouldn't drop the rest of the archive.
      }
    }
    if (parts.length > 0 && added === parts.length) ready.push(item.url)
    if (bytes >= partBytes) await handOver()
  }
  await handOver()
}
