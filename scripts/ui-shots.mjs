#!/usr/bin/env node
/**
 * `pnpm shots [--url https://live.site] [--routes /,/ar] [--out dir] [--phone-width 320] [--text 200] [--used]`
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
 * Exits 1 naming each element that overflows, with how far. Serves the static
 * export (`pnpm cf:build` first), as `pnpm cls` does: the live site answers
 * headless Chrome with a Cloudflare challenge, and the script refuses to grade
 * that page. Limits: Chrome only; layout after interaction (a result card, an
 * error) is not covered.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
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
      await s('Page.navigate', { url: ORIGIN + route })
      await wait(6000)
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
