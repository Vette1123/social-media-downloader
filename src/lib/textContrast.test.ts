import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * White at 45% on the card surface is 4.47:1 and at 40% is 3.8:1; body text needs
 * 4.5:1 (WCAG AA). `text-white/40` stays legal for icons, which need 3:1, and
 * lower only for hidden separators.
 */
const DIR = join(process.cwd(), 'src', 'components')
const FAINT = /text-white\/4[1-9]\b|placeholder(?::text)?-white\/[1-4]\d?\b|<button[^>]*text-white\/[1-3]\d\b/g

describe('text contrast', () => {
  it('keeps text and placeholders at 50% white or brighter', () => {
    const faint = readdirSync(DIR)
      .filter((name) => name.endsWith('.tsx'))
      .flatMap((name) => (readFileSync(join(DIR, name), 'utf8').match(FAINT) ?? []).map((hit) => `${name}: ${hit.slice(-40)}`))
    expect(faint).toEqual([])
  })
})
