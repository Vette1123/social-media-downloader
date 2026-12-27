import { BlobSource, EncodedPacketSink, Input, MP4 } from 'mediabunny'
import { describe, expect, it } from 'vitest'
import { dropPicture } from './hlsClip'
import { soundStream } from './mp4Sound'
import { tinyClip, tinyFragments, tinySound } from './tinyClip.fixture'

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

/** The bytes as a network hands them over, `step` at a time, failing after `cut`. */
function arriving(bytes: Uint8Array<ArrayBuffer>, step: number, cut = Infinity) {
  let at = 0
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(out) {
      if (at >= Math.min(bytes.byteLength, cut)) return out.close()
      out.enqueue(bytes.slice(at, (at += step)))
    },
  })
}

const through = async (bytes: Uint8Array<ArrayBuffer>, step = 100) => {
  const { body, length } = await soundStream(arriving(bytes, step))
  return { out: await bytesOf(await new Response(body).blob()), length }
}

async function sound(file: Blob) {
  const input = new Input({ formats: [MP4], source: new BlobSource(file) })
  const track = (await input.getPrimaryAudioTrack())!
  const packets: string[] = []
  for await (const p of new EncodedPacketSink(track).packets()) {
    packets.push(`${p.timestamp.toFixed(4)} ${Buffer.from(p.data).toString('base64')}`)
  }
  return { packets, hasPicture: !!(await input.getPrimaryVideoTrack()) }
}

const box = (type: string, size: number, length = size) => {
  const out = new Uint8Array(length)
  new DataView(out.buffer).setUint32(0, size)
  out.set(new TextEncoder().encode(type), 4)
  return out
}

describe('the sound of an MP4 as it streams past', () => {
  it.each([1, 37, 700, 1e6])('is every packet of it and no picture, %i bytes at a time', async (step) => {
    const clip = tinyClip()
    const { out, length } = await through(await bytesOf(clip), step)
    const got = await sound(new Blob([out]))
    expect(got.hasPicture).toBe(false)
    expect(got.packets.length).toBeGreaterThan(1)
    expect(got.packets).toEqual((await sound(await dropPicture(clip))).packets)
    expect(out.byteLength).toBe(length)
    expect(out.byteLength).toBeLessThan(clip.size)
  })

  it.each(tinyFragments)('is the same from a file in fragments, places %s', async (_name, clip) => {
    const want = (await sound(await dropPicture(tinyClip()))).packets.map((p) => p.split(' ')[1])
    for (const step of [1, 37, 700, 1e6]) {
      const { out } = await through(await bytesOf(clip), step)
      const got = await sound(new Blob([out]))
      expect(got.hasPicture).toBe(false)
      expect(got.packets.map((p) => p.split(' ')[1])).toEqual(want)
      expect(got.packets.map((p) => p.split(' ')[0])).toEqual((await sound(clip)).packets.map((p) => p.split(' ')[0]))
    }
  })

  it.each([1600, 2000, 2400])('fails the download when a file in fragments stops at byte %i', async (cut) => {
    const { body } = await soundStream(arriving(await bytesOf(tinyFragments[0][1]), 100, cut))
    await expect(new Response(body).arrayBuffer().then((b) => b.byteLength)).rejects.toThrow('ended before')
  })

  it('fails the download when the video is cut short, and never ends it early', async () => {
    const { body } = await soundStream(arriving(await bytesOf(tinyClip()), 100, 2500))
    await expect(new Response(body).arrayBuffer()).rejects.toThrow('ended before')
  })

  it.each([
    ['holds sound alone already', () => bytesOf(tinySound())],
    ['is no MP4', async () => new Uint8Array(500).fill(7)],
    ['is shorter than one box', async () => new Uint8Array([1, 2, 3])],
    ['ends inside its index', async () => (await bytesOf(tinyClip())).slice(0, 600)],
    ['has its index last', async () => new Uint8Array([...box('ftyp', 32), ...box('mdat', 400), ...box('moov', 64)])],
    ['is in fragments that do not say where they are', async () => {
      const bytes = await bytesOf(tinyFragments[0][1])
      for (let at = 0; (at = Buffer.from(bytes).indexOf('trun', at) + 4) > 3; ) bytes[at + 3] &= ~1
      return bytes
    }],
    ['has a box with no stated size', async () => new Uint8Array([...box('ftyp', 32), ...box('free', 0, 300)])],
    ['has an index that claims more than it holds', async () => {
      const bytes = await bytesOf(tinyClip())
      const at = Buffer.from(bytes).lastIndexOf('stsc')
      new DataView(bytes.buffer).setUint32(at + 8, 0xffffff)
      return bytes
    }],
  ])('sends on, byte for byte, a file that %s', async (_name, make) => {
    const bytes = await make()
    const { out, length } = await through(bytes)
    expect(out).toEqual(bytes)
    expect(length).toBeUndefined()
  }, 3000)
})
