import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The small buttons on a finished result. Pinned from source: the runner has no DOM,
// and `pnpm shots --result --text 200 --phone-width 320` is the rendered check.
const src = (name: string) => readFileSync(`src/components/${name}.tsx`, 'utf8')

describe('buttons on a finished result', () => {
  it('leaves two to a line when the text is too big for it', () => {
    const row = /<div data-extras className='([^']+)'/.exec(src('DownloaderApp'))?.[1]
    expect(row).toContain('flex-wrap')
    expect(row).toContain('basis-[max(6rem,')
    expect(row).not.toContain('grid-cols')
  })

  it('wraps HD, Data saver and MP3 inside their pill', () => {
    const pill = /aria-label=\{t\('getItAsAria'\)\}\s+className='([^']+)'/.exec(src('DownloaderApp'))?.[1]
    expect(pill).toContain('flex-wrap')
  })

  it('keeps All and None on the card, and one photo to a line, at large text', () => {
    const app = src('DownloaderApp')
    expect(app).toMatch(/flex-wrap[^']*'>\s*<span[^>]*>\s*\{t\('selectToDownload'/)
    expect(app).toContain('minmax(min(100%,max(5.5rem,')
    // The ZIP tick box shrank to a third of its width beside its own label.
    expect(app).toMatch(/id='downloadAsZip'[\s\S]{0,700}flex-shrink-0/)
  })

  it.each([
    ['ThumbnailButton', 'busy'],
    ['ImageLightbox', 'downloading'],
  ])('%s keeps keyboard focus while it saves', (name, flag) => {
    const source = src(name)
    expect(source).toContain(`aria-disabled={${flag}}`)
    expect(source).not.toMatch(new RegExp(`\\sdisabled=\\{${flag}\\}`))
    // aria-disabled stops nothing by itself: the handler must.
    expect(source).toContain(`if (${flag}) return`)
  })

  it('says a failed thumbnail out loud', () => {
    expect(src('ThumbnailButton')).toMatch(/role='status'[^>]*>\s*\{failed && t\('thumbnailUnavailable'\)\}/)
  })

  it('shows a failed picture only under that picture', () => {
    expect(src('ImageLightbox')).toContain('{failedIndex === activeIndex && (')
  })
})
