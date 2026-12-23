import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('install prompt placement', () => {
  it('portals past the paste bar, so arriving after paint moves nothing', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')
    const hero = readFileSync('src/components/DevAppLinks.tsx', 'utf8')

    expect(source).toContain('createPortal(')
    expect(source).toContain('getElementById(INSTALL_SLOT_ID)')
    // The proof that nothing moves is `pnpm cls`, scenario "installable".
    expect(source).toContain('useClearSlot(wanted)')
    expect(hero).toContain('id={INSTALL_SLOT_ID}')
  })

  it('never floats on a phone, where it would cover the paste bar', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')

    expect(source).not.toMatch(/className='[^']*(?<!sm:)\bfixed\b/)
    expect(source).toContain('sm:fixed')
  })

  it('keeps the offer and a closed card for the whole visit, through a result', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')

    // The component unmounts while a result shows. In its own state alone, the one event Chrome
    // sends was lost after the first paste, and a closed iPhone hint came back.
    expect(source).toMatch(/^const visit\b/m)
    expect(source).toContain('useState(visit.offer)')
    expect(source).toContain('useState(visit.closed)')
  })

  it('on a phone, Install spans the card and the close button is 40 px to tap', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')

    // Room for the close button used to pad the whole card, so Install stopped short of one side.
    expect(source).not.toMatch(/(?<!sm:)\bpe-9\b/)
    // With large system text the words ran out of the card: the text wraps under the icon.
    expect(source).toContain('flex flex-wrap')
    expect(source).toContain('grow basis-40')
    expect(source).toMatch(/aria-label=\{t\('installDismiss'\)\}\s+className='[^']*\bh-6 w-6\b[^']*\bbefore:-inset-2\b/)
  })

  it('with large text the card stays on screen and its title uses the whole line', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')

    // w-96 is 768 px at 200% text, and nothing can scroll a fixed card back into view.
    expect(source).toContain('sm:w-96 sm:max-w-[calc(100vw-2rem)]')
    // Once the text is under the icon, the close button is no longer beside the title.
    expect(source).toContain("className='@container flex flex-wrap")
    expect(source).toContain('@max-[13.25rem]:pe-0')
    // Tailwind's `sm` is 40rem. 640px is another width as soon as the browser font grows.
    expect(source).toContain("matchMedia('(min-width: 40rem)')")
  })

  it('the iOS hint has no button-shaped span, which drew dead clicks', () => {
    const source = readFileSync('src/components/InstallPrompt.tsx', 'utf8')

    // A bordered, filled pill reading "Share" looked tappable and did nothing.
    // Safari's own toolbar holds the real Share button; the hint only points at it.
    expect(source).not.toMatch(/<span[^>]*\bborder\b[^>]*>\s*<ExternalLinkIcon/)
    expect(source).not.toContain("t('installShare')")
  })
})
