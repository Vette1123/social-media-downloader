import { describe, expect, it } from 'vitest'

import {
  mergeInits,
  parseMaster,
  parseMedia,
  pickVariant,
  retrackFragment,
  sniffContainer,
  stitchHls,
} from './hls'

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a1",NAME="(original)",DEFAULT=YES,URI="https://cdn.test/a1/manifest.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a2",NAME="(original)",DEFAULT=YES,URI="/a2/manifest.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=836280,CODECS="mp4a.40.2,avc1.64001f",RESOLUTION=848x480,NAME="480",AUDIO="a2"
https://cdn.test/v480/manifest.m3u8#cell=cf3
#EXT-X-STREAM-INF:BANDWIDTH=460560,RESOLUTION=512x288,AUDIO="a1"
v288/manifest.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2149280,RESOLUTION=1280x720,AUDIO="a2"
https://cdn.test/v720/manifest.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=9149280,RESOLUTION=3840x2160,AUDIO="a2"
https://cdn.test/v2160/manifest.m3u8
`

describe('parseMaster / pickVariant', () => {
  const master = parseMaster(MASTER, 'https://cdn.test/master.m3u8')

  it('reads variants, resolves relative URLs and audio groups', () => {
    expect(master.variants.map((v) => v.height)).toEqual([480, 288, 720, 2160])
    expect(master.variants[1].url).toBe('https://cdn.test/v288/manifest.m3u8')
    expect(master.audio).toEqual({
      a1: 'https://cdn.test/a1/manifest.m3u8',
      a2: 'https://cdn.test/a2/manifest.m3u8',
    })
  })

  it('hd is the tallest up to 1080p, never the 4K one', () => {
    expect(pickVariant(master.variants, 'hd')?.height).toBe(720)
  })

  it('sd is the smallest', () => {
    expect(pickVariant(master.variants, 'sd')?.height).toBe(288)
  })

  it('hd falls back to the smallest when everything is taller than 1080p', () => {
    const tall = master.variants.filter((v) => v.height > 1080)
    expect(pickVariant(tall, 'hd')?.height).toBe(2160)
  })

  it('returns null for no variants', () => {
    expect(pickVariant([], 'hd')).toBeNull()
  })
})

describe('parseMedia', () => {
  it('reads the init map and segments against the playlist URL', () => {
    const media = parseMedia(
      '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:3.0,\n0.m4s\n#EXTINF:3.0,\n1.m4s\n#EXT-X-ENDLIST\n',
      'https://cdn.test/v/manifest.m3u8',
    )
    expect(media.init?.url).toBe('https://cdn.test/v/init.mp4')
    expect(media.segments.map((s) => s.url)).toEqual([
      'https://cdn.test/v/0.m4s',
      'https://cdn.test/v/1.m4s',
    ])
  })

  it('turns BYTERANGE into inclusive ranges, continuing from the previous end', () => {
    const media = parseMedia(
      '#EXT-X-MAP:URI="f.mp4",BYTERANGE="100@0"\n#EXT-X-BYTERANGE:50@100\n#EXTINF:3,\nf.mp4\n#EXT-X-BYTERANGE:25\n#EXTINF:3,\nf.mp4\n',
      'https://cdn.test/p.m3u8',
    )
    expect(media.init?.range).toEqual([0, 99])
    expect(media.segments.map((s) => s.range)).toEqual([
      [100, 149],
      [150, 174],
    ])
  })
})

describe('sniffContainer', () => {
  it('knows fMP4, TS and neither', () => {
    expect(sniffContainer(new Uint8Array([0, 0, 0, 24, 0x73, 0x74, 0x79, 0x70]))).toBe('fmp4')
    expect(sniffContainer(new Uint8Array([0, 0, 0, 28, 0x66, 0x74, 0x79, 0x70]))).toBe('fmp4')
    const ts = new Uint8Array(376)
    ts[0] = 0x47
    ts[188] = 0x47
    expect(sniffContainer(ts)).toBe('ts')
    expect(sniffContainer(new TextEncoder().encode('<html>hello</html>'))).toBe('unknown')
  })
})

// Box builders: just enough structure for the muxer to walk.
function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
}
function zeros(n: number): number[] {
  return Array.from({ length: n }, () => 0)
}
function bx(type: string, ...payload: Array<number[] | Uint8Array>): Uint8Array {
  const body = payload.flatMap((p) => Array.from(p))
  return new Uint8Array([
    ...u32(8 + body.length),
    ...type.split('').map((c) => c.charCodeAt(0)),
    ...body,
  ])
}
function init(trackId: number, marker: string): Uint8Array {
  const mvhd = bx('mvhd', zeros(96), u32(2)) // next_track_ID = 2
  const tkhd = bx('tkhd', u32(0), u32(0), u32(0), u32(trackId), zeros(68))
  const trak = bx('trak', tkhd, bx('mdia', new TextEncoder().encode(marker)))
  const trex = bx('trex', u32(0), u32(trackId), zeros(16))
  return new Uint8Array([
    ...bx('ftyp', new TextEncoder().encode('iso5')),
    ...bx('moov', mvhd, trak, bx('mvex', trex)),
  ])
}
function fragment(trackId: number, data: string): Uint8Array {
  const tfhd = bx('tfhd', u32(0x20000), u32(trackId))
  return new Uint8Array([
    ...bx('styp', new TextEncoder().encode('msdh')),
    ...bx('sidx', zeros(8)),
    ...bx('moof', bx('mfhd', u32(0), u32(1)), bx('traf', tfhd, bx('tfdt', u32(0), u32(0)))),
    ...bx('mdat', new TextEncoder().encode(data)),
  ])
}
function types(b: Uint8Array, from = 0, to = b.length): string[] {
  const out: string[] = []
  let o = from
  while (o + 8 <= to) {
    const size = new DataView(b.buffer, b.byteOffset).getUint32(o)
    out.push(String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]))
    o += size
  }
  return out
}
function trackIds(b: Uint8Array): number[] {
  const ids: number[] = []
  const view = new DataView(b.buffer, b.byteOffset)
  for (let i = 0; i + 8 < b.length; i++) {
    const t = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3])
    if (t === 'tkhd') ids.push(view.getUint32(i + 4 + 12))
    if (t === 'tfhd') ids.push(view.getUint32(i + 4 + 4))
    if (t === 'trex') ids.push(view.getUint32(i + 4 + 4))
  }
  return ids
}

describe('mergeInits', () => {
  it('puts both tracks in one moov, the audio one renumbered', () => {
    const merged = mergeInits(init(1, 'VIDEO'), init(1, 'AUDIO'), 2)
    expect(types(merged)).toEqual(['ftyp', 'moov'])
    expect(trackIds(merged)).toEqual([1, 2, 1, 2]) // tkhd, tkhd, trex, trex
    const text = new TextDecoder().decode(merged)
    expect(text.indexOf('VIDEO')).toBeLessThan(text.indexOf('AUDIO'))
    // mvhd next_track_ID
    const at = new TextDecoder('latin1').decode(merged).indexOf('mvhd') + 4 + 96
    expect(new DataView(merged.buffer, merged.byteOffset).getUint32(at)).toBe(3)
  })
})

describe('retrackFragment', () => {
  it('drops styp and sidx and rewrites the track id', () => {
    const out = retrackFragment(fragment(1, 'abc'), 2)
    expect(types(out)).toEqual(['moof', 'mdat'])
    expect(trackIds(out)).toEqual([2])
    expect(new TextDecoder().decode(out.subarray(out.length - 3))).toBe('abc')
  })
})

describe('stitchHls', () => {
  const files: Record<string, Uint8Array> = {
    'https://cdn.test/master.m3u8': new TextEncoder().encode(
      '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="https://cdn.test/a/m.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360,AUDIO="a"\nhttps://cdn.test/v/m.m3u8\n',
    ),
    'https://cdn.test/v/m.m3u8': new TextEncoder().encode(
      '#EXT-X-MAP:URI="init.mp4"\n#EXTINF:3,\n0.m4s\n#EXTINF:3,\n1.m4s\n',
    ),
    'https://cdn.test/a/m.m3u8': new TextEncoder().encode(
      '#EXT-X-MAP:URI="init.mp4"\n#EXTINF:3,\n0.m4s\n#EXTINF:3,\n1.m4s\n',
    ),
    'https://cdn.test/v/init.mp4': init(1, 'VIDEO'),
    'https://cdn.test/a/init.mp4': init(1, 'AUDIO'),
    'https://cdn.test/v/0.m4s': fragment(1, 'v0'),
    'https://cdn.test/v/1.m4s': fragment(1, 'v1'),
    'https://cdn.test/a/0.m4s': fragment(1, 'a0'),
    'https://cdn.test/a/1.m4s': fragment(1, 'a1'),
  }

  it('produces an ftyp file with interleaved video and audio fragments', async () => {
    const seen: number[] = []
    const parts = await stitchHls({
      masterUrl: 'https://cdn.test/master.m3u8',
      quality: 'hd',
      fetchBytes: async (url) => {
        const f = files[url]
        if (!f) throw new Error('404 ' + url)
        return f
      },
      onProgress: (p) => seen.push(p),
    })
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) {
      all.set(p, o)
      o += p.length
    }
    expect(types(all)).toEqual(['ftyp', 'moov', 'moof', 'mdat', 'moof', 'mdat', 'moof', 'mdat', 'moof', 'mdat'])
    expect(seen.at(-1)).toBe(100)
    const tail = new TextDecoder().decode(all)
    expect(tail.indexOf('v0')).toBeLessThan(tail.indexOf('a0'))
    expect(tail.indexOf('a0')).toBeLessThan(tail.indexOf('v1'))
  })

  it('refuses MPEG-TS instead of saving garbage', async () => {
    const ts = new Uint8Array(376)
    ts[0] = 0x47
    ts[188] = 0x47
    await expect(
      stitchHls({
        masterUrl: 'https://cdn.test/master.m3u8',
        quality: 'hd',
        fetchBytes: async (url) => (url.endsWith('init.mp4') ? ts : files[url]),
      }),
    ).rejects.toThrow(/MPEG-TS/)
  })
})
