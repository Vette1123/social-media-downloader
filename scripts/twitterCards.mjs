// The X card of a page is its OpenGraph card, byte for byte. Each used to be a route of its
// own (19 `twitter-image.tsx` files), so every build drew and recompressed the same picture
// twice: 74 of 290 "pages" and about a minute. Pages now name the OpenGraph file, and this
// copy keeps the `/twitter-image` URLs that posts already on X point at.
import { copyFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/** @param {string[]} files export files @returns {Array<[string, string]>} [source, copy] */
export function twitterTwins(files) {
  return files
    .filter((file) => basename(file) === 'opengraph-image')
    .map((file) => [file, join(dirname(file), 'twitter-image')])
}

/** Writes the copies and returns their paths. */
export function copyTwitterCards(files) {
  return twitterTwins(files).map(([from, to]) => {
    copyFileSync(from, to)
    return to
  })
}
