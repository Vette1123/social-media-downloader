#!/usr/bin/env node
/**
 * `pnpm batch:flow [--part free|supporter|limit] [--url http://localhost:3000] [--shots <dir>]`
 *
 * Presses "Download them all" in real headless Chrome and counts the files that
 * reach the disk. A free visitor first: one run a day, told so before the press,
 * nothing lost when the files never arrived, a new run the next day. Then a
 * supporter. Asserts, in order: every sent link runs even
 * with 20 older links sitting in the box; videos land on disk and photos as one
 * ZIP; each saved link is ticked in Recent; a link whose file is an error page
 * is not ticked and Retry saves it; a file handed over finishes after the tab is
 * closed; the single card's Background button ticks its row; Arabic at 320 px has no sideways scroll.
 * Last, our own daily limit spent mid-run: the line that ends the run says so.
 *
 * Needs `pnpm cf:build` unless --url. The API is answered here, so it
 * says nothing about extractors. Headless never shows the "download multiple
 * files" prompt.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BROKEN, GONE, idOf, LINKS, MP4, PHOTO, serveStub, SINGLE, SLOW, SLOW_MS, state } from './lib/batch-stub.mjs'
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
// The two halves share nothing, so they can run side by side.
const PART = arg('part', '')
const AR = JSON.parse(readFileSync('src/content/locales/deep/ar.json', 'utf8'))
const YES_AR = AR['Yes, mark as saved']
const server = await serveStub(BASE)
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
const rows = () => ev(`[...document.querySelectorAll('li')].map(l => l.innerText.replace(/\\s+/g, ' ')).filter(t => /Sav|Sent|Queued|Resolving|Could not/.test(t))`)
const check = (what, ok, detail) => {
  if (!ok) throw new Error(`FAILED: ${what}: ${JSON.stringify(detail)}`)
  console.log(`ok   ${what}`)
}

const history = LINKS.map((url, i) => ({ url, title: `Row ${i}`, author: 'creator', platform: 'twitter', ts: 1000 + i }))
const button = (text) => ev(`[...document.querySelectorAll('button')].some(b => b.textContent.trim() === ${JSON.stringify(text)} && b.offsetParent)`)
/** For `until`: a press before the page is ready does nothing, so press until it opens. */
const openPanel = () => ev(`(() => { document.querySelector('button#batch')?.click(); return !!document.querySelector('textarea.field-sizing-content') })()`)
const offer = () => ev(`!!document.querySelector('[data-pro-cta="nudge_free-run-used"]')`)
const reads = (text) => ev(`!!document.querySelector('main')?.innerText.includes(${JSON.stringify(text)})`)

/** Everyone gets one run of the queue a day (owner, 2026-12-24). */
async function freeVisitor() {
  const reopen = async (width, path) => {
    await cdp.send('Target.closeTarget', { targetId })
    await openPage(width, '', path)
  }
  await openPage(390, `if (location.origin === ${JSON.stringify(ORIGIN)} && !localStorage.getItem('smd:history:v1')) localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))})`)
  await until('the free note beside the Recent button', () => reads('Free once a day'), 90_000)
  check('free: the bar says one run a day', await reads('Up to 50 links at once, free once a day'), 0)
  if (SHOTS) await shot('free-home')
  await press('Download them all')
  await until('the free run to end', offer)
  check('free: the run is spent and Start is gone', !(await button('Start batch')) && (await ev(`!!localStorage.getItem('smd:free-run')`)), 0)
  check('free: the empty box does not invite a paste', (await ev(`document.querySelector('#batch textarea').placeholder`)).startsWith('Today’s free run is used'), 0)
  check('free: Recent offers support instead', await ev(`!!document.querySelector('[data-pro-cta="result_card"]')`), 0)
  check('free: a failed link can still be retried', await button('Retry failed (1)'), await rows())
  check('free: importing a playlist is not offered', (await ev(`document.querySelectorAll('#batch input').length`)) === 0, 0)
  if (SHOTS) await shot('free-used')

  // The files never came, and the page was reloaded: only those links go again.
  await reopen(390)
  await until('the panel after a reload', openPanel)
  await until('the question', () => press('No, something is missing'))
  const box = `document.querySelector('textarea')`
  const typed = (el, text) => `(() => { const el = ${el}; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${text}); el.dispatchEvent(new Event('input', { bubbles: true })) })()`
  const missing = await until('the links back in the box', () => ev(`${box}.value.split('\\n').length`))
  await ev(typed(box, `el.value + '\\n${SINGLE}'`))
  await until('Start for the missing links', () => press('Start batch'))
  await until('the second try to end', () => ev(`!!document.querySelector('[data-arrival]')`))
  const ran = await ev(`document.querySelectorAll('#batch li').length`)
  check('free: missing files go again, a new link does not', missing === 7 && ran === 7, { missing, ran })
  await press('Yes, mark as saved')
  await until('the offer once nothing is missing', offer)
  check('free: Start is gone again', !(await button('Start batch')), 0)

  for (const [path, width] of [['/ar', 320], ['/es', 320], ['/', 1100]]) {
    await reopen(width, path)
    await until(`the panel on ${path}`, openPanel)
    await until(`the offer on ${path}`, offer)
    check(`free: ${path} at ${width}px has no sideways scroll`, await ev('document.documentElement.scrollWidth <= innerWidth'), width)
    if (SHOTS) {
      await ev(`document.querySelector('[data-pro-cta="nudge_free-run-used"]').scrollIntoView({ block: 'center' })`)
      await wait(400)
      await shot(`free-used${path.replace('/', '-')}-${width}`)
    }
  }

  // The next day, two links pasted into the main box.
  await ev(`localStorage.setItem('smd:free-run', '2020-01-01')`)
  await reopen(390)
  await until('a run again the next day', () => reads('Up to 50 links at once, free once a day'))
  const main = `document.querySelector('main input')`
  // Typed until it is heard, for the same reason as `openPanel`.
  await until('the paste offer', async () => {
    await ev(typed(main, `''`))
    await ev(typed(main, JSON.stringify(`Watch these: ${SINGLE} and ${LINKS[0]}, today`)))
    return reads('Get them in one go')
  })
  if (SHOTS) await shot('free-paste')
  // One link inside a sentence was called "6 links" and its words were queued.
  await ev(typed(main, JSON.stringify(`Watch this on YouTube now ${SINGLE}`)))
  await until('no list offer for one link in a caption', async () => !(await reads('Get them in one go')))
  if (SHOTS) await shot('free-caption')
  await ev(typed(main, JSON.stringify(`Watch these: ${SINGLE} and ${LINKS[0]}, today`)))
  await until('the paste offer again', () => reads('Get them in one go'))
  check('free: the pasted list goes to the queue', await ev(`(() => { const b = [...document.querySelectorAll('button.btn-grad')].find(b => b.textContent.trim() === 'Download them all'); b?.click(); return !!b })()`), 0)
  await until('the pasted run to end', offer)
  check('free: both pasted links ran and the box is empty', await ev(`document.querySelectorAll('#batch li').length === 2 && ${main}.value === ''`), await rows())

  // The day's run is used, and the note says these save to Recent one at a time.
  // From 2026-11-10 to 2026-12-24 Download took the first link and dropped the rest.
  const two = JSON.stringify(`${LINKS[1]} ${LINKS[2]}`)
  await until('the used-run note', async () => {
    await ev(typed(main, `''`))
    await ev(typed(main, two))
    return reads('these save to Recent')
  })
  await until('Download pressed', () => press('Download'))
  check('free: Download on a list resolves every link', await until('both links in Recent', () => reads('Saved 2 of 2 links'), 12_000).catch(() => false), 0)

  // One run takes 50; what is past that waits in the box.
  const many = Array.from({ length: 52 }, (_, i) => `https://x.com/creator/status/19000000000000000${i + 10}`)
  await ev(typed(main, JSON.stringify(many.join(' '))))
  await until('Download pressed again', () => press('Download'))
  check('free: a list of 52 runs 50 and keeps 2', await until('the summary', () => reads('Saved 50 of 50 links'), 20_000).catch(() => false)
    && await ev(`${main}.value === ${JSON.stringify(many.slice(50).join(' '))}`), await ev(`${main}.value.length`))
  if (SHOTS) {
    await ev(`${main}.scrollIntoView({ block: 'center', behavior: 'instant' })`)
    await shot('free-list-saved')
  }
  await reopen(390)
  await until('the page again', () => reads('Batch download'))
  // Pasted with no field focused: the list waits in the box with the offer above.
  check('free: a list pasted on the page is kept whole', await until('the list in the box', async () => {
    await ev(`(() => { document.activeElement?.blur(); const data = new DataTransfer(); data.setData('text', ${two}); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })) })()`)
    return ev(`${main}.value === ${two}`)
  }, 8_000).catch(() => false), 0)
  if (SHOTS) await shot('free-list-kept')

  await ev('localStorage.clear(); sessionStorage.clear()')
  await cdp.send('Target.closeTarget', { targetId })
  await wait(SLOW_MS)
  for (const f of files()) rmSync(join(downloads, f), { force: true })
}

/** On 2026-12-30 the Worker's day ran out, and a batch only said "Could not save". */
async function dailyLimit() {
  state.capped = true
  for (const [path, width, getAll, said] of [
    ['/', 390, 'Download them all', 'Our downloader has reached its limit for today'],
    ['/ar', 320, 'تنزيل الكل', AR['Our downloader has reached its limit for today']],
  ]) {
    await openPage(width, `if (location.origin === ${JSON.stringify(ORIGIN)} && !localStorage.getItem('smd:history:v1')) localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))})`, path)
    await until(`Recent's button on ${path}`, () => press(getAll))
    await until(`the capped run on ${path} to end`, offer)
    const note = await ev(`document.querySelector('#batch p[role="status"]')?.innerText ?? ''`)
    check(`limit: ${path} at ${width}px says our limit is reached and when it lifts`, note.includes(said) && /\d\d:\d\d/.test(note) && !note.includes('{time}'), note)
    check(`limit: ${path} at ${width}px has no sideways scroll`, await ev('document.documentElement.scrollWidth <= innerWidth'), width)
    if (SHOTS) {
      await ev(`document.querySelector('#batch p[role="status"]').scrollIntoView({ block: 'center', behavior: 'instant' })`)
      await wait(400)
      await shot(`limit${path.replace('/', '-')}-${width}`)
    }
    await ev('localStorage.clear(); sessionStorage.clear()')
    await cdp.send('Target.closeTarget', { targetId })
  }
  state.capped = false
}

let failed = false
try {
  if (!PART || PART === 'limit') await dailyLimit()
  if (PART === 'limit') await finish()
  if (PART !== 'supporter') await freeVisitor()
  if (PART === 'free') await finish()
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
  check('nothing is ticked before the visitor confirms', (await unsaved()).length === 8, await unsaved())
  if (SHOTS) await shot('question')
  await until('the question answered', () => press('Yes, mark as saved'))
  check('only the link that answered an error page is left', JSON.stringify(await unsaved()) === JSON.stringify([BROKEN]), await unsaved())
  await wait(500)
  if (SHOTS) await shot('one-failed')
  state.brokenNow = false
  check('Retry is offered for the failed file', await press('Retry failed (1)'), await rows())
  await until('the retried file on disk', () => files().includes(clip(BROKEN)))
  await until('the retried link asked about', () => press('Yes, it’s there'))
  await until('every row ticked', async () => (await unsaved()).length === 0)
  check('nothing was downloaded twice', !files().some((f) => /\(\d\)/.test(f)), files())
  await until('the slow file', () => files().includes(clip(SLOW)))
  console.log('ok   every file is on disk and every row is ticked')
  if (SHOTS) await shot('all-saved')

  // Blocked by the browser: the visitor says so, and a folder gets every file.
  const reseed = `localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))}); sessionStorage.clear()`
  await ev(`${reseed}; localStorage.removeItem('smd:batch:arrives')`)
  await cdp.send('Target.closeTarget', { targetId })
  await openPage(1100, 'window.showDirectoryPicker = () => navigator.storage.getDirectory()')
  await until('the Recent button again', () => press('Download them all'))
  await until('the question', () => ev(`[...document.querySelectorAll('button')].some(b => b.textContent === 'No, something is missing')`))
  await cdp.send('Target.closeTarget', { targetId })
  await openPage(1100, 'window.showDirectoryPicker = () => navigator.storage.getDirectory()')
  check('the closed batch bar asks after a reload', await until('the bar', () => reads('Are all')).then(() => true), 0)
  await until('the panel after a reload', openPanel)
  await until('the question after a reload', () => press('No, something is missing'))
  check('a "no" leaves all 8 unticked', (await unsaved()).length === 8, await unsaved())
  await until('the folder button', () => press('Save to a folder'))
  await until('the folder run ticked', async () => (await unsaved()).length === 0)
  const written = await ev(`(async () => { const out = []; for await (const [name, h] of (await navigator.storage.getDirectory()).entries()) out.push([name, (await h.getFile()).size]); return out })()`)
  check('every file is whole in the folder', written.filter(([n, s]) => n.endsWith('.mp4') && s === MP4.length).length === 7 && written.some(([n]) => n.endsWith('.zip')), written)
  if (SHOTS) await shot('folder')

  // An iPhone: nothing is saved behind its back, and one press saves the lot.
  await ev(`${reseed}; localStorage.removeItem('smd:batch:arrives')`)
  await cdp.send('Target.closeTarget', { targetId })
  // The slow file of the stage before lands late; count once it has.
  await wait(SLOW_MS)
  const before = files()
  const arrived = () => files().filter((name) => !before.includes(name))
  await openPage(390, `
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) Version/26.2 Safari/604.1' })
    window.sheets = []
    navigator.canShare = () => true
    navigator.share = async ({ files }) => {
      sheets.push(files.map(f => [f.name, f.size]))
      if (sheets.length === 1) throw Object.assign(new Error('closed'), { name: 'AbortError' })
    }`)
  await until('the Recent button on iPhone', () => press('Download them all'))
  await until('every file ready', () => ev(`[...document.querySelectorAll('button')].some(b => b.textContent === 'Save all (8)')`))
  check('iPhone: no file leaves before the press', arrived().length === 0 && (await unsaved()).length === 8, { arrived: arrived(), unsaved: await unsaved() })
  if (SHOTS) await shot('iphone')
  await press('Save all (8)')
  await wait(500)
  check('iPhone: closing the sheet ticks nothing', (await unsaved()).length === 8, await unsaved())
  await press('Save all (8)')
  await until('the sheet completed', async () => (await unsaved()).length === 0)
  const sheet = await ev('sheets.at(-1)')
  check('iPhone: one sheet holds all 7 clips whole and the photos', sheet.filter(([n, s]) => n.endsWith('.mp4') && s === MP4.length).length === 7 && sheet.length > 7, sheet)

  // One link asks too, in its own words, and the answer is confirmed.
  const single = LINKS.find((l) => ![BROKEN, PHOTO, SLOW].includes(l))
  const seedOne = `localStorage.clear(); localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history.filter((h) => h.url === single)))}); localStorage.setItem('smd_profile', '{"email":"a@b.test","pro":true}'); localStorage.setItem('seeded', '1'); sessionStorage.clear(); sessionStorage.setItem('smd:batch:draft', ${JSON.stringify(single)})`
  // A press before the page is ready is lost, so press until the panel is there.
  const runOne = async (width) => {
    await ev(seedOne)
    await cdp.send('Target.closeTarget', { targetId })
    await openPage(width, `if (!sessionStorage.getItem('smd:batch:draft')) sessionStorage.setItem('smd:batch:draft', ${JSON.stringify(single)})`)
    await until('the batch panel', openPanel)
    await until('the one link starts', () => press('Start batch'))
    await until('the one-link run ends', () => ev(`[...document.querySelectorAll('li')].some(l => /Sent|Saved/.test(l.innerText))`))
    await wait(600)
  }
  await runOne(1100)
  check('one link ticks nothing before it is confirmed', (await unsaved()).length === 1, await rows())
  if (SHOTS) await shot('one-question')
  check('the one-link question has its own Yes', await press('Yes, it’s there'))
  await until('the one link ticked', async () => (await unsaved()).length === 0)
  check('the answer is confirmed on screen', await until('the confirmation', () => ev(`[...document.querySelectorAll('[role=status]')].some(e => e.textContent === '1 link saved')`)))
  check('the focus is not lost with the button', await ev(`document.activeElement !== document.body`))
  await runOne(390)
  check('the one-link question has its own No', await press('No, it’s missing'))
  await wait(400)
  check('a "no" for one link leaves it unticked and offers a retry', (await unsaved()).length === 1 && (await ev(`[...document.querySelectorAll('button')].some(b => b.textContent.startsWith('Retry failed (1)'))`)), await rows())
  // Every language, narrowest phone, one file and a hundred.
  for (const locale of ['', 'ar', 'es', 'pt', 'id']) {
    for (const n of [1, 100]) {
      await ev(`localStorage.setItem('smd:batch:sent', JSON.stringify(Array.from({ length: ${n} }, (_, i) => 'https://x.com/a/status/' + i))); sessionStorage.clear()`)
      await cdp.send('Target.closeTarget', { targetId })
      await openPage(320, '', '/' + locale)
      await until('the batch panel', openPanel)
      const card = await until('the question card', () => ev(`(() => {
        const q = document.querySelector('[data-arrival]')
        if (!q) return null
        const c = q.getBoundingClientRect()
        const buttons = [...q.querySelectorAll('button')].map(b => b.getBoundingClientRect())
        return { fits: buttons.length === 2 && buttons.every(b => b.height >= 44 && b.left >= c.left && b.right <= c.right) && q.scrollWidth <= q.clientWidth && document.documentElement.scrollWidth <= innerWidth, dir: getComputedStyle(q).direction }
      })()`))
      check(`${locale || 'en'}, ${n} at 320px: both answers are 44 px and inside the card`, card.fits && card.dir === (locale === 'ar' ? 'rtl' : 'ltr'), card)
      if (SHOTS) {
        await ev(`document.querySelector('[data-arrival]').scrollIntoView({ block: 'center' })`)
        await wait(400)
        await shot(`arrival-${locale || 'en'}-${n}`)
      }
    }
  }
  await ev(`localStorage.removeItem('smd:batch:sent')`)

  // A yes from an earlier run ticks nothing in this one.
  await ev(`${reseed}; localStorage.setItem('smd:batch:arrives', 'yes')`)

  // The narrowest phone, right to left: the same run, nothing sticks out.
  await ev(`localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))}); sessionStorage.clear()`)
  await cdp.send('Target.closeTarget', { targetId })
  await openPage(320, '', '/ar')
  await until('the Arabic Recent button', () => press('تنزيل الكل'))
  await until('the Arabic question', () => ev(`[...document.querySelectorAll('button')].some(b => b.textContent === ${JSON.stringify(YES_AR)})`))
  check('an old yes does not tick new files', (await unsaved()).length === 8, await unsaved())
  if (SHOTS) await shot('ar-question-320')
  check('the Arabic answers are 44 px tall and inside the card', await ev(`[...document.querySelectorAll('button')].filter(b => b.textContent === ${JSON.stringify(YES_AR)}).every(b => { const r = b.getBoundingClientRect(); return r.height >= 44 && r.left >= 0 && r.right <= innerWidth })`))
  await press(YES_AR)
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
  await finish()
}

async function finish() {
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
  process.exit(failed ? 1 : 0)
}
