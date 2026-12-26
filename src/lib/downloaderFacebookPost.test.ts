import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureCode } from './analyticsErrors'
import { Downloader, FACEBOOK_SHARE_WALLED, facebookPostUrl, facebookPostVideoId } from './downloader'
import { http } from './httpClient'

/**
 * Issue #69: share links landing on a public group's video ended inconclusive.
 * Measured 2026-12-19 on two live posts: the plugin refuses a group permalink,
 * while the crawler's view of it names the video, which the plugin then serves.
 * The file URLs on that page answer only a crawler, so they are never returned.
 */
const VIDEO = '1905673280601209'
const POST = 'https://www.facebook.com/groups/2473915662816721/posts/3383200645221547/'
const LOOKASIDE = `https:\\/\\/lookaside.fbsbx.com\\/lookaside\\/crawler\\/media\\/?media_id=${VIDEO}`
const PAGE =
  '<meta property="og:title" content="Funny Videos | a clip | Facebook" />' +
  '<meta property="og:description" content="a clip &#x1f64f;" />' +
  `"browser_native_sd_url":"${LOOKASIDE}","browser_native_hd_url":"${LOOKASIDE}","id":"${VIDEO}"}`
const PLUGIN = '{"hd_src":"https:\\/\\/video.example.fbcdn.net\\/clip.mp4?a=1","x":1}'

function resolve(url: string, page: string, status = 200) {
  const asked: string[] = []
  const d = new Downloader() as unknown as Record<string, unknown>
  for (const name of ['tryFacebookScrape', 'tryCobaltInstances', 'tryFacebookSession']) {
    d[name] = vi.fn().mockResolvedValue(null)
  }
  vi.spyOn(http, 'get').mockImplementation(async (target: string) => {
    asked.push(target)
    if (!target.includes('/plugins/video.php')) return { status, data: page, headers: new Headers() } as never
    return { data: target.includes(VIDEO) ? PLUGIN : '<title>Facebook</title>' } as never
  })
  const run = (d as unknown as { downloadFacebook(u: string): Promise<Record<string, unknown>> })
    .downloadFacebook(url)
  return { run, asked }
}

afterEach(() => vi.restoreAllMocks())

describe('a Facebook group post', () => {
  it('resolves its video through the plugin, titled from the post', async () => {
    const { run } = resolve(`${POST}?mibextid=x&rdid=y`, PAGE)
    expect(await run).toMatchObject({
      downloadUrl: 'https://video.example.fbcdn.net/clip.mp4?a=1',
      title: 'a clip 🙏',
    })
  })

  it('still fails for a post with no video', async () => {
    const { run } = resolve(POST, '<meta property="og:title" content="a photo" />')
    await expect(run).rejects.toThrow(/Could not download/)
  })

  // Logged live 2026-12-24 (#69): 200 with not one tag of the post, then every
  // route refused. A public post always carries its tags, so that is the wall.
  it('says a post is for logged-in viewers when its page names nothing', async () => {
    const { run } = resolve(POST, '<title>Facebook</title><div>Log in</div>')
    await expect(run).rejects.toThrow(FACEBOOK_SHARE_WALLED)
    expect(failureCode(FACEBOOK_SHARE_WALLED)).toBe('private')
  })

  it('blames nobody when Facebook answered an error or an empty page', async () => {
    for (const [page, status] of [['<title>Error</title>', 429], ['', 200]] as const) {
      const { run } = resolve(POST, page, status)
      await expect(run).rejects.toThrow(/Could not download/)
      vi.restoreAllMocks()
    }
  })

  it('resolves the same way for a page post and for the app\'s story.php link', async () => {
    for (const link of [
      'https://www.facebook.com/some.page/posts/pfbid02Agg?rdid=y',
      'https://m.facebook.com/story.php?story_fbid=457992036868931&id=100079744151043&mibextid=z',
    ]) {
      const { run, asked } = resolve(link, PAGE)
      expect(await run).toMatchObject({ downloadUrl: 'https://video.example.fbcdn.net/clip.mp4?a=1' })
      // The plugin first, so a permalink it already serves costs nothing new.
      expect(asked[0]).toContain('/plugins/video.php')
      vi.restoreAllMocks()
    }
  })

  it('asks Cobalt for the video a post names when the player refuses it', async () => {
    const d = new Downloader() as unknown as Record<string, unknown>
    const cobalt = vi.fn(async (link: string) =>
      link.includes(`/watch/?v=${VIDEO}`) ? { downloadUrl: 'https://cobalt.example/clip.mp4', title: 'Facebook Video' } : null,
    )
    d.tryCobaltInstances = cobalt
    d.tryFacebookScrape = vi.fn().mockResolvedValue(null)
    vi.spyOn(http, 'get').mockImplementation(async (target: string) =>
      ({ status: 200, data: target.includes('/plugins/video.php') ? '<title>Facebook</title>' : PAGE, headers: new Headers() }) as never)
    const run = d as unknown as { downloadFacebook(u: string): Promise<Record<string, unknown>> }
    expect(await run.downloadFacebook('https://www.facebook.com/some.page/posts/pfbid02Agg')).toMatchObject({
      downloadUrl: 'https://cobalt.example/clip.mp4',
      title: 'a clip 🙏',
    })
  })

  it('asks nothing extra for a link that is not a post', async () => {
    const { run, asked } = resolve(`https://www.facebook.com/watch/?v=${VIDEO}`, PAGE)
    await run
    expect(asked).toHaveLength(1)
  })

  // Seen live 2026-12-22: a page's post answered og:type video.other without the
  // native field a group post carries.
  it('reads the id from the tags of a post Facebook marks as a video', () => {
    const tags = (key: string, value: string, type = 'video.other') =>
      `<head><meta property="og:type" content="${type}" /><meta property="${key}" content="${value}" /></head>`
    for (const [key, value] of [
      ['og:url', `https://www.facebook.com/some.page/videos/a-clip/${VIDEO}/`],
      ['og:url', `https://www.facebook.com/reel/${VIDEO}/`],
      ['og:video', `https://www.facebook.com/watch/?v=${VIDEO}`],
      ['og:image', `https://lookaside.fbsbx.com/lookaside/crawler/media/?media_id=${VIDEO}`],
    ]) {
      expect(facebookPostVideoId(tags(key, value)), key).toBe(VIDEO)
      // The same tags on a photo or a text post name no video.
      expect(facebookPostVideoId(tags(key, value, 'article')), key).toBe('')
    }
    expect(facebookPostVideoId(tags('og:url', 'https://www.facebook.com/some.page/posts/pfbid02Agg'))).toBe('')
  })

  it('reads the id when the video has no HD file', () => {
    expect(facebookPostVideoId(`"browser_native_hd_url":null,"id":"${VIDEO}"`)).toBe(VIDEO)
    expect(facebookPostVideoId('<html></html>')).toBe('')
  })

  it('knows every permalink shape and nothing else', () => {
    expect(facebookPostUrl('https://m.facebook.com/groups/a.b/permalink/12?x=1')).toBe(
      'https://www.facebook.com/groups/a.b/posts/12/',
    )
    expect(facebookPostUrl('https://www.facebook.com/a.b/posts/a-title-slug/123/?x=1')).toBe(
      'https://www.facebook.com/a.b/posts/123/',
    )
    expect(facebookPostUrl('https://m.facebook.com/story.php?story_fbid=12&id=34&rdid=5')).toBe(
      'https://www.facebook.com/permalink.php?story_fbid=12&id=34',
    )
    expect(facebookPostUrl('https://www.facebook.com/permalink.php?story_fbid=pfbid0a1&id=34')).toBe(
      'https://www.facebook.com/permalink.php?story_fbid=pfbid0a1&id=34',
    )
    expect(facebookPostUrl('https://www.facebook.com/story.php?story_fbid=12')).toBe('')
    expect(facebookPostUrl('https://www.facebook.com/story.php?story_fbid=12/../x&id=3')).toBe('')
    expect(facebookPostUrl('https://www.facebook.com/groups/a.b/')).toBe('')
    expect(facebookPostUrl('https://evil.test/?u=facebook.com/groups/a/posts/1')).toBe('')
  })
})
