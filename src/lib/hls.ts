/**
 * HLS to one MP4, in the visitor's browser.
 *
 * Dailymotion and Vimeo (without progressive renditions) serve HLS only, and
 * the Worker cannot mux. Their HLS is fragmented MP4 (CMAF), so no remux is
 * needed: a video playlist and a separate audio playlist are fetched, and the
 * two tracks are joined into one init segment (one moov, two traks) followed by
 * the fragments of both. Everything here is pure bytes-in, bytes-out; the
 * network is injected (`fetchBytes`) so the same code runs in the page and in
 * the node probe, and a Worker never executes it.
 *
 * MPEG-TS playlists are refused with a message, not guessed at: that needs a
 * real TS demuxer and nobody has measured a host that needs one.
 * ponytail: the file is held in memory (fine for the clips these hosts serve),
 * and audio/video fragments alternate by index, not by timestamp.
 */

export type HlsQuality = 'hd' | 'sd'

export interface HlsRef {
  url: string
  /** `EXT-X-BYTERANGE` as `[start, endInclusive]`. */
  range?: [number, number]
}

export interface HlsVariant {
  url: string
  height: number
  bandwidth: number
  audioGroup?: string
}

export interface HlsMaster {
  variants: HlsVariant[]
  /** Audio rendition playlist per GROUP-ID. */
  audio: Record<string, string>
}

export interface HlsMedia {
  init?: HlsRef
  segments: HlsRef[]
}

const MAX_HD_HEIGHT = 1080

function attrs(line: string): Record<string, string> {
  const out: Record<string, string> = {}
  const body = line.slice(line.indexOf(':') + 1)
  for (const m of body.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
    out[m[1]] = m[2].replace(/^"|"$/g, '')
  }
  return out
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
}

export function parseMaster(text: string, baseUrl: string): HlsMaster {
  const variants: HlsVariant[] = []
  const audio: Record<string, string> = {}
  const rows = lines(text)
  rows.forEach((row, i) => {
    if (row.startsWith('#EXT-X-MEDIA:')) {
      const a = attrs(row)
      if (a.TYPE === 'AUDIO' && a.URI && a['GROUP-ID'] && !audio[a['GROUP-ID']]) {
        audio[a['GROUP-ID']] = new URL(a.URI, baseUrl).href
      }
    } else if (row.startsWith('#EXT-X-STREAM-INF:')) {
      const a = attrs(row)
      const uri = rows[i + 1]
      if (!uri || uri.startsWith('#')) return
      variants.push({
        url: new URL(uri, baseUrl).href,
        height: Number(a.RESOLUTION?.split('x')[1]) || 0,
        bandwidth: Number(a.BANDWIDTH) || 0,
        audioGroup: a.AUDIO,
      })
    }
  })
  return { variants, audio }
}

/** 'hd': the tallest variant up to 1080p (the smallest if all are taller); 'sd': the smallest. */
export function pickVariant(variants: HlsVariant[], quality: HlsQuality): HlsVariant | null {
  if (variants.length === 0) return null
  const asc = [...variants].sort((a, b) => a.height - b.height || a.bandwidth - b.bandwidth)
  if (quality === 'sd') return asc[0]
  const within = asc.filter((v) => v.height <= MAX_HD_HEIGHT)
  return within.length > 0 ? within[within.length - 1] : asc[0]
}

export function parseMedia(text: string, baseUrl: string): HlsMedia {
  const segments: HlsRef[] = []
  let init: HlsRef | undefined
  let pending: [number, number] | undefined
  let nextOffset = 0
  const range = (spec: string): [number, number] => {
    const [len, at] = spec.split('@')
    const start = at === undefined ? nextOffset : Number(at)
    nextOffset = start + Number(len)
    return [start, nextOffset - 1]
  }
  for (const row of lines(text)) {
    if (row.startsWith('#EXT-X-MAP:')) {
      const a = attrs(row)
      if (a.URI) {
        init = { url: new URL(a.URI, baseUrl).href }
        if (a.BYTERANGE) init.range = range(a.BYTERANGE)
      }
    } else if (row.startsWith('#EXT-X-BYTERANGE:')) {
      pending = range(row.slice(row.indexOf(':') + 1))
    } else if (!row.startsWith('#')) {
      const ref: HlsRef = { url: new URL(row, baseUrl).href }
      if (pending) ref.range = pending
      segments.push(ref)
      pending = undefined
    }
  }
  return { init, segments }
}

export type Container = 'fmp4' | 'ts' | 'unknown'

/** 0x47 sync byte is MPEG-TS; ftyp/styp/moof/moov/sidx at offset 4 is fragmented MP4. */
export function sniffContainer(bytes: Uint8Array): Container {
  if (bytes.length >= 1 && bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47)) {
    return 'ts'
  }
  if (bytes.length >= 8) {
    const type = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
    if (['ftyp', 'styp', 'moof', 'moov', 'sidx'].includes(type)) return 'fmp4'
  }
  return 'unknown'
}

interface Box {
  type: string
  start: number
  end: number
  /** Header size: 8, or 16 for a 64-bit size. */
  header: number
}

function boxes(b: Uint8Array, start = 0, end = b.length): Box[] {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: Box[] = []
  let o = start
  while (o + 8 <= end) {
    let size = view.getUint32(o)
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(o + 8))
      header = 16
    } else if (size === 0) {
      size = end - o
    }
    if (size < header || o + size > end) break
    out.push({
      type: String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]),
      start: o,
      end: o + size,
      header,
    })
    o += size
  }
  return out
}

function find(b: Uint8Array, within: Box, type: string): Box | undefined {
  return boxes(b, within.start + within.header, within.end).find((x) => x.type === type)
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function box(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length)
  new DataView(out.buffer).setUint32(0, out.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(payload, 8)
  return out
}

function payloadOf(b: Uint8Array, x: Box): Uint8Array {
  return b.subarray(x.start + x.header, x.end)
}

/** tkhd track_ID sits after version/flags and the two timestamps. */
function setTkhdId(trak: Uint8Array, id: number): Uint8Array {
  const copy = trak.slice()
  const tkhd = find(copy, { type: 'trak', start: 0, end: copy.length, header: 8 }, 'tkhd')
  if (!tkhd) throw new Error('HLS audio init has no tkhd')
  const at = tkhd.start + tkhd.header
  const stamp = copy[at] === 1 ? 20 : 12
  new DataView(copy.buffer).setUint32(at + stamp, id)
  return copy
}

/** trex track_ID follows version/flags. */
function setTrexId(trex: Uint8Array, id: number): Uint8Array {
  const copy = trex.slice()
  new DataView(copy.buffer).setUint32(12, id)
  return copy
}

/**
 * One init segment holding the video track as track 1 and the audio track as
 * `audioId`: ftyp + moov(mvhd, video trak, audio trak, mvex(trex, trex)).
 */
export function mergeInits(videoInit: Uint8Array, audioInit: Uint8Array, audioId = 2): Uint8Array {
  const vTop = boxes(videoInit)
  const aTop = boxes(audioInit)
  const ftyp = vTop.find((x) => x.type === 'ftyp')
  const vMoov = vTop.find((x) => x.type === 'moov')
  const aMoov = aTop.find((x) => x.type === 'moov')
  if (!vMoov || !aMoov) throw new Error('HLS init segment has no moov')
  const aTrak = find(audioInit, aMoov, 'trak')
  const aMvex = find(audioInit, aMoov, 'mvex')
  const aTrex = aMvex && find(audioInit, aMvex, 'trex')
  if (!aTrak || !aTrex) throw new Error('HLS audio init has no trak or trex')

  const children: Uint8Array[] = []
  for (const child of boxes(videoInit, vMoov.start + vMoov.header, vMoov.end)) {
    const bytes = videoInit.subarray(child.start, child.end)
    if (child.type === 'mvhd') {
      // next_track_ID is the last field of mvhd.
      const mvhd = bytes.slice()
      new DataView(mvhd.buffer).setUint32(mvhd.length - 4, audioId + 1)
      children.push(mvhd)
    } else if (child.type === 'mvex') {
      children.push(
        box('mvex', concat([payloadOf(videoInit, child), setTrexId(audioInit.subarray(aTrex.start, aTrex.end), audioId)])),
      )
    } else {
      children.push(bytes)
      if (child.type === 'trak') {
        children.push(setTkhdId(audioInit.subarray(aTrak.start, aTrak.end), audioId))
      }
    }
  }
  const head = ftyp ? [videoInit.subarray(ftyp.start, ftyp.end)] : []
  return concat([...head, box('moov', concat(children))])
}

/**
 * A fragment as `moof` + `mdat` only, with the track id rewritten when it is
 * not 1. `styp` and `sidx` are dropped: their offsets no longer describe the
 * joined file, and a player does not need them.
 */
export function retrackFragment(frag: Uint8Array, id = 1): Uint8Array {
  const kept = boxes(frag).filter((x) => x.type === 'moof' || x.type === 'mdat')
  const out = concat(kept.map((x) => frag.subarray(x.start, x.end)))
  if (id === 1) return out
  const top = boxes(out)
  for (const moof of top.filter((x) => x.type === 'moof')) {
    for (const traf of boxes(out, moof.start + moof.header, moof.end).filter((x) => x.type === 'traf')) {
      const tfhd = find(out, traf, 'tfhd')
      // tfhd: header, version/flags (4), then track_ID.
      if (tfhd) new DataView(out.buffer, out.byteOffset).setUint32(tfhd.start + tfhd.header + 4, id)
    }
  }
  return out
}

export interface StitchOptions {
  masterUrl: string
  quality: HlsQuality
  /** Fetches one URL (optionally a byte range) as bytes; throws on failure. */
  fetchBytes: (url: string, range?: [number, number]) => Promise<Uint8Array>
  /** 0-100, once per fetched segment. */
  onProgress?: (pct: number) => void
  signal?: AbortSignal
  /** Parallel segment fetches. */
  concurrency?: number
}

async function fetchText(opts: StitchOptions, url: string): Promise<string> {
  return new TextDecoder().decode(await opts.fetchBytes(url))
}

async function fetchRef(opts: StitchOptions, ref: HlsRef): Promise<Uint8Array> {
  return opts.fetchBytes(ref.url, ref.range)
}

/** Runs `task` over `items` with at most `limit` in flight, results in input order. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  signal: AbortSignal | undefined,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = Array.from<R>({ length: items.length })
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      signal?.throwIfAborted()
      const i = next++
      out[i] = await task(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/**
 * The finished MP4 as parts, ready for `new Blob(parts)`. Video and audio
 * segments are fetched together, so progress counts both.
 */
export async function stitchHls(opts: StitchOptions): Promise<Uint8Array[]> {
  const master = parseMaster(await fetchText(opts, opts.masterUrl), opts.masterUrl)
  const variant = pickVariant(master.variants, opts.quality)
  if (!variant) throw new Error('HLS master playlist lists no video')
  const audioUrl = variant.audioGroup ? master.audio[variant.audioGroup] : undefined

  const video = parseMedia(await fetchText(opts, variant.url), variant.url)
  const audio = audioUrl ? parseMedia(await fetchText(opts, audioUrl), audioUrl) : null
  if (!video.init || video.segments.length === 0) {
    throw new Error('HLS video playlist has no init segment or segments (not fragmented MP4)')
  }
  if (audio && (!audio.init || audio.segments.length === 0)) {
    throw new Error('HLS audio playlist has no init segment or segments (not fragmented MP4)')
  }

  const refs: HlsRef[] = [video.init, ...video.segments]
  if (audio?.init) refs.push(audio.init, ...audio.segments)
  let done = 0
  const bytes = await mapLimit(refs, opts.concurrency ?? 4, opts.signal, async (ref) => {
    const data = await fetchRef(opts, ref)
    done++
    opts.onProgress?.(Math.round((done / refs.length) * 100))
    return data
  })

  const vInit = bytes[0]
  const vFrags = bytes.slice(1, 1 + video.segments.length)
  if (sniffContainer(vInit) !== 'fmp4') {
    throw new Error('This HLS stream is MPEG-TS, which cannot be saved in the browser yet')
  }
  if (!audio) return [vInit, ...vFrags.map((f) => retrackFragment(f, 1))]

  const aInit = bytes[1 + video.segments.length]
  const aFrags = bytes.slice(2 + video.segments.length)
  const parts: Uint8Array[] = [mergeInits(vInit, aInit)]
  const count = Math.max(vFrags.length, aFrags.length)
  for (let i = 0; i < count; i++) {
    if (vFrags[i]) parts.push(retrackFragment(vFrags[i], 1))
    if (aFrags[i]) parts.push(retrackFragment(aFrags[i], 2))
  }
  return parts
}

/**
 * The page's byte reader: every URL goes through our /api/video pass-through,
 * because Dailymotion's playlists and segments send no CORS header to our
 * origin (measured 2026-12-04) and its CDN refuses a bare client UA. The proxy
 * only streams, so the Worker never parses a playlist or a segment.
 */
export function proxyFetchBytes(signal?: AbortSignal): StitchOptions['fetchBytes'] {
  return async (url, range) => {
    const headers: Record<string, string> = {}
    if (range) headers.Range = `bytes=${range[0]}-${range[1]}`
    const response = await fetch(`/api/video?url=${encodeURIComponent(url)}`, { headers, signal })
    if (!response.ok) throw new Error(`HLS fetch failed: ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
}
