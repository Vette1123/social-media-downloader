import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/app/globals.css', 'utf8')
const rules = [...css.matchAll(/^\.bg-blob(?:-\d)? \{[^}]*\}/gm)].map((m) => m[0])

describe('background glow', () => {
  // A real blur is repainted on every tap when there is no graphics card.
  it('is drawn with gradients, never a blur filter', () => {
    expect(rules).toHaveLength(4)
    for (const rule of rules) expect(rule).not.toMatch(/^\s*filter:/m)
    expect(rules.filter((r) => r.includes('radial-gradient('))).toHaveLength(3)
  })
})
