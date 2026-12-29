import { describe, expect, it } from 'vitest'
import { linkAdvice } from './linkAdvice'

/**
 * The rule that matters most is the negative one. A false positive here refuses
 * a real post before a single request is made, which is far worse than letting
 * the occasional profile through to the old generic error — so every shape this
 * claims has to be one that cannot possibly be a post.
 */
describe('links that are not a post', () => {
  it.each([
    ['Instagram profile', 'https://www.instagram.com/nasa/', 'profile'],
    ['TikTok profile', 'https://www.tiktok.com/@nasa', 'profile'],
    ['YouTube handle', 'https://www.youtube.com/@NASA', 'profile'],
    ['YouTube channel id', 'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ', 'profile'],
    ['YouTube community post', 'https://www.youtube.com/post/UgkxAbCdEfGhIjKlMnOpQrStUvWxYz012345?si=abc', 'post'],
    ['X profile', 'https://x.com/NASA', 'profile'],
    ['Threads profile', 'https://www.threads.net/@zuck', 'profile'],
    ['Facebook page', 'https://www.facebook.com/NASA', 'profile'],
    ['Snapchat add-friend link', 'https://www.snapchat.com/add/djkhaled305', 'profile'],
    ['Snapchat profile', 'https://www.snapchat.com/u/djkhaled305', 'profile'],
    ['Snapchat @ profile', 'https://www.snapchat.com/@djkhaled305', 'profile'],
    ['Dailymotion channel', 'https://www.dailymotion.com/user/nasa', 'profile'],
    // 15 failures by 9 people in 45 days to 2026-12-27, told only "could not download".
    ['Twitch stream', 'https://www.twitch.tv/videos/1234567890', 'post'],
    ['Twitch stream, app link', 'https://www.twitch.tv/nasa/v/1234567890?sr=a', 'post'],
    // Read as a reel whose code was "audio", 3 times on 2026-12-25.
    ['Instagram sound', 'https://www.instagram.com/reels/audio/1234567890123456/', 'sound'],
    // 26 people in 14 days to 2026-12-29 waited for a request that could only say no.
    ['Telegram private channel', 'https://t.me/c/1234567890/55', 'other'],
    // posthog-watch #73: the Google app's share link, holding words and no address.
    ['Google link with no post', 'https://www.google.com/url?url=funny%20cats&gsessionid=x', 'other'],
    ['Vimeo showcase', 'https://vimeo.com/showcase/3253534', 'other'],
    ['Google Drive file', 'https://drive.google.com/file/d/1AbC/view?usp=sharing', 'other'],
    ['Instagram home', 'https://www.instagram.com/', 'home'],
    ['TikTok home', 'https://www.tiktok.com', 'home'],
    // Everything below failed for real visitors in the 30 days to 2026-12-27.
    ['Facebook Reels tab', 'https://www.facebook.com/NASA/reels/', 'profile'],
    ['Facebook numeric profile', 'https://www.facebook.com/profile.php?id=100064000000000&sk=reels_tab', 'profile'],
    ['YouTube Mix', 'https://youtube.com/playlist?list=RDdQw4w9WgXcQ&playnext=1&si=abc', 'other'],
    ['YouTube search', 'https://www.youtube.com/results?search_query=nasa', 'other'],
    ['Google search', 'https://www.google.com/search?q=nasa+video&oq=nasa', 'other'],
    ['X search', 'https://x.com/search?q=nasa&src=typed_query', 'other'],
    ['X broadcast', 'https://x.com/i/broadcasts/1YqKDqDXVAbKV', 'post'],
    ['TikTok topic', 'https://www.tiktok.com/discover/nasa-launch', 'other'],
    ['TikTok sound', 'https://www.tiktok.com/music/original-sound-7000000000000000000', 'sound'],
    ['TikTok file address', 'https://v19-webapp-prime.tiktok.com/video/tos/alisg/abc/def/?a=1988&bti=x&bt=1', 'other'],
    ['TikTok file address, by region', 'https://v16-webapp-prime.us.tiktok.com/video/tos/useast5/abc/def/?a=1988', 'other'],
    ['Maps short link', 'https://maps.app.goo.gl/AbCdEf123456?g_st=ac', 'other'],
    ['Maps place', 'https://www.google.com/maps/place/Cairo', 'other'],
    ['our own front page', 'https://www.socialdownloader.space/', 'home'],
    ['our own page for a platform', 'https://www.socialdownloader.space/ar/tiktok-downloader?utm_source=x', 'home'],
    ['a profile behind a Google redirect', 'https://www.google.com/url?q=https://www.instagram.com/nasa/', 'profile'],
  ])('%s', (_label, url, kind) => {
    expect(linkAdvice(url)?.kind).toBe(kind)
  })

  /** The importer can expand these, so they get an answer, not a redirect. */
  it.each([
    ['YouTube playlist', 'https://www.youtube.com/playlist?list=PLiuUQ9asub3TaJXKmZ0Y6h_2gtLGXcxUY'],
    ['subreddit', 'https://www.reddit.com/r/oddlysatisfying/'],
    ['reddit user', 'https://www.reddit.com/user/spez/submitted'],
    ['Pinterest board', 'https://www.pinterest.com/nasa/space-photos/'],
  ])('%s is a collection', (_label, url) => {
    expect(linkAdvice(url)?.kind).toBe('collection')
  })

  it('names the thing it found', () => {
    expect(linkAdvice('https://www.instagram.com/nasa/')?.title).toContain(
      'Instagram profile',
    )
    expect(
      linkAdvice(
        'https://www.youtube.com/playlist?list=PLiuUQ9asub3TaJXKmZ0Y6h_2gtLGXcxUY',
      )?.title,
    ).toContain('playlist')
    // Google keeps the place in the same `q` a wrapper keeps its link in.
    expect(linkAdvice('https://www.google.com/maps?q=cairo')?.title).toContain('Google Maps')
  })
})

describe('links it must leave alone', () => {
  it.each([
    ['Instagram post', 'https://www.instagram.com/p/CmUv48DLvxd/'],
    ['Dailymotion video', 'https://www.dailymotion.com/video/x8abcde'],
    ['Instagram reel', 'https://www.instagram.com/reel/DKcalTzoftf/'],
    ['Instagram reel whose code starts with audio', 'https://www.instagram.com/reels/audioTzoftf/'],
    ['Instagram reel under a handle', 'https://www.instagram.com/nasa/reel/DKcalTzoftf/'],
    ['Instagram story', 'https://www.instagram.com/stories/nasa/3212345/'],
    ['TikTok video', 'https://www.tiktok.com/@scout2015/video/6718335390845095173'],
    ['YouTube watch', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['YouTube short', 'https://www.youtube.com/shorts/abc123'],
    ['X status', 'https://x.com/NASA/status/2094078415376658588'],
    ['Facebook reel', 'https://www.facebook.com/reel/1536569814605331/'],
    ['Facebook watch', 'https://www.facebook.com/watch/?v=1536569814605331'],
    ['Facebook watch, mobile', 'https://m.facebook.com/watch?v=1536569814605331&ref=share'],
    ['Facebook photo', 'https://www.facebook.com/photo/?fbid=1536569814605331&set=a.1'],
    ['Pinterest pin', 'https://www.pinterest.com/pin/214343263495052387/'],
    ['Snapchat spotlight', 'https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYZmJ5'],
    ['Snapchat spotlight under a handle', 'https://www.snapchat.com/@djkhaled305/spotlight/W7_EDlXWTBiX'],
    ['Snapchat short link', 'https://www.snapchat.com/t/AbCdEf12'],
    ['reddit permalink', 'https://www.reddit.com/r/oddlysatisfying/comments/1vhp8n5/x/'],
    ['Twitch clip', 'https://clips.twitch.tv/IncredulousAbstemiousFennelImGlitch'],
    ['a long-tail site', 'https://example.com/videos/12345'],
    ['our own link with a post in it', 'https://www.socialdownloader.space/?url=https%3A%2F%2Fwww.instagram.com%2Fp%2FCmUv48DLvxd%2F'],
    ['a post inside a Google search', 'https://www.google.com/search?q=https://www.instagram.com/p/CmUv48DLvxd/'],
    ['a picture opened from Google Images', 'https://www.google.com/imgres?q=nasa&imgurl=https%3A%2F%2Fexample.com%2Fa.jpg&imgrefurl=https%3A%2F%2Fexample.com%2F'],
    ['another Google short link', 'https://photos.app.goo.gl/AbCdEf123456'],
    ['Facebook video by a page', 'https://www.facebook.com/NASA/videos/1536569814605331/'],
    ['TikTok video', 'https://www.tiktok.com/@nasa/video/7000000000000000000?is_from_webapp=1'],
    ['TikTok short link', 'https://vt.tiktok.com/ZSabc1234/'],
    ['a video inside a YouTube playlist', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLiuUQ9asub3TaJXKmZ0Y6h_2gtLGXcxUY&index=2'],
    ['a short link to a video inside a playlist', 'https://youtu.be/dQw4w9WgXcQ?list=PLiuUQ9asub3TaJXKmZ0Y6h_2gtLGXcxUY'],
    ['a Vimeo player address', 'https://player.vimeo.com/video/76979871?h=0a1b2c3d4e'],
    ['a video inside a Vimeo channel', 'https://vimeo.com/channels/staffpicks/76979871'],
    ['a video inside a Vimeo showcase', 'https://vimeo.com/showcase/3253534/video/76979871'],
    ['a video inside a YouTube Mix', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ'],
  ])('%s resolves normally', (_label, url) => {
    expect(linkAdvice(url)).toBeNull()
  })

  /**
   * One path segment is a profile on Instagram and a *video* on Vimeo and
   * youtu.be, which is why each platform is matched on its own shape rather
   * than by a shared segment count.
   */
  it.each([
    ['vimeo video', 'https://vimeo.com/76979871'],
    ['youtu.be short link', 'https://youtu.be/dQw4w9WgXcQ'],
  ])('%s is a video, not a profile', (_label, url) => {
    expect(linkAdvice(url)).toBeNull()
  })

  it('says nothing about text that is not a URL', () => {
    expect(linkAdvice('hello world')).toBeNull()
    expect(linkAdvice('')).toBeNull()
    expect(linkAdvice('   ')).toBeNull()
  })

  /** An unknown host's front page is not ours to have an opinion about. */
  it('leaves an unknown site’s home page alone', () => {
    expect(linkAdvice('https://example.com/')).toBeNull()
  })
})
