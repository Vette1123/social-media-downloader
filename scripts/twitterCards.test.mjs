import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { twitterTwins } from './twitterCards.mjs'

describe('twitter cards', () => {
  it('copies every OpenGraph card next to itself, and nothing else', () => {
    const files = [
      'out/opengraph-image',
      'out/es/tiktok-downloader/opengraph-image',
      'out/icons/192',
      'out/index.html',
    ]
    expect(twitterTwins(files)).toEqual([
      ['out/opengraph-image', join('out', 'twitter-image')],
      ['out/es/tiktok-downloader/opengraph-image', join('out', 'es', 'tiktok-downloader', 'twitter-image')],
    ])
  })

  it('no route draws the same card a second time', () => {
    const routes = readdirSync('src/app', { recursive: true }).map(String)
    expect(routes.some((f) => f.endsWith('opengraph-image.tsx'))).toBe(true)
    expect(routes.filter((f) => /twitter-image\.[jt]sx?$/.test(f))).toEqual([])
  })
})
