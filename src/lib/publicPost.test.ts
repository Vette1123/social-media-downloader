import { afterEach, describe, expect, it, vi } from 'vitest'
import { Downloader } from './downloader'
import {
  isPublicShareLink,
  parsePublicEmbed,
  PUBLIC_POST_HAS_NO_MEDIA,
  PUBLIC_POST_NOT_FOUND,
  publicPostBehindShare,
  publicPostRef,
} from './publicPost'

vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

const LIST = 'https://media-public.pix.in/public/hls/2026/12/25/abc/master_h264.m3u8'
const PHOTO = 'https://media-public.pix.in/public/images/v1/variants/jpg/l/2026/12_dec/27_sun/img_1.jpg'

/** The tags public.app/embed/video/<id> answered with on 2026-12-27. */
function embed({ video, image = PHOTO }: { video?: string; image?: string }) {
  return `<html><head><meta property="og:title" content="सांवरिया सेठ &amp; दर्शन"/>
<meta property="og:image" content="${image}" />
${video ? `<meta property="og:video:url" content="${video}"/>` : ''}
<script type="application/ld+json">{"@type":"VideoObject","author":{"@type":"Person","name":"delhi_updates"}}</script>
</head><body></body></html>`
}

function stub(body: string, status = 200) {
  const spy = vi.fn(async (_input: RequestInfo | URL) =>
    new Response(body, { status, headers: { 'Content-Type': 'text/html' } }),
  )
  vi.stubGlobal('fetch', spy)
  return spy
}

afterEach(() => vi.unstubAllGlobals())

describe('publicPostRef', () => {
  it('reads the post out of every address the app and site use', () => {
    const embedUrl = 'https://public.app/embed/video/sp_b9feclwn41ma7'
    for (const url of [
      'https://public.app/video/sp_b9feclwn41ma7',
      'https://www.public.app/video/sp_b9feclwn41ma7?utm_source=share',
      'https://public.app/embed/video/sp_b9feclwn41ma7',
    ]) {
      expect(publicPostRef(url)).toEqual({ id: 'sp_b9feclwn41ma7', embedUrl })
    }
  })

  it('leaves the rest of the site and lookalike hosts alone', () => {
    for (const url of [
      'https://public.app/',
      'https://public.app/user/profile/x',
      'https://notpublic.app/video/sp_abc',
      'https://public.app.evil.com/video/sp_abc',
      'nonsense',
    ]) {
      expect(publicPostRef(url)).toBeNull()
    }
  })
})

describe('a share link', () => {
  it('is known by its host', () => {
    expect(isPublicShareLink('https://link.publicapp.co.in/AbC1')).toBe(true)
    expect(isPublicShareLink('https://link.publicapp.co.in/')).toBe(false)
    expect(isPublicShareLink('https://public.app/video/sp_abc')).toBe(false)
  })

  it('names its post in the address it lands on, or percent-encoded in the page', () => {
    expect(publicPostBehindShare('https://public.app/video/sp_abc1', '')?.id).toBe('sp_abc1')
    expect(
      publicPostBehindShare(
        'https://play.google.com/store/apps/details?id=x&url=https%3A%2F%2Fpublic.app%2Fvideo%2Fsp_abc2',
        '',
      )?.id,
    ).toBe('sp_abc2')
    expect(
      publicPostBehindShare('https://link.publicapp.co.in/x', '<a href="https://public.app/video/sp_abc3">')?.id,
    ).toBe('sp_abc3')
    expect(publicPostBehindShare('https://link.publicapp.co.in/x', '<p>nothing</p>')).toBeNull()
  })
})

describe('parsePublicEmbed', () => {
  it('reads title, author, video and cover', () => {
    expect(parsePublicEmbed(embed({ video: LIST }))).toEqual({
      title: 'सांवरिया सेठ & दर्शन',
      author: 'delhi_updates',
      video: LIST,
      image: PHOTO,
    })
  })
})

describe('resolving a Public post', () => {
  const POST = 'https://public.app/video/sp_b9feclwn41ma7'

  // Two qualities as the host lists them. Chrome's player broke four seconds in, at
  // the first switch between them, so the page gets one quality and never the master.
  const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1294559,RESOLUTION=848x478
848_478_h264/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=499915,RESOLUTION=638x360
638_360_h264/index.m3u8
`
  const stubPlaylist = (master: Response) =>
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input) === LIST ? master : new Response(embed({ video: LIST }), { headers: { 'Content-Type': 'text/html' } }),
    )

  it('returns the sharpest quality of the playlist, or the lightest for Data saver', async () => {
    stubPlaylist(new Response(MASTER))
    const result = await new Downloader().downloadVideo(POST)
    expect(result).toMatchObject({
      downloadUrl: LIST.replace('master_h264.m3u8', '848_478_h264/index.m3u8'),
      thumbnail: PHOTO,
      author: 'delhi_updates',
      isPhotoCarousel: false,
    })
    stubPlaylist(new Response(MASTER))
    const light = await new Downloader({ quality: 'sd' }).downloadVideo(POST)
    expect(light.downloadUrl).toBe(LIST.replace('master_h264.m3u8', '638_360_h264/index.m3u8'))
  })

  it('returns the master when it cannot be read: the page can still join that', async () => {
    stubPlaylist(new Response('no', { status: 503 }))
    expect((await new Downloader().downloadVideo(POST)).downloadUrl).toBe(LIST)
  })

  it('returns a photo post as a photo', async () => {
    stub(embed({}))
    const result = await new Downloader().downloadVideo(POST)
    expect(result.isPhotoCarousel).toBe(true)
    expect(result.images?.map((i) => i.url)).toEqual([PHOTO])
  })

  it('says a deleted post was deleted', async () => {
    stub('<html>not found</html>', 404)
    await expect(new Downloader().downloadVideo(POST)).rejects.toThrow(PUBLIC_POST_NOT_FOUND)
  })

  it('says a text post has nothing to save', async () => {
    stub(embed({ image: '' }))
    await expect(new Downloader().downloadVideo(POST)).rejects.toThrow(PUBLIC_POST_HAS_NO_MEDIA)
  })
})
