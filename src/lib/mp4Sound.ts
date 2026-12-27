/**
 * The sound of an MP4 as it streams past, for a save the browser's download manager makes:
 * no page is left to take the picture out (soundOf in mediaFetch.ts), so the Worker does.
 *
 * An MP4 made for the web opens with its index (`moov`), which says where every piece of
 * sound sits. The index is rewritten to hold the sound track alone, those pieces are let
 * through, and the rest is dropped unread: no decoding, and never the whole file in memory.
 *
 * ponytail: a file whose index comes last, or that is fragmented, goes out as it came. Both
 * would need the bytes twice; add them when `/api/audio?…&dl=` is seen serving them.
 */

type Bytes = Uint8Array<ArrayBuffer>
type Box = { type: string; start: number; body: number; end: number }
type Sound = { head: Bytes; spans: [number, number][]; length: number }

/** A two-hour film's index is about 5 MB. */
const MAX_INDEX_BYTES = 12 * 1024 * 1024

const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength)

/** The boxes between two offsets; the last may end past `to` when it has not all arrived. */
function boxes(b: Bytes, from: number, to: number): Box[] {
  const v = view(b)
  const found: Box[] = []
  let at = from
  while (at + 16 <= to) {
    const isLong = v.getUint32(at) === 1
    const size = isLong ? Number(v.getBigUint64(at + 8)) : v.getUint32(at)
    if (size < 8) break
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
    found.push({ type, start: at, body: at + (isLong ? 16 : 8), end: at + size })
    at += size
  }
  return found
}

function inside(b: Bytes, box: Box | undefined, ...path: string[]): Box | undefined {
  return path.reduce<Box | undefined>(
    (parent, type) => parent && boxes(b, parent.body, parent.end).find((x) => x.type === type),
    box,
  )
}

/** A box opening, for `size` bytes of content. */
function opens(type: string, size: number): Bytes {
  const out = new Uint8Array(8)
  view(out).setUint32(0, 8 + size)
  out.set(new TextEncoder().encode(type), 4)
  return out
}

/** The new opening of the file and the byte ranges that follow it, or null to leave it alone. */
function soundIn(b: Bytes, moov: Box): Sound | null {
  const tops = boxes(b, moov.body, moov.end)
  const handler = (trak: Box) => {
    const hdlr = inside(b, trak, 'mdia', 'hdlr')
    return hdlr && String.fromCharCode(...b.subarray(hdlr.body + 8, hdlr.body + 12))
  }
  const tracks = tops.filter((x) => x.type === 'trak')
  const trak = tracks.find((t) => handler(t) === 'soun')
  const mvhd = tops.find((x) => x.type === 'mvhd')
  const hasPicture = tracks.some((t) => handler(t) === 'vide')
  if (!trak || !mvhd || !hasPicture || tops.some((x) => x.type === 'mvex')) return null

  const stbl = inside(b, trak, 'mdia', 'minf', 'stbl')
  const stsc = inside(b, stbl, 'stsc')
  const stsz = inside(b, stbl, 'stsz')
  const stco = inside(b, stbl, 'stco')
  const offsets = stco ?? inside(b, stbl, 'co64')
  if (!stsc || !stsz || !offsets) return null

  const v = view(b)
  const width = stco ? 4 : 8
  const offsetAt = (i: number) => offsets.body + 8 + i * width
  const chunks = v.getUint32(offsets.body + 4)
  const runs = v.getUint32(stsc.body + 4)
  const oneSize = v.getUint32(stsz.body + 4)
  const samples = v.getUint32(stsz.body + 8)
  const overrun =
    stsc.body + 8 + runs * 12 > stsc.end ||
    offsetAt(chunks) > offsets.end ||
    (!oneSize && stsz.body + 12 + samples * 4 > stsz.end)
  if (overrun) return null

  const spans: [number, number][] = []
  let run = 0
  let sample = 0
  let length = 0
  for (let i = 0; i < chunks; i++) {
    while (run + 1 < runs && v.getUint32(stsc.body + 8 + (run + 1) * 12) <= i + 1) run++
    const last = Math.min(samples, sample + v.getUint32(stsc.body + 12 + run * 12))
    let size = oneSize * (last - sample)
    if (oneSize) sample = last
    for (; sample < last; sample++) size += v.getUint32(stsz.body + 12 + sample * 4)
    const start = stco ? v.getUint32(offsetAt(i)) : Number(v.getBigUint64(offsetAt(i)))
    // Read once, front to back: a piece behind the one before it could not be let through.
    if (start < (spans.at(-1)?.[1] ?? moov.end)) return null
    spans.push([start, start + size])
    length += size
  }
  if (!length) return null

  const newTrak = b.slice(trak.start, trak.end)
  const ftyp = boxes(b, 0, moov.start).find((x) => x.type === 'ftyp')
  const newMvhd = b.subarray(mvhd.start, mvhd.end)
  const head = [
    ftyp ? b.subarray(ftyp.start, ftyp.end) : new Uint8Array(),
    opens('moov', newMvhd.byteLength + newTrak.byteLength),
    newMvhd,
    newTrak,
    opens('mdat', length),
  ]
  const headLength = head.reduce((n, part) => n + part.byteLength, 0)
  let at = headLength
  spans.forEach(([start, end], i) => {
    const spot = offsetAt(i) - trak.start
    if (stco) view(newTrak).setUint32(spot, at)
    else view(newTrak).setBigUint64(spot, BigInt(at))
    at += end - start
  })
  return { head: joined(head), spans, length: headLength + length }
}

function joined(parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

/** Reads up to the end of the index. `sound` is null when the file is to go out as it came. */
async function readIndex(reader: ReadableStreamDefaultReader<Bytes>) {
  let read: Bytes = new Uint8Array()
  let wanted = 16
  while (wanted <= MAX_INDEX_BYTES) {
    const parts = [read]
    let size = read.byteLength
    while (size < wanted) {
      const { done, value } = await reader.read()
      if (done) return { read: joined(parts), sound: null }
      parts.push(value)
      size += value.byteLength
    }
    read = joined(parts)
    const tops = boxes(read, 0, size)
    const moov = tops.find((x) => x.type === 'moov')
    if (moov && moov.end <= size) {
      try {
        return { read, sound: soundIn(read, moov) }
      } catch {
        break // An index that points outside itself.
      }
    }
    // Not an MP4, or its bytes come before the index that explains them.
    if (!tops.length || tops.some((x) => x.type === 'mdat')) break
    wanted = moov ? moov.end : tops[tops.length - 1].end + 16
    // A box that states no size leaves nothing to step over.
    if (wanted <= size) break
  }
  return { read, sound: null }
}

export async function soundStream(
  body: ReadableStream<Bytes>,
): Promise<{ body: ReadableStream<Bytes>; length?: number }> {
  const reader = body.getReader()
  const { read, sound } = await readIndex(reader)
  const cancel = (reason: unknown) => reader.cancel(reason)

  if (!sound) {
    const asItCame = new ReadableStream<Bytes>({
      start: (out) => (read.byteLength ? out.enqueue(read) : undefined),
      async pull(out) {
        const { done, value } = await reader.read()
        if (done) out.close()
        else out.enqueue(value)
      },
      cancel,
    })
    return { body: asItCame }
  }

  const { head, spans, length } = sound
  let position = 0
  let next = 0
  /** True when these bytes held any sound. */
  const letThrough = (out: ReadableStreamDefaultController<Bytes>, bytes: Bytes) => {
    const end = position + bytes.byteLength
    let some = false
    for (; next < spans.length && spans[next][0] < end; next++) {
      const [from, to] = spans[next]
      const part = bytes.subarray(Math.max(0, from - position), to - position)
      if (part.byteLength) {
        out.enqueue(part)
        some = true
      }
      if (to > end) break
    }
    position = end
    return some
  }
  const only = new ReadableStream<Bytes>({
    start(out) {
      out.enqueue(head)
      letThrough(out, read)
    },
    async pull(out) {
      while (next < spans.length) {
        const { done, value } = await reader.read()
        // Cut short upstream: a failed download, never a file that ends early.
        if (done) return out.error(new Error('The video ended before its sound did'))
        if (letThrough(out, value)) return
      }
      out.close()
      await reader.cancel().catch(() => {})
    },
    cancel,
  })
  return { body: only, length }
}
