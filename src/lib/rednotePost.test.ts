import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { directFetch } from './directSave'
import { Downloader } from './downloader'
import { PAGE_RELAY } from './pageRelay'
import {
  isRednoteLink,
  parseRednotePage,
  REDNOTE_NOT_A_POST,
  REDNOTE_POST_NOT_FOUND,
  REDNOTE_UNSURE,
} from './rednotePost'

const ID = '69df8bdb000000002102cf02'
const LINK = `https://www.xiaohongshu.com/discovery/item/${ID}?app_platform=ios&xsec_token=CB=`
const SHARE = 'https://xhslink.cn/o/152MQQdvKkS'
const CDN = 'http://sns-v27.rednotecdn.com/stream/79/110'

// Cut from the pages the relay and a phone were served on 2027-01-02, `undefined` and `new Set([])` included.
const page = (state: string) => `<html><script>window.__INITIAL_STATE__=${state}</script></html>`
const desktop = (note: object) =>
  page(
    `{"global":{"appSettings":undefined,"ids":new Set([])},"note":{"commentIds":new Set([]),"noteDetailMap":{"${ID}":{"comments":{"list":[]},"note":${JSON.stringify(note)}}}},"user":{"userPageData":{}}}`,
  )
const phone = (note: object) =>
  page(`{"global":{"a":undefined},"noteData":{"data":{"noteData":${JSON.stringify(note)},"commentData":undefined}}}`)

const COVER = {
  fileId: '1040g008cover',
  url: '',
  urlDefault: 'http://sns-web-i10.rednotecdn.com/a/1040g008cover!nd_dft_wlteh_webp_3',
}
const VIDEO = {
  noteId: ID,
  type: 'video',
  title: '梦幻粉蓝撞色碎钻眼妆',
  desc: '眼妆分享#眼妆[话题]##美妆[话题]#',
  user: { nickname: '莉莉酱～' },
  imageList: [COVER],
  video: {
    media: {
      video: { duration: 30 },
      stream: {
        av1: [],
        h264: [{ streamDesc: 'X264_MP4', size: 2179997, masterUrl: `${CDN}/258/a_258.mp4` }],
        h265: [],
      },
    },
  },
}
const LOGO_FILE = { streamDesc: 'MINI_APP_259', size: 2439377, masterUrl: `${CDN}/259/a_259.mp4` }
const H265_FILE = { streamDesc: 'X265_MP4_WEB_114_h5', size: 1892205, masterUrl: `${CDN}/114/a_114.mp4` }
const phoneVideo = (h265: object[]) => ({
  ...VIDEO,
  user: { nickName: '莉莉酱～' },
  video: { media: { video: { duration: 30 }, stream: { h264: [LOGO_FILE], h265 } } },
})
const PHOTOS = {
  noteId: ID,
  type: 'normal',
  title: '',
  desc: '最近在学到的tips\n第二行',
  user: { nickname: '极简Zery' },
  imageList: [
    { ...COVER, fileId: 'notes_pre_post/1040g3k8one' },
    {
      ...COVER,
      fileId: 'notes_pre_post/1040g3k8two',
      livePhoto: true,
      stream: { h264: [{ masterUrl: `${CDN}/19/b_19.mp4` }] },
    },
  ],
}
const GONE = page(
  '{"note":{"firstNoteId":"","noteDetailMap":{"undefined":{"comments":{"list":[]},"note":{}}}},"user":{"userPageData":{}}}',
)
const PROFILE = page(
  '{"note":{"noteDetailMap":{"undefined":{"note":{}}}},"user":{"userPageData":{"basicInfo":{"nickname":"a"}}}}',
)
const PHONE_GONE = page('{"global":{"a":undefined},"noteData":{}}')
const PHONE_PROFILE = page('{"noteData":{},"profile":{"loadedUserId":"5fd5f2290000000001007f98"}}')
// A retired short link opens the home page, which carries an empty profile.
const PHONE_HOME = page('{"noteData":{},"profile":{"userInfo":{"id":"","nickname":""}},"home":{}}')
const WALL = '<html><body>Log in</body></html>'

/** The relay's answer, then the phone page's. */
function stub(relay: string, phonePage = WALL) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    asked.push(url)
    const html = url.startsWith(PAGE_RELAY) ? relay : phonePage
    return new Response(html, { headers: { 'Content-Type': 'text/html' } })
  })
  return asked
}

beforeEach(() => {
  const { privateKey } = generateKeyPairSync('ed25519')
  vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
  vi.stubEnv('PAGE_RELAY_KEY', privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('which links are RedNote', () => {
  it('knows the site, its old name and the three short hosts', () => {
    for (const url of [
      LINK,
      SHARE,
      'http://xhslink.com/o/7KAUHWlF5QZ',
      'https://r.rednote.com/o/34kIim1gpAq',
      `https://www.rednote.com/en/discovery/item/${ID}`,
    ])
      expect(isRednoteLink(url), url).toBe(true)
    for (const url of [
      'https://notrednote.com/a',
      'https://xhslink.com.evil.example/o/a',
      'https://rednotecdn.com/a',
      'nothing',
    ])
      expect(isRednoteLink(url), url).toBe(false)
  })
})

describe('resolving a RedNote link', () => {
  it('saves the H.264 file with no logo from a short link, in one request', async () => {
    const asked = stub(desktop(VIDEO))
    const result = await new Downloader().downloadVideo(SHARE)
    expect(result).toMatchObject({
      id: `rednote_${ID}`,
      title: '梦幻粉蓝撞色碎钻眼妆',
      author: '莉莉酱～',
      description: '眼妆分享#眼妆 #美妆',
      duration: 30,
      sizeBytes: 2179997,
      downloadUrl: 'https://sns-v27.rednotecdn.com/stream/79/110/258/a_258.mp4',
      isPhotoCarousel: false,
    })
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain(encodeURIComponent(SHARE))
    // The page reads the file itself: its host allows any origin, and the bytes skip our Worker.
    expect(directFetch(result)).toEqual({ url: result.downloadUrl, isAttachment: false })
  })

  // The app copies `http://xhslink.com/…`, and the relay refuses an address that is not https.
  it('asks for an http link over https', async () => {
    const asked = stub('')
    await new Downloader().downloadVideo('http://xhslink.com/o/7KAUHWlF5QZ').catch(() => {})
    expect(asked[0]).toContain(encodeURIComponent('https://xhslink.com/o/7KAUHWlF5QZ'))
    expect(asked[1]).toBe('https://xhslink.com/o/7KAUHWlF5QZ')
  })

  it('returns a photo post as its full photos, never as a video', async () => {
    stub(desktop(PHOTOS))
    const result = await new Downloader().downloadVideo(LINK)
    expect(result).toMatchObject({ title: '最近在学到的tips', isPhotoCarousel: true, downloadUrl: '' })
    expect(result.images?.map((i) => i.url)).toEqual([
      'https://ci.xiaohongshu.com/notes_pre_post/1040g3k8one?imageView2/format/jpeg',
      'https://ci.xiaohongshu.com/notes_pre_post/1040g3k8two?imageView2/format/jpeg',
    ])
    expect(result.thumbnail).toMatch(/^https:\/\/sns-web/)
  })

  it('asks the phone page when the relay is down, and skips the file with the logo', async () => {
    const asked = stub('', phone(phoneVideo([H265_FILE])))
    const result = await new Downloader().downloadVideo(LINK)
    expect(asked.slice(1)).toEqual([LINK])
    expect(result.downloadUrl).toContain('/114/')
    expect(result.author).toBe('莉莉酱～')
  })

  it('takes the file with the logo only when there is no other', () => {
    expect(parseRednotePage(phone(phoneVideo([])))).toMatchObject({
      videoUrl: expect.stringContaining('/259/'),
    })
  })

  it('says a deleted post was not found once both pages say so', async () => {
    const asked = stub(GONE, PHONE_GONE)
    await expect(new Downloader().downloadVideo(LINK)).rejects.toThrow(REDNOTE_POST_NOT_FOUND)
    expect(asked).toHaveLength(2)
    stub(GONE, PHONE_HOME)
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(REDNOTE_POST_NOT_FOUND)
  })

  it('still finds a post the relay was not shown', async () => {
    stub(GONE, phone(phoneVideo([H265_FILE])))
    expect((await new Downloader().downloadVideo(LINK)).id).toBe(`rednote_${ID}`)
  })

  // xhslink.cn/o/6Ep0z0uaGXi, 2027-01-02: open on a phone, "gone" to every desktop.
  it('never calls a post deleted on the word of the desktop page alone', async () => {
    stub(GONE, WALL)
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(REDNOTE_UNSURE)
    expect(failureCode(REDNOTE_UNSURE)).toBe('inconclusive')
  })

  it('still asks the later methods for a post it is not sure about', async () => {
    stub(GONE, WALL)
    const d = new Downloader()
    const later = vi.spyOn(d as unknown as { tryStreamingCobalt(url: string): Promise<null> }, 'tryStreamingCobalt')
    await d.downloadVideo(SHARE).catch(() => {})
    expect(later).toHaveBeenCalled()
  })

  it('says a profile is not a post', async () => {
    stub(PROFILE)
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(REDNOTE_NOT_A_POST)
    stub('', PHONE_PROFILE)
    await expect(new Downloader().downloadVideo(SHARE)).rejects.toThrow(REDNOTE_NOT_A_POST)
  })

  it('asks to try again when every page is the login wall', async () => {
    stub(WALL)
    await expect(
      new Downloader().downloadVideo(`https://www.rednote.com/explore/${ID}`),
    ).rejects.toThrow('rednote.com is temporarily unavailable')
  })

  it('files both answers as expected, not as our fault', () => {
    expect(failureCode(REDNOTE_POST_NOT_FOUND)).toBe('unavailable')
    expect(failureCode(REDNOTE_NOT_A_POST)).toBe('declined')
  })
})
