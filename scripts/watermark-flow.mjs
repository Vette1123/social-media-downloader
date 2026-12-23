#!/usr/bin/env node
/**
 * `pnpm watermark:flow [--shots dir] [--lang ar] [--phone] [--clean | --free | --off | --cancel] [--gpu] [--cpu 4] [--clip file] [--width 320]`
 *
 * One press of Download, as a supporter, through the built page in real Chrome. The generated
 * clip (hard-edged scenes that keep changing, a sine tone, a half-transparent
 * pinned logo and an outlined mark that jumps) must save without its marks, so
 * the saved file is compared with the same clip drawn without them.
 *
 * Exits 1 unless what is left of both marks is under half of their original
 * error (the pixels behind a mark can only be guessed), the rest of the picture
 * is intact, every frame is kept and the sound is the original packets.
 * `--clean` serves the clip without marks: the saved file must be the same bytes.
 * `--free` (no supporter account) and `--off` (box unticked) serve the marked
 * clip, which must save as the same bytes; free must not even load the cleaner.
 * `--cancel` presses Cancel while it looks for a mark: the press must land and nothing may save.
 * `--clip file` serves a real video and only prints how long the save took.
 * `--gpu` uses the graphics card, as a real browser does; time with it. Keep clips
 * under 50 MB, they travel through DevTools as text.
 * `--cpu 4` slows the processor that many times from the press on, to feel what a phone
 * feels; the video decoder is not slowed. Each label is printed with when it appeared.
 * Needs `pnpm cf:build` and Chrome.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeChrome, connect, launchChrome, wait } from './lib/cdp.mjs'
import { OUT_DIR, serve } from './lib/static-serve.mjs'

const ffmpeg = createRequire(import.meta.url)('@ffmpeg-installer/ffmpeg').path
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? undefined : process.argv[i + 1]
}
const SHOTS = arg('shots')
const LANG = arg('lang')
const PHONE = process.argv.includes('--phone')
const CLEAN = process.argv.includes('--clean')
const FREE = process.argv.includes('--free')
const OFF = process.argv.includes('--off')
const CANCEL = process.argv.includes('--cancel')
const GPU = process.argv.includes('--gpu')
const CLIP = arg('clip')
const CPU = Number(arg('cpu') ?? 1)
const WIDTH = Number(arg('width') ?? (PHONE ? 390 : 1366))
const ANSWER = readFileSync(new URL('./fixtures/resolve-proxied.json', import.meta.url))
const CHECKING = (() => {
  const words = 'Checking for a watermark…'
  if (!LANG) return words
  return JSON.parse(readFileSync(new URL(`../src/content/locales/deep/${LANG}.json`, import.meta.url), 'utf8'))[words]
})()
const W = 640
const H = 360
const FPS = 24
const FRAMES = FPS * 8
const PINNED = { x: 440, y: 300, w: 116, h: 28 }
const SPOTS = [
  { x: 40, y: 40 },
  { x: 420, y: 60 },
  { x: 60, y: 270 },
]
const JUMP = { w: 116, h: 24 }
const spotAt = (frame) => SPOTS[Math.floor(frame / 32) % SPOTS.length]

if (!existsSync(join(OUT_DIR, 'index.html'))) {
  console.error(`No ${OUT_DIR}/index.html: run \`pnpm cf:build\` first.`)
  process.exit(1)
}

function rect(rgb, { x, y, w, h }, tone, alpha = 1) {
  for (let py = Math.max(0, y); py < Math.min(H, y + h); py++) {
    for (let px = Math.max(0, x); px < Math.min(W, x + w); px++) {
      const o = (py * W + px) * 3
      for (let c = 0; c < 3; c++) rgb[o + c] = rgb[o + c] * (1 - alpha) + tone[c] * alpha
    }
  }
}

function frame(i, marked) {
  const rgb = Buffer.alloc(W * H * 3, 90)
  let state = Math.floor(i / 16) * 7919 + 13
  const next = (max) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * max)
  }
  for (let n = 0; n < 30; n++) {
    const box = { x: next(W) - 40 + (i % 16), y: next(H) - 40, w: 50 + next(120), h: 50 + next(90) }
    rect(rgb, box, [30 + next(170), 30 + next(170), 30 + next(170)])
  }
  if (!marked) return rgb
  for (let g = 0; g < 8; g++) {
    rect(rgb, { x: PINNED.x + g * 15, y: PINNED.y, w: 6, h: PINNED.h }, [255, 255, 255], 0.5)
    const { x, y } = spotAt(i)
    rect(rgb, { x: x + g * 15, y, w: 11, h: JUMP.h }, [5, 5, 5])
    rect(rgb, { x: x + g * 15 + 3, y: y + 3, w: 5, h: JUMP.h - 6 }, [250, 250, 250])
  }
  return rgb
}

function encode(path, marked) {
  const raw = Buffer.concat(Array.from({ length: FRAMES }, (_, i) => frame(i, marked)))
  execFileSync(
    ffmpeg,
    ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS),
      '-i', '-', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${FRAMES / FPS}`, '-c:v', 'libx264',
      '-crf', '14', '-pix_fmt', 'yuv420p', '-vf', 'scale=out_color_matrix=bt709',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-shortest', path],
    { input: raw },
  )
}

// This ffmpeg ignores the file's colour tag, so both sides name BT.709.
const decode = (path) =>
  execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-vsync', '0', '-vf', 'scale=in_color_matrix=bt709', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {
    maxBuffer: 2 ** 31 - 1,
  })

/** Hash of the encoded audio packets, so a re-encode shows as a difference. */
const audioHash = (path) =>
  execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-map', '0:a', '-c', 'copy', '-f', 'md5', '-']).toString().trim()

function meanError(a, b, boxAt) {
  let sum = 0
  let n = 0
  for (let i = 0; i < FRAMES; i++) {
    const box = boxAt(i)
    for (let y = box.y; y < box.y + box.h; y++) {
      const from = (i * H * W + y * W + box.x) * 3
      for (let o = from; o < from + box.w * 3; o++) sum += Math.abs(a[o] - b[o])
      n += box.w * 3
    }
  }
  return sum / n
}

const dir = mkdtempSync(join(tmpdir(), 'watermark-flow-'))
/** Ends the walk early: the checks that follow need a saved file. */
class Done extends Error {}
const failures = []
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`)
  if (!ok) failures.push(text)
}

const markedPath = join(dir, 'marked.mp4')
const cleanPath = join(dir, 'clean.mp4')
const resultPath = join(dir, 'result.mp4')
encode(markedPath, true)
encode(cleanPath, false)
const clip = readFileSync(CLIP ?? (CLEAN ? cleanPath : markedPath))

function compare() {
  const [marked, clean, result] = [markedPath, cleanPath, resultPath].map(decode)
  check(result.length === clean.length, `kept all ${FRAMES} frames (got ${result.length / (W * H * 3)})`)
  const marks = { pinned: () => PINNED, jumping: (i) => ({ ...spotAt(i), ...JUMP }) }
  for (const [name, boxAt] of Object.entries(marks)) {
    const before = meanError(marked, clean, boxAt)
    const after = meanError(result, clean, boxAt)
    const text = `${name} mark error ${before.toFixed(1)} -> ${after.toFixed(1)} of 255`
    check(after < before / 2, text)
  }
  const rest = meanError(result, clean, () => ({ x: 230, y: 110, w: 160, h: 140 }))
  check(rest < 4, `picture away from the marks differs by ${rest.toFixed(1)} of 255`)
  check(audioHash(resultPath) === audioHash(markedPath), 'sound is the original packets')
  if (SHOTS) {
    for (const [name, path] of [['marked', markedPath], ['result', resultPath]]) {
      spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', '3', '-i', path, '-frames:v', '1', join(SHOTS, `frame-${name}.png`)])
    }
  }
}

const server = await serve()
const origin = `http://127.0.0.1:${server.address().port}`
const chrome = await launchChrome({ gpu: GPU })
const cdp = await connect(chrome.ws)
try {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const s = (method, params) => cdp.send(method, params, sessionId)
  const run = async (expression) => {
    const { result, exceptionDetails } = await s('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const until = async (expression, what, ms = 60_000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      const value = await run(`!!(${expression})`)
      if (value) return
      await wait(200)
    }
    throw new Error(`timed out waiting for ${what}; page: ${await run('document.body.innerText.slice(0, 1500)')}`)
  }
  const shot = async (name) => {
    if (!SHOTS) return
    mkdirSync(SHOTS, { recursive: true })
    const { data } = await s('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'))
  }
  cdp.on(async (msg) => {
    if (msg.sessionId !== sessionId) return
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      console.log('page error:', msg.params.args.map((a) => a.description ?? a.value).join(' ').slice(0, 600))
    }
    if (msg.method !== 'Fetch.requestPaused') return
    const { requestId, request } = msg.params
    const path = new URL(request.url).pathname
    const replies = { '/api/download': [ANSWER, 'application/json'], '/api/video': [clip, 'video/mp4'] }
    if (!FREE) replies['/api/auth/refresh'] = [JSON.stringify({ success: true, token: 't', expiresAt: Date.now() + 9e5, pro: true, email: 'a@b.test' }), 'application/json']
    const [body, type] = replies[path] ?? ['{"success":false}', 'application/json']
    await s('Fetch.fulfillRequest', {
      requestId,
      responseCode: replies[path] ? 200 : 404,
      responseHeaders: [{ name: 'content-type', value: type }],
      body: Buffer.from(body).toString('base64'),
    }).catch(() => {})
  })
  await s('Page.enable')
  await s('Runtime.enable')
  await s('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
  await s('Emulation.setDeviceMetricsOverride', {
    width: WIDTH, height: PHONE ? 844 : 768, mobile: PHONE, deviceScaleFactor: 1,
  })
  await s('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] })
  await s('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => { ${FREE ? '' : "localStorage.setItem('smd_profile', JSON.stringify({ email: 'a@b.test', pro: true })); document.cookie = 'smd_account=1; path=/';"}
      const make = URL.createObjectURL; window.__blobs = []
      URL.createObjectURL = (b) => { window.__blobs.push(b); return make.call(URL, b) } })()`,
  })
  await s('Page.navigate', { url: `${origin}/${LANG ?? ''}` })
  await until("document.querySelector('input[type=url]')", 'the link box')
  await wait(3000)
  await run("document.querySelector('input[type=url]').focus()")
  await s('Input.insertText', { text: 'https://x.com/creator/status/1850000000000000000' })
  for (const type of ['keyDown', 'keyUp']) {
    await s('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  }
  const button = "document.querySelector('button.btn-grad.group')"
  await until(button, 'the download button')
  await run(`${button}.scrollIntoView({ block: 'center' })`)
  await wait(500)
  await shot('1-result')
  const toggle = "document.querySelector('[data-watermark-toggle]')"
  await run(`document.querySelector('[data-watermark-toggle], [data-pro-cta=watermark_row]')?.scrollIntoView({ block: 'center' })`)
  await wait(300)
  await shot('1-checkbox')
  // Always in the page, hidden by the supporter mark: ask what shows, not what exists.
  check((await run(`!!${toggle}?.checkVisibility()`)) === !FREE, `the checkbox is ${FREE ? 'hidden from free users' : 'shown to supporters'}`)
  const offer = "document.querySelector('[data-pro-cta=watermark_row]')"
  check((await run(`!!${offer}`)) === FREE, `the Pro row is ${FREE ? 'shown to free users' : 'hidden from supporters'}`)
  if (FREE) {
    const card = "document.querySelector('[data-pro-cta=nudge_watermark-video]')"
    check(await run(`!!${card}`), 'the card under the result offers it')
    await run(`${card}?.scrollIntoView({ block: 'center' })`)
    await wait(600)
    await shot('1-card')
  }
  if (!FREE) check(await run(`${toggle}.checked`), 'it is ticked by default')
  if (OFF) await run(`${toggle}.click()`)
  const saved = "window.__blobs.filter((b) => b.type.startsWith('video/')).at(-1)"
  await s('Emulation.setCPUThrottlingRate', { rate: CPU })
  const started = Date.now()
  await run(`window.__blobs.length = 0; window.__labels = []; window.__pressed = performance.now()
    new MutationObserver(() => {
      const label = document.querySelector('[role=progressbar]')?.textContent.replace(/\\b(?!100%)\\d[\\d.]*/g, 'N')
      if (label && label !== window.__labels.at(-1)?.[1]) window.__labels.push([Math.round(performance.now() - window.__pressed), label])
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
    ${button}.click()`)
  if (CANCEL) {
    await until(`window.__labels.at(-1)?.[1] === ${JSON.stringify(CHECKING)}`, 'the check to start')
    const pressed = Date.now()
    // A real press, so a page too busy to answer one fails here.
    const at = await run(`(() => { const r = document.querySelector('.xfer-layer[data-on=true] button:last-of-type').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    for (const type of ['mousePressed', 'mouseReleased']) await s('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
    await until("!document.querySelector('.xfer[data-busy=true]')", 'the button to come back')
    const took = Date.now() - pressed
    check(took < 1000, `Cancel answered in ${took} ms`)
    await wait(2500)
    check(!(await run(`!!${saved}`)), 'nothing was saved')
    throw new Done()
  }
  if (SHOTS && CLIP) {
    await wait(4000)
    await shot('2-working')
  }
  while (!(await run(`!!${saved}`))) {
    if (Date.now() - started > 300_000) throw new Error('nothing was saved in 5 minutes')
    await wait(50)
  }
  console.log(`     saved ${((await run(`${saved}.size`)) / 1e6).toFixed(1)} MB in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  console.log(`     progress said: ${JSON.stringify(await run('window.__labels.slice(0, 12)'))}`)
  if (!FREE && !OFF) {
    check((await run('window.__labels.map(([, label]) => label)')).includes(CHECKING), `it says "${CHECKING}" while it looks`)
  }
  await wait(500)
  await shot('3-done')
  const base64 = await run(`new Promise((resolve) => { const r = new FileReader()
    r.onload = () => resolve(r.result.split(',')[1])
    r.readAsDataURL(${saved}) })`)
  writeFileSync(CLIP && SHOTS ? join(SHOTS, 'saved.mp4') : resultPath, Buffer.from(base64, 'base64'))

  const untouched = CLEAN || FREE || OFF
  if (untouched) check(readFileSync(resultPath).equals(clip), 'saved as the same bytes')
  if (FREE) {
    const big = await run("performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js') && e.decodedBodySize > 4e5).length")
    check(big === 0, 'the cleaner was never loaded')
  }
  if (!untouched && !CLIP) compare()
} catch (error) {
  if (!(error instanceof Done)) throw error
} finally {
  cdp.close()
  server.close()
  await closeChrome(chrome)
  rmSync(dir, { recursive: true, force: true })
}
if (failures.length > 0) {
  console.error(`watermark:flow failed ${failures.length} check(s)`)
  process.exit(1)
}
process.exit(0)
