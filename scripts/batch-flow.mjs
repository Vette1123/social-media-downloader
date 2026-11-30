#!/usr/bin/env node
/**
 * `pnpm batch:flow [--url http://localhost:3000] [--shots <dir>]`
 *
 * Presses "Download them all" as a supporter in real headless Chrome and counts
 * the files that reach the disk. Asserts, in order: every sent link runs even
 * with 20 older links sitting in the box; videos land on disk and photos as one
 * ZIP; each saved link is ticked in Recent; a link whose file is an error page
 * is not ticked and Retry saves it; a file handed over finishes after the tab is
 * closed; the single card's Background button ticks its row; Arabic at 320 px has no sideways scroll.
 *
 * Needs `pnpm cf:build` unless --url. The API is answered here, so it
 * says nothing about extractors. Headless never shows the "download multiple
 * files" prompt.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, launchChrome, wait } from './lib/cdp.mjs'
import { OUT_DIR, serve } from './lib/static-serve.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}
const LIVE = arg('url', '')
if (!LIVE && !existsSync(OUT_DIR)) throw new Error(`no build in ${OUT_DIR}: run pnpm cf:build, or pass --url`)
const site = LIVE ? null : await serve()
const BASE = site ? `http://127.0.0.1:${site.address().port}` : LIVE.replace(/\/$/, '')
const SHOTS = arg('shots', '')
const SLOW_MS = 4000
const LINKS = Array.from({ length: 8 }, (_, i) => `https://x.com/creator/status/185000000000000000${i}`)
const BROKEN = LINKS[2]
const PHOTO = LINKS[5]
const SLOW = LINKS[7]
const SINGLE = 'https://x.com/creator/status/1850000000000000099'
const GONE = [91, 92].map((n) => `https://x.com/creator/status/18500000000000000${n}`)
// The longest reason a row has been seen to carry.
const GONE_REASON = 'Could not download this dailymotion content. The post may be private, region-locked, unavailable, or not supported by our extractor.'
const idOf = (url) => url.slice(-2)
let brokenNow = true

const MP4 = Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42', 'latin1'), Buffer.alloc(200_000)])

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
  if (url.pathname === '/api/image') {
    res.writeHead(200, { 'content-type': 'image/jpeg' })
    res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
    return true
  }
  if (url.pathname === '/api/video') {
    const id = url.searchParams.get('url').slice(-2)
    if (brokenNow && id === idOf(BROKEN)) {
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

const server = createServer(async (req, res) => {
  try {
    if (await stub(req, res)) return
    const upstream = await fetch(BASE + req.url)
    res.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') ?? 'text/plain',
    })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  } catch (error) {
    res.writeHead(502)
    res.end(String(error))
  }
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const ORIGIN = `http://127.0.0.1:${server.address().port}`
const downloads = mkdtempSync(join(tmpdir(), 'batch-flow-'))
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const { child, ws, profile } = await launchChrome()
const cdp = await connect(ws)
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })

let sid
let targetId
async function openPage(width, seed, path = '/') {
  ;({ targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' }))
  ;({ sessionId: sid } = await cdp.send('Target.attachToTarget', { targetId, flatten: true }))
  await cdp.send('Page.enable', {}, sid)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false }, sid)
  if (seed) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: seed }, sid)
  await cdp.send('Page.navigate', { url: ORIGIN + path }, sid)
}
const ev = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sid)
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const until = async (what, probe, ms = 20_000) => {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await probe()
    if (last) return last
    await wait(150)
  }
  if (SHOTS) await shot('failed')
  throw new Error(`timed out: ${what} (last: ${JSON.stringify(last)}; files: ${files().join(', ')})`)
}
const shot = async (name) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sid)
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
}
const files = () => readdirSync(downloads).filter((f) => !f.endsWith('.crdownload'))
const clip = (url) => `clip-${idOf(url)}.mp4`
const press = (text) =>
  ev(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}) && !b.disabled && b.offsetParent); b?.click(); return !!b })()`)
const unsaved = () =>
  ev(`JSON.parse(localStorage.getItem('smd:history:v1')).filter(e => !e.savedAt).map(e => e.url)`)
const rows = () => ev(`[...document.querySelectorAll('li')].map(l => l.innerText.replace(/\\s+/g, ' ')).filter(t => /Sav|Queued|Resolving/.test(t))`)
const check = (what, ok, detail) => {
  if (!ok) throw new Error(`FAILED: ${what}: ${JSON.stringify(detail)}`)
  console.log(`ok   ${what}`)
}

let failed = false
try {
  const history = LINKS.map((url, i) => ({ url, title: `Row ${i}`, author: 'creator', platform: 'twitter', ts: 1000 + i }))
  const old = Array.from({ length: 20 }, (_, i) => `https://x.com/old/status/17000000000000000${10 + i}`)
  await openPage(
    1100,
    `if (location.origin === ${JSON.stringify(ORIGIN)} && !localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1')
      localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))})
      localStorage.setItem('smd_profile', JSON.stringify({ email: 'a@b.test', pro: true }))
      document.cookie = 'smd_account=1; path=/'
      sessionStorage.setItem('smd:batch:draft', ${JSON.stringify(old.join('\n'))})
    }`,
  )
  await until('the Recent button', () => press('Download them all'), 90_000)
  await until('rows on screen', async () => (await rows()).length >= 8)
  // A second press mid-run must not download anything twice.
  await press('Download them all')
  if (SHOTS) {
    await wait(900)
    await shot('running')
  }
  const quick = LINKS.filter((l) => ![BROKEN, PHOTO, SLOW].includes(l))
  await until('the quick videos on disk', () => quick.every((l) => files().includes(clip(l))))
  await until('the photo ZIP on disk', () => files().some((f) => f.endsWith('.zip')))
  await until('the run to end', () => ev(`[...document.querySelectorAll('button')].some(b => b.textContent === 'Start batch')`))
  check('all 8 sent links ran with 20 old links in the box', (await rows()).length >= 8, await rows())
  check('only the link that answered an error page is left', JSON.stringify(await unsaved()) === JSON.stringify([BROKEN]), await unsaved())
  await wait(500)
  if (SHOTS) await shot('one-failed')
  brokenNow = false
  check('Retry is offered for the failed file', await press('Retry failed (1)'), await rows())
  await until('the retried file on disk', () => files().includes(clip(BROKEN)))
  await until('every row ticked', async () => (await unsaved()).length === 0)
  check('nothing was downloaded twice', !files().some((f) => /\(\d\)/.test(f)), files())
  await until('the slow file', () => files().includes(clip(SLOW)))
  console.log('ok   every file is on disk and every row is ticked')
  if (SHOTS) await shot('all-saved')

  // The narrowest phone, right to left: the same run, nothing sticks out.
  await ev(`localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))}); sessionStorage.clear()`)
  await cdp.send('Target.closeTarget', { targetId })
  await openPage(320, '', '/ar')
  await until('the Arabic Recent button', () => press('تنزيل الكل'))
  await until('the Arabic rows ticked', async () => (await unsaved()).length === 0)
  await wait(800)
  if (SHOTS) await shot('ar-320')
  check('Arabic at 320px renders RTL with no sideways scroll', await ev(`document.documentElement.dir === 'rtl' && document.documentElement.scrollWidth <= innerWidth`), 320)
  await wait(SLOW_MS)
  for (const f of files()) rmSync(join(downloads, f), { force: true })

  // A failed row says why, in full, without leaving its card.
  for (const width of [1100, 320]) {
    await ev(`localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history.slice(0, 2).map((row, i) => ({ ...row, url: GONE[i] }))))}); sessionStorage.clear()`)
    await cdp.send('Target.closeTarget', { targetId })
    await openPage(width, '')
    await until('the Recent button', () => press('Download them all'))
    const reasons = `[...document.querySelectorAll('li > span')].filter(e => e.textContent.startsWith('Could not download'))`
    await until('the failed rows', async () => (await ev(`${reasons}.length`)) === 2)
    if (SHOTS) {
      await wait(800)
      await shot(`failed-${width}`)
    }
    check(`a failure reason stays inside its row at ${width}`, await ev(`${reasons}.every(e => { const a = e.getBoundingClientRect(), b = e.parentElement.getBoundingClientRect(); return a.right <= b.right && a.left >= b.left })`), width)
  }

  // The single card: Background ticks the row, and the file outlives the tab.
  for (const width of [1100, 360, 320]) {
    await ev(`localStorage.setItem('smd:history:v1', '[]')`)
    await cdp.send('Target.closeTarget', { targetId })
    await openPage(width, `history.scrollRestoration = 'manual'`)
    rmSync(join(downloads, clip(SINGLE)), { force: true })
    await until('the paste box', () => ev(`!!document.querySelector('input')`))
    await wait(3000)
    await ev(`(() => { const i = document.querySelector('input[type=url],input[type=text],input:not([type])'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(SINGLE)}); i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await until('Download pressed', () => ev(`(() => { const b = document.querySelector('button.btn-grad'); if (!b || b.disabled) return false; b.click(); return true })()`))
    await until('the video button', () => ev(`(() => { const b = document.querySelector('button.xfer:not(:disabled)'); if (!b) return false; b.click(); return true })()`), 15_000)
    const visible = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Background')`
    await until('the Background button', () => ev(`!!${visible}`))
    if (SHOTS) {
      await wait(500)
      await ev(`${visible}.scrollIntoView({ block: 'center' })`)
      await wait(300)
      await shot(`background-${width}`)
    }
    check(`no sideways scroll at ${width}`, await ev(`document.documentElement.scrollWidth <= innerWidth`), width)
    const cut = await ev(`[...${visible}.closest('.xfer-layer').querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth || e.getBoundingClientRect().right > ${visible}.closest('.xfer-layer').getBoundingClientRect().right + 1).map(e => e.textContent)`)
    check(`nothing in the transfer status is cut at ${width}`, cut.length === 0, cut)
    await ev(`${visible}.click()`)
    await until('the Background save ticked in Recent', () => ev(`JSON.parse(localStorage.getItem('smd:history:v1')).some(e => e.url === ${JSON.stringify(SINGLE)} && e.savedAt)`), 3000)
    await wait(1000)
    if (width === 1100) {
      await cdp.send('Target.closeTarget', { targetId })
      await until('the file after the tab closed', () => files().includes(clip(SINGLE)) && statSync(join(downloads, clip(SINGLE))).size === MP4.length)
      console.log('ok   Background ticks the row, and the file finishes after the tab is closed')
      await openPage(width)
      await wait(1500)
    } else {
      console.log(`ok   Background ticks the row at ${width}px`)
    }
  }
} catch (error) {
  failed = true
  console.error(error.message)
} finally {
  cdp.close()
  child.removeAllListeners('exit')
  child.kill()
  site?.close()
  site?.closeAllConnections()
  server.close()
  server.closeAllConnections()
  await wait(800)
  for (const dir of [downloads, profile]) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // Chrome can hold its profile a moment longer; the OS cleans temp.
    }
  }
}
process.exit(failed ? 1 : 0)
