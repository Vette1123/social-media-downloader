import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fetchPicture } from './fetchPicture'

const PIN = 'https://i.pinimg.com/564x/aa/bb/cc.jpg?x=1&y=2'
const PROXIED = `/api/image?url=${encodeURIComponent(PIN)}`

/** A network where only our own addresses can be read, as on Pinterest and Snapchat. */
function network(direct: () => Response) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    return url.startsWith('/') ? new Response('ours') : direct()
  })
  return asked
}

afterEach(() => vi.unstubAllGlobals())

describe('reading a picture', () => {
  it('goes through our proxy when the host will not let a page read it', async () => {
    const asked = network(() => {
      throw new TypeError('Failed to fetch')
    })
    expect(await (await fetchPicture(PIN)).text()).toBe('ours')
    expect(asked).toEqual([PIN, PROXIED])
  })

  it('goes through our proxy when the host refuses it', async () => {
    const asked = network(() => new Response('', { status: 403 }))
    expect(await (await fetchPicture(PIN)).text()).toBe('ours')
    expect(asked).toEqual([PIN, PROXIED])
  })

  it('stays off our server when the host allows it', async () => {
    const asked = network(() => new Response('theirs'))
    expect(await (await fetchPicture(PIN)).text()).toBe('theirs')
    expect(asked).toEqual([PIN])
  })

  it('asks for our own address once', async () => {
    const asked = network(() => new Response('theirs'))
    await fetchPicture(PROXIED)
    expect(asked).toEqual([PROXIED])
  })

  it.each(['ThumbnailButton', 'ImageLightbox'])('is what %s saves with', (name) => {
    expect(readFileSync(`src/components/${name}.tsx`, 'utf8')).toContain('await fetchPicture(')
  })
})
