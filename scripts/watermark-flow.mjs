#!/usr/bin/env node
/**
 * `pnpm watermark:flow [--shots dir] [--lang ar] [--phone] [--manual]`
 *
 * Watermark removal through the built page in real Chrome: resolve a link, open
 * the editor, run it, save. The clip is generated (hard-edged scenes that keep
 * changing, a sine tone, a half-transparent pinned logo and an outlined mark
 * that jumps), so the cleaned file is compared with the same clip without marks.
 *
 * Exits 1 unless both marks are found, what is left of them is under half
 * of their original error (the pixels behind a mark can only be guessed), the rest of the picture is intact, every frame is
 * kept and the sound is the original packets. Needs `pnpm cf:build` and Chrome.
 * `--manual` unticks detection and drags a box over the pinned logo instead; the
 * jumping mark must then survive, which proves the checks can fail.
 * Limits: one generated clip; it says nothing about a live site's files.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, launchChrome, wait } from './lib/cdp.mjs'
import { OUT_DIR, serve } from './lib/static-serve.mjs'

const ffmpeg = createRequire(import.meta.url)('@ffmpeg-installer/ffmpeg').path
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? undefined : process.argv[i + 1]
}
const SHOTS = arg('shots')
const LANG = arg('lang')
const PHONE = process.argv.includes('--phone')
const MANUAL = process.argv.includes('--manual')
const ANSWER = readFileSync(new URL('./fixtures/resolve-proxied.json', import.meta.url))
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
const clip = readFileSync(markedPath)

const server = await serve()
const origin = `http://127.0.0.1:${server.address().port}`
const chrome = await launchChrome()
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
    width: PHONE ? 390 : 1366, height: PHONE ? 844 : 768, mobile: PHONE, deviceScaleFactor: 1,
  })
  await s('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] })
  await s('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => { const make = URL.createObjectURL; window.__blobs = []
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
  await until("document.querySelector('[data-watermark-open]')", 'the watermark button')
  await run("document.querySelector('[data-watermark-open]').scrollIntoView({ block: 'center' })")
  await wait(500)
  await shot('1-result')
  await run("document.querySelector('[data-watermark-open]').click()")
  const dialog = "document.querySelector('[role=dialog][aria-labelledby=watermark-remover-title]')"
  await until(`${dialog}?.querySelector('canvas')`, 'the editor')
  await wait(400)
  await shot('2-editor')
  const detected = await run(`Number(${dialog}.querySelector('label span:last-child').textContent.match(/\\d+/)[0])`)
  check(detected === 2, `found 2 marks (got ${detected})`)
  if (MANUAL) {
    await run(`${dialog}.querySelector('input[type=checkbox]').click()`)
    check(await run(`${dialog}.querySelector('button.btn-grad').disabled`), 'nothing to remove disables Start')
    const at = await run(`(() => { const r = ${dialog}.querySelector('canvas').getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height } })()`)
    const point = (x, y) => ({ x: at.x + (x / W) * at.w, y: at.y + (y / H) * at.h })
    const from = point(PINNED.x - 4, PINNED.y - 4)
    const to = point(PINNED.x + PINNED.w + 4, PINNED.y + PINNED.h + 4)
    await s('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 })
    await s('Input.dispatchMouseEvent', { type: 'mouseMoved', ...to, button: 'left', buttons: 1 })
    await s('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', clickCount: 1 })
    await wait(300)
    await shot('2b-box')
  }
  await run(`${dialog}.querySelector('button.btn-grad').click()`)
  const started = Date.now()
  await until(`${dialog}?.querySelector('video')`, 'the cleaned video', 180_000)
  console.log(`     cleaned ${FRAMES} frames of ${W}x${H} in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  await wait(700)
  await shot('3-done')
  const base64 = await run(`new Promise((resolve) => { const r = new FileReader()
    r.onload = () => resolve(r.result.split(',')[1])
    r.readAsDataURL(window.__blobs.filter((b) => b.type.startsWith('video/')).at(-1)) })`)
  writeFileSync(resultPath, Buffer.from(base64, 'base64'))
  await run(`${dialog}.querySelector('button.btn-grad').click()`)
  await until(`!${dialog}`, 'the editor to close after saving')
  check(true, 'saving closes the editor')

  const [marked, clean, result] = [markedPath, cleanPath, resultPath].map(decode)
  check(result.length === clean.length, `kept all ${FRAMES} frames (got ${result.length / (W * H * 3)})`)
  const marks = { pinned: () => PINNED, jumping: (i) => ({ ...spotAt(i), ...JUMP }) }
  for (const [name, boxAt] of Object.entries(marks)) {
    const before = meanError(marked, clean, boxAt)
    const after = meanError(result, clean, boxAt)
    const text = `${name} mark error ${before.toFixed(1)} -> ${after.toFixed(1)} of 255`
    if (MANUAL && name === 'jumping') check(after > before * 0.8, `${text}, left alone`)
    else check(after < before / 2, text)
  }
  const rest = meanError(result, clean, () => ({ x: 230, y: 110, w: 160, h: 140 }))
  check(rest < 4, `picture away from the marks differs by ${rest.toFixed(1)} of 255`)
  check(audioHash(resultPath) === audioHash(markedPath), 'sound is the original packets')
  if (SHOTS) {
    for (const [name, path] of [['marked', markedPath], ['result', resultPath]]) {
      spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', '3', '-i', path, '-frames:v', '1', join(SHOTS, `frame-${name}.png`)])
    }
  }
} finally {
  cdp.close()
  chrome.child.kill()
  server.close()
  rmSync(dir, { recursive: true, force: true })
}
if (failures.length > 0) {
  console.error(`watermark:flow failed ${failures.length} check(s)`)
  process.exit(1)
}
process.exit(0)
