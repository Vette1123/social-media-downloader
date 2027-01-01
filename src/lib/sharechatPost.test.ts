import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader } from './downloader'
import {
  isSharechatLink,
  parseSharechatPage,
  SHARECHAT_NOT_A_POST,
  SHARECHAT_POST_NOT_FOUND,
  sharechatPostId,
} from './sharechatPost'

const PHOTO = 'https://sharechat.com/post/8KZqA7O'
const VIDEO = 'https://sharechat.com/video/8r9y0lDa'
const SHARE = 'https://b.sharechat.com/CRQrffHkq7'
const PICTURE = 'https://cdn-img.sharechat.com/a/compressed_40_img_sc.webp?tenant=sc&f=72_sc.webp'
const FILE = 'https://cdn4.sharechat.com/a/contents/sc_966/compressed/RV4L.mp4?tenant=sc&f=1Nk.mp4'

// Cut from the two pages on 2027-01-02. The suggestions below the post hold other people's files.
const SUGGESTED =
  '<script>x={attributedVideoUrl:"https://cdn4.sharechat.com/a/contents/sc_556/attributed/other.mp4?tenant=sc"}</script>'
const page = (media: object) =>
  `<html><script type="application/ld+json">{"@type":"WebPage"}</script><script type="application/ld+json">${JSON.stringify(media)}</script>${SUGGESTED}</html>`
const photoPage = page({
  '@type': 'ImageObject',
  name: '#🌞गुड मॉर्निंग☕🌞',
  thumbnailUrl: 'https://cdn4.sharechat.com/a/thumb.jpg',
  contentUrl: `${PICTURE}&w=360`,
  author: { '@type': 'Person', name: 'Seema Sharma' },
})
const videoPage = page({
  '@type': 'VideoObject',
  name: 'Love you maa #maa',
  thumbnailUrl: 'https://cdn-img.sharechat.com/a/thumb.jpeg',
  contentUrl: FILE,
  duration: 'PT1M6S',
  author: { '@type': 'Person', name: 'queen of insta' },
})

function stub(html: string, status = 200, landed?: string) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const res = new Response(html, { status, headers: { 'Content-Type': 'text/html' } })
    Object.defineProperty(res, 'url', { value: landed ?? String(input) })
    return res
  })
}

beforeEach(() => vi.stubEnv('DEPLOY_TARGET', 'cloudflare'))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('ShareChat links', () => {
  it('knows the site and its short links, and no lookalike', () => {
    for (const url of [PHOTO, VIDEO, SHARE]) expect(isSharechatLink(url), url).toBe(true)
    for (const url of ['https://notsharechat.com/post/a', 'https://sharechat.com.evil.example/a', 'x'])
      expect(isSharechatLink(url), url).toBe(false)
  })

  it('names a post, never a profile or a chat room', () => {
    expect(sharechatPostId(`${PHOTO}?d=n`)).toBe('8KZqA7O')
    expect(sharechatPostId(VIDEO)).toBe('8r9y0lDa')
    expect(sharechatPostId('https://sharechat.com/profile/mygovindia')).toBeNull()
    expect(sharechatPostId('https://sharechat.com/chatroom/75896b64')).toBeNull()
  })
})

describe('resolving a ShareChat link', () => {
  // The live site answered this post with the video of the first suggestion below it.
  it('returns the picture of a photo post, never the video suggested below it', async () => {
    stub(photoPage)
    const result = await new Downloader().downloadVideo(PHOTO)
    expect(result).toMatchObject({
      id: 'sharechat_8KZqA7O',
      isPhotoCarousel: true,
      downloadUrl: '',
      author: 'Seema Sharma',
    })
    expect(result.images?.map((image) => image.url)).toEqual([PICTURE])
  })

  it('returns a video from a short link, with its own title', async () => {
    stub(videoPage, 200, VIDEO)
    expect(await new Downloader().downloadVideo(SHARE)).toMatchObject({
      id: 'sharechat_8r9y0lDa',
      title: 'Love you maa #maa',
      downloadUrl: FILE,
      duration: 66,
    })
  })

  it('says a deleted post was not found', async () => {
    stub('<html></html>', 410)
    await expect(new Downloader().downloadVideo(PHOTO)).rejects.toThrow(SHARECHAT_POST_NOT_FOUND)
  })

  it('says a profile is not a post', async () => {
    stub(SUGGESTED, 200, 'https://sharechat.com/profile/mygovindia')
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(SHARECHAT_NOT_A_POST)
  })

  // b.sharechat.com/zzzzzzzzzz, 2027-01-02: a code with no post is sent to the home page, status 200.
  it('says a dead short link has no post', async () => {
    stub(SUGGESTED, 200, 'https://sharechat.com/')
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(SHARECHAT_POST_NOT_FOUND)
  })

  it('asks to try again when the site refuses, and never guesses from the page', async () => {
    stub(SUGGESTED, 503)
    await expect(new Downloader().downloadVideo(PHOTO)).rejects.toThrow(
      'sharechat.com is temporarily',
    )
  })

  it('never hands out a suggested video when the page does not name its post', async () => {
    stub(SUGGESTED)
    await expect(new Downloader().downloadVideo(PHOTO)).rejects.toThrow('sharechat.com is temporarily')
  })

  it('reads a page with broken data as no post', () => {
    expect(parseSharechatPage('<script type="application/ld+json">{bad</script>')).toBeNull()
  })

  it('files both answers as expected, not as our fault', () => {
    expect(failureCode(SHARECHAT_POST_NOT_FOUND)).toBe('unavailable')
    expect(failureCode(SHARECHAT_NOT_A_POST)).toBe('declined')
  })
})
