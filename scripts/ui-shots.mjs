#!/usr/bin/env node
/**
 * `pnpm shots [--url https://live.site] [--routes /,/ar] [--out dir] [--phone-width 320] [--text 200] [--used] [--result|--gallery|--player]`
 *
 * Phone, tablet and desktop screenshots of each route, first screen and full page, plus
 * the layout checks a screenshot can hide: nothing may be wider than the
 * viewport, and no button, link or field may be cut by its edge. A phone that can
 * scroll sideways is a broken page even when every card looks fine in the first
 * screen; a page that clips instead never scrolls, so the second check finds it.
 * `--text 200` doubles the text size, as WCAG 1.4.4 asks a page to survive.
 * `--used` is a returning visitor with the batch queue open: a clean profile never
 * draws the Recent list, so its buttons were cut for months with every view passing.
 *
 * `--result` pastes a link the page answers from scripts/fixtures/resolve-proxied.json, so
 * the result card is drawn: its buttons printed their labels over each other unseen.
 * `--gallery` does the same with a three-photo post, and `--player` with a video that only
 * plays: nothing to save, a very long title and a two-letter channel name.
 *
 * Exits 1 naming each element that overflows, with how far. Serves the static
 * export (`pnpm cf:build` first), as `pnpm cls` does: the live site answers
 * headless Chrome with a Cloudflare challenge, and the script refuses to grade
 * that page. Limits: Chrome only; an error card is not covered.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { closeChrome, connect, launchChrome, wait } from './lib/cdp.mjs'
import { OUT_DIR, serve } from './lib/static-serve.mjs'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}

const LIVE = arg('url', null)
const ROUTES = arg('routes', '/,/ar,/tiktok-downloader,/pro').split(',')
const OUT = resolve(arg('out', '.ui-shots'))
const TEXT = arg('text', null)
const USED = process.argv.includes('--used')
const GALLERY = process.argv.includes('--gallery')
const PLAYER = process.argv.includes('--player')
const RESULT = GALLERY || PLAYER || process.argv.includes('--result')
const PHOTOS = [1, 2, 3].map((id) => ({ id: String(id), url: '/icons/512', kind: 'image', selected: false }))
const PLAY_ONLY = {
  title: 'The 220-Pound Guy Her BFF Chose This Christmas EP1-30 - DRAMABOX Full Movie English Subtitles | Die Weihnachtsüberraschungsgeschichte: Donaudampfschifffahrtsgesellschaft 2026',
  author: 'Jo', platform: 'dailymotion', duration: 5025, thumbnail: '/icons/512', embedUrl: 'https://www.dailymotion.com/embed/video/xc04nhi',
}
function stubbedAnswer() {
  if (PLAYER) return JSON.stringify({ success: true, metadata: PLAY_ONLY })
  if (GALLERY) return JSON.stringify({ success: true, metadata: { title: 'Three photos', author: 'example', platform: 'instagram', isPhotoCarousel: true, thumbnail: '/icons/512', images: PHOTOS } })
  return readFileSync(new URL('./fixtures/resolve-proxied.json', import.meta.url), 'utf8')
}
const ANSWER = stubbedAnswer()
const HISTORY = Array.from({ length: 12 }, (_, i) => ({
  url: `https://www.tiktok.com/@example/video/${7300000000000000000n + BigInt(i)}`,
  title: 'A clip with a title long enough to need the whole row',
  author: 'example',
  platform: 'tiktok',
  ts: Date.now() - i * 60_000,
}))
const VIEWPORTS = [
  // --phone-width 320 is the narrowest phone still sold (iPhone SE 1st gen).
  { name: 'phone', width: Number(arg('phone-width', 390)), height: 844, mobile: true },
  // A tablet held sideways: the page is exactly as wide as the screen, so a negative margin shows.
  { name: 'tablet', width: 1024, height: 768, mobile: false },
  { name: 'desktop', width: 1440, height: 900, mobile: false },
]

// Runs in the page: every element whose right edge passes the viewport, outermost first.
const OVERFLOW = `(() => {
  const vw = document.documentElement.clientWidth
  const out = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.right <= vw + 1) continue
    let p = el.parentElement, clipped = false
    while (p && p !== document.body) {
      const o = getComputedStyle(p).overflowX
      if (o !== 'visible') { clipped = true; break }
      p = p.parentElement
    }
    if (clipped) continue
    const cls = (el.getAttribute('class') || '').split(/\\s+/).slice(0, 3).join('.')
    out.push(el.tagName.toLowerCase() + (cls ? '.' + cls : '') + ' +' + Math.round(r.right - vw) + 'px')
  }
  // Controls the edge cuts through. Wholly off-screen ones (skip links) and scrolling strips are meant to be.
  const cut = [...document.querySelectorAll('a, button, input, select, textarea, label')].filter((el) => {
    const r = el.getBoundingClientRect()
    if (!el.checkVisibility() || r.width === 0 || r.right <= 0 || r.left >= vw) return false
    if (r.left >= -1 && r.right <= vw + 1) return false
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false
    }
    return true
  }).map((el) => {
    const r = el.getBoundingClientRect()
    return el.tagName.toLowerCase() + ' "' + (el.innerText || el.ariaLabel || el.textContent).trim().slice(0, 30) + '" cut ' + Math.round(Math.max(-r.left, r.right - vw)) + 'px'
  })
  // Words the edge cuts through. An ellipsis, a scrolling strip and hidden text are meant to be.
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (words.nextNode()) {
    const text = words.currentNode.textContent.trim(), el = words.currentNode.parentElement
    if (!text || !el.checkVisibility() || el.closest('.sr-only, [aria-hidden=true], script, style, noscript')) continue
    const range = document.createRange()
    range.selectNodeContents(words.currentNode)
    const over = Math.max(0, ...[...range.getClientRects()].filter((r) => r.right > 0 && r.left < vw).map((r) => Math.max(-r.left, r.right - vw)))
    if (over <= 1) continue
    let meant = false
    for (let p = el; p && p !== document.body && !meant; p = p.parentElement) {
      const s = getComputedStyle(p)
      meant = s.textOverflow === 'ellipsis' || /auto|scroll/.test(s.overflowX)
    }
    if (!meant) cut.push('text "' + text.slice(0, 30) + '" cut ' + Math.round(over) + 'px')
  }
  // A button whose words run out of it, over whatever is beside it.
  for (const el of document.querySelectorAll('button, a')) {
    const over = el.scrollWidth - el.clientWidth, s = getComputedStyle(el)
    if (over <= 1 || !el.checkVisibility() || el.closest('.sr-only') || s.display === 'inline' || s.overflowX !== 'visible') continue
    cut.push('label "' + (el.innerText.trim() || el.ariaLabel || el.className).slice(0, 40) + '" ' + over + 'px wider than its button')
  }
  // A button that grew wider than the row it stands in, across the card's own edge.
  for (const el of document.querySelectorAll('button')) {
    const row = el.parentElement, r = el.getBoundingClientRect(), p = row.getBoundingClientRect()
    if (!el.checkVisibility() || el.closest('.sr-only') || /absolute|fixed/.test(getComputedStyle(el).position) || getComputedStyle(row).display === 'inline') continue
    const past = Math.round(Math.max(r.right - p.right, p.left - r.left))
    if (past > 1) cut.push('button "' + (el.innerText.trim() || el.ariaLabel || el.className).slice(0, 40) + '" ' + past + 'px past its row')
  }
  // A box written square (h-6 w-6) that a full row squeezed into an oval.
  for (const el of document.querySelectorAll('[class*="h-"][class*="w-"]')) {
    const cls = el.getAttribute('class')
    const side = cls.match(/(?:^|\\s)h-([\\d.]+)(?=\\s|$)/)?.[1]
    if (!side || !cls.split(/\\s+/).includes('w-' + side) || !el.checkVisibility()) continue
    if (el.offsetHeight - el.offsetWidth > 1) cut.push('box "' + (el.parentElement.innerText || '').trim().slice(0, 30) + '" squeezed to ' + el.offsetWidth + 'x' + el.offsetHeight)
  }
  return JSON.stringify({ scroll: document.documentElement.scrollWidth - vw, items: out.slice(0, 8), cut: cut.slice(0, 30) })
})()`

if (!LIVE && !existsSync(join(OUT_DIR, 'index.html'))) {
  console.error('shots: out/index.html missing; run `pnpm cf:build` first (or pass --url)')
  process.exit(1)
}
const server = LIVE ? null : await serve()
const ORIGIN = (LIVE ?? `http://127.0.0.1:${server.address().port}`).replace(/\/$/, '')
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const chrome = await launchChrome()
const cdp = await connect(chrome.ws)
const failures = []
try {
  for (const route of ROUTES) {
    // The three widths load side by side: nothing here is timed, only laid out.
    await Promise.all(VIEWPORTS.map(async (vp) => {
      const { browserContextId } = await cdp.send('Target.createBrowserContext')
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
      const s = (method, params) => cdp.send(method, params, sessionId)
      await s('Page.enable')
      await s('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: vp.mobile,
      })
      if (vp.mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true })
      if (USED) {
        await s('Page.enable')
        await s('Page.addScriptToEvaluateOnNewDocument', {
          source: `localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(HISTORY))})`,
        })
      }
      if (RESULT) {
        await s('Page.addScriptToEvaluateOnNewDocument', {
          source: `{ const real = window.fetch; window.fetch = (input, init) => String(input?.url ?? input).includes('/api/download')
            ? Promise.resolve(new Response(${JSON.stringify(ANSWER)}, { headers: { 'content-type': 'application/json' } })) : real(input, init) }`,
        })
      }
      await s('Page.navigate', { url: ORIGIN + route })
      await wait(6000)
      if (RESULT) {
        await s('Runtime.evaluate', { expression: `document.querySelector('input[type=url]').focus()` })
        await s('Input.insertText', { text: PLAYER ? 'https://www.dailymotion.com/video/xc04nhi' : 'https://www.instagram.com/reel/DExample123/' })
        const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
        await s('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter })
        await s('Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
        await wait(2500)
        const { result: drawn } = await s('Runtime.evaluate', { expression: `!!document.querySelector('[data-extras]')` })
        if (!drawn.value) throw new Error(`${route} ${vp.name}: the stubbed link drew no result card`)
        if (PLAYER) {
          // On the Arabic card an English title put its "…" at the front, and Chrome drops the "…" from
          // left-to-right text aligned right (2026-12-28).
          const title = `[...document.querySelectorAll('h3')].find((h) => h.textContent.startsWith('The 220-Pound'))`
          const { result } = await s('Runtime.evaluate', { expression: `(({ direction, textAlign }) => direction + ' ' + textAlign)(getComputedStyle(${title}))` })
          if (result.value !== 'ltr start') throw new Error(`${route} ${vp.name}: the English title is set ${result.value}, not ltr start`)
        }
        if (GALLERY) {
          // A photo post opens its own gallery; clicking the toggle closed it and passed an empty card.
          const { result } = await s('Runtime.evaluate', { expression: `document.querySelectorAll('.animate-card-enter button.aspect-square').length` })
          if (result.value !== PHOTOS.length) throw new Error(`${route}: the gallery drew ${result.value} of ${PHOTOS.length} photos`)
        }
      }
      if (USED) {
        await s('Runtime.evaluate', { expression: `document.querySelector('button#batch')?.click()` })
        await wait(1500)
      }
      if (TEXT) {
        await s('Runtime.evaluate', { expression: `document.documentElement.style.fontSize = '${Number(TEXT)}%'` })
        await wait(500)
      }
      const slug = `${route.replace(/\W+/g, '_') || '_'}-${vp.name}`
      const shot = async (file, full) => {
        const { data } = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full })
        writeFileSync(join(OUT, file), Buffer.from(data, 'base64'))
      }
      await shot(`${slug}.png`, false)
      await shot(`${slug}-full.png`, true)
      // The full page shrinks to unreadable once a model or a chat scales it,
      // so the page is also cut into screens of the viewport's own height. Each
      // one is SCROLLED to, not clipped from beyond the viewport: sections with
      // content-visibility:auto (.defer-render) are never painted off screen,
      // and a clip captured them as black.
      const { result: tall } = await s('Runtime.evaluate', {
        expression: 'document.documentElement.scrollHeight',
      })
      const screens = Math.min(Math.ceil(tall.value / vp.height), 12)
      for (let i = 1; i < screens; i++) {
        await s('Runtime.evaluate', { expression: `window.scrollTo(0, ${i * vp.height})` })
        await wait(500)
        await shot(`${slug}-s${i}.png`, false)
      }
      await s('Runtime.evaluate', { expression: 'window.scrollTo(0, 0)' })
      const { result: title } = await s('Runtime.evaluate', { expression: 'document.title' })
      if (/just a moment|security verification/i.test(title.value)) {
        throw new Error(`${route}: got a bot challenge, not the page; serve the build instead of --url`)
      }
      const { result } = await s('Runtime.evaluate', { expression: OVERFLOW })
      const { scroll, items, cut } = JSON.parse(result.value)
      const problems = [scroll > 0 && `OVERFLOW ${scroll}px`, cut.length > 0 && `${cut.length} CUT OFF`].filter(Boolean)
      console.log(`${route.padEnd(22)} ${vp.name.padEnd(8)} ${problems.join(', ') || 'fits'}`)
      if (problems.length) {
        failures.push(`${route} ${vp.name}`)
        for (const item of [...(scroll > 0 ? items : []), ...cut]) console.log(`    ${item}`)
      }
      await cdp.send('Target.disposeBrowserContext', { browserContextId })
    }))
  }
} finally {
  cdp.close()
  server?.close()
  await closeChrome(chrome)
}
console.log(`shots: ${OUT}`)
if (failures.length) {
  console.error(`::error::${failures.length} view(s) scroll sideways or cut a control: ${failures.join(', ')}`)
  process.exit(1)
}
