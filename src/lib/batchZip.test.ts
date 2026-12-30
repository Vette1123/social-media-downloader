import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BatchItem } from './batchQueue'
import { freeEntryName, zipBatch } from './batchZip'
import { tinyClip } from './tinyClip.fixture'

const photo = (url: string, images: string[], title = 'cat'): BatchItem => ({
  url,
  status: 'done',
  result: {
    success: true,
    metadata: {
      platform: 'instagram',
      author: 'ana',
      title,
      images: images.map((src) => ({ url: src })),
    },
  } as unknown as BatchItem['result'],
})

/** Every file is 10 bytes, except the ones that 404. */
function serve(missing: string[] = []) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      missing.includes(url)
        ? new Response('gone', { status: 404 })
        : new Response(new Uint8Array(10).fill(url.length)),
    ),
  )
}

async function run(items: BatchItem[], options: Parameters<typeof zipBatch>[2] = {}) {
  const archives: string[][] = []
  const complete: string[] = []
  await zipBatch(
    items,
    async (blob, _part, urls) => {
      complete.push(...urls)
      const zip = await JSZip.loadAsync(await blob.arrayBuffer())
      archives.push(Object.keys(zip.files))
    },
    options,
  )
  return { archives, complete }
}

afterEach(() => vi.unstubAllGlobals())

describe('zipBatch', () => {
  it('hands back our daily limit, so an empty ZIP can say why', async () => {
    vi.stubGlobal('fetch', async () => new Response('<h2>Error 1027</h2>', { status: 429 }))
    expect(await zipBatch([photo('a', ['a1', 'a2'])], () => {})).toMatchObject({
      message: expect.stringMatching(/used up its requests for today/),
    })
  })

  // A photo host that refuses without CORS headers throws the same "Failed to fetch".
  it('does not blame the connection for one file it could not read', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    expect(await zipBatch([photo('a', ['a1'])], () => {})).toBeUndefined()
  })

  it('hands back nothing for a file that is simply gone', async () => {
    serve(['a1'])
    expect(await zipBatch([photo('a', ['a1', 'a2'])], () => {})).toBeUndefined()
  })

  it('puts a normal run in one archive', async () => {
    serve()
    const { archives, complete } = await run([photo('a', ['a1', 'a2']), photo('b', ['b1'])])
    expect(archives.map((names) => names.length)).toEqual([3])
    expect(complete).toEqual(['a', 'b'])
  })

  // Fifty links of carousels do not fit a phone tab in one archive.
  it('starts another archive once one is heavy, and loses nothing', async () => {
    serve()
    const items = Array.from({ length: 5 }, (_, i) => photo(`p${i}`, [`f${i}`], `t${i}`))
    const { archives, complete } = await run(items, { partBytes: 20 })
    expect(archives.map((names) => names.length)).toEqual([2, 2, 1])
    expect(complete).toHaveLength(5)
  })

  // Two untitled posts by one author share a templated name; the second used to
  // replace the first inside the archive, with both links marked as saved.
  it('names a GIF .gif inside the archive', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('GIF89a, one of many frames')))
    const { archives } = await run([photo('https://a/1', ['https://a/1.gif'])])
    expect(archives[0]).toEqual([expect.stringMatching(/\.gif$/)])
  })

  it('keeps both files when two posts produce the same name', async () => {
    serve()
    const { archives } = await run([photo('a', ['a1']), photo('b', ['b1'])], {
      template: '{author} - {title}',
    })
    expect(archives).toHaveLength(1)
    expect(archives[0]).toHaveLength(2)
  })

  it('never calls a post with a missing slide complete', async () => {
    serve(['a2'])
    const { archives, complete } = await run([photo('a', ['a1', 'a2']), photo('b', ['b1'])])
    expect(archives[0]).toHaveLength(2)
    expect(complete).toEqual(['b'])
  })

  it('hands over nothing when nothing arrived', async () => {
    serve(['a1'])
    expect(await run([photo('a', ['a1'])])).toEqual({ archives: [], complete: [] })
  })
})

describe('freeEntryName', () => {
  it('numbers a repeat before the extension', () => {
    expect(freeEntryName(new Set(['a.jpg', 'a (2).jpg']), 'a.jpg')).toBe('a (3).jpg')
    expect(freeEntryName(new Set(), 'a.jpg')).toBe('a.jpg')
  })
})

const track = (audioUrl: string): BatchItem => ({
  url: audioUrl,
  status: 'done',
  result: { success: true, audioUrl, metadata: { platform: 'generic', author: 'ana', title: 'song' } } as unknown as BatchItem['result'],
})

describe('a track in the archive', () => {
  it('is the sound alone when the source is one MP4', async () => {
    const clip = tinyClip()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(clip)))
    let entries: [string, string][] = []
    await zipBatch([track('https://a/1')], async (blob) => {
      const zip = await JSZip.loadAsync(await blob.arrayBuffer())
      entries = await Promise.all(Object.values(zip.files).map(async (f) => [f.name, await f.async('binarystring')] as [string, string]))
    })
    expect(entries.map(([name]) => name)).toEqual([expect.stringMatching(/\.m4a$/)])
    expect(entries[0][1]).toContain('mp4a')
    expect(entries[0][1]).not.toContain('avc1')
  })

  // It went in as an `.mp3` holding the playlist's text, and the link was marked saved.
  it('is never the text of a playlist', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('#EXTM3U\n#EXT-X-TARGETDURATION:6\n')))
    const { archives, complete } = await run([track('https://cdn.test/hls/master.m3u8')])
    expect(archives).toEqual([])
    expect(complete).toEqual([])
  })
})
