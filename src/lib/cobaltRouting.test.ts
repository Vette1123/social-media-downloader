import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  Downloader,
  publicCobaltServes,
  resetCobaltCooldown,
  resetCobaltMiss,
} from './downloader'

/**
 * Which cobalt instances a resolve is allowed to spend a subrequest on.
 *
 * Both rules here exist for CPU, not correctness: on Workers every subrequest
 * is billed to the 10 ms budget, a refusal costs the same handshake as an
 * answer, and each attempt is retried twice before the loop moves on.
 */

type PrivateDownloader = {
  tryCobaltInstances(url: string): Promise<unknown>
}

const GENERIC = 'https://example.com/watch/123'
const SUPPORTED = 'https://www.tiktok.com/@someone/video/7000000000000000000'

let calls: string[]

/** A cobalt answer per instance, keyed by the host in the request URL. */
function stubCobalt(byHost: Record<string, () => Response>) {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | Request) => {
      const url = typeof input === 'string' ? input : input.url
      calls.push(url)
      const host = new URL(url).host
      const responder = byHost[host]
      if (!responder) throw new Error(`unexpected request to ${url}`)
      return responder()
    }),
  )
}

const tunnel = () =>
  new Response(
    JSON.stringify({ status: 'tunnel', url: 'https://cdn.test/f.mp4', filename: 'f.mp4' }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
const serverError = () =>
  new Response('upstream is unwell', { status: 530 })

const resolve = (url: string) =>
  (new Downloader({}) as unknown as PrivateDownloader).tryCobaltInstances(url)

beforeEach(() => {
  resetCobaltCooldown()
  resetCobaltMiss()
  delete process.env.COBALT_API_URL
})

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.COBALT_API_URL
})

it('knows which hosts the public instances serve', () => {
  for (const url of [
    'https://www.tiktok.com/@a/video/1',
    'https://vm.tiktok.com/ZMabc/',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://x.com/a/status/1',
    'https://www.pinterest.co.uk/pin/1/',
    'https://soundcloud.com/a/b',
  ]) {
    expect(publicCobaltServes(url), url).toBe(true)
  }

  for (const url of [
    'https://example.com/watch/123',
    'https://www.socialdownloader.space/',
    'not a url',
    'https://notyoutube.com/watch',
  ]) {
    expect(publicCobaltServes(url), url).toBe(false)
  }
})

it('spends no subrequest on a public instance for a host it does not serve', async () => {
  stubCobalt({})

  await expect(resolve(GENERIC)).resolves.toBeNull()
  expect(calls).toEqual([])
})

it('still tries a self-hosted instance for that same host', async () => {
  process.env.COBALT_API_URL = 'https://mine.test/'
  stubCobalt({ 'mine.test': tunnel })

  await expect(resolve(GENERIC)).resolves.toMatchObject({
    downloadUrl: 'https://cdn.test/f.mp4',
  })
  expect(calls).toEqual(['https://mine.test/'])
})

it('still asks the public instances for a host they do serve', async () => {
  stubCobalt({
    'co.otomir23.me': tunnel,
  })

  await expect(resolve(SUPPORTED)).resolves.toMatchObject({
    downloadUrl: 'https://cdn.test/f.mp4',
  })
  expect(calls).toEqual(['https://co.otomir23.me/'])
})

it('leaves an instance alone after it fails transiently', async () => {
  process.env.COBALT_API_URL = 'https://sick.test/ https://well.test/'
  stubCobalt({ 'sick.test': serverError, 'well.test': tunnel })

  await resolve(GENERIC)
  // Three attempts at the sick one (the retry policy), then the healthy one.
  expect(calls.filter((c) => c.includes('sick.test'))).toHaveLength(3)

  calls.length = 0
  await resolve(GENERIC)
  expect(calls).toEqual(['https://well.test/'])
})

it('tries every instance again rather than failing on the memo alone', async () => {
  process.env.COBALT_API_URL = 'https://sick.test/'
  stubCobalt({ 'sick.test': serverError })

  await resolve(GENERIC)
  calls.length = 0

  // The only instance there is has just failed. Skipping it here would turn a
  // five-minute memo into a five-minute outage.
  await resolve(GENERIC)
  expect(calls.length).toBeGreaterThan(0)
})

/**
 * Measured 2026-12-12: an Instagram resolve that failed spent p50 3.7 s on
 * two public instances answering 400, and the app's silent second run asked
 * both again half a second later. Cobalt's answer about a link does not
 * change in two minutes; the instance's own trouble might.
 */
const IG = 'https://www.instagram.com/reel/AbCdEfGhIjK/'
const refusal = (code: string) => () =>
  new Response(JSON.stringify({ status: 'error', error: { code } }), {
    status: 400,
    headers: { 'content-type': 'application/json' },
  })

it('does not ask again about a link every instance refused', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  stubCobalt({
    'co.otomir23.me': refusal('error.api.content.post.private'),
    'rue-cobalt.xenon.zone': refusal('error.api.fetch.empty'),
  })

  await expect(resolve(IG)).resolves.toBeNull()
  expect(calls).toHaveLength(2)
  // The reason is in the log, not just "status code 400".
  expect(String(warn.mock.calls.flat())).toContain('error.api.content.post.private')

  calls.length = 0
  await expect(resolve(IG)).resolves.toBeNull()
  expect(calls).toEqual([])
  warn.mockRestore()
})

// The memo above is per isolate, and in production the second run lands on
// another one (2026-12-12: zero skips logged after deploy). So the refusal is
// also reported on the downloader, for /api/download to hand to the browser.
it('reports that every instance refused, so the second run can skip them', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  stubCobalt({
    'co.otomir23.me': refusal('error.api.content.post.private'),
    'rue-cobalt.xenon.zone': refusal('error.api.fetch.empty'),
  })
  const refused = new Downloader({})
  await (refused as unknown as PrivateDownloader).tryCobaltInstances(IG)
  expect(refused.cobaltRefusedAll).toBe(true)

  resetCobaltMiss()
  stubCobalt({
    'co.otomir23.me': refusal('error.api.content.post.private'),
    'rue-cobalt.xenon.zone': refusal('error.api.fetch.fail'),
  })
  const unwell = new Downloader({})
  await (unwell as unknown as PrivateDownloader).tryCobaltInstances(IG)
  expect(unwell.cobaltRefusedAll).toBe(false)
})

it('asks no instance on a second run told they all refused', async () => {
  stubCobalt({})
  const second = new Downloader({ skipCobalt: true })
  await expect(
    (second as unknown as PrivateDownloader).tryCobaltInstances(IG),
  ).resolves.toBeNull()
  expect(calls).toEqual([])
})

it('asks again when an instance failed for its own reasons', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  stubCobalt({
    'co.otomir23.me': refusal('error.api.content.post.private'),
    'rue-cobalt.xenon.zone': refusal('error.api.fetch.fail'),
  })

  await resolve(IG)
  calls.length = 0
  await resolve(IG)
  expect(calls).toHaveLength(2)
})

it('moves on from a stalled instance instead of retrying it', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | Request) => {
      const url = typeof input === 'string' ? input : input.url
      calls.push(url)
      if (url.includes('otomir23')) {
        throw new DOMException('signal timed out', 'TimeoutError')
      }
      return tunnel()
    }),
  )

  await expect(resolve(IG)).resolves.toMatchObject({ downloadUrl: 'https://cdn.test/f.mp4' })
  expect(calls).toEqual(['https://co.otomir23.me/', 'https://rue-cobalt.xenon.zone/'])
})
