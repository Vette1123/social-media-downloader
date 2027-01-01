import { afterEach, describe, expect, it, vi } from 'vitest'
import { Downloader, firstResult, isCrawlerOnlyShareLink, isShortLink, threadsEmbedImages, THREADS_POST_NOT_SHOWN, noMediaMessage, parseTwitchClipSlug, pinterestShortVerdict, PINTEREST_SHORT_GONE, PINTEREST_SHORT_NOT_A_PIN, PINTEREST_SHORT_OPENS_HOME, VIMEO_NOT_FOUND, THREADS_POST_HAS_NO_MEDIA, REDDIT_FILE_LINK, REDDIT_POST_HAS_NO_MEDIA, REDDIT_POST_NOT_FOUND, redditPostPath } from './downloader'
import { failureCode } from './analyticsErrors'
import { detectPlatform, unwrapLoginWall } from './validator'

/**
 * Pin native media off: nothing here exercises yt-dlp, and letting the gate
 * run let it spawn a real extractor process from the failure-copy tests.
 */
vi.mock('./nativeMedia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nativeMedia')>()),
  nativeMediaAvailable: () => false,
}))

/**
 * The platforms that have no bespoke extractor upstream of them and used to be
 * Cobalt's job. The public instance now refuses most of them, so each of these
 * reads the platform's own embed surface instead — and each surface has one
 * detail that is easy to get wrong and impossible to notice without a test:
 * Twitch's unsigned URL 401s, reddit's muxed MP4s live in an attribute past the
 * generic scanner's window, Pinterest names renditions rather than listing
 * them, and Threads answers a browser with an empty app shell.
 *
 * Reached through casts because the methods are private; the alternative is
 * asserting on a re-implementation of the parsing rather than on what ships.
 */
type PrivateDownloader = {
  tryTwitchClip(url: string): Promise<VideoDataLike | null>
  tryRedditEmbed(url: string): Promise<VideoDataLike | null>
  tryPinterestPin(url: string): Promise<VideoDataLike | null>
  tryStreamingCobalt(url: string): Promise<VideoDataLike | null>
  tryThreadsEmbed(url: string): Promise<VideoDataLike | null>
  tryLinkedInPost(url: string): Promise<VideoDataLike | null>
  tryVimeo(url: string): Promise<VideoDataLike | null>
  downloadVideo(url: string): Promise<VideoDataLike>
  resolveRedirect(url: string): Promise<string>
  parseFacebookHtml(html: string, url: string): VideoDataLike | null
  downloadFacebook(url: string): Promise<VideoDataLike>
  tryFacebookPhoto(
    resolvedUrl: string,
    originalUrl: string,
  ): Promise<VideoDataLike | null>
}
interface VideoDataLike {
  title: string
  description: string
  author: string
  duration: number
  thumbnail: string
  downloadUrl: string
  embedUrl?: string
  images?: Array<{ url: string }>
}

/** Where a pin.it link ends, answered by Pinterest (a 2xx at the end of the walk). */
function follow(downloader: Downloader, landed: string) {
  vi.spyOn(downloader as unknown as { followRedirect(u: string): Promise<{ url: string; answered: boolean }> }, 'followRedirect').mockResolvedValue({ url: landed, answered: true })
}

function priv(downloader: Downloader): PrivateDownloader {
  return downloader as unknown as PrivateDownloader
}

/** One canned response for every request, which is all any of these make. */
function stubFetch(body: unknown, init?: ResponseInit) {
  const json = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = {
    'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  }
  const spy = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(json, { ...init, headers }),
  )
  vi.stubGlobal('fetch', spy)
  return spy
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Twitter API client', () => {
  it.each([false, true])(
    'resolves a post with possibly_sensitive=%s as an API client',
    async (sensitive) => {
      const mediaUrl = 'https://video.twimg.com/example.mp4'
      const spy = stubFetch({
        possibly_sensitive: sensitive,
        text: 'A public video',
        user_name: 'Example',
        media_extended: [
          {
            type: 'video',
            url: mediaUrl,
            thumbnail_url: 'https://pbs.twimg.com/example.jpg',
          },
        ],
      })
      const result = await new Downloader().downloadVideo(
        'https://x.com/example/status/1234567890',
      )

      expect(result.downloadUrl).toBe(mediaUrl)
      expect(result.images).toBeUndefined()
      expect(spy).toHaveBeenCalledTimes(1)
      expect(String(spy.mock.calls[0][0])).toBe(
        'https://api.vxtwitter.com/example/status/1234567890',
      )
      const headers = new Headers(spy.mock.calls[0][1]?.headers)
      expect(headers.get('User-Agent')).toBe('SocialMediaDownloader/1.0')
      expect(headers.get('Accept')).toBe('application/json')
      expect(headers.has('Cookie')).toBe(false)
      expect(headers.has('Authorization')).toBe(false)
    },
  )
})

// X ends a post's text with a link to its own media, so a post without words
// was titled, and its file named, "https://t.co/…".
describe('the title of an X post', () => {
  it.each([
    ['https://t.co/CSIeyVQIPu', 'Tweet by @Ajoy212124'],
    ['', 'Tweet by @Ajoy212124'],
    ['Two dogs\n\nin the sun https://t.co/CSIeyVQIPu', 'Two dogs in the sun'],
    ['Read https://t.co/abc123 first', 'Read https://t.co/abc123 first'],
  ])('turns %j into %j', async (text, title) => {
    const media = [{ type: 'video', url: 'https://video.twimg.com/a.mp4', thumbnail_url: 'https://pbs.twimg.com/a.jpg' }]
    const author = { name: 'Ajoy', screen_name: 'Ajoy212124' }
    // The link carries no name, so the title has to take it from the answer.
    const link = 'https://x.com/i/status/2135230119614779494'
    stubFetch({ text, user_name: 'Ajoy', user_screen_name: 'Ajoy212124', media_extended: media })
    expect((await new Downloader().downloadVideo(link)).title).toBe(title)

    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).includes('api.fxtwitter.com')
        ? Response.json({ code: 200, tweet: { text, author, media: { all: media } } })
        : new Response('<html>Failed to scan your link!</html>', { headers: { 'Content-Type': 'text/html' } }),
    )
    expect((await new Downloader().downloadVideo(link)).title).toBe(title)
  })
})

describe('the X chain when vxtwitter cannot read the post', () => {
  it('falls through to FxTwitter instead of ending on "may be private"', async () => {
    const fxBody = {
      code: 200,
      tweet: {
        text: 'A public video',
        author: { name: 'Example' },
        media: {
          all: [{ type: 'video', url: 'https://video.twimg.com/fx.mp4', thumbnail_url: 'https://pbs.twimg.com/t.jpg' }],
        },
      },
    }
    const spy = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('api.fxtwitter.com')
        ? new Response(JSON.stringify(fxBody), { headers: { 'Content-Type': 'application/json' } })
        : new Response('<html>Failed to scan your link!</html>', { headers: { 'Content-Type': 'text/html' } }),
    )
    vi.stubGlobal('fetch', spy)
    const result = await new Downloader().downloadVideo('https://x.com/nasa/status/2094078415376658588')
    expect(result.downloadUrl).toBe('https://video.twimg.com/fx.mp4')
  })
})

describe('an X post with nothing to download', () => {
  it('says the post is text only, not that it is private', async () => {
    stubFetch({ tweetID: '20', text: 'just setting up my twttr', media_extended: [] })
    const error = await new Downloader()
      .downloadVideo('https://x.com/jack/status/20')
      .catch((e: Error) => e)
    expect(String(error)).toMatch(/no video or image/i)
    expect(failureCode((error as Error).message)).not.toBe('private')
  })

  it('keeps the private guess when the API could not read the post at all', async () => {
    stubFetch('<html>Failed to scan your link!</html>')
    const error = await new Downloader()
      .downloadVideo('https://x.com/nasa/status/1234567890')
      .catch((e: Error) => e)
    expect(String(error)).toMatch(/may be private/i)
  })
})

describe('short links', () => {
  it('knows a shortener from a site', () => {
    expect(isShortLink('https://b23.tv/AbC123')).toBe(true)
    expect(isShortLink('share.google/xyz')).toBe(true)
    expect(isShortLink('https://t.co/abc')).toBe(true)
    expect(isShortLink('https://www.bilibili.com/video/BV1')).toBe(false)
    expect(isShortLink('https://notbit.ly.example.com/a')).toBe(false)
  })

  // The Threads app's Copy link now gives /share/<code>, a 302 to the post.
  // It fell through to the generic resolver as unsupported (PostHog, Nov 2026).
  it('treats a Threads share link as a hop to the post', () => {
    expect(isShortLink('https://www.threads.com/share/D5fb90eNC/')).toBe(true)
    expect(isShortLink('threads.net/share/E7_VP3FN2')).toBe(true)
    expect(isShortLink('https://www.threads.com/@user/post/Dc1j54Rmhw4')).toBe(false)
    expect(detectPlatform('https://www.threads.com/share/D5fb90eNC/')).toBe('threads')
    // A browser user agent gets 200 and an app shell; only a crawler gets the 302.
    expect(isCrawlerOnlyShareLink('https://www.threads.com/share/D5fb90eNC/')).toBe(true)
    expect(isCrawlerOnlyShareLink('https://www.threads.com/@user/post/Dc1j54Rmhw4')).toBe(false)
  })

  it('follows a short link once and resolves where it lands', async () => {
    const d = new Downloader()
    const hop = vi
      .spyOn(
        d as unknown as { followRedirect(u: string): Promise<{ url: string; answered: boolean }> },
        'followRedirect',
      )
      .mockResolvedValue({ url: 'https://x.com/jack/status/20', answered: true })
    stubFetch({ tweetID: '20', text: 'hi', media_extended: [] })
    const error = await d.downloadVideo('https://t.co/abc').catch((e: Error) => e)
    expect(hop).toHaveBeenCalledTimes(1)
    // It reached the X extractor, which answered for the post it landed on.
    expect(String(error)).toMatch(/no video or image/i)
  })
})

describe('the Twitch clip slug', () => {
  it('reads both link shapes', () => {
    expect(parseTwitchClipSlug('https://clips.twitch.tv/HappyPandaKappa-x1')).toBe(
      'HappyPandaKappa-x1',
    )
    expect(
      parseTwitchClipSlug('https://www.twitch.tv/someone/clip/HappyPandaKappa-x1'),
    ).toBe('HappyPandaKappa-x1')
  })

  /** A VOD is HLS, which this deployment cannot turn into a file. */
  it('refuses VODs and channels', () => {
    expect(parseTwitchClipSlug('https://www.twitch.tv/videos/40464143')).toBeNull()
    expect(parseTwitchClipSlug('https://www.twitch.tv/someone')).toBeNull()
  })
})

describe('the Twitch clip extractor', () => {
  const clip = {
    data: {
      clip: {
        title: 'caught lookin',
        durationSeconds: 9,
        thumbnailURL: 'https://clips-media.example/preview.jpg',
        broadcaster: { displayName: 'Streamer' },
        videoQualities: [
          { quality: '480', sourceURL: 'https://cdn.example/480.mp4' },
          { quality: '1080', sourceURL: 'https://cdn.example/1080.mp4' },
          { quality: '720', sourceURL: 'https://cdn.example/720.mp4' },
        ],
        playbackAccessToken: { signature: 'sig123', value: '{"a":1}' },
      },
    },
  }

  it('signs the highest rendition', async () => {
    stubFetch(clip)
    const result = await priv(new Downloader()).tryTwitchClip(
      'https://clips.twitch.tv/HappyPandaKappa-x1',
    )
    expect(result?.downloadUrl).toBe(
      `https://cdn.example/1080.mp4?sig=sig123&token=${encodeURIComponent('{"a":1}')}`,
    )
    expect(result?.author).toBe('Streamer')
    expect(result?.duration).toBe(9)
  })

  it('takes the smallest rendition in SD', async () => {
    stubFetch(clip)
    const result = await priv(new Downloader({ quality: 'sd' })).tryTwitchClip(
      'https://clips.twitch.tv/HappyPandaKappa-x1',
    )
    expect(result?.downloadUrl).toContain('480.mp4')
  })

  /** Without the token the URL answers 401, so a tokenless clip is no result. */
  it('returns null when no access token comes back', async () => {
    stubFetch({
      data: { clip: { ...clip.data.clip, playbackAccessToken: null } },
    })
    await expect(
      priv(new Downloader()).tryTwitchClip('https://clips.twitch.tv/x-1'),
    ).resolves.toBeNull()
  })
})

describe('the reddit embed extractor', () => {
  const packaged = {
    playbackMp4s: {
      duration: 16,
      permutations: [
        {
          source: {
            url: 'https://packaged-media.redd.it/abc/pb/m2-res_360p.mp4?s=sig',
            dimensions: { width: 288, height: 360 },
          },
        },
        {
          source: {
            url: 'https://packaged-media.redd.it/abc/pb/m2-res_1080p.mp4?s=sig',
            dimensions: { width: 864, height: 1080 },
          },
        },
      ],
    },
  }
  // The attribute is HTML-escaped and sits behind a lot of markup, exactly as
  // the live page ships it.
  const page = `<html><body>${'<div class="filler"></div>'.repeat(50)}<shreddit-player packaged-media-json="${JSON.stringify(
    packaged,
  ).replace(/"/g, '&quot;')}"></shreddit-player></body></html>`

  it('takes the tallest pre-muxed mp4', async () => {
    stubFetch(page)
    const result = await priv(new Downloader()).tryRedditEmbed(
      'https://www.reddit.com/r/oddlysatisfying/comments/1vhp8n5/taking_a_walk_in_the_rain/',
    )
    expect(result?.downloadUrl).toBe(
      'https://packaged-media.redd.it/abc/pb/m2-res_1080p.mp4?s=sig',
    )
    expect(result?.duration).toBe(16)
    expect(result?.author).toBe('r/oddlysatisfying')
    expect(result?.title).toBe('Taking a walk in the rain')
  })

  it('asks the embed host, not the post host', async () => {
    const spy = stubFetch(page)
    await priv(new Downloader()).tryRedditEmbed(
      'https://www.reddit.com/r/aww/comments/abc123/some_title/',
    )
    expect(String(spy.mock.calls[0][0])).toBe(
      'https://embed.reddit.com/r/aww/comments/abc123/',
    )
  })

  // Reddit refuses Cloudflare egress on every surface that carries media
  // (lessons/2026-11-03-reddit-blocks-the-worker.md). vxreddit fetches it from
  // its own host and publishes a muxed mp4 as og:video.
  describe('when reddit refuses the Worker', () => {
    const mirrorUrl =
      'https://vxreddit.com/redditvideo.mp4?video_url=https%3A%2F%2Fv.redd.it%2F2bbahy5bfvhh1%2FCMAF_720.m3u8&audio_url=https%3A%2F%2Fv.redd.it%2F2bbahy5bfvhh1%2FCMAF_AUDIO_128.m3u8'
    const mirrorPage = `<html><head>
      <meta property="og:title" content="Taking a walk in the rain" />
      <meta property="og:image" content="https://external-preview.redd.it/thumb.png?a=1&amp;b=2" />
      <meta property="og:video" content="${mirrorUrl.replace(/&/g, '&amp;')}" />
      </head></html>`

    function stubReddit(mirror: string, mirrorStatus = 200) {
      const spy = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.startsWith('https://embed.reddit.com/'))
          return new Response('Blocked', { status: 403 })
        if (url.startsWith('https://vxreddit.com/'))
          return new Response(mirror, {
            status: mirrorStatus,
            headers: { 'Content-Type': 'text/html' },
          })
        throw new Error(`unexpected fetch ${url}`)
      })
      vi.stubGlobal('fetch', spy)
      return spy
    }

    it('takes the muxed mp4 the mirror publishes', async () => {
      const spy = stubReddit(mirrorPage)
      const result = await priv(new Downloader()).tryRedditEmbed(
        'https://www.reddit.com/r/oddlysatisfying/comments/1vhp8n5/taking_a_walk_in_the_rain/',
      )
      expect(String(spy.mock.calls[1][0])).toBe(
        'https://vxreddit.com/r/oddlysatisfying/comments/1vhp8n5/',
      )
      expect(result?.downloadUrl).toBe(mirrorUrl)
      expect(result?.title).toBe('Taking a walk in the rain')
      expect(result?.author).toBe('r/oddlysatisfying')
      expect(result?.thumbnail).toBe('https://external-preview.redd.it/thumb.png?a=1&b=2')
    })

    it('returns null when the mirror has no video either', async () => {
      stubReddit('<html><head><meta property="og:title" content="A photo" /></head></html>')
      await expect(
        priv(new Downloader()).tryRedditEmbed(
          'https://www.reddit.com/r/aww/comments/abc123/t/',
        ),
      ).resolves.toBeNull()
    })

    it('never hands out an og:video that is not a reddit render', async () => {
      stubReddit(
        '<html><head><meta property="og:video" content="https://evil.example/x.mp4" /></head></html>',
      )
      await expect(
        priv(new Downloader()).tryRedditEmbed(
          'https://www.reddit.com/r/aww/comments/abc123/t/',
        ),
      ).resolves.toBeNull()
    })

    // The mirror's real markup for each post type, read 2026-12-26 on public posts.
    const card = (kind: string, ...tags: string[]) =>
      `<html><head><meta property="og:url" content="https://www.reddit.com/comments/hrrh23" /><meta property="og:title" content="A post" /><meta name="twitter:card" content="${kind}" />${tags.join('')}</head></html>`
    const image = (url: string) => `<meta property="og:image" content="${url}" />`
    const embed = (url: string) => priv(new Downloader()).tryRedditEmbed(url)

    it('gives every photo of an image or gallery post', async () => {
      stubReddit(card('summary_large_image', image('https://i.redd.it/a.png'), image('https://preview.redd.it/b.gif?width=9&amp;s=1')))
      const result = await embed('https://www.reddit.com/r/aww/comments/hrrh23/t/')
      expect(result).toMatchObject({ downloadUrl: '', isPhotoCarousel: true, title: 'A post' })
      expect(result?.images?.map((i) => i.url)).toEqual([
        'https://i.redd.it/a.png',
        'https://preview.redd.it/b.gif?width=9&s=1',
      ])
    })

    it('hands out no photo hosted anywhere but reddit', async () => {
      stubReddit(card('summary_large_image', image('https://evil.example/i.redd.it/x.png')))
      expect(await embed('https://www.reddit.com/r/aww/comments/hrrh23/t/')).toBeNull()
    })

    it('takes a silent video, which the mirror links straight to reddit', async () => {
      const silent = 'https://v.redd.it/gyh95hiqc0b11/DASH_9_6_M?source=fallback'
      stubReddit(card('player', `<meta property="og:video" content="${silent}" />`))
      expect((await embed('https://www.reddit.com/r/aww/comments/90bu6w/t/'))?.downloadUrl).toBe(silent)
    })

    it('says a text or link post has nothing to download', async () => {
      stubReddit(card('summary'))
      await expect(
        new Downloader().downloadVideo('https://www.reddit.com/r/IAmA/comments/z1c9z/t/'),
      ).rejects.toThrow(REDDIT_POST_HAS_NO_MEDIA)
      expect(failureCode(REDDIT_POST_HAS_NO_MEDIA)).toBe('unsupported')
    })

    // The mirror's answer for a post reddit gives nobody, read 2026-12-27: 200, no card.
    const noPost = '<html><head><meta property="og:title" content="vxReddit" /><meta property="og:description" content="Failed to get data from Reddit" /></head></html>'
    const gone = 'https://www.reddit.com/r/aww/comments/zzzzzz9/t/'

    it('says a post reddit gives nobody was not found, once no later source has it', async () => {
      stubReddit(noPost)
      const d = new Downloader()
      const later = vi.spyOn(priv(d) as never, 'tryPageScrape' as never)
      await expect(d.downloadVideo(gone)).rejects.toThrow(REDDIT_POST_NOT_FOUND)
      expect(later).toHaveBeenCalled()
      expect(failureCode(REDDIT_POST_NOT_FOUND)).toBe('unavailable')
    })

    it('lets the mirror open a share link reddit will not open for us', async () => {
      const spy = stubReddit(mirrorPage)
      const d = priv(new Downloader())
      d.resolveRedirect = async (url) => url
      const result = await d.tryRedditEmbed('https://www.reddit.com/r/aww/s/AbCdEfGhIj?utm=1')
      expect(result?.downloadUrl).toBe(mirrorUrl)
      expect(spy.mock.calls.map((c) => String(c[0]))).toEqual(['https://vxreddit.com/r/aww/s/AbCdEfGhIj'])
    })

    // #160: the address copied out of a player. It lands on reddit.com/video/<id>, which names no post.
    const fileAddress = (
      body: string,
      status = 200,
      landed = 'https://v.redd.it/2bbahy5bfvhh1',
      quality: 'hd' | 'sd' = 'hd',
    ) => {
      const asked: string[] = []
      vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
        asked.push(String(input))
        return new Response(body, { status })
      })
      const d = priv(new Downloader({ quality }))
      d.resolveRedirect = async () => landed
      return { asked, read: () => d.tryRedditEmbed('https://v.redd.it/2bbahy5bfvhh1') }
    }
    const list = (...tracks: string[]) =>
      `<MPD mediaPresentationDuration="PT17S">${tracks.join('')}</MPD>`
    const picture =
      '<Representation bandwidth="2326766" height="900" width="720"><BaseURL>CMAF_720.mp4</BaseURL></Representation>'
    const sound =
      '<Representation audioSamplingRate="48000" bandwidth="132331"><BaseURL>CMAF_AUDIO_128.mp4</BaseURL></Representation>'

    it.each([
      'https://v.redd.it/2bbahy5bfvhh1',
      'https://www.reddit.com/video/2bbahy5bfvhh1',
      'https://www.reddit.com/login',
    ])('gives the video of a file address, with its sound (landed on %s)', async (landed) => {
      const { asked, read } = fileAddress(list(picture, sound), 200, landed)
      const result = await read()
      expect(result).toMatchObject({ id: '2bbahy5bfvhh1', duration: 17, isPhotoCarousel: false })
      const joined = new URL(result!.downloadUrl)
      expect(joined.origin + joined.pathname).toBe('https://vxreddit.com/redditvideo.mp4')
      expect(Object.fromEntries(joined.searchParams)).toEqual({
        video_url: 'https://v.redd.it/2bbahy5bfvhh1/CMAF_720.mp4',
        audio_url: 'https://v.redd.it/2bbahy5bfvhh1/CMAF_AUDIO_128.mp4',
      })
      expect(asked).toEqual(['https://v.redd.it/2bbahy5bfvhh1/DASHPlaylist.mpd'])
    })

    it('links a silent video straight to its file', async () => {
      expect((await fileAddress(list(picture)).read())?.downloadUrl).toBe(
        'https://v.redd.it/2bbahy5bfvhh1/CMAF_720.mp4',
      )
    })

    // vxreddit keeps one joined file per video: a small one would be everybody's.
    it('asks for the full size even on the data saver', async () => {
      const small = picture.replace('900', '276').replace('CMAF_720', 'CMAF_220')
      const { read } = fileAddress(list(small, picture, sound), 200, undefined, 'sd')
      const joined = new URL((await read())!.downloadUrl)
      expect(joined.searchParams.get('video_url')).toBe('https://v.redd.it/2bbahy5bfvhh1/CMAF_720.mp4')
    })

    it('asks for the post when there is no video at the address', async () => {
      await expect(fileAddress('Access denied', 403).read()).rejects.toThrow(REDDIT_FILE_LINK)
      expect(failureCode(REDDIT_FILE_LINK)).toBe('declined')
    })

    it('leaves the later methods a try when the file list does not answer', async () => {
      await expect(fileAddress('', 503).read()).resolves.toBeNull()
    })

    it('still reads the post when a file address leads to one', async () => {
      stubReddit(mirrorPage)
      const d = priv(new Downloader())
      d.resolveRedirect = async () => 'https://www.reddit.com/r/aww/comments/1vhp8n5/t/'
      expect((await d.tryRedditEmbed('https://v.redd.it/2bbahy5bfvhh1'))?.downloadUrl).toBe(mirrorUrl)
    })

    it('knows a post by every link reddit gives it', () => {
      expect(redditPostPath('https://old.reddit.com/r/a.b/comments/1abc/t/?x=1')).toBe('r/a.b/comments/1abc')
      expect(redditPostPath('https://www.reddit.com/comments/1abc')).toBe('comments/1abc')
      expect(redditPostPath('https://www.reddit.com/gallery/1abc')).toBe('comments/1abc')
      expect(redditPostPath('https://www.reddit.com/r/aww/s/AbCdEfGhIj')).toBe('')
      expect(redditPostPath('https://www.reddit.com/r/aww/')).toBe('')
    })

    // The live probe caught it: the extractor could read these, and the link
    // check sent them to the generic one, which cannot.
    it('routes gallery and bare comment links to the reddit extractor', () => {
      for (const link of ['https://www.reddit.com/gallery/hrrh23', 'https://reddit.com/comments/hrrh23/', 'https://old.reddit.com/comments/hrrh23'])
        expect(detectPlatform(link), link).toBe('reddit')
      expect(detectPlatform('https://www.reddit.com/r/aww/')).not.toBe('reddit')
    })

    it('returns null when the mirror is down', async () => {
      stubReddit('', 502)
      await expect(
        priv(new Downloader()).tryRedditEmbed(
          'https://www.reddit.com/r/aww/comments/abc123/t/',
        ),
      ).resolves.toBeNull()
    })
  })

  /** An image or text post carries no packaged media; that is not an error. */
  it('returns null for a post with no muxed mp4', async () => {
    stubFetch('<html><body>no media here</body></html>')
    await expect(
      priv(new Downloader()).tryRedditEmbed(
        'https://www.reddit.com/r/aww/comments/abc123/t/',
      ),
    ).resolves.toBeNull()
  })
})

describe('the Pinterest pin extractor', () => {
  it('prefers a video rendition, tallest first', async () => {
    stubFetch({
      data: [
        {
          description: 'A clip',
          pinner: { full_name: 'Some &amp; One' },
          images: { orig: { url: 'https://i.pinimg.example/orig.jpg' } },
          videos: {
            video_list: {
              V_HLSV4: { url: 'https://v.pinimg.example/hls.m3u8', height: 1080 },
              V_720P: { url: 'https://v.pinimg.example/720.mp4', height: 720 },
              V_480P: { url: 'https://v.pinimg.example/480.mp4', height: 480 },
            },
          },
        },
      ],
    })
    const result = await priv(new Downloader()).tryPinterestPin(
      'https://www.pinterest.com/pin/214343263495052387/',
    )
    // The manifest is taller than every file and must still lose: it is not
    // something this deployment can save.
    expect(result?.downloadUrl).toBe('https://v.pinimg.example/720.mp4')
    expect(result?.author).toBe('Some & One')
  })

  // The widget sends HTML text. 482 results in 30 days showed the codes as they came.
  it('shows emoji in the title, and never half of one where it is cut', async () => {
    const images = { orig: { url: 'https://i.pinimg.example/o.jpg' } }
    const pin = async (description: string) => {
      stubFetch({ data: [{ description, images }] })
      return priv(new Downloader()).tryPinterestPin('https://www.pinterest.com/pin/214343263495052387/')
    }
    const short = await pin(' Flat! &#129321;&#128196; ')
    expect([short?.title, short?.description]).toEqual(['Flat! 🤩📄', 'Flat! 🤩📄'])
    expect((await pin(`${'a'.repeat(99)}&#129321;&#128196;`))?.title).toBe(`${'a'.repeat(99)}🤩`)
    expect((await pin(' '))?.title).toBe('Pinterest pin')
  })

  it('falls back to the image, so a photo pin is a gallery not a failure', async () => {
    stubFetch({
      data: {
        pins: [
          {
            description: 'Baked fusilli',
            images: {
              '236x': { url: 'https://i.pinimg.example/236.jpg', height: 236 },
              '564x': { url: 'https://i.pinimg.example/564.jpg', height: 564 },
            },
          },
        ],
      },
    })
    const result = await priv(new Downloader()).tryPinterestPin(
      'https://www.pinterest.com/pin/1/',
    )
    expect(result?.downloadUrl).toBe('')
    expect(result?.images).toEqual([
      {
        id: '1_0',
        url: 'https://i.pinimg.example/564.jpg',
        thumbnail: 'https://i.pinimg.example/564.jpg',
      },
    ])
  })
})

// 2027-01-02: the widget answers `data: []` for about 8% of video pins. Cobalt has the file
// and calls it pinterest_<id>, so those videos had no title and no cover to save.
describe('a pin only Cobalt can read', () => {
  const file = { id: 'x', title: 'pinterest_664281013778109217', url: '', thumbnail: '', duration: 0, author: 'Unknown', description: '', downloadUrl: 'https://v1.pinimg.com/videos/mc/720p/a.mp4' }
  const read = (oembed: () => Response, answer = file) => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      asked.push(String(input))
      if (String(input).startsWith('https://widgets.pinterest.com/'))
        return Response.json({ status: 'success', data: [] })
      return oembed()
    })
    const d = priv(new Downloader())
    d.tryStreamingCobalt = async () => ({ ...answer })
    return { asked, result: d.downloadVideo('https://www.pinterest.com/pin/664281013778109217/') }
  }

  it('takes its title, author and cover from oEmbed', async () => {
    const { asked, result } = read(() =>
      Response.json({ title: ' Origami ', author_name: 'Someone', thumbnail_url: 'https://i.pinimg.com/236x/51/22/a.jpg' }),
    )
    expect(await result).toMatchObject({
      title: 'Origami',
      author: 'Someone',
      thumbnail: 'https://i.pinimg.com/736x/51/22/a.jpg',
      downloadUrl: file.downloadUrl,
    })
    expect(asked.at(-1)).toBe(
      'https://www.pinterest.com/oembed.json?url=https%3A%2F%2Fwww.pinterest.com%2Fpin%2F664281013778109217%2F',
    )
  })

  it('never cuts a long oEmbed title through an emoji', async () => {
    const { result } = read(() => Response.json({ title: `${'a'.repeat(99)}🤩📄` }))
    expect((await result).title).toBe(`${'a'.repeat(99)}🤩`)
  })

  it('names the MP3 too, which Cobalt is asked for first', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ title: 'Origami', author_name: 'Someone' }))
    const d = new Downloader({ mode: 'audio' })
    Object.assign(d, {
      audioCobaltFirst: async () => ({ ...file, downloadUrl: '', musicUrl: file.downloadUrl }),
    })
    expect(await d.downloadVideo('https://www.pinterest.com/pin/664281013778109217/')).toMatchObject({
      title: 'Origami (audio)',
      author: 'Someone',
      musicUrl: file.downloadUrl,
    })
  })

  it('shows no cover hosted anywhere but Pinterest', async () => {
    const { result } = read(() => Response.json({ title: '', thumbnail_url: 'https://other.example/a.jpg' }))
    expect(await result).toMatchObject({ title: 'Pinterest pin', author: 'Pinterest', thumbnail: '' })
  })

  it('still gives the file when oEmbed refuses', async () => {
    const { result } = read(() => new Response('Forbidden', { status: 403 }))
    expect(await result).toMatchObject({ title: file.title, downloadUrl: file.downloadUrl })
  })

  it('asks nothing when the file already has a name', async () => {
    const { asked, result } = read(() => Response.json({}), { ...file, title: 'Origami' })
    expect((await result).title).toBe('Origami')
    expect(asked.filter((u) => u.includes('oembed'))).toEqual([])
  })
})

describe('Pinterest short links', () => {
  it('follows a pin.it link to the pin before reading it', async () => {
    const spy = stubFetch({
      data: [{ description: 'Short', images: { orig: { url: 'https://i.pinimg.example/o.jpg' } } }],
    })
    const downloader = new Downloader()
    follow(downloader, 'https://www.pinterest.com/pin/214343263495052387/sent/?invite_code=x')
    const result = await priv(downloader).tryPinterestPin('https://pin.it/4DhYmEB')
    expect(String(spy.mock.calls[0][0])).toContain('pin_ids=214343263495052387')
    expect(result?.images).toHaveLength(1)
  })

  // Issue #134: these three landings were all "could not download ... may be
  // private" (inconclusive). Landings measured from real pin.it links 2026-12-12.
  it.each([
    ['a profile share', 'https://www.pinterest.com/someone/?invite_code=x&sender=1', PINTEREST_SHORT_NOT_A_PIN],
    ['a board share', 'https://www.pinterest.com/someone/a-board/?invite_code=x', PINTEREST_SHORT_NOT_A_PIN],
    ['a dead code', 'https://www.pinterest.com/?show_error=true', PINTEREST_SHORT_GONE],
  ])('says what %s is instead of guessing', async (_name, landed, message) => {
    const spy = stubFetch({ data: [] })
    const downloader = new Downloader()
    follow(downloader, landed)
    await expect(priv(downloader).tryPinterestPin('https://pin.it/x')).rejects.toThrow(message)
    expect(spy).not.toHaveBeenCalled()
  })

  it('files each honest verdict under its own failure code', () => {
    expect(failureCode(PINTEREST_SHORT_NOT_A_PIN)).toBe('unsupported')
    expect(failureCode(PINTEREST_SHORT_GONE)).toBe('unavailable')
  })

  it('does not call a live pin gone when Pinterest bounces to a bare home page', () => {
    expect(pinterestShortVerdict('https://www.pinterest.com/')).toBeNull()
    expect(pinterestShortVerdict('https://www.pinterest.com/?show_error=true')).toBe(PINTEREST_SHORT_GONE)
  })

  it('reads a slug pin path as a pin, not a board', () => {
    expect(pinterestShortVerdict('https://www.pinterest.com/pin/a-title--123/')).toBeNull()
  })
})

describe('the Threads embed extractor', () => {
  const embed = `<html><head><title>Threads</title></head><body><video poster="https://cdn.example/p.jpg" src="https://cdn.example/clip.mp4"></video></body></html>`

  it('reads the embed view as a link crawler', async () => {
    const spy = stubFetch(embed)
    const result = await priv(new Downloader()).tryThreadsEmbed(
      'https://www.threads.com/@someone/post/Db-50iLEbpn/',
    )
    expect(String(spy.mock.calls[0][0])).toBe(
      'https://www.threads.com/@someone/post/Db-50iLEbpn/embed',
    )
    const headers = spy.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers['User-Agent']).toContain('facebookexternalhit')
    expect(result?.downloadUrl).toBe('https://cdn.example/clip.mp4')
    expect(result?.title).toBe('Threads post by @someone')
  })

  it('asks for the post embed, whatever view of the post was shared', async () => {
    for (const shared of [
      'https://www.threads.com/@someone/post/Db-50iLEbpn/media',
      'https://m.threads.com/@someone/post/Db-50iLEbpn?xmt=AQF0',
      'https://www.threads.com/%40someone/post/Db-50iLEbpn',
    ]) {
      const spy = stubFetch(embed)
      await priv(new Downloader()).tryThreadsEmbed(shared)
      expect(String(spy.mock.calls[0][0])).toBe(
        'https://www.threads.com/@someone/post/Db-50iLEbpn/embed',
      )
      vi.unstubAllGlobals()
    }
  })

  it('asks the embed again after a passing fault', async () => {
    vi.useFakeTimers()
    const spy = vi
      .fn()
      .mockResolvedValueOnce(new Response('no', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(embed, { status: 200, headers: { 'Content-Type': 'text/html' } }),
      )
    vi.stubGlobal('fetch', spy)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const pending = priv(new Downloader()).tryThreadsEmbed(
        'https://www.threads.com/@someone/post/Db-50iLEbpn',
      )
      await vi.advanceTimersByTimeAsync(700)
      const result = await pending
      expect(result?.downloadUrl).toBe('https://cdn.example/clip.mp4')
      expect(spy).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('503'))
    } finally {
      warn.mockRestore()
      vi.useRealTimers()
    }
  })

  it('does not ask again when the embed answers 404', async () => {
    const spy = stubFetch('nope', { status: 404 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await priv(new Downloader()).tryThreadsEmbed(
        'https://www.threads.com/@someone/post/Db-50iLEbpn',
      )
      expect(result).toBeNull()
      expect(spy).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('404'))
    } finally {
      warn.mockRestore()
    }
  })

  it('logs an embed that answered 200 with only the app shell', async () => {
    stubFetch('<html><body>app shell<img src="https://scontent.cdninstagram.com/v/t99.1-7/a.jpg" /></body></html>')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await priv(new Downloader()).tryThreadsEmbed(
        'https://www.threads.com/@someone/post/Db-50iLEbpn',
      )
      expect(result).toBeNull()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('200 without media'))
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('no text, pictures t99.1-7'))
    } finally {
      warn.mockRestore()
    }
  })

  // #100/#101: a text post (here with a link card) rendered in full and held no
  // media, and the chain fell through to "may be private", filed `inconclusive`.
  it('says a text-only post is text only, not that it may be private', async () => {
    stubFetch(
      `<html><body><img class="img" src="https://scontent.cdninstagram.com/v/t51.2885-19/1_n.jpg" />` +
        `<span class="BodyTextContainer"><a href="https://www.threads.com/@muse">@muse</a> is out today.</span>` +
        `<a href="https://security.muse.ai/">security.muse.ai</a></body></html>`,
    )
    const error = await new Downloader()
      .downloadVideo('https://www.threads.com/@someone/post/DdCbtnaAQ3N')
      .catch((e: Error) => e)
    expect((error as Error).message).toBe(THREADS_POST_HAS_NO_MEDIA)
    expect(failureCode((error as Error).message)).toBe('unsupported')
  })

  // 27 Dec 2026: 25 of 30 Threads failures in 14 days ended in a guess. Threads answers 200 with its
  // own error card, and the same link never opened on a retry, while the visitor's other
  // Threads links saved in under a second before and after it.
  it('says Threads does not show the post when the embed is its error card', async () => {
    const spy = stubFetch(
      `<html><body><div class="EmbedError"><div class="OuterErrorContainer">` +
        `<div class="ErrorText"><span>Post isn&#039;t available</span></div></div></div></body></html>`,
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const error = await new Downloader()
        .downloadVideo('https://www.threads.com/@someone/post/DdCbtnaAQ3N')
        .catch((e: Error) => e)
      expect((error as Error).message).toBe(THREADS_POST_NOT_SHOWN)
      expect(failureCode((error as Error).message)).toBe('unavailable')
      // No other method is asked: none of them can open what Threads refuses.
      expect(spy).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("Post isn't available"))
    } finally {
      warn.mockRestore()
    }
  })
})

describe('Pinterest pins are recognised on any country subdomain', () => {
  it.each([
    'https://www.pinterest.com/pin/123456789012345678/',
    'https://fr.pinterest.com/pin/123456789012345678/',
    'https://in.pinterest.com/pin/123456789012345678/',
    'https://pinterest.co.uk/pin/123456789012345678/',
  ])('%s', (url) => {
    expect(detectPlatform(url)).toBe('pinterest')
  })
})

describe('Threads links are recognised as Threads', () => {
  it.each([
    'https://www.threads.com/@someone/post/Db-50iLEbpn',
    'https://m.threads.com/@someone/post/Db-50iLEbpn',
    'https://www.threads.com/%40someone/post/Db-50iLEbpn',
    'https://threads.net/@some.one/post/Db-50iLEbpn/media',
    'https://www.threads.com/t/Db-50iLEbpn',
  ])('%s', (url) => {
    expect(detectPlatform(url)).toBe('threads')
  })
})

/**
 * LinkedIn public posts serve their media in og: tags to link crawlers, the
 * way Threads does — the app shell is a wall, the crawler view is not. Tested
 * here rather than only live because the same trap as Threads applies: a
 * browser UA sees the shell and every scrape of it comes up empty.
 */
describe('the LinkedIn post extractor', () => {
  const post = `<html><head>
    <meta property="og:title" content="Why the rollout slipped" />
    <meta property="og:image" content="https://media.example.linkedin.com/poster.jpg" />
    <meta property="og:video:secure_url" content="https://media.example.linkedin.com/dms/clip.mp4" />
  </head><body></body></html>`

  it('reads the og video off the post URL as a link crawler', async () => {
    const spy = stubFetch(post)
    const result = await priv(new Downloader()).tryLinkedInPost(
      'https://www.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD/?trk=public_post_feed-clip',
    )
    // Query is stripped (utm/trk tracking changes nothing), not sent upstream.
    expect(String(spy.mock.calls[0][0])).toBe(
      'https://www.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD',
    )
    const headers = spy.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers['User-Agent']).toContain('facebookexternalhit')
    expect(result?.downloadUrl).toBe(
      'https://media.example.linkedin.com/dms/clip.mp4',
    )
    expect(result?.title).toBe('Why the rollout slipped')
    // The slug's readable half is the poster's name; the hash tail is not.
    expect(result?.author).toBe('satyanadella')
  })

  it('returns null on a post that has no video', async () => {
    stubFetch(
      '<html><head><meta property="og:title" content="Text only" /></head></html>',
    )
    expect(
      await priv(new Downloader()).tryLinkedInPost(
        'https://www.linkedin.com/posts/someone_a-plain-piece-of-text-activity-123',
      ),
    ).toBeNull()
  })

  it('returns null when the wall answers instead of the post', async () => {
    // LinkedIn's own denial answer is 999; any non-200 takes the same branch.
    stubFetch('', { status: 403 })
    expect(
      await priv(new Downloader()).tryLinkedInPost(
        'https://www.linkedin.com/feed/update/urn:li:ugcPost:7260000000000000000/',
      ),
    ).toBeNull()
  })

  /**
   * Shapes verified live: a public video post hands the anonymous og tags its
   * *cover* — media.licdn.com's /dms/image/…/videocover… path, content-type
   * image/jpeg — and the file itself never leaves the signed-in app. Serving
   * the poster as the download is the Instagram-reel trap again.
   */
  it('refuses the cover JPEG LinkedIn serves as og:video', async () => {
    stubFetch(
      `<html><head>
        <meta property="og:title" content="Why the rollout slipped" />
        <meta property="og:video:secure_url" content="https://media.licdn.com/dms/image/v2/D4E12aQH9m/gtQ/videocover-high/videocover/0/1699999999999e" />
      </head><body></body></html>`,
    )
    expect(
      await priv(new Downloader()).tryLinkedInPost(
        'https://www.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD/',
      ),
    ).toBeNull()
  })

  /**
   * A page big enough to pass the bot-wall floor (pageScrape treats anything
   * under 2 KB as a wall, which is its own pinned story) but with no media to
   * read: the shape of a SoundCloud SPA page served to a browser-fetched
   * client where the audio is HLS-only inside the player. The message must
   * name that, not "may be private".
   */
  it('says why a SoundCloud link cannot be resolved rather than failing generically', async () => {
    stubFetch(
      `<html><head><title>In the Zone</title></head><body><div>${'d'.repeat(2400)}</div></body></html>`,
    )
    await expect(
      priv(new Downloader()).downloadVideo(
        'https://soundcloud.com/artist-a/the-real-track-name',
      ),
    ).rejects.toThrow(/HLS stream through its player/)
  })

  /**
   * SoundCloud removed progressive mp3 in its 2026-08-12 API release, so the
   * app-API recipe (homepage client id → /resolve → progressive transcoding)
   * can only end in HLS. Walking it anyway cost two or more serial fetches per
   * link before the same 422 — see lessons/2026-10-21-soundcloud-progressive-gone.md.
   */
  it('does not walk the SoundCloud app API, which has no progressive left', async () => {
    const spy = stubFetch(
      `<html><head><title>In the Zone</title></head><body><div>${'d'.repeat(2400)}</div></body></html>`,
    )
    await expect(
      priv(new Downloader()).downloadVideo(
        'https://soundcloud.com/artist-a/the-real-track-name',
      ),
    ).rejects.toThrow(/HLS stream through its player/)
    const called = spy.mock.calls.map((c) => String(c[0]))
    expect(called.filter((u) => /^https:\/\/soundcloud\.com\/$/.test(u))).toEqual([])
    expect(called.filter((u) => u.includes('api-v2.soundcloud.com'))).toEqual([])
  })

  /**
   * A clean, real-sized post page that simply publishes no file: tryLinkedInPost
   * declined (no video), Cobalt has nothing for the host, and the page itself
   * has no og:video. "May be private" is false here — the videos only go out
   * to members.
   */
  it('says why a LinkedIn video cannot be resolved rather than failing generically', async () => {
    stubFetch(
      `<html><head><title>droid</title></head><body><div>${'d'.repeat(2400)}</div></body></html>`,
    )
    await expect(
      priv(new Downloader()).downloadVideo(
        'https://www.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD/',
      ),
    ).rejects.toThrow(/signed-in members only/)
  })
})

/**
 * The three platforms newly routed to downloadGeneric. SoundCloud and
 * Dailymotion resolve through Cobalt's own service list, so recognition only
 * has to be right about shareable links — a bare profile or playlist URL
 * should fall through to generic, not claim a platform it cannot name.
 */
describe('recognising the long-tail platforms', () => {
  it.each([
    'https://soundcloud.com/artist-a/the-real-track-name',
    'https://snd.sc/aB12cD',
  ])('names %s SoundCloud', (url) => {
    expect(detectPlatform(url)).toBe('soundcloud')
  })

  it('leaves a SoundCloud profile to the generic path', () => {
    expect(detectPlatform('https://soundcloud.com/artist-a')).toBe('generic')
  })

  it.each([
    'https://www.dailymotion.com/video/x8abcde',
    'https://dai.ly/x8abcde',
  ])('names %s Dailymotion', (url) => {
    expect(detectPlatform(url)).toBe('dailymotion')
  })

  it.each([
    'https://www.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD/',
    'https://www.linkedin.com/feed/update/urn:li:ugcPost:7260000000000000000/',
    'https://lnkd.in/e-aB12cD',
    // A reader outside the US copies their country's host.
    'https://fr.linkedin.com/posts/satyanadella_share-week-crew-activity-7260000000000000000-aBcD',
  ])('names %s LinkedIn', (url) => {
    expect(detectPlatform(url)).toBe('linkedin')
  })

  it('leaves a LinkedIn profile to the generic path', () => {
    expect(detectPlatform('https://www.linkedin.com/in/satyanadella')).toBe(
      'generic',
    )
  })
})

/**
 * The TikTok chain races tikwm against Cobalt rather than waiting on tikwm
 * first, which is only safe if a loser's null or throw cannot end the race.
 */
describe('racing two extractors', () => {
  const after = <T,>(ms: number, value: T) => () =>
    new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

  it('answers with the faster one', async () => {
    expect(
      await firstResult([after(40, 'slow'), after(1, 'fast')]),
    ).toBe('fast')
  })

  it('waits for a winner when the other answers null or throws', async () => {
    expect(
      await firstResult([
        after(1, null),
        async () => {
          throw new Error('upstream down')
        },
        after(20, 'winner'),
      ]),
    ).toBe('winner')
  })

  it('is null only when every one of them fails', async () => {
    expect(
      await firstResult([
        after(1, null),
        async () => {
          throw new Error('upstream down')
        },
      ]),
    ).toBeNull()
  })
})

/**
 * Facebook's own share sheet produces `fb.watch/<code>` and
 * `facebook.com/share/<v|r>/<code>`, and both answer a browser user agent with
 * 400 — so the canonical URL every Facebook extractor needs was never reached.
 */
describe('the Facebook short-link resolver', () => {
  it.each([
    'https://www.facebook.com/share/r/14p4MjFM5jX/',
    'https://fb.watch/aBcDeF/',
  ])('asks for %s as a crawler, with HEAD', async (url) => {
    const spy = stubFetch('')
    await priv(new Downloader()).resolveRedirect(url)
    const init = spy.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('HEAD')
    expect((init.headers as Record<string, string>)['User-Agent']).toContain(
      'facebookexternalhit',
    )
  })

  /**
   * The plugin embed is the only Facebook surface that answers without a login,
   * and it ships neither og tags nor a real title — so the card's poster and
   * name have to come out of its markup, past two images that are not the
   * poster.
   */
  it('takes the poster and no title from a plugin embed', () => {
    const plugin =
      '<html><head><title>Facebook</title></head><body>' +
      '<img class="img" src="https://static.xx.fbcdn.net/rsrc.php/v4/yN/spacer.gif">' +
      '<img class="img" src="https://scontent.example.fna.fbcdn.net/v/t15.5256-10/poster.jpg?a=1&amp;b=2">' +
      '<img class="img" src="https://scontent.example.fna.fbcdn.net/v/t39.30808-1/avatar.jpg">' +
      '<script>{"hd_src":"https://video.example.fna.fbcdn.net/clip.mp4"}</script>' +
      '</body></html>'
    const result = priv(new Downloader()).parseFacebookHtml(
      plugin,
      'https://www.facebook.com/reel/1536569814605331/',
    )
    expect(result?.downloadUrl).toBe('https://video.example.fna.fbcdn.net/clip.mp4')
    expect(result?.thumbnail).toBe(
      'https://scontent.example.fna.fbcdn.net/v/t15.5256-10/poster.jpg?a=1&b=2',
    )
    // "Facebook" is the plugin page's own title, not the video's.
    expect(result?.title).toBe('Facebook Video')
  })

  it('leaves every other link on the browser path', async () => {
    const spy = stubFetch('')
    await priv(new Downloader()).resolveRedirect(
      'https://www.instagram.com/share/BAbCdEfGh12/',
    )
    const init = spy.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('GET')
    expect((init.headers as Record<string, string>)['User-Agent']).toContain(
      'Chrome',
    )
  })
})

/**
 * A share link resolved logged-out ends at Meta's login wall, so the redirect
 * follower's answer was the wall rather than the post — losing the shortcode
 * every Instagram extractor keys on and leaving Cobalt as the only path.
 */
describe('the Meta login wall', () => {
  it('returns the post the wall was hiding', () => {
    expect(
      unwrapLoginWall(
        'https://www.instagram.com/accounts/login/?next=%2Freel%2FDaBcDeFgHiJ%2F',
      ),
    ).toBe('https://www.instagram.com/reel/DaBcDeFgHiJ/')
  })

  it('accepts an absolute next on the same host', () => {
    expect(
      unwrapLoginWall(
        'https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F123',
      ),
    ).toBe('https://www.facebook.com/reel/123')
  })

  it('refuses a next pointing somewhere else, which is fetched if returned', () => {
    const offsite =
      'https://www.instagram.com/accounts/login/?next=https%3A%2F%2Fevil.example%2Fx'
    expect(unwrapLoginWall(offsite)).toBe(offsite)
  })

  it.each([
    'https://www.instagram.com/reel/DaBcDeFgHiJ/',
    'https://www.instagram.com/accounts/login/',
    'not a url at all',
  ])('leaves %s alone', (url) => {
    expect(unwrapLoginWall(url)).toBe(url)
  })
})

/**
 * The link shapes Facebook actually puts on a clipboard, all of which were
 * answered with "unsupported platform" because the patterns only listed
 * /videos/, /reel/ and /watch.
 */
describe('the Facebook link shapes', () => {
  it.each([
    'https://www.facebook.com/share/p/1AbCdEfGh2/',
    'https://www.facebook.com/someone/posts/pfbid0abc123',
    'https://www.facebook.com/groups/123456/posts/7891011/',
    'https://www.facebook.com/photo/?fbid=1234567890&set=a.1',
    'https://www.facebook.com/someone/photos/a.100/12345678/',
    'https://www.facebook.com/stories/1234567890123456/',
    'https://mbasic.facebook.com/reel/1536569814605331',
    'https://m.facebook.com/watch/?v=10153231379946729',
  ])('recognises %s', (url) => {
    expect(detectPlatform(url)).toBe('facebook')
  })

  it('says why a story cannot be downloaded rather than failing generically', async () => {
    const spy = stubFetch('')
    await expect(
      priv(new Downloader()).downloadFacebook(
        'https://www.facebook.com/stories/1234567890123456/',
      ),
    ).rejects.toThrow(/logged-in account/)
    // The point of naming it: nothing is even attempted.
    expect(spy).not.toHaveBeenCalled()
  })

  it('answers a photo link with the photo', async () => {
    stubFetch(
      '<html><head><meta property="og:image" content="https://scontent.example/photo.jpg">' +
        '<meta property="og:title" content="A photo"></head><body></body></html>',
    )
    const result = await priv(new Downloader()).tryFacebookPhoto(
      'https://www.facebook.com/photo/?fbid=123',
      'https://www.facebook.com/photo/?fbid=123',
    )
    expect(result?.images).toEqual([
      {
        id: expect.any(String),
        url: 'https://scontent.example/photo.jpg',
        thumbnail: 'https://scontent.example/photo.jpg',
      },
    ])
  })

  /**
   * Every Facebook page publishes an og:image, the poster frame included — so
   * the photo path has to refuse anything that is not named as a photo, or a
   * private video resolves "successfully" as its own thumbnail.
   */
  it('refuses to answer a video link with its poster', async () => {
    const spy = stubFetch(
      '<html><head><meta property="og:image" content="https://scontent.example/poster.jpg"></head></html>',
    )
    const result = await priv(new Downloader()).tryFacebookPhoto(
      'https://www.facebook.com/reel/1536569814605331/',
      'https://www.facebook.com/reel/1536569814605331/',
    )
    expect(result).toBeNull()
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('the Vimeo extractor', () => {
  it('offers the embed when only manifests are left', async () => {
    stubFetch({
      video: { title: 'The New Vimeo Player', duration: 62, thumbs: { base: 'https://i.example/t.jpg' } },
      request: { files: { progressive: [], hls: {}, dash: {} } },
    })
    const result = await priv(new Downloader()).tryVimeo('https://vimeo.com/76979871')
    expect(result?.downloadUrl).toBe('')
    expect(result?.embedUrl).toBe('https://player.vimeo.com/video/76979871')
    expect(result?.title).toBe('The New Vimeo Player')
  })

  it.each(['https://vimeo.com/76979871/0a1b2c3d4e', 'https://player.vimeo.com/video/76979871?h=0a1b2c3d4e&app_id=1'])(
    'keeps the key of an unlisted video: %s',
    async (url) => {
      const spy = stubFetch({ video: { title: 'Unlisted' }, request: { files: { progressive: [] } } })
      const result = await priv(new Downloader()).tryVimeo(url)
      expect(String(spy.mock.calls[0][0])).toContain('/video/76979871/config?h=0a1b2c3d4e')
      expect(result?.embedUrl).toBe('https://player.vimeo.com/video/76979871?h=0a1b2c3d4e')
    },
  )

  it('still prefers a progressive rendition when one exists', async () => {
    stubFetch({
      video: { title: 'Clip', duration: 10, thumbs: {} },
      request: {
        files: {
          progressive: [
            { url: 'https://vod.example/540.mp4', height: 540 },
            { url: 'https://vod.example/1080.mp4', height: 1080 },
          ],
        },
      },
    })
    const result = await priv(new Downloader()).tryVimeo('https://vimeo.com/1')
    expect(result?.downloadUrl).toBe('https://vod.example/1080.mp4')
    expect(result?.embedUrl).toBeUndefined()
  })
})

/** 2026-12-28: the player won before Cobalt was asked, so a video it could save was play-only. */
describe('a Vimeo video with a player but no file of its own', () => {
  const LINK = 'https://vimeo.com/76979871'
  type Chain = {
    downloadVideo(url: string): Promise<VideoDataLike>
    tryVimeo(url: string): Promise<unknown>
    tryStreamingCobalt(url: string): Promise<unknown>
    probeStream(url: string): Promise<{ verdict: string }>
  }
  const chain = (cobalt: object | null, verdict = 'ok') => {
    const d = new Downloader() as unknown as Chain
    vi.spyOn(d, 'tryVimeo').mockResolvedValue({
      title: 'Player only',
      downloadUrl: '',
      embedUrl: 'https://player.vimeo.com/video/76979871',
    })
    vi.spyOn(d, 'tryStreamingCobalt').mockResolvedValue(cobalt)
    vi.spyOn(d, 'probeStream').mockResolvedValue({ verdict })
    return d.downloadVideo(LINK)
  }

  it('takes the file when Cobalt has one that streams', async () => {
    const result = await chain({ title: 'File', downloadUrl: 'https://c.example/f.mp4', tunnel: true })
    expect(result.downloadUrl).toBe('https://c.example/f.mp4')
    expect(result.embedUrl).toBeUndefined()
  })

  it('keeps the player when Cobalt’s plain link refuses us', async () => {
    const result = await chain(
      { title: 'File', downloadUrl: 'https://vod.example/403.mp4', tunnel: false },
      'unreachable',
    )
    expect(result.downloadUrl).toBe('')
    expect(result.embedUrl).toBe('https://player.vimeo.com/video/76979871')
  })

  it('keeps the player when Cobalt has nothing', async () => {
    expect((await chain(null)).embedUrl).toBe('https://player.vimeo.com/video/76979871')
  })
})

/** 2026-12-30: both ended as "may be private, region-locked" and logged nothing. */
describe('a link its own platform has nothing for', () => {
  type Chain = {
    downloadVideo(url: string): Promise<VideoDataLike>
    tryStreamingCobalt(url: string): Promise<unknown>
    tryPageScrape(url: string): Promise<unknown>
    followRedirect(url: string): Promise<{ url: string; answered: boolean }>
  }
  const others = (cobalt: object | null = null) => {
    const d = new Downloader() as unknown as Chain
    vi.spyOn(d, 'tryStreamingCobalt').mockResolvedValue(cobalt)
    vi.spyOn(d, 'tryPageScrape').mockResolvedValue(null)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    return d
  }
  const failure = (d: Chain, url: string) =>
    d.downloadVideo(url).then(() => 'resolved', (e: Error) => e.message)

  it('says a Vimeo video does not exist when the player answers 404', async () => {
    stubFetch('<h1>Sorry</h1> This video does not exist.', { status: 404 })
    expect(await failure(others(), 'https://vimeo.com/999999999999')).toBe(VIMEO_NOT_FOUND)
    expect(failureCode(VIMEO_NOT_FOUND)).toBe('unavailable')
  })

  it('says the same for an MP3 instead of blaming the audio source', async () => {
    stubFetch('This video does not exist.', { status: 404 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Downloader.prototype as unknown as { tryPageScrape(url: string): Promise<unknown> }, 'tryPageScrape').mockResolvedValue(null)
    const audio = new Downloader({ mode: 'audio', skipCobalt: true } as ConstructorParameters<typeof Downloader>[0])
    await expect(audio.downloadVideo('https://vimeo.com/999999999999')).rejects.toThrow(VIMEO_NOT_FOUND)
  })

  it('says the same for an MP3 of a Pinterest link that opens no pin', async () => {
    const proto = Downloader.prototype as unknown as Chain
    vi.spyOn(proto, 'followRedirect').mockResolvedValue({ url: 'https://www.pinterest.com/', answered: true })
    vi.spyOn(proto, 'tryPageScrape').mockResolvedValue(null)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFetch('<html></html>', { status: 200 })
    const audio = new Downloader({ mode: 'audio', skipCobalt: true } as ConstructorParameters<typeof Downloader>[0])
    await expect(audio.downloadVideo('https://pin.it/zzzzzzz')).rejects.toThrow(PINTEREST_SHORT_OPENS_HOME)
  })

  it('still takes the file when Cobalt has it after a Vimeo 404', async () => {
    stubFetch('This video does not exist.', { status: 404 })
    const d = others({ title: 'File', downloadUrl: 'https://c.example/f.mp4', tunnel: true })
    const result = await d.downloadVideo('https://vimeo.com/76979871')
    expect(result.downloadUrl).toBe('https://c.example/f.mp4')
  })

  /** What Cloudflare gets: Vimeo's home page for any config, a real answer from oEmbed. */
  const vimeoFromCloudflare = (oembed: Response | Error, status = 200) => {
    const spy = vi.fn(async (input: RequestInfo | URL) => {
      if (!String(input).includes('/api/oembed.json'))
        return new Response('<!DOCTYPE html><title>Vimeo</title>', { status, headers: { 'Content-Type': 'text/html' } })
      if (oembed instanceof Error) throw oembed
      return oembed.clone()
    })
    vi.stubGlobal('fetch', spy)
    return spy
  }

  it('says so in production too, where the player config is Vimeo\'s home page', async () => {
    vimeoFromCloudflare(new Response('404 Not Found', { status: 404 }))
    expect(await failure(others(), 'https://vimeo.com/999999999999')).toBe(VIMEO_NOT_FOUND)
  })

  it('offers the player under its real title when only oEmbed answers', async () => {
    const spy = vimeoFromCloudflare(Response.json({ title: 'Real title', author_name: 'Staff', duration: 62, thumbnail_url: 'https://i.vimeocdn.com/v.jpg' }))
    const result = await others().downloadVideo('https://vimeo.com/76979871/0a1b2c3d4e')
    expect(result).toMatchObject({ title: 'Real title', author: 'Staff', duration: 62, thumbnail: 'https://i.vimeocdn.com/v.jpg' })
    expect(result.embedUrl).toBe('https://player.vimeo.com/video/76979871?h=0a1b2c3d4e')
    expect(spy.mock.calls.map(([u]) => decodeURIComponent(String(u))).join(' ')).toContain('url=https://vimeo.com/76979871/0a1b2c3d4e')
  })

  it('still asks Cobalt for the file before it settles for the player', async () => {
    vimeoFromCloudflare(Response.json({ title: 'Real title' }), 403)
    const d = others({ title: 'File', downloadUrl: 'https://c.example/f.mp4', tunnel: true })
    expect((await d.downloadVideo('https://vimeo.com/76979871')).downloadUrl).toBe('https://c.example/f.mp4')
  })

  it('offers no player for a video its owner lets play on other sites only', async () => {
    vimeoFromCloudflare(Response.json({ title: 'Theirs', domain_status_code: 403 }), 403)
    expect(await failure(others(), 'https://vimeo.com/76979871')).toBe(noMediaMessage('vimeo'))
  })

  it.each([
    ['is busy', new Response('busy', { status: 429 })],
    ['times out', new TypeError('fetch failed')],
  ])('keeps the plain player when oEmbed %s', async (_why, oembed) => {
    vimeoFromCloudflare(oembed)
    expect((await others().downloadVideo('https://vimeo.com/76979871')).embedUrl).toBe('https://player.vimeo.com/video/76979871')
  })

  it('gives no verdict on a Vimeo 403, which public videos get too', async () => {
    stubFetch('We’re having a little trouble.', { status: 403 })
    expect(await failure(others(), 'https://vimeo.com/76979871')).toBe(noMediaMessage('vimeo'))
  })

  it.each([
    'https://www.pinterest.com/',
    'https://www.pinterest.com',
    'https://it.pinterest.com/',
    'https://www.pinterest.co.uk/?x=1',
  ])('says a pin.it code that lands on %s opens no pin', async (home) => {
    const d = others()
    vi.spyOn(d, 'followRedirect').mockResolvedValue({ url: home, answered: true })
    expect(await failure(d, 'https://pin.it/zzzzzzz')).toBe(PINTEREST_SHORT_OPENS_HOME)
  })

  it('files the dead pin.it code as unavailable', () => {
    expect(failureCode(PINTEREST_SHORT_OPENS_HOME)).toBe('unavailable')
  })

  it('gives no verdict when Pinterest never answered', async () => {
    const d = others()
    vi.spyOn(d, 'followRedirect').mockResolvedValue({ url: 'https://www.pinterest.com/', answered: false })
    expect(await failure(d, 'https://pin.it/zzzzzzz')).toBe(noMediaMessage('pinterest'))
  })
})

describe('the catch-all failure message', () => {
  it('does not blame the post for a site we have no extractor for', () => {
    const message = noMediaMessage('generic')
    expect(message).not.toMatch(/may be private/i)
    expect(failureCode(message)).toBe('unsupported')
  })

  it('keeps the post-level guess for a named platform', () => {
    expect(noMediaMessage('snapchat')).toMatch(/snapchat.*may be private/i)
  })
})

// A photo-only Threads post has no <video>, so the page scorer found nothing and
// the post failed as "private" (live check of a real 8-photo post, 2026-11-16).
describe('threadsEmbedImages', () => {
  const html = [
    '<img class="img" src="https://scontent.cdninstagram.com/v/t51.82787-19/avatar.jpg?a=1&amp;b=2" height="36" width="36" />',
    '<img class="img" src="https://scontent.cdninstagram.com/v/t51.82787-15/one.jpg?a=1&amp;b=2" height="300" draggable="false" alt="" />',
    '<img class="img" src="https://scontent.cdninstagram.com/v/t51.82787-15/two.jpg?c=3" height="300" draggable="false" alt="" />',
    '<img class="img" src="https://scontent.cdninstagram.com/v/t51.82787-15/one.jpg?a=1&amp;b=2" height="300" />',
  ].join('')

  it('keeps the post photos in order, decoded, without the avatar or repeats', () => {
    expect(threadsEmbedImages(html)).toEqual([
      'https://scontent.cdninstagram.com/v/t51.82787-15/one.jpg?a=1&b=2',
      'https://scontent.cdninstagram.com/v/t51.82787-15/two.jpg?c=3',
    ])
  })

  // Both kinds reach the Worker (26 Dec 2026 logs); a post made of them read as empty.
  it('reads a photo from the other Meta host, and one that came over from Facebook', () => {
    const other = 'https://scontent.fcai19-1.fna.fbcdn.net/v/t51.82787-15/one.jpg?a=1'
    const facebook = 'https://scontent.cdninstagram.com/v/t39.30808-6/two.jpg?a=1'
    const avatar = 'https://scontent.cdninstagram.com/v/t39.30808-1/face.jpg?a=1'
    const html = [avatar, other, facebook].map((src) => `<img class="img" src="${src}" />`).join('')
    expect(threadsEmbedImages(html)).toEqual([other, facebook])
    expect(threadsEmbedImages('<img src="https://notfbcdn.net/v/t51.82787-15/a.jpg" />')).toEqual([])
  })

  it('finds nothing on a text post', () => {
    expect(threadsEmbedImages('<img src="https://scontent.cdninstagram.com/v/t51.82787-19/a.jpg" />')).toEqual([])
  })
})

describe('a public Telegram channel post', () => {
  // Visitors pasted t.me links and the page scrape found only an og:image:
  // the clip lives in the embed page Telegram's widget loads.
  const embed = `<a class="tgme_widget_message_owner_name" href="https://t.me/telegram"><span dir="auto">Telegram News</span></a>
<i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn1.telesco.pe/file/thumb.jpg')"></i>
<video src="https://cdn1.telesco.pe/file/clip.mp4?token=abc&amp;x=1" class="tgme_widget_message_video"></video>
<div class="tgme_widget_message_text js-message_text" dir="auto">April Update</div>`

  it('resolves the clip from the embed page', async () => {
    const spy = stubFetch(embed)
    const result = await new Downloader().downloadVideo('https://t.me/telegram/300')
    expect(String(spy.mock.calls[0][0])).toBe('https://t.me/telegram/300?embed=1&mode=tme')
    expect(result.downloadUrl).toBe('https://cdn1.telesco.pe/file/clip.mp4?token=abc&x=1')
    expect(result.author).toBe('Telegram News')
    expect(result.title).toBe('April Update')
    expect(result.thumbnail).toBe('https://cdn1.telesco.pe/file/thumb.jpg')
  })

  it('hands an album back as a gallery', async () => {
    stubFetch(
      `<a class="tgme_widget_message_photo_wrap 1" style="width:800px;background-image:url('https://cdn1.telesco.pe/file/a.jpg')"></a>` +
        `<a class="tgme_widget_message_photo_wrap 2" style="width:800px;background-image:url('https://cdn1.telesco.pe/file/b.jpg')"></a>`,
    )
    const result = await new Downloader().downloadVideo('https://t.me/telegram/390')
    expect(result.images?.map((i) => i.url)).toEqual([
      'https://cdn1.telesco.pe/file/a.jpg',
      'https://cdn1.telesco.pe/file/b.jpg',
    ])
  })
})

describe("FxTwitter's definite answers", () => {
  // vxtwitter fails, FxTwitter says exactly why: that beats "may be private" (GitHub #68).
  const answer = (status: number, body: object) =>
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('api.fxtwitter.com')
        ? new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
        : new Response('<html>Failed to scan your link!</html>', { headers: { 'Content-Type': 'text/html' } }),
    )

  it('a deleted post is not found, not maybe private', async () => {
    vi.stubGlobal('fetch', answer(404, { code: 404, message: 'NOT_FOUND', tweet: null }))
    const error = await new Downloader()
      .downloadVideo('https://x.com/nasa/status/1858962155924889768')
      .catch((e: Error) => e)
    expect(String(error)).toMatch(/not found/i)
    expect(failureCode((error as Error).message)).toBe('unavailable')
  })

  it('a protected account is private', async () => {
    vi.stubGlobal('fetch', answer(401, { code: 401, message: 'PRIVATE_TWEET', tweet: null }))
    const error = await new Downloader()
      .downloadVideo('https://x.com/someone/status/1858962155924889768')
      .catch((e: Error) => e)
    expect(String(error)).toMatch(/protected/i)
    expect(failureCode((error as Error).message)).toBe('private')
  })

  it('a 404 without its JSON verdict stays a guess (a blocked edge is not an answer)', async () => {
    vi.stubGlobal('fetch', answer(404, { error: 'edge' }))
    const error = await new Downloader()
      .downloadVideo('https://x.com/nasa/status/1858962155924889768')
      .catch((e: Error) => e)
    expect(String(error)).toMatch(/may be private/i)
  })
})
