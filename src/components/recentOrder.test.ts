import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// No DOM in this suite; the seam is the source, as in LazyFAQ.test.ts.
// A returning visitor's Recent list is already on screen. Waiting for the
// thumbnail snapshot before writing the new row grew that list seconds after
// the result had scrolled into place and pushed the result down by a row:
// 0.09 CLS on a phone with one saved link, 0.05 with five. The row must be
// written at resolve time and only its thumbnail filled in later, in place.
const src = readFileSync(new URL('./DownloaderApp.tsx', import.meta.url), 'utf8')
const start = src.indexOf('const rememberInHistory = async')
const end = src.indexOf('// Re-resolve the current result', start)
const remember = src.slice(start, end)

describe('recent row on resolve', () => {
  it('writes the row before waiting for the thumbnail snapshot', () => {
    expect(start).toBeGreaterThan(-1)
    const write = remember.indexOf('addHistory(')
    const wait = remember.indexOf('await captureThumbnail')
    expect(write).toBeGreaterThan(-1)
    expect(wait).toBeGreaterThan(write)
  })

  it('fills the snapshot in through setHistoryThumbnail after the wait', () => {
    expect(remember).toMatch(/await captureThumbnail[\s\S]*setHistoryThumbnail\(target, snap\)/)
    expect(src).toMatch(/setHistoryThumbnail,/)
  })

  it('counts a link once, not again for every quality picked on it', () => {
    const repick = src.slice(end, src.indexOf('const processBatch', end))
    const picked = repick.slice(0, repick.indexOf('rememberPlatformFormat('))
    expect(picked).toContain('rememberInHistory(target')
    expect(picked + remember).not.toContain('recordResolve(')
    expect(src.match(/[^/ ]*recordResolve\(\)/g)).toHaveLength(2)
  })

  it('does not make the next batch link wait for the previous thumbnail', () => {
    expect(src).not.toMatch(/await rememberInHistory\(/)
  })
})
