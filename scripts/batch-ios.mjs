#!/usr/bin/env node
/**
 * `pnpm batch:ios` (macOS only; CI runs it, see batch-ios.yml)
 *
 * Presses "Download them all" as a supporter in real Safari on the iOS
 * Simulator, then "Save all": closes the share sheet once (nothing may be
 * ticked), then saves to Files and counts the whole files in the simulator's
 * storage. Needs `pnpm cf:build`, Xcode and agent-device.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { LINKS, MP4, PHOTO, serveStub, state } from './lib/batch-stub.mjs'
import { OUT_DIR, serve } from './lib/static-serve.mjs'

if (process.platform !== 'darwin') throw new Error('the iOS Simulator needs macOS')
if (!existsSync(OUT_DIR)) throw new Error(`no build in ${OUT_DIR}: run pnpm cf:build`)
const PORT = 8798
const SHOTS = 'ios-shots'
mkdirSync(SHOTS, { recursive: true })
state.brokenNow = false

let page = null
const inject = `<script>
let pressed = false
setInterval(() => {
  const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Download them all') && !b.disabled)
  if (b && !pressed) { pressed = true; b.click() }
  const s = JSON.parse(localStorage.getItem('smd:history:v1') || '[]')
  fetch('/__log', { method: 'POST', body: JSON.stringify({ saved: s.filter(e => e.savedAt).length, sent: JSON.parse(localStorage.getItem('smd:batch:sent') || '[]').length, rows: [...document.querySelectorAll('li.animate-section-in > span:last-child')].map(e => e.innerText), asks: document.body.innerText.includes('in your downloads?') }) })
}, 1000)
</script>`
const history = LINKS.map((url, i) => ({ url, title: `Row ${i}`, author: 'creator', platform: 'twitter', ts: 1000 + i }))
const seed = `<script>
localStorage.setItem('smd:history:v1', ${JSON.stringify(JSON.stringify(history))})
localStorage.setItem('smd_profile', JSON.stringify({ email: 'a@b.test', pro: true }))
document.cookie = 'smd_account=1; path=/'
location.replace('/')
</script>`
const site = await serve()
const server = await serveStub(`http://127.0.0.1:${site.address().port}`, {
  port: PORT,
  inject,
  async extra(req, res) {
    if (req.url === '/__log') {
      let body = ''
      for await (const part of req) body += part
      page = JSON.parse(body)
      res.end()
      return true
    }
    if (req.url !== '/__seed') return false
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(seed)
    return true
  },
})

const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 1e8 })
const devices = Object.entries(JSON.parse(run('xcrun', 'simctl', 'list', 'devices', 'available', '-j')).devices)
const [runtime, list] = devices.filter(([name, d]) => /iOS/.test(name) && d.some((x) => x.name.startsWith('iPhone'))).sort(([x], [y]) => x.localeCompare(y, 'en', { numeric: true })).at(-1)
const { udid, name } = list.find((x) => x.name.startsWith('iPhone'))
console.log(runtime, name)
run('xcrun', 'simctl', 'bootstatus', udid, '-b')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const root = join(homedir(), 'Library/Developer/CoreSimulator/Devices', udid, 'data')
// Only the app containers: iOS deletes temp folders elsewhere mid-scan.
const groups = join(root, 'Containers/Shared/AppGroup')
const files = () =>
  readdirSync(groups)
    .map((id) => join(groups, id, 'File Provider Storage'))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile() && /\.(mp4|jpe?g)$/.test(f.name))
    .map((f) => [f.name, statSync(join(f.parentPath, f.name)).size])
const shot = (n) => run('xcrun', 'simctl', 'io', udid, 'screenshot', join(SHOTS, `${n}.png`))
const device = (...args) => {
  try {
    return run('npx', '-y', 'agent-device@' + (process.env.AGENT_DEVICE ?? '0.21.36'), ...args, '--platform', 'ios', '--udid', udid)
  } catch (error) {
    return `agent-device failed: ${String(error.stdout)} ${String(error.stderr)}`.slice(0, 600)
  }
}
// A cold runner build can outlast one call; every later snapshot would time out instead.
let ready = false
for (let i = 0; i < 4 && !ready; i++) {
  const out = device('prepare', 'ios-runner')
  ready = out.includes('Prepared Apple runner')
  console.log(out.slice(-200))
}
if (!ready) throw new Error('the iOS runner was not ready after 4 tries')
console.log(device('open', 'com.apple.mobilesafari').slice(0, 300))
run('xcrun', 'simctl', 'openurl', udid, `http://localhost:${PORT}/__seed`)
const allReady = () => page?.rows?.length === LINKS.length && page.rows.every((r) => r === 'Ready to save')
for (let i = 0; i < 240 && !allReady(); i++) await wait(2000)
console.log('fetched', JSON.stringify(page))
shot('1-ready')
const beforePress = { ...page, files: files().length }
/** Press the first of these on screen; prints the screen when none is there. */
async function press(...names) {
  let seen = ''
  for (let i = 0; i < 12; i++) {
    seen = device('snapshot', '-i')
    // Safari's first-run tip covers the page.
    const tip = seen.includes('You can now view these items') && seen.match(/(@e\S+) \[button\] "Close"/)?.[1]
    if (tip) {
      console.log('tip closed', device('click', tip).slice(0, 80))
      await wait(3000)
      continue
    }
    const line = seen.split('\n').find((l) => names.some((n) => l.includes(`[button] "${n}"`) || l.includes(`[cell] "${n}"`)))
    const ref = line?.match(/@e\d+(~s\d+)?/)?.[0]
    if (ref) {
      console.log('press', line.trim(), device('click', ref).slice(0, 120))
      await wait(4000)
      return true
    }
    await wait(3000)
  }
  console.log('none of', names.join(', '), 'on screen:\n', seen.slice(0, 6000))
  return false
}
/** The share sheet is another process: its coordinates start at the sheet's own corner. */
// Measured on the settled sheet (iPhone 17 Pro); it slides for seconds on CI.
const SHEET = { x: 9, y: 497 }
/** Where an element of a remote sheet is, as that sheet counts it. */
function spot(seen, ...names) {
  const line = seen.split('\n').find((l) => names.some((n) => l.includes(`[button] "${n}"`) || l.includes(`[cell] "${n}"`)))
  return line?.match(/@e\d+(~s\d+)?/)?.[0]
}
async function sheetOpen() {
  for (let i = 0; i < 10; i++) {
    const seen = device('snapshot', '-i')
    if (seen.includes('"Save to Files"')) return seen
    await wait(3000)
  }
  return ''
}
await press('Save all (8)')
const opened = Boolean(await sheetOpen())
shot('2-sheet')
// Outside the sheet: what closing it is.
// A tap while it still slides is ignored, so let it settle and look again.
const afterClose = { sheet: true }
for (let i = 0; i < 3 && afterClose.sheet; i++) {
  await wait(8000)
  console.log('outside', device('click', '200', '150').slice(0, 80))
  await wait(4000)
  const seen = device('snapshot', '-i')
  // Only the page itself on screen proves it closed; a failed snapshot does not.
  Object.assign(afterClose, { saved: page.saved, sheet: seen.includes('"Save to Files"') || !seen.includes('"Save all (8)"') })
}
console.log('after closing', JSON.stringify(afterClose))
shot('3-closed')
await press('Save all (8)')
const sheet = await sheetOpen()
await wait(8000)
// A ref's own tap would land above the sheet, so only its place is read.
const place = JSON.parse(device('get', 'attrs', spot(sheet, 'Save to Files') ?? '@e0', '--json').match(/\{[\s\S]*\}/)?.[0] ?? '{}')
console.log('place', JSON.stringify(place).slice(0, 400))
const rect = place.data?.node?.rect
const at = rect ? [rect.x + rect.width / 2 + SHEET.x, rect.y + rect.height / 2 + SHEET.y] : [324 + SHEET.x, 298 + SHEET.y]
/** What is in front. A failed snapshot is its own answer, never "gone". */
function front() {
  const seen = device('snapshot', '-i')
  if (seen.startsWith('agent-device failed')) return { at: 'unknown', seen }
  if (seen.includes('"Save to Files"')) return { at: 'sheet', seen }
  if (seen.includes('"Save all (8)"')) return { at: 'page', seen }
  return { at: 'other', seen }
}
// The sheet slides for seconds on a slow runner and drops taps meanwhile. Tap again only
// while the step that was tapped is still the one in front.
for (let i = 0; i < 4; i++) {
  console.log('save to files', at, device('click', ...at.map((n) => String(Math.round(n)))).slice(0, 80))
  await wait(8000)
  const now = front()
  console.log('after save to files:', now.at)
  if (now.at !== 'sheet' && now.at !== 'unknown') break
}
shot('4-files')
// The Files save screen publishes no accessibility tree: Save is tapped by place, and only
// while nothing is written, so a late save is never made twice.
for (let i = 0; i < 4 && page.saved < LINKS.length && files().length === 0; i++) {
  const now = front()
  console.log('before save:', now.at, JSON.stringify(page))
  if (now.at === 'page' || now.at === 'sheet') {
    console.log(now.seen.slice(0, 3000))
    break
  }
  console.log('save', device('click', '351', '110').slice(0, 80))
  for (let n = 0; n < 10 && page.saved < LINKS.length; n++) await wait(2000)
}
for (let i = 0; i < 20 && page.saved < LINKS.length; i++) await wait(2000)
if (page.saved < LINKS.length) console.log('stuck on:', JSON.stringify(front()).slice(0, 4000))
shot('5-saved')
const got = files()
console.log('files', JSON.stringify(got), 'page', JSON.stringify(page))
const clips = LINKS.filter((l) => l !== PHOTO).length
let failed = false
const check = (what, ok) => {
  console.log(`${ok ? 'ok  ' : 'FAILED'} ${what}`)
  failed ||= !ok
}
check('nothing is ticked or written before the press', beforePress.saved === 0 && beforePress.files === 0 && beforePress.rows.length === LINKS.length)
check('the share sheet opens with every file', opened)
check('closing the sheet ticks nothing', opened && !afterClose.sheet && afterClose.saved === 0)
check('saving ticks every link', page?.saved === LINKS.length)
check('every clip is whole on the phone', got.filter(([n, size]) => n.endsWith('.mp4') && size === MP4.length).length === clips)
check('the photos are on the phone', got.some(([n, size]) => /\.jpe?g$/.test(n) && size > 0))
server.close()
site.close()
process.exit(failed ? 1 : 0)
