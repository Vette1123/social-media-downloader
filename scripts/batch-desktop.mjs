/**
 * Runs the batch with real files in a visible desktop Chrome that no debugger
 * is attached to: a debugged page always reports focus, so it cannot show how
 * the batch behaves while Chrome asks about multiple downloads.
 *
 *   pnpm batch:phone   (in another terminal, real Worker behind it)
 *   pnpm batch:desktop [--to http://127.0.0.1:8798]
 *
 * Asserts: downloads allowed, every ticked link is on disk; prompt unanswered,
 * nothing past the first file is ticked. Opens two windows, about 3 minutes;
 * leave them in front. It cannot press Allow or Block.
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
const inject = `<script>setInterval(()=>{const g=s=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(s));const b=g('Download them all');if(b&&!window.__go){window.__go=1;b.click()}fetch('/__log',{method:'POST',body:JSON.stringify({f:document.hasFocus(),v:document.visibilityState,ae:document.activeElement?.tagName,go:!!window.__go,note:[...document.querySelectorAll('p[role=status]')].map(e=>e.innerText).join(' / '),rows:[...document.querySelectorAll('li.animate-section-in > span:last-child')].map(e=>e.innerText.slice(0,40)),s:JSON.parse(localStorage.getItem('smd:history:v1')||'[]').map(e=>e.url.slice(8,30)+' '+!!e.savedAt)})})},1000)</script>`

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
      res.end(html + inject)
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

async function run(allowed, seconds) {
  const profile = mkdtempSync(join(tmpdir(), 'batch-desktop-'))
  const disk = join(profile, 'dl')
  mkdirSync(join(profile, 'Default'))
  mkdirSync(disk)
  const prefs = { download: { default_directory: normalize(disk), prompt_for_download: false } }
  if (allowed) prefs.profile = { default_content_setting_values: { automatic_downloads: 1 } }
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify(prefs))
  last = null
  const chrome = spawn(CHROME, [
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    // A covered window would report itself hidden, which is not the case under test.
    '--disable-features=CalculateNativeWinOcclusion',
    `http://localhost:${server.address().port}/__seed`,
  ])
  await new Promise((done) => setTimeout(done, seconds * 1000))
  const state = last
  const files = readdirSync(disk).filter((name) => !/.(tmp|crdownload)$/.test(name))
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' })
  else chrome.kill()
  return { files, saved: state?.s.filter((row) => row.endsWith(' true')).length, note: state?.note }
}

let failed = false
function check(what, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAILED'} ${what}: ${JSON.stringify(detail)}`)
  failed ||= !ok
}
const open = await run(true, 110)
// Two of the six savable links are photo posts and share one ZIP.
check('allowed: six links ticked, five files on disk', open.saved === 6 && open.files.length === 5, open)
const asked = await run(false, 50)
check('prompt unanswered: the rows wait for it', asked.saved === 1 && asked.files.length === 1 && /is asking/.test(asked.note), asked)
server.close()
server.closeAllConnections()
process.exit(failed ? 1 : 0)
