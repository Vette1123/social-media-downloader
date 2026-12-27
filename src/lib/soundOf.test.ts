import { ALL_FORMATS, BlobSource, Input } from 'mediabunny'
import { describe, expect, it } from 'vitest'
import { soundOf } from './mediaFetch'
import { tinyClip, tinySound } from './tinyClip.fixture'

async function tracks(blob: Blob) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
  return {
    kinds: (await input.getTracks()).map((t) => t.type),
    seconds: await input.computeDuration(),
  }
}

// On 2026-12-27 the MP3 button saved a Douyin clip as a 4.1 MB `.m4a` that still held
// its 1080p picture.
describe('soundOf', () => {
  it('leaves the picture out of an MP4 and keeps all of its sound', async () => {
    const clip = tinyClip()
    expect((await tracks(clip)).kinds.sort()).toEqual(['audio', 'video'])

    const sound = await soundOf(clip)
    const { kinds, seconds } = await tracks(sound)
    expect(kinds).toEqual(['audio'])
    expect(seconds).toBeGreaterThan(0.35)
    expect(sound.type).toBe('audio/mp4')
    expect(sound.size).toBeLessThan(clip.size)
  })

  it('hands back a file that is sound already, untouched', async () => {
    const sound = tinySound()
    expect(await soundOf(sound)).toBe(sound)
    const mp3 = new Blob([new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0])])
    expect(await soundOf(mp3)).toBe(mp3)
  })

  it('keeps the download when the file cannot be read', async () => {
    const broken = tinyClip().slice(0, 60)
    expect(await soundOf(broken)).toBe(broken)
  })
})
