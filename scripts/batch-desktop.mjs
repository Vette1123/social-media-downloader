/**
 * Runs the batch with real files in a visible desktop Chrome that no debugger
 * is attached to: a debugged page always reports focus, so it cannot show how
 * the batch behaves while Chrome asks about multiple downloads.
 *
 *   pnpm batch:phone   (in another terminal, real Worker behind it)
 *   pnpm batch:desktop [--to http://127.0.0.1:8798]
 *
 * Asserts: allowed, the files are on disk and a yes ticks them; prompt left
 * unanswered in a covered window, nothing is ticked; blocked, nothing is ticked
 * and a folder then receives every file whole (a private folder stands in for
 * the picker, which no script can press). Opens four windows, about 7 minutes.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { CHROME } from './lib/cdp.mjs'

const at = process.argv.indexOf('--to')
const TO = at > 0 ? process.argv[at + 1] : 'http://127.0.0.1:8798'
const DROP = ['content-encoding', 'transfer-encoding', 'connection', 'content-security-policy']
let last = null
let script = {}
// Presses each wanted button once, in order, and reports what the page shows.
const inject = () => `<script>
window.showDirectoryPicker = () => navigator.storage.getDirectory()
const want = ${JSON.stringify(script.press)}
setInterval(async () => {
  const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes(want[0]) && !b.disabled)
  if (b && want.length) { want.shift(); b.click() }
  const folder = []
  for await (const [name, h] of (await navigator.storage.getDirectory()).entries()) folder.push([name, h.kind === 'file' ? (await h.getFile()).size : 0])
  const s = JSON.parse(localStorage.getItem('smd:history:v1') || '[]')
  fetch('/__log', { method: 'POST', body: JSON.stringify({ left: want, hidden: document.hidden, folder, saved: s.filter(e => e.savedAt).length, text: document.querySelector('main')?.innerText.split(String.fromCharCode(10)).find(l => l.startsWith('Are all')) }) })
}, 1000)
</script>`

const server = createServer(async (req, res) => {
  try {
    const parts = []
    for await (const part of req) parts.push(part)
    const body = Buffer.concat(parts)
    if (req.url === '/__log') {
      last = JSON.parse(body)
      res.end()
      return
    }
    const sent = { ...req.headers }
    for (const name of ['host', 'connection', 'content-length', 'accept-encoding']) delete sent[name]
    const up = await fetch(TO + req.url, { method: req.method, headers: sent, body: body.length ? body : undefined, redirect: 'manual' })
    const headers = Object.fromEntries(up.headers)
    for (const name of DROP) delete headers[name]
    if (headers['content-type']?.includes('text/html')) {
      delete headers['content-length']
      const html = await up.text()
      res.writeHead(up.status, headers)
      res.end(html + inject())
      return
    }
    res.writeHead(up.status, headers)
    if (up.body) await pipeline(Readable.fromWeb(up.body), res)
    else res.end()
  } catch {
    res.destroy()
  }
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))

async function run(setting, seconds, press, covered = false) {
  script = { press }
  const profile = mkdtempSync(join(tmpdir(), 'batch-desktop-'))
  const disk = join(profile, 'dl')
  mkdirSync(join(profile, 'Default'))
  mkdirSync(disk)
  const prefs = { download: { default_directory: normalize(disk), prompt_for_download: false } }
  if (setting) prefs.profile = { default_content_setting_values: { automatic_downloads: setting } }
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify(prefs))
  last = null
  const chrome = spawn(CHROME, [
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    // Off screen counts as covered, so the page reports itself hidden.
    ...(covered ? ['--window-position=-9000,-9000'] : ['--disable-features=CalculateNativeWinOcclusion']),
    `http://localhost:${server.address().port}/__seed`,
  ])
  await new Promise((done) => setTimeout(done, seconds * 1000))
  const state = last
  const files = readdirSync(disk).filter((name) => !/.(tmp|crdownload)$/.test(name))
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' })
  else chrome.kill()
  return { files, ...state }
}

let failed = false
function check(what, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAILED'} ${what}: ${JSON.stringify(detail)}`)
  failed ||= !ok
}
const ALL = 'Download them all'
// Two of the six savable links are photo posts and share one ZIP.
const open = await run(1, 100, [ALL, 'Yes, mark as saved'])
check('allowed: five files on disk, six links ticked after a yes', open.saved === 6 && open.files.length === 5, open)
const asked = await run(0, 70, [ALL], true)
check('prompt unanswered, window covered: nothing is ticked, the page asks', asked.saved === 0 && /Are all 6/.test(asked.text), asked)
const blocked = await run(2, 70, [ALL])
check('blocked: nothing is ticked, the page asks', blocked.saved === 0 && blocked.files.length < 5 && /Are all 6/.test(blocked.text), blocked)
const folder = await run(2, 170, [ALL, 'No, something is missing', 'Save to a folder'])
check('blocked, then a folder: six links ticked, five whole files', folder.saved === 6 && folder.folder.length === 5 && folder.folder.every(([, size]) => size > 100_000), folder)
server.close()
server.closeAllConnections()
process.exit(failed ? 1 : 0)
