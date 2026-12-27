import { afterEach, describe, expect, it, vi } from 'vitest'

import { Downloader, isImageLink } from './downloader'
import { parseInstagramStory } from './validator'

vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

afterEach(() => vi.unstubAllGlobals())

// Three people pasted a Reddit picture's own address in the 45 days to 2026-12-27.
// Asked for as a page, Reddit answers it with an HTML viewer that names no media.
describe('a link that is the picture itself', () => {
  const PICTURE = 'https://preview.redd.it/abc123.png?width=640&format=png&s=deadbeef'

  it('is saved as a photo, asking for an image and not a page', async () => {
    const spy = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
      new Headers(init?.headers).get('accept')?.startsWith('image/')
        ? new Response('x', { headers: { 'Content-Type': 'image/png' } })
        : new Response('<html><title>abc123</title></html>', { headers: { 'Content-Type': 'text/html' } }),
    )
    vi.stubGlobal('fetch', spy)
    const post = await new Downloader().downloadVideo(PICTURE)
    expect(post.images?.map((i) => i.url)).toEqual([PICTURE])
    expect(post.downloadUrl).toBe('')
  })

  it('is judged by its file name, never by its query', () => {
    expect(isImageLink(PICTURE)).toBe(true)
    expect(isImageLink('https://i.redd.it/abc.JPEG')).toBe(true)
    expect(isImageLink('https://example.com/watch?img=a.jpg')).toBe(false)
    expect(isImageLink('https://example.com/clip.mp4')).toBe(false)
  })
})

// 49 failures in 45 days: read as a post, so the visitor was told the post was broken.
describe("the Instagram app's highlight share link", () => {
  it('is read from its own code, with no request', () => {
    const code = btoa('highlight:18056801944028464')
    expect(
      parseInstagramStory(`https://www.instagram.com/s/${code}?story_media_id=1_2&igsh=x`),
    ).toEqual({ highlightId: '18056801944028464' })
  })

  it('leaves any other code alone', () => {
    expect(parseInstagramStory('https://www.instagram.com/s/notbase64!')).toBeNull()
    expect(parseInstagramStory('https://www.instagram.com/s/YWJjZA')).toBeNull()
  })
})
