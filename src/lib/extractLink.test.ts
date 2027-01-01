import { describe, expect, it } from 'vitest'
import { detectPlatform, extractLink, linkTokens, parseVideoId, wrapperMiss } from './validator'

describe('extractLink', () => {
  it('leaves a single link alone', () => {
    expect(extractLink('https://www.instagram.com/reel/Cabc123/')).toBe(
      'https://www.instagram.com/reel/Cabc123/',
    )
  })

  it('finds the link inside shared text', () => {
    const link = extractLink('Look at this https://vm.tiktok.com/ZMabc123/ so funny')
    expect(link).toBe('https://vm.tiktok.com/ZMabc123/')
    expect(detectPlatform(link!)).not.toBe('unknown')
  })

  it('drops a closing bracket and sentence punctuation', () => {
    expect(extractLink('(see https://x.com/a/status/123).')).toBe('https://x.com/a/status/123')
  })

  it('adds a scheme to a pasted address with none', () => {
    expect(extractLink('check www.dailymotion.com/video/x8abc please')).toBe(
      'https://www.dailymotion.com/video/x8abc',
    )
    expect(extractLink('pin.it/abc123 nice')).toBe('https://pin.it/abc123')
  })

  // What Douyin's Share button copies: the landing page tells people to paste all of it.
  it('finds the link in the text Douyin copies', () => {
    expect(
      extractLink('7.43 复制打开抖音，看看【小明的作品】周末去爬山 # 风景 https://v.douyin.com/-4rLvX-_n9I/ q@R.kc 08/12 '),
    ).toBe('https://v.douyin.com/-4rLvX-_n9I/')
  })

  it('returns null for plain text', () => {
    expect(extractLink('hello world')).toBeNull()
    expect(extractLink('it works. really')).toBeNull()
    expect(extractLink('')).toBeNull()
  })

  it('makes shared text a valid input where it was unknown before', () => {
    expect(detectPlatform('Look at this https://x.com/a/status/123')).toBe('unknown')
    expect(detectPlatform(extractLink('Look at this https://x.com/a/status/123')!)).toBe(
      'twitter',
    )
  })
})

describe('detectPlatform: Snapchat share links', () => {
  it('knows the @user/spotlight link the Snapchat app shares', () => {
    // 2026-11-10: every such link was labelled "generic", so Snapchat's own
    // failures were counted under the generic catch-all.
    expect(
      detectPlatform(
        'https://www.snapchat.com/@rominagafur/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYYmR4a2pyY3NtAZbAPRICAZbAPQI3AAAAAQ',
      ),
    ).toBe('snapchat')
    expect(detectPlatform('https://www.snapchat.com/spotlight/W7_abc')).toBe('snapchat')
    expect(
      detectPlatform('https://www.snapchat.com/@someone/W7_EDlXWTBiXAEEniNoMPwAAYcnV3cW1obG5lAaIS6HPkAaIS6HPJAAAAAA'),
    ).toBe('snapchat')
  })
})

// PostHog 2026-11-20: both shapes fell through to the generic Cobalt path and
// failed as "unsupported", skipping the extractors built for them.
describe('detectPlatform: share-sheet shapes that were landing in generic', () => {
  it('reads the letterless Facebook /share/<code> as Facebook', () => {
    expect(detectPlatform('https://www.facebook.com/share/1AbCdEfGh/')).toBe('facebook')
    expect(detectPlatform('https://www.facebook.com/share/1AbCdEfGh/?mibextid=wwXIfr')).toBe('facebook')
    expect(detectPlatform('https://www.facebook.com/share/')).toBe('generic')
  })

  it('reads a TikTok photo carousel as TikTok, with its id', () => {
    const url = 'https://www.tiktok.com/@someone/photo/7311111111111111111?_r=1'
    expect(detectPlatform(url)).toBe('tiktok')
    expect(parseVideoId(url)).toBe('7311111111111111111')
  })
  it('takes the first of several links pasted run together', () => {
    const a = 'https://www.tiktok.com/t/ZSaaaaaaa'
    const b = 'https://www.tiktok.com/t/ZSbbbbbbb'
    const c = 'https://vt.tiktok.com/ZScccccccc'
    expect(extractLink(`${a}${b}${c}`)).toBe(a)
    expect(extractLink(`${a}/${b}/${c}/`)).toBe(`${a}/`)
  })

  it('does not split a link that carries another link in its query', () => {
    const link = 'https://www.facebook.com/login/?next=https://www.facebook.com/reel/123'
    expect(extractLink(link)).toBe(link)
  })
})

describe('invisible direction marks', () => {
  it('are not part of the link a right-to-left chat copied', () => {
    expect(extractLink('\u200fhttps://www.instagram.com/reel/DAbc123xyz/\u200f')).toBe(
      'https://www.instagram.com/reel/DAbc123xyz/',
    )
    expect(extractLink('شاهد \u202bhttps://x.com/u/status/1\u202c، رائع')).toBe('https://x.com/u/status/1')
  })
})

describe('linkTokens', () => {
  it('splits links pasted with no space between them', () => {
    expect(linkTokens('https://a.com/xhttps://b.com/y http://c.com/z')).toEqual([
      'https://a.com/x',
      'https://b.com/y',
      'http://c.com/z',
    ])
  })
})

describe('author-less TikTok photo links', () => {
  it('is TikTok, as a /t/ short link lands on it', () => {
    expect(detectPlatform('https://www.tiktok.com/@/photo/7584709238878915858?_r=1')).toBe('tiktok')
    expect(parseVideoId('https://www.tiktok.com/@/photo/7584709238878915858')).toBe('7584709238878915858')
    // A short link can land on a video with no author too; that one was read as "any other site".
    expect(detectPlatform('https://www.tiktok.com/@/video/6718335390845095173')).toBe('tiktok')
  })
})

describe('extractLink — redirect wrappers', () => {
  it('unwraps a Google search result link', () => {
    expect(
      extractLink(
        'https://www.google.com/url?sa=t&url=https%3A%2F%2Fwww.tiktok.com%2F%40a%2Fvideo%2F123&gsessionid=x',
      ),
    ).toBe('https://www.tiktok.com/@a/video/123')
  })

  it('unwraps Facebook, Instagram and YouTube outbound links', () => {
    expect(extractLink('https://l.facebook.com/l.php?u=https%3A%2F%2Fx.com%2Fa%2Fstatus%2F1&h=AT0')).toBe(
      'https://x.com/a/status/1',
    )
    expect(extractLink('https://l.instagram.com/?u=https%3A%2F%2Fyoutu.be%2Fabc&e=1')).toBe('https://youtu.be/abc')
    expect(
      extractLink('https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fvimeo.com%2F42'),
    ).toBe('https://vimeo.com/42')
  })

  // posthog-watch #83: `www|/*?url&gsessionid` reached the generic extractor as a
  // google.com link. A copied address bar drops the scheme, and `new URL` threw.
  it('unwraps a wrapper pasted without its scheme, and a target without one', () => {
    expect(extractLink('www.google.com/url?url=https%3A%2F%2Fwww.tiktok.com%2F%40a%2Fvideo%2F123&gsessionid=x')).toBe(
      'https://www.tiktok.com/@a/video/123',
    )
    expect(extractLink('l.facebook.com/l.php?u=https%3A%2F%2Fx.com%2Fa%2Fstatus%2F1')).toBe('https://x.com/a/status/1')
    expect(extractLink('https://www.google.com/url?url=www.instagram.com%2Freel%2FABC%2F')).toBe(
      'https://www.instagram.com/reel/ABC/',
    )
  })

  // posthog-watch #83 again: the shape key is `www|/*?url`, any path, not just /url.
  it('unwraps a Google link on any path, by url or q', () => {
    const ig = 'https://www.instagram.com/reel/ABC/'
    const enc = encodeURIComponent(ig)
    expect(extractLink(`https://www.google.com/imgres?url=${enc}&w=1`)).toBe(ig)
    expect(extractLink(`https://www.google.com/amp/s/x?url=${enc}`)).toBe(ig)
    expect(extractLink(`www.google.com/search?q=${enc}`)).toBe(ig)
    expect(extractLink(`https://www.google.com/url?q=${enc}&sa=U`)).toBe(ig)
    expect(extractLink(`https://www.google.co.uk/x/y?url=${encodeURIComponent('https://www.tiktok.com/@a/video/1')}`)).toBe(
      'https://www.tiktok.com/@a/video/1',
    )
  })

  it('finds a link with no scheme inside the shared text of a Google wrapper', () => {
    const text = encodeURIComponent('Watch this www.instagram.com/reel/ABC/')
    expect(extractLink(`https://www.google.com/url?url=${text}&gsessionid=x`)).toBe('https://www.instagram.com/reel/ABC/')
  })

  // posthog-watch #73, 2026-12-07: `www|/*?url&gsessionid` (Google app on iOS)
  // still reached `generic` as google.com after the any-path fix, so its `url`
  // value is not a plain http(s) link once decoded: encoded twice, or a Google
  // wrapper inside a Google wrapper.
  it('unwraps a target encoded twice, and a wrapper inside a wrapper', () => {
    const ig = 'https://www.instagram.com/reel/ABC/'
    const twice = encodeURIComponent(encodeURIComponent(ig))
    expect(extractLink(`https://www.google.com/url?url=${twice}&gsessionid=x`)).toBe(ig)
    const inner = `https://www.google.com/url?q=${encodeURIComponent(ig)}&sa=U`
    expect(extractLink(`https://www.google.com/url?url=${encodeURIComponent(inner)}&gsessionid=x`)).toBe(ig)
  })

  // 2026-12: the `url` value was words around a link, which is no URL as a whole.
  it('takes the link out of a wrapper that holds shared text', () => {
    const text = encodeURIComponent('Look at this https://www.instagram.com/reel/ABC/ so good')
    expect(extractLink(`https://www.google.nl/?url=${text}&gsessionid=x`)).toBe('https://www.instagram.com/reel/ABC/')
  })

  it('opens the page Reddit puts around a picture', () => {
    const pic = 'https://i.redd.it/abc123.jpg'
    expect(extractLink(`https://www.reddit.com/media?url=${encodeURIComponent(pic)}`)).toBe(pic)
  })

  it('names what a Google wrapper held when it could not be unwrapped', () => {
    expect(wrapperMiss('https://www.google.com/url?url=%2Fsearch%3Fq%3Dx&gsessionid=x')).toBe('relative')
    expect(wrapperMiss('https://www.google.com/url?url=intent%3A%2F%2Fx&gsessionid=x')).toBe('scheme:intent')
    expect(wrapperMiss('https://www.google.com/url?url=&gsessionid=x')).toBe('empty')
    expect(wrapperMiss('https://www.google.com/url?url=cats')).toBe('text')
    expect(wrapperMiss('https://www.instagram.com/reel/ABC/')).toBeUndefined()
    expect(wrapperMiss('https://www.google.com/maps')).toBeUndefined()
  })

  it('keeps a Google link with no wrapped web link as it was', () => {
    expect(extractLink('https://www.google.com/search?q=cats')).toBe('https://www.google.com/search?q=cats')
    expect(extractLink('https://www.google.com/maps')).toBe('https://www.google.com/maps')
  })

  it('keeps a wrapper whose target is not a web link, and ordinary query links', () => {
    expect(extractLink('https://www.google.com/url?url=javascript%3Aalert(1)')).toBe(
      'https://www.google.com/url?url=javascript%3Aalert(1)',
    )
    expect(extractLink('https://www.youtube.com/watch?v=abc&url=https%3A%2F%2Fx.com')).toBe(
      'https://www.youtube.com/watch?v=abc&url=https%3A%2F%2Fx.com',
    )
  })
})

// 2026-12-21, production: the share sentence arrived with its spaces gone, TikTok
// answered the longer path with its home page, and a live video read as expired.
describe('share text glued to a TikTok short code', () => {
  it.each([
    ['https://vm.tiktok.com/ZSGabc12/تتممشاركةهذاالمنشورعبرTikTok', 'https://vm.tiktok.com/ZSGabc12/'],
    ['https://vm.tiktok.com/ZSGabc12/PostinganinidibagikanviaTikTok', 'https://vm.tiktok.com/ZSGabc12/'],
    ['https://vt.tiktok.com/ZSGabc12تتممشاركة', 'https://vt.tiktok.com/ZSGabc12'],
    ['https://www.tiktok.com/t/ZSGabc12/shared', 'https://www.tiktok.com/t/ZSGabc12/'],
    // TikTok Lite's own host for the same codes: it failed as "unsupported" (2026-12-31).
    ['https://lite.tiktok.com/t/ZSGabc12', 'https://www.tiktok.com/t/ZSGabc12'],
    ['https://lite.tiktok.com/t/ZSGabc12/shared', 'https://www.tiktok.com/t/ZSGabc12/'],
  ])('%s', (pasted, link) => {
    expect(extractLink(pasted)).toBe(link)
    expect(linkTokens(pasted)).toEqual([link])
  })

  it.each([
    'https://vm.tiktok.com/ZSGabc12/',
    'https://vt.tiktok.com/ZS9a4c2XYHUye-Ug14r/?k=1',
    'https://www.tiktok.com/@a/video/123?_r=1',
    'https://example.com/t/abc/مقال',
  ])('leaves %s alone', (link) => {
    expect(extractLink(link)).toBe(link)
  })
})

/**
 * A recognised link typed without its scheme came back as typed, and then
 * everything that opens it (`new URL`, the redirect walk) threw "Invalid URL"
 * (Worker logs, 3 events in 3 days to 2026-12-23).
 */
describe('a link pasted without https://', () => {
  it.each([
    'vm.tiktok.com/ZMabcdefg/',
    'www.instagram.com/share/BAbCdEfGh12',
    'www.threads.com/@someone/post/Dc1j54Rmhw4',
    'www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAY',
  ])('comes back openable: %s', (typed) => {
    expect(extractLink(typed)).toBe(`https://${typed}`)
  })
})

/** What Twitch's app shares for a VOD. It fell to the generic resolver as an unknown page (2026-12-23). */
describe('a Twitch VOD shared from the app', () => {
  it('becomes the /videos/ link every extractor knows', () => {
    const link = extractLink('https://www.twitch.tv/some_channel/v/2331234567?sr=a')!
    expect(link).toBe('https://www.twitch.tv/videos/2331234567?sr=a')
    expect(detectPlatform(link)).toBe('twitch')
    expect(extractLink('https://www.twitch.tv/some_channel/video/2331234567')).toBe(
      'https://www.twitch.tv/videos/2331234567',
    )
  })

  it('leaves clips and channels alone', () => {
    for (const link of ['https://www.twitch.tv/some_channel/clip/HappyPanda-x1', 'https://www.twitch.tv/some_channel'])
      expect(extractLink(link)).toBe(link)
  })
})

describe('a Vimeo video by a longer road', () => {
  it.each([
    ['https://vimeo.com/channels/staffpicks/76979871?autoplay=1', 'https://vimeo.com/76979871'],
    ['vimeo.com/groups/motion/videos/76979871', 'https://vimeo.com/76979871'],
    ['https://vimeo.com/showcase/3253534/video/76979871', 'https://vimeo.com/76979871'],
    ['https://www.vimeo.com/album/3253534/video/76979871/', 'https://vimeo.com/76979871'],
    // The key of an unlisted video stays; the one in a review link is for that page only.
    ['https://vimeo.com/manage/videos/76979871/0a1b2c3d4e', 'https://vimeo.com/76979871/0a1b2c3d4e'],
    ['https://vimeo.com/someone/review/76979871/0a1b2c3d4e', 'https://vimeo.com/76979871'],
  ])('%s', (pasted, link) => {
    expect(extractLink(pasted)).toBe(link)
    expect(detectPlatform(link)).toBe('vimeo')
  })

  it.each(['https://vimeo.com/channels/staffpicks', 'https://vimeo.com/showcase/3253534', 'https://vimeo.com/76979871/0a1b2c3d4e'])(
    'leaves %s alone',
    (pasted) => expect(extractLink(pasted)).toBe(pasted),
  )
})
