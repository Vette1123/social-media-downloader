import { correctExtension } from './mediaFormat'

/**
 * Writing files into a folder the visitor picked (Chrome, Edge).
 *
 * The one delivery a page can vouch for: no download prompt, nothing to block,
 * and a file counts only once its last byte is written and the file is closed.
 */
type DirectoryPicker = (options: {
  id: string
  mode: 'readwrite'
  startIn: 'downloads'
}) => Promise<FileSystemDirectoryHandle>

function picker(): DirectoryPicker | undefined {
  return (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker
}

export function canSaveToFolder(): boolean {
  return typeof window !== 'undefined' && typeof picker() === 'function'
}

/** Null when the visitor closed the picker. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const open = picker()
    if (!open) return null
    return await open.call(window, { id: 'batch', mode: 'readwrite', startIn: 'downloads' })
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') return null
    throw error
  }
}

async function freeName(dir: FileSystemDirectoryHandle, name: string): Promise<string> {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 0; ; n++) {
    const candidate = n === 0 ? name : `${stem} (${n})${ext}`
    try {
      await dir.getFileHandle(candidate)
    } catch (error) {
      const why = (error as { name?: string }).name
      if (why === 'NotFoundError') return candidate
      // A folder of that name is taken too; anything else is a real fault.
      if (why !== 'TypeMismatchError') throw error
    }
  }
}

/** Write a whole response to the folder; resolves with its size, or throws. */
export async function saveToFolder(
  dir: FileSystemDirectoryHandle,
  filename: string,
  response: Response,
): Promise<number> {
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
  // A compressed body's length is not the file's.
  const stated = response.headers.get('content-encoding')
    ? 0
    : Number(response.headers.get('content-length') ?? 0)
  const reader = response.body.getReader()
  let chunk = await reader.read()
  while (!chunk.done && chunk.value.length === 0) chunk = await reader.read()
  if (chunk.done) throw new Error('Empty file')

  const name = await freeName(dir, correctExtension(filename, chunk.value.slice(0, 16)))
  const handle = await dir.getFileHandle(name, { create: true })
  let writable: FileSystemWritableFileStream | undefined
  try {
    writable = await handle.createWritable()
    let size = 0
    while (!chunk.done) {
      await writable.write(chunk.value)
      size += chunk.value.length
      chunk = await reader.read()
    }
    if (stated > 0 && size !== stated) throw new Error(`Incomplete file: ${size} of ${stated}`)
    await writable.close()
    return size
  } catch (error) {
    await reader.cancel().catch(() => {})
    await writable?.abort().catch(() => {})
    await dir.removeEntry(name).catch(() => {})
    throw error
  }
}
