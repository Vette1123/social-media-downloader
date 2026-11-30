#!/usr/bin/env node
/**
 * `pnpm batch:phone [--to http://127.0.0.1:8787] [--port 8798]`
 *
 * Puts the real Worker (`pnpm preview`) on a USB phone as a supporter, with 8
 * real public links waiting in Recent. Only /api/auth/refresh is answered here;
 * resolving and the files are real. Open http://localhost:8798/__seed on the
 * phone (its own storage, never the live site's), press "Download them all",
 * and count what lands in /sdcard/Download. Every file request is printed with
 * the bytes sent. Stops by itself after 30 minutes.
 */
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const TO = arg('to', 'http://127.0.0.1:8787')
const PORT = Number(arg('port', '8798'))
const LINKS = [
  'https://x.com/NASA/status/2094078415376658588',
  'https://www.instagram.com/reel/DKcalTzoftf/',
  'https://www.tiktok.com/@scout2015/video/6718335390845095173',
  'https://www.facebook.com/reel/1536569814605331/',
  'https://www.reddit.com/r/oddlysatisfying/comments/1vhp8n5/taking_a_walk_in_the_rain/',
  'https://www.instagram.com/p/CmUv48DLvxd/',
  'https://www.dailymotion.com/video/x84sh87',
  'https://vimeo.com/76979871',
]
const SEED = `<script>
localStorage.setItem('smd:history:v1', JSON.stringify(${JSON.stringify(LINKS)}.map((url, i) => ({ url, title: 'Link ' + i, author: '', platform: 'twitter', ts: Date.now() - i }))))
localStorage.setItem('smd_profile', JSON.stringify({ email: 'a@b.test', pro: true }))
document.cookie = 'smd_account=1; path=/'
sessionStorage.clear()
location.replace('/')
</script>`

const server = createServer(async (req, res) => {
  if (req.url === '/__seed') {
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(SEED)
    return
  }
  if (req.url.startsWith('/api/auth/refresh')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ success: true, token: 't', expiresAt: Date.now() + 9e5, pro: true, email: 'a@b.test' }))
    return
  }
  if (req.url.startsWith('/ingest')) {
    res.end()
    return
  }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { host: _h, connection: _c, 'transfer-encoding': _te, 'content-length': _cl, ...headers } = req.headers
    const up = await fetch(TO + req.url, {
      method: req.method,
      headers: { ...headers, ...(headers.origin ? { origin: TO } : {}) },
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      redirect: 'manual',
    })
    const out = Object.fromEntries(up.headers)
    if (up.headers.has('content-encoding')) delete out['content-length']
    delete out['content-encoding']
    res.writeHead(up.status, out)
    let sent = 0
    if (!up.body) return void res.end()
    const body = Readable.fromWeb(up.body)
    body.on('data', (c) => (sent += c.length))
    body.on('error', () => res.destroy())
    if (/^\/api\/(video|image|download)/.test(req.url)) {
      res.on('close', () => {
        const state = res.writableFinished ? 'complete' : 'CUT'
        const t = new URL(req.url, TO)
        console.log(new Date().toISOString().slice(11, 19), t.pathname, up.status, `${sent}/${out['content-length'] ?? '?'}`, state, t.searchParams.get('dl') ?? t.searchParams.get('filename') ?? '')
      })
    }
    body.pipe(res)
  } catch (error) {
    console.log(req.url.slice(0, 80), 'proxy error', error.message)
    res.destroy()
  }
})
server.listen(PORT, '127.0.0.1', () => {
  execFileSync('adb', ['reverse', `tcp:${PORT}`, `tcp:${PORT}`])
  console.log(`open http://localhost:${PORT}/__seed on the phone`)
})
setTimeout(() => process.exit(), 30 * 60_000)
