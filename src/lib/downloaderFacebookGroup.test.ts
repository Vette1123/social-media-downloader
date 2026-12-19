import { afterEach, describe, expect, it, vi } from 'vitest'
import { Downloader, facebookGroupPostUrl, facebookGroupVideoId } from './downloader'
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

function resolve(url: string, page: string) {
  const asked: string[] = []
  const d = new Downloader() as unknown as Record<string, unknown>
  for (const name of ['tryFacebookScrape', 'tryCobaltInstances', 'tryFacebookSession']) {
    d[name] = vi.fn().mockResolvedValue(null)
  }
  vi.spyOn(http, 'get').mockImplementation(async (target: string) => {
    asked.push(target)
    if (!target.includes('/plugins/video.php')) return { status: 200, data: page, headers: new Headers() } as never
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

  it('asks nothing extra for a link that is not a group post', async () => {
    const { run, asked } = resolve(`https://www.facebook.com/watch/?v=${VIDEO}`, PAGE)
    await run
    expect(asked).toHaveLength(1)
  })

  it('reads the id when the video has no HD file', () => {
    expect(facebookGroupVideoId(`"browser_native_hd_url":null,"id":"${VIDEO}"`)).toBe(VIDEO)
    expect(facebookGroupVideoId('<html></html>')).toBe('')
  })

  it('knows both permalink shapes and nothing else', () => {
    expect(facebookGroupPostUrl('https://m.facebook.com/groups/a.b/permalink/12?x=1')).toBe(
      'https://www.facebook.com/groups/a.b/posts/12/',
    )
    expect(facebookGroupPostUrl('https://www.facebook.com/groups/a.b/')).toBe('')
    expect(facebookGroupPostUrl('https://evil.test/?u=facebook.com/groups/a/posts/1')).toBe('')
  })
})
