import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appReducer, initialState, type VideoMetadata } from './appReducer'
import { afterPaint, blurAfterPaint } from './clientEnv'

/**
 * What a phone draws in the frame a tap waits for. On Android Chrome the Download
 * tap was slow for its paint, not its script: hover effects a finger starts by
 * accident, and a loading card of thirteen separate layers mounted in the same frame.
 */

const css = readFileSync('src/app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const app = readFileSync('src/components/DownloaderApp.tsx', 'utf8').replace(/\r\n/g, '\n')

/** Selectors using :hover, with whether a real-pointer or reduced-motion block holds them. */
function hoverRules(source: string): { selector: string; gated: boolean }[] {
  const rules: { selector: string; gated: boolean }[] = []
  const open: string[] = []
  let text = ''
  for (const ch of source) {
    if (ch === '{') {
      const head = text.trim()
      const gated = open.some((h) => /^@media.*(hover: hover|prefers-reduced-motion)/.test(h))
      if (!head.startsWith('@') && head.includes(':hover')) rules.push({ selector: head, gated })
      open.push(head)
      text = ''
    } else if (ch === '}') {
      open.pop()
      text = ''
    } else if (ch === ';') text = ''
    else text += ch
  }
  return rules
}

describe('a tap on a phone', () => {
  it('starts no blurred shadow, glow or lift that only a mouse should', () => {
    // Reduced motion turns a hover off, which touch may do too.
    const rules = hoverRules(css)
    expect(rules.length).toBeGreaterThan(5)
    expect(rules.filter((r) => !r.gated).map((r) => r.selector)).toEqual([])
  })

  it('draws the loading card as one pulsing layer, after the button has reacted', () => {
    const skeleton = app.slice(app.indexOf('function ResultsSkeleton()'))
    const body = skeleton.slice(0, skeleton.indexOf('\n}'))
    expect(body.match(/animate-pulse/g)).toHaveLength(1)
    expect(body).toContain('motion-reduce:animate-none')
    expect(app).toMatch(/<AfterPaint [\s\S]{0,500}<ResultsSkeleton \/>\s*<\/AfterPaint>/)
  })

  // Two empty frames on a second submit collapsed the page by 844 px and threw it back.
  it('shows the loading card at once when it replaces a result or a message', () => {
    const reset = { type: 'RESET_DOWNLOAD_STATE' } as const
    const error = appReducer(initialState, { type: 'SET_MESSAGE', payload: { kind: 'error', text: 'no' } })
    const result = appReducer(initialState, { type: 'SET_VIDEO_METADATA', payload: { title: 't' } as VideoMetadata })
    expect(appReducer(error, reset).replacedResult).toBe(true)
    expect(appReducer(result, reset).replacedResult).toBe(true)
    expect(appReducer(initialState, reset).replacedResult).toBe(false)
    // The submit after that starts from an empty space again.
    expect(appReducer(appReducer(result, reset), reset).replacedResult).toBe(false)
    expect(app).toContain('<AfterPaint now={state.replacedResult}>')
    expect(app).toContain('useState(now)')
  })
})

describe('afterPaint', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  /** Fake frames; returns the function that draws the pending one. */
  const fakeFrames = () => {
    vi.useFakeTimers()
    let frame: (() => void) | null = null
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
      frame = fn
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', () => {
      frame = null
    })
    return () => frame?.()
  }

  it('waits for the frame and then for its paint', () => {
    const drawFrame = fakeFrames()
    const run = vi.fn()
    afterPaint(run)
    drawFrame()
    expect(run).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(run).toHaveBeenCalledTimes(1)
  })

  const field = (invalid: string) => ({ getAttribute: () => invalid, blur: vi.fn() })
  it('lets go of the paste box only after the tap is on screen', () => {
    const drawFrame = fakeFrames()
    const input = field('false')
    blurAfterPaint(input as unknown as HTMLElement)
    drawFrame()
    expect(input.blur).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(input.blur).toHaveBeenCalledTimes(1)
  })

  it('leaves the cursor in a box the tap marked as wrong', () => {
    const drawFrame = fakeFrames()
    const input = field('true')
    blurAfterPaint(input as unknown as HTMLElement)
    drawFrame()
    vi.runAllTimers()
    expect(input.blur).not.toHaveBeenCalled()
  })

  it('holds the paste box through the Download press only on touch, with a link typed', () => {
    expect(app).toContain("const tapKeepsField = !finePointer && state.url.trim() !== ''")
    expect(app).toContain('if (tapKeepsField && document.activeElement === inputRef.current) e.preventDefault()')
    expect(app).toContain('if (tapKeepsField) blurAfterPaint(inputRef.current)')
  })

  it('clears the error of the last tap before any branch can return, or the keyboard stays', () => {
    const body = app.slice(app.indexOf('const handleProcess = async ('))
    expect(body.indexOf('setUrlError(null)')).toBeGreaterThan(0)
    expect(body.indexOf('setUrlError(null)')).toBeLessThan(body.indexOf('emptyBoxDownload(state)'))
  })

  it('can be cancelled before the frame, and between the frame and the paint', () => {
    const drawFrame = fakeFrames()
    const run = vi.fn()
    afterPaint(run)()
    drawFrame()
    vi.runAllTimers()
    const cancel = afterPaint(run)
    drawFrame()
    cancel()
    vi.runAllTimers()
    expect(run).not.toHaveBeenCalled()
  })
})

describe('the ring around a box that has the cursor', () => {
  // This stylesheet is outside Tailwind's layers, so a value set on .surface beats every
  // utility: from 2026-07-31 to 2026-12-31 no focus or error colour ever showed.
  it('leaves the line colour of a plain surface to the caller', () => {
    const plain = css.match(/(?<=^|\})\s*\.surface(?:-raised)?\s*\{[^}]*\}/g) ?? []
    expect(plain).toHaveLength(2)
    for (const rule of plain) expect(rule).not.toMatch(/--surface-line\s*:/)
  })

  it('lights at once: a fade repainted the bar 27 times in the frames a tap waits on', () => {
    const batch = readFileSync('src/components/BatchPanel.tsx', 'utf8')
    const boxes = [
      app.match(/ref=\{pasteBarRef\}\s+elevation='raised'\s+className=\{`([^`]*)`/)?.[1],
      ...[...batch.matchAll(/className='([^']*focus-within:\[--surface-line[^']*)'/g)].map((m) => m[1]),
    ]
    expect(boxes).toHaveLength(3)
    for (const classes of boxes) expect(classes).not.toMatch(/\btransition|\bduration-/)
  })

  it('rests on the same line colour as everything else', () => {
    const line = css.match(/--line:\s*([^;]+);/)?.[1]
    const initial = css.match(/@property --surface-line\s*\{[^}]*initial-value:\s*([^;]+);/)?.[1]
    expect(line).toBeTruthy()
    expect(initial).toBe(line)
  })
})
