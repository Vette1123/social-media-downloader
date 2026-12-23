import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const layout = readFileSync('src/app/layout.tsx', 'utf8')
const css = readFileSync('src/app/globals.css', 'utf8')

describe('fonts', () => {
  // Geist was preloaded on every page, 29 KB ahead of the content, and no rule ever used it.
  it('loads no web font that no style uses', () => {
    const loaded = [...layout.matchAll(/variable: '(--font-[\w-]+)'/g)].map((m) => m[1])
    expect(loaded.filter((name) => !css.includes(name))).toEqual([])
  })

  it('gives Arabic headings a weight that has Arabic letters on Windows', () => {
    expect(css).toMatch(/:lang\(ar\) \.font-extrabold \{\s*font-weight: 700;/)
  })

  it('keeps the lines of an Arabic heading apart', () => {
    const height = css.match(/:lang\(ar\) \.font-extrabold \{[^}]*line-height: ([\d.]+)/)?.[1]
    expect(Number(height)).toBeGreaterThanOrEqual(1.3)
  })
})

describe('the link field', () => {
  // With text at 200% the Paste chip covered the whole link field on a phone.
  it('leaves the link field room when large text makes the row narrow', () => {
    const app = readFileSync('src/components/DownloaderApp.tsx', 'utf8')
    const field = app.slice(app.lastIndexOf("<div className='@container", app.indexOf("type='url'")))
    expect(field).toMatch(/pe-\[4\.75rem\] @max-\[13rem\]:pe-12/)
    expect(field).toMatch(/@max-\[13rem\]:sr-only'>\{t\('paste'\)\}/)
  })

  // dir='auto' on an empty field is left-to-right, whatever the page is.
  it('starts the empty link field where the language starts, with the chip at its end', () => {
    const app = readFileSync('src/components/DownloaderApp.tsx', 'utf8')
    const field = app.slice(app.lastIndexOf('<input', app.indexOf("type='url'")))
    expect(field).toMatch(/^<input[^>]*?dir=\{state\.url \? 'auto' : undefined\}/)
    expect(field.slice(0, field.indexOf('</button>'))).not.toMatch(/\b(?:pl|pr|left|right)-[\d[]/)
  })
})
