import { describe, expect, it } from 'vitest'
import { saveToFolder } from './folderSave'

/** A folder that behaves like the real one: bytes count only after close(). */
function folder(existing: string[] = []) {
  const files = new Map<string, number | null>(existing.map((name) => [name, 1]))
  const dir = {
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!files.has(name)) {
        if (!options?.create) throw Object.assign(new Error('missing'), { name: 'NotFoundError' })
        files.set(name, null)
      }
      let size = 0
      return {
        createWritable: async () => ({
          write: async (chunk: Uint8Array) => void (size += chunk.length),
          close: async () => void files.set(name, size),
          abort: async () => {},
        }),
      }
    },
    removeEntry: async (name: string) => void files.delete(name),
  }
  return { files, dir: dir as unknown as FileSystemDirectoryHandle }
}

const body = (size: number, headers: Record<string, string> = {}, status = 200) =>
  new Response(new Uint8Array(size), { status, headers })

describe('writing into a chosen folder', () => {
  it('resolves once the whole file is written', async () => {
    const { dir, files } = folder()
    expect(await saveToFolder(dir, 'clip.mp4', body(500, { 'content-length': '500' }))).toBe(500)
    expect(files.get('clip.mp4')).toBe(500)
  })

  it('never overwrites a file that is already there', async () => {
    const { dir, files } = folder(['clip.mp4', 'clip (1).mp4'])
    await saveToFolder(dir, 'clip.mp4', body(500))
    expect([...files.keys()]).toEqual(['clip.mp4', 'clip (1).mp4', 'clip (2).mp4'])
    expect(files.get('clip.mp4')).toBe(1)
  })

  it.each([
    ['an empty file', body(0)],
    ['an error answer', body(10, {}, 502)],
    ['a short file', body(10, { 'content-length': '500' })],
  ])('rejects %s and leaves nothing behind', async (_, response) => {
    const { dir, files } = folder()
    await expect(saveToFolder(dir, 'clip.mp4', response)).rejects.toThrow()
    expect([...files.keys()]).toEqual([])
  })

  it('a transfer that breaks midway leaves nothing behind', async () => {
    const { dir, files } = folder()
    let sent = false
    const broken = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent) c.error(new Error('network'))
        else c.enqueue(new Uint8Array(100))
        sent = true
      },
    })
    await expect(saveToFolder(dir, 'clip.mp4', new Response(broken))).rejects.toThrow('network')
    expect([...files.keys()]).toEqual([])
  })
})
