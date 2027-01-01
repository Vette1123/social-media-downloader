import { describe, expect, it } from 'vitest'
import { decodeEntities } from './htmlExtract'

describe('decodeEntities', () => {
  // Every code here reached a visitor's title in the 30 days to 2027-01-02.
  it.each([
    ['Perch&egrave; no', 'Perchè no'],
    ['S&atilde;o Paulo, Par&aacute;', 'São Paulo, Pará'],
    ['&Ccedil;a va, No&euml;l', 'Ça va, Noël'],
    ['Really&quest; Yes&comma; really&period;', 'Really? Yes, really.'],
    ['Part 2&colon; the end &lpar;HD&rpar;&excl;', 'Part 2: the end (HD)!'],
    ['2026&ndash;2027 &mdash; &ldquo;hi&rdquo;&hellip;', '2026–2027 — “hi”…'],
    ['Flat! &#129321;&#x1F4C4; Ben &amp; Jerry&#39;s', "Flat! 🤩📄 Ben & Jerry's"],
  ])('reads %s', (raw, shown) => {
    expect(decodeEntities(raw)).toBe(shown)
  })

  it('leaves a code it does not know as it came', () => {
    expect(decodeEntities('a &madeup; b & c')).toBe('a &madeup; b & c')
    expect(decodeEntities('&constructor;')).toBe('&constructor;')
  })

  // String.fromCodePoint throws on these, and one title would fail the whole download.
  it.each(['&#99999999;', '&#x110000;', '&#x;'])('does not throw on %s', (raw) => {
    expect(decodeEntities(raw)).toBe(raw)
  })
})
