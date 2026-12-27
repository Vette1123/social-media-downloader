/**
 * The sound of an MP4 as it streams past, for a save the browser's download manager makes:
 * no page is left to take the picture out (soundOf in mediaFetch.ts), so the Worker does.
 *
 * An MP4 made for the web opens with its index (`moov`), which says where every piece of
 * sound sits. The index is rewritten to hold the sound track alone, those pieces are let
 * through, and the rest is dropped unread: no decoding, and never the whole file in memory.
 * A relay's file (Cobalt builds it while sending) is fragmented: a small index (`moof`)
 * before each few seconds, rewritten the same way as it comes by.
 *
 * ponytail: a file whose index comes last goes out as it came, since that needs the bytes
 * twice. Read its end with a second, ranged request if one is ever seen.
 */

type Bytes = Uint8Array<ArrayBuffer>
type Box = { type: string; start: number; body: number; end: number }
type Span = [from: number, to: number]
type Track = { id: number; sampleSize: number }
type Sound = {
  head: Bytes
  /** Where the index ended, and the pieces it named after that. */
  from: number
  spans: Span[]
  length: number
  /** Set when more pieces are named further on, in fragments. */
  track?: Track
}

/** A two-hour film's index is about 5 MB; a fragment's, a few KB. */
const MAX_INDEX_BYTES = 12 * 1024 * 1024
const MAX_FRAGMENT_INDEX_BYTES = 1024 * 1024
/** Pieces of sound are a few hundred bytes each; they go out together. */
const SEND_BYTES = 64 * 1024

const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength)
const sizeOf = (parts: Bytes[]) => parts.reduce((n, part) => n + part.byteLength, 0)
const total = (spans: Span[]) => spans.reduce((n, [from, to]) => n + to - from, 0)

function joined(parts: Bytes[]): Bytes {
  const out = new Uint8Array(sizeOf(parts))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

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

/** Where each run of a track's samples sits. Null when it cannot be read in one pass. */
function tableOf(b: Bytes, trak: Box, from: number) {
  const stbl = inside(b, trak, 'mdia', 'minf', 'stbl')
  const stsc = inside(b, stbl, 'stsc')
  const stsz = inside(b, stbl, 'stsz')
  const stco = inside(b, stbl, 'stco')
  const offsets = stco ?? inside(b, stbl, 'co64')
  if (!stsc || !stsz || !offsets) return null

  const v = view(b)
  const offsetAt = (i: number) => offsets.body + 8 + i * (stco ? 4 : 8)
  const chunks = v.getUint32(offsets.body + 4)
  const runs = v.getUint32(stsc.body + 4)
  const oneSize = v.getUint32(stsz.body + 4)
  const samples = v.getUint32(stsz.body + 8)
  const overrun =
    stsc.body + 8 + runs * 12 > stsc.end ||
    offsetAt(chunks) > offsets.end ||
    (!oneSize && stsz.body + 12 + samples * 4 > stsz.end)
  if (overrun) return null

  const spans: Span[] = []
  let run = 0
  let sample = 0
  for (let i = 0; i < chunks; i++) {
    while (run + 1 < runs && v.getUint32(stsc.body + 8 + (run + 1) * 12) <= i + 1) run++
    const last = Math.min(samples, sample + v.getUint32(stsc.body + 12 + run * 12))
    let size = oneSize * (last - sample)
    if (oneSize) sample = last
    for (; sample < last; sample++) size += v.getUint32(stsz.body + 12 + sample * 4)
    const start = stco ? v.getUint32(offsetAt(i)) : Number(v.getBigUint64(offsetAt(i)))
    // Read once, front to back: a piece behind the one before it could not be let through.
    if (start < (spans.at(-1)?.[1] ?? from)) return null
    spans.push([start, start + size])
  }

  /** Points `copy`, this track cut out on its own, at the same pieces laid end to end. */
  const layFrom = (copy: Bytes, first: number) => {
    let at = first
    for (const [i, [start, end]] of spans.entries()) {
      const spot = offsetAt(i) - trak.start
      if (stco) view(copy).setUint32(spot, at)
      else view(copy).setBigUint64(spot, BigInt(at))
      at += end - start
    }
  }
  return { spans, layFrom }
}

/** The new opening of the file and the byte ranges that follow it, or null to leave it alone. */
function soundIn(b: Bytes, moov: Box): Sound | null {
  const v = view(b)
  const tops = boxes(b, moov.body, moov.end)
  const handler = (trak: Box) => {
    const hdlr = inside(b, trak, 'mdia', 'hdlr')
    return hdlr && String.fromCharCode(...b.subarray(hdlr.body + 8, hdlr.body + 12))
  }
  const tracks = tops.filter((x) => x.type === 'trak')
  const trak = tracks.find((t) => handler(t) === 'soun')
  const mvhd = tops.find((x) => x.type === 'mvhd')
  const tkhd = inside(b, trak, 'tkhd')
  if (!trak || !mvhd || !tkhd || !tracks.some((t) => handler(t) === 'vide')) return null
  const table = tableOf(b, trak, moov.end)
  if (!table) return null

  const id = v.getUint32(tkhd.body + (b[tkhd.body] === 1 ? 20 : 12))
  const mvex = tops.find((x) => x.type === 'mvex')
  const defaults = mvex ? boxes(b, mvex.body, mvex.end) : []
  const trex = defaults.find((x) => x.type === 'trex' && v.getUint32(x.body + 4) === id)
  const length = total(table.spans)
  if (mvex ? !trex : !length) return null

  const ftyp = boxes(b, 0, moov.start).find((x) => x.type === 'ftyp')
  const newTrak = b.slice(trak.start, trak.end)
  const index = [b.subarray(mvhd.start, mvhd.end), newTrak]
  if (trex) index.push(opens('mvex', trex.end - trex.start), b.subarray(trex.start, trex.end))
  const head = [opens('moov', sizeOf(index)), ...index]
  if (ftyp) head.unshift(b.subarray(ftyp.start, ftyp.end))
  if (length) head.push(opens('mdat', length))
  table.layFrom(newTrak, sizeOf(head))
  return {
    head: joined(head),
    from: moov.end,
    spans: table.spans,
    length: sizeOf(head) + length,
    track: trex && { id, sampleSize: v.getUint32(trex.body + 16) },
  }
}

/**
 * One fragment's index (`b`, found at `at`) with the sound alone, to be sent at `sentAt`, and
 * where that sound sits. Null when the fragment has none.
 */
function soundInFragment(
  b: Bytes,
  track: Track,
  at: number,
  sentAt: number,
): { head: Bytes; spans: Span[] } | null {
  const [moof] = boxes(b, 0, b.byteLength)
  const kids = boxes(b, moof.body, moof.end)
  const mfhd = kids.find((x) => x.type === 'mfhd')
  const trafs = kids.filter((x) => {
    const tfhd = x.type === 'traf' && inside(b, x, 'tfhd')
    return tfhd && view(b).getUint32(tfhd.body + 4) === track.id
  })
  if (!mfhd || !trafs.length) return null

  const parts = trafs.map((traf) => b.slice(traf.start, traf.end))
  const number = b.subarray(mfhd.start, mfhd.end)
  const opening = opens('moof', number.byteLength + sizeOf(parts))
  // Past the new index and the opening of the data box after it.
  let next = sizeOf([opening, number, ...parts]) + 8
  const spans: Span[] = []
  for (const part of parts) {
    const v = view(part)
    const kin = boxes(part, 8, part.byteLength)
    const tfhd = kin.find((x) => x.type === 'tfhd')!
    const has = v.getUint32(tfhd.body)
    let spot = tfhd.body + 8
    let base = at
    if (has & 0x1) {
      base = Number(v.getBigUint64(spot))
      v.setBigUint64(spot, BigInt(sentAt))
      spot += 8
    }
    if (has & 0x2) spot += 4
    if (has & 0x8) spot += 4
    const sampleSize = has & 0x10 ? v.getUint32(spot) : track.sampleSize

    for (const trun of kin.filter((x) => x.type === 'trun')) {
      const flags = v.getUint32(trun.body)
      const count = v.getUint32(trun.body + 4)
      if (!(flags & 0x1)) throw new Error('A run of samples that does not say where it is')
      const start = base + v.getInt32(trun.body + 8)
      if (start < (spans.at(-1)?.[1] ?? at + b.byteLength)) throw new Error('Samples out of order')
      v.setInt32(trun.body + 8, next)
      let size = count * sampleSize
      if (flags & 0x200) {
        const width = 4 * [0x100, 0x200, 0x400, 0x800].filter((f) => flags & f).length
        const first = trun.body + 12 + (flags & 0x4 ? 4 : 0) + (flags & 0x100 ? 4 : 0)
        size = 0
        for (let i = 0; i < count; i++) size += v.getUint32(first + i * width)
      }
      spans.push([start, start + size])
      next += size
    }
  }
  return { head: joined([opening, number, ...parts, opens('mdat', total(spans))]), spans }
}

/** Takes the file from `sound.from` on, in pieces of any size, and gives back what to send. */
function sieve(sound: Sound) {
  const { track } = sound
  let { spans } = sound
  let next = 0
  let at = sound.from
  let sent = sound.length
  /** Where the box now going by ends; never, when nothing further on needs reading. */
  let boxEnd = track ? at : Infinity
  let held: Bytes = new Uint8Array()

  const letThrough = (bytes: Bytes, out: Bytes[]) => {
    const end = at + bytes.byteLength
    for (; next < spans.length && spans[next][0] < end; next++) {
      const [from, to] = spans[next]
      const part = bytes.subarray(Math.max(0, from - at), to - at)
      if (part.byteLength) out.push(part)
      if (to > end) break
    }
    at = end
  }

  /** At a box opening, in `held`: false until enough of it has come to go on. */
  const openBox = (out: Bytes[]): boolean => {
    if (held.byteLength < 16) return false
    const box = boxes(held, 0, held.byteLength).at(0)
    if (box?.type !== 'moof') {
      // A box that states no size runs to the end of the file.
      boxEnd = box ? at + box.end : Infinity
      return true
    }
    if (next < spans.length) throw new Error('The next part began before the sound of this one ended')
    if (box.end > MAX_FRAGMENT_INDEX_BYTES) throw new Error('A fragment index too large to hold')
    if (box.end > held.byteLength) return false
    const found = soundInFragment(held.subarray(0, box.end), track!, at, sent)
    spans = found?.spans ?? []
    next = 0
    if (found) {
      out.push(found.head)
      sent += found.head.byteLength + total(spans)
    }
    at += box.end
    held = held.subarray(box.end)
    return openBox(out)
  }

  return {
    /** Every piece has gone out and none can follow. */
    isDone: () => !track && next >= spans.length,
    /** The file may end here. */
    isWhole: () => next >= spans.length && held.byteLength < 16,
    feed(bytes: Bytes): Bytes[] {
      const out: Bytes[] = []
      let rest = bytes
      while (rest.byteLength) {
        if (at >= boxEnd) {
          held = joined([held, rest])
          if (!openBox(out)) break
          rest = held
          held = new Uint8Array()
        }
        const going = rest.subarray(0, boxEnd - at)
        letThrough(going, out)
        rest = rest.subarray(going.byteLength)
      }
      return out
    },
  }
}

/** The sound, or null when the file is to go out as it came, or how many bytes it takes to say. */
function judge(read: Bytes): Sound | null | number {
  const tops = boxes(read, 0, read.byteLength)
  const find = (type: string) => tops.find((x) => x.type === type)
  const moov = find('moov')
  const isPastIndex = !!find('mdat')
  // Not an MP4, or its bytes come before the index that explains them.
  if (!tops.length || (!moov && isPastIndex)) return null

  if (moov && moov.end <= read.byteLength) {
    const sound = soundIn(read, moov)
    const moof = find('moof')
    if (!sound?.track) return sound
    if (moof && moof.end <= read.byteLength) {
      // Throws on a fragment it cannot follow, while the file can still go out as it came.
      soundInFragment(read.subarray(moof.start, moof.end), sound.track, moof.start, 0)
      return sound
    }
    if (isPastIndex) return sound
  }
  const { end } = tops[tops.length - 1]
  const wanted = end > read.byteLength ? end : end + 16
  // A box that states no size leaves nothing to step over.
  return wanted > read.byteLength && wanted <= MAX_INDEX_BYTES ? wanted : null
}

async function readIndex(reader: ReadableStreamDefaultReader<Bytes>) {
  let read: Bytes = new Uint8Array()
  let wanted = 16
  for (;;) {
    const parts = [read]
    let size = read.byteLength
    while (size < wanted) {
      const { done, value } = await reader.read()
      if (done) return { read: joined(parts), sound: null }
      parts.push(value)
      size += value.byteLength
    }
    read = joined(parts)
    try {
      const verdict = judge(read)
      if (typeof verdict !== 'number') return { read, sound: verdict }
      wanted = verdict
    } catch {
      return { read, sound: null } // An index that points outside itself.
    }
  }
}

type SoundStream = {
  body: ReadableStream<Bytes>
  /** The file is an MP4, whatever its host called it. */
  isMp4: boolean
  /** The picture was taken out: these are no longer the upstream file's bytes. */
  isSound: boolean
  length?: number
}

export async function soundStream(body: ReadableStream<Bytes>): Promise<SoundStream> {
  const reader = body.getReader()
  const { read, sound } = await readIndex(reader)
  const isMp4 = boxes(read, 0, read.byteLength).at(0)?.type === 'ftyp'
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
    return { body: asItCame, isMp4, isSound: false }
  }

  const sifted = sieve(sound)
  const only = new ReadableStream<Bytes>({
    start(out) {
      out.enqueue(joined([sound.head, ...sifted.feed(read.subarray(sound.from))]))
    },
    async pull(out) {
      const parts: Bytes[] = []
      let size = 0
      while (size < SEND_BYTES && !sifted.isDone()) {
        const { done, value } = await reader.read()
        // Cut short upstream: a failed download, never a file that ends early.
        if (done && !sifted.isWhole()) throw new Error('The video ended before its sound did')
        if (done) break
        for (const part of sifted.feed(value)) {
          parts.push(part)
          size += part.byteLength
        }
      }
      if (size) out.enqueue(joined(parts))
      if (size >= SEND_BYTES) return
      out.close()
      await reader.cancel().catch(() => {})
    },
    cancel,
  })
  return { body: only, isMp4, isSound: true, length: sound.track ? undefined : sound.length }
}
