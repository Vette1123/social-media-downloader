/**
 * The site's own build with its API answered here, for checking what happens to
 * files. Shared by `pnpm batch:flow` (Chrome) and `pnpm batch:ios` (Safari).
 */
import { createServer } from 'node:http'

export const SLOW_MS = 4000

export const LINKS = Array.from({ length: 8 }, (_, i) => `https://x.com/creator/status/185000000000000000${i}`)
export const BROKEN = LINKS[2]
export const PHOTO = LINKS[5]
export const SLOW = LINKS[7]
export const SINGLE = 'https://x.com/creator/status/1850000000000000099'
export const GONE = [91, 92].map((n) => `https://x.com/creator/status/18500000000000000${n}`)
// The longest reason a row has been seen to carry.
export const GONE_REASON = 'Could not download this dailymotion content. The post may be private, region-locked, unavailable, or not supported by our extractor.'
export const idOf = (url) => url.slice(-2)
export const state = { brokenNow: true }

export const MP4 = Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42', 'latin1'), Buffer.alloc(200_000)])

function answer(url) {
  const id = idOf(url)
  const metadata = {
    title: `Clip ${id} with a long enough title to run past the edge of a phone`,
    author: 'creator',
    platform: 'twitter',
    thumbnail: '',
  }
  if (url === PHOTO) {
    metadata.images = [1, 2].map((n) => ({ id: `${n}`, url: `/api/image?n=${n}`, thumbnail: '', selected: true }))
    return { success: true, metadata }
  }
  return { success: true, downloadUrl: `/api/video?url=clip${id}`, metadata }
}

async function stub(req, res) {
  const url = new URL(req.url, 'http://x')
  const json = (body, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  if (url.pathname === '/api/auth/refresh') {
    json({ success: true, token: 't', expiresAt: Date.now() + 9e5, pro: true, email: 'a@b.test' })
    return true
  }
  if (url.pathname === '/api/download') {
    let body = ''
    for await (const chunk of req) body += chunk
    const link = JSON.parse(body).url
    if (GONE.includes(link)) json({ success: false, error: GONE_REASON }, 422)
    else json(answer(link))
    return true
  }
  // Cloudflare's own page once the Worker's 100,000 requests a day are spent.
  if (state.capped && ['/api/image', '/api/video'].includes(url.pathname)) {
    res.writeHead(429, { 'content-type': 'text/html' })
    res.end('<!DOCTYPE html><title>Error 1027</title><h1>Error 1027</h1><p>This website has been temporarily rate limited</p>')
    return true
  }
  if (url.pathname === '/api/image') {
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    return true
  }
  if (url.pathname === '/api/video') {
    const id = url.searchParams.get('url').slice(-2)
    if (state.brokenNow && id === idOf(BROKEN)) {
      json({ error: 'upstream' }, 502)
      return true
    }
    const name = url.searchParams.get('dl')
    res.writeHead(200, {
      'content-type': 'video/mp4',
      // In the page the single clip claims to be huge, so the readout shows
      // its longest figures.
      'content-length': !name && id === idOf(SINGLE) ? 1_040_000_000 : MP4.length,
      ...(name ? { 'content-disposition': `attachment; filename="clip-${id}.mp4"` } : {}),
    })
    const slow = id === idOf(SLOW) || id === idOf(SINGLE)
    res.write(MP4.subarray(0, 50_000))
    if (!name && id === idOf(SINGLE)) return true
    setTimeout(() => res.end(MP4.subarray(50_000)), slow ? SLOW_MS : 50)
    return true
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ingest')) {
    json({})
    return true
  }
  return false
}

/** Serve `base` with the stub in front; `extra` may answer first, `inject` joins every page. */
export async function serveStub(base, { port = 0, extra, inject = '' } = {}) {
  const server = createServer(async (req, res) => {
    try {
      if (extra && (await extra(req, res))) return
      if (await stub(req, res)) return
      const upstream = await fetch(base + req.url)
      const type = upstream.headers.get('content-type') ?? 'text/plain'
      res.writeHead(upstream.status, { 'content-type': type })
      res.end(Buffer.concat([Buffer.from(await upstream.arrayBuffer()), Buffer.from(type.includes('text/html') ? inject : '')]))
    } catch (error) {
      res.writeHead(502)
      res.end(String(error))
    }
  })
  await new Promise((ready) => server.listen(port, '127.0.0.1', ready))
  return server
}
