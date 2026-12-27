import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { directFetch } from './directSave'
import {
  DOUYIN_NOT_A_POST,
  DOUYIN_POST_NOT_FOUND,
  douyinPostId,
  isDouyinLink,
  isDouyinShareLink,
  parseDouyinShare,
} from './douyinPost'
import { Downloader } from './downloader'

const ID = '7525329739167468800'
const SHARE = 'https://v.douyin.com/AbC_1-x/'
const FILE = 'https://v26-colds.douyinvod.com/sig/6b30ea07/video/tos/cn/a/?a=1128&mime_type=video_mp4'
const COVER = 'https://p5-sign.douyinpic.com/cover.webp?x-signature=a'

/** The share page, cut down to the parts we read; shapes copied from live pages, 2026-12-27. */
const page = (videoInfoRes: object) =>
  `<html><script>window._ROUTER_DATA = ${JSON.stringify({
    loaderData: { video_layout: null, 'video_(id)/page': { videoInfoRes } },
  })}</script><script>1</script></html>`
const video = {
  aweme_id: ID,
  desc: '好油腻的求职者',
  author: { nickname: 'papi酱' },
  video: { play_addr: { uri: 'v0200fg1' }, cover: { url_list: [COVER] }, duration: 309917 },
  images: null,
}
const photo = (n: number) => ({
  url_list: [`https://p9-sign.douyinpic.com/${n}~q75.webp?x=1`, `https://p9-sign.douyinpic.com/${n}~q75.jpeg?x=1`],
  download_url_list: [`https://p9-sign.douyinpic.com/${n}~water.webp?x=1`],
})
const LIVE_POST = page({ item_list: [video], filter_list: [] })
const PHOTO_POST = page({
  item_list: [{ ...video, video: { play_addr: { uri: 'https://sf3.example/music.mp3' } }, images: [photo(1), photo(2)] }],
})
const GONE = page({ item_list: [], filter_list: [{ aweme_id: ID, filter_reason: 'SYSTEM_ITEM_NOT_EXIST' }] })

afterEach(() => vi.unstubAllGlobals())

/** The site as the Worker sees it: a short link lands on `landed`, the play address answers 302. */
function stub(html: string, landed = `https://www.iesdouyin.com/share/video/${ID}/?region=CN`) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    asked.push(url)
    if (url.includes('/aweme/v1/play/')) return new Response(null, { status: 302, headers: { Location: FILE } })
    const response = new Response(html, { headers: { 'Content-Type': 'text/html' } })
    Object.defineProperty(response, 'url', { value: url.startsWith('https://v.douyin.com') ? landed : url })
    return response
  })
  return asked
}

describe('which post a Douyin link names', () => {
  it('reads every address the site and the app hand out', () => {
    for (const url of [
      `https://www.douyin.com/video/${ID}`,
      `https://www.douyin.com/note/${ID}?previous_page=app`,
      `https://www.iesdouyin.com/share/video/${ID}/?region=CN`,
      `https://m.douyin.com/share/slides/${ID}`,
      `https://www.douyin.com/user/MS4wLjAB?from_tab_name=main&modal_id=${ID}`,
    ])
      expect(douyinPostId(url), url).toBe(ID)
  })

  it('names none for a profile, another site or a look-alike', () => {
    for (const url of [
      'https://www.douyin.com/user/MS4wLjAB',
      SHARE,
      `https://www.tiktok.com/@a/video/${ID}`,
      `https://notdouyin.com/video/${ID}`,
      `https://douyin.com.evil.example/video/${ID}`,
    ])
      expect(douyinPostId(url), url).toBeNull()
    expect(isDouyinLink('https://notdouyin.com/')).toBe(false)
    expect(isDouyinShareLink(SHARE)).toBe(true)
    expect(isDouyinShareLink('https://v.douyin.com/')).toBe(false)
  })
})

describe('resolving a Douyin link', () => {
  it("saves the author's 1080p file from a short link, in two requests", async () => {
    const asked = stub(LIVE_POST)
    const result = await new Downloader().downloadVideo(SHARE)
    expect(result).toMatchObject({
      title: '好油腻的求职者',
      author: 'papi酱',
      duration: 310,
      downloadUrl: FILE,
      thumbnail: COVER,
      isPhotoCarousel: false,
    })
    expect(asked).toHaveLength(2)
    expect(asked[1]).toContain('/play/?video_id=v0200fg1&ratio=1080p')
    // The page reads the file itself: its host allows any origin, and the bytes skip our Worker.
    expect(directFetch(result)).toEqual({ url: FILE, isAttachment: false })
  })

  it('asks for the light file with Data saver', async () => {
    const asked = stub(LIVE_POST)
    await new Downloader({ quality: 'sd' }).downloadVideo(`https://www.douyin.com/video/${ID}`)
    expect(asked[0]).toBe(`https://www.iesdouyin.com/share/video/${ID}/`)
    expect(asked[1]).toContain('ratio=540p')
  })

  it('returns a photo post as its photos, as JPEG and never the watermarked copy', async () => {
    stub(PHOTO_POST)
    const result = await new Downloader().downloadVideo(`https://www.douyin.com/note/${ID}`)
    expect(result.isPhotoCarousel).toBe(true)
    expect(result.downloadUrl).toBe('')
    expect(result.images?.map((i) => i.url)).toEqual([
      'https://p9-sign.douyinpic.com/1~q75.jpeg?x=1',
      'https://p9-sign.douyinpic.com/2~q75.jpeg?x=1',
    ])
  })

  it('says a deleted post or a retired code was not found', async () => {
    stub(GONE)
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(DOUYIN_POST_NOT_FOUND)
    stub('<html></html>', 'https://www.douyin.com/')
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(DOUYIN_POST_NOT_FOUND)
  })

  it('says a LIVE room or a profile is not a post', async () => {
    stub('<html></html>', 'https://webcast.amemv.com/douyin/webcast/reflow/7563163263244995362?iid=a')
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(DOUYIN_NOT_A_POST)
    const asked = stub('<html></html>')
    await expect(new Downloader().downloadVideo('https://www.douyin.com/user/MS4wLjAB')).rejects.toThrow(
      DOUYIN_NOT_A_POST,
    )
    expect(asked).toHaveLength(0)
  })

  it('files both answers as expected, not as our fault', () => {
    expect(failureCode(DOUYIN_POST_NOT_FOUND)).toBe('unavailable')
    expect(failureCode(DOUYIN_NOT_A_POST)).toBe('declined')
  })

  it('reads nothing from a page with no post data', () => {
    expect(parseDouyinShare('<html></html>')).toBeNull()
    expect(parseDouyinShare('<script>window._ROUTER_DATA = {bad}</script>')).toBeNull()
  })
})

describe('Truth Social', () => {
  // Its Cloudflare rule answers our Worker 403 on every post (2026-12-27), so "may be
  // unsupported, or signed-in only" was a guess about a post we never saw.
  it('is said to block us, not guessed about', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }))
    await expect(
      new Downloader().downloadVideo('https://truthsocial.com/@someone/posts/108302194127267379'),
    ).rejects.toThrow('truthsocial.com blocks automated requests')
  })
})
