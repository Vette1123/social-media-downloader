import { describe, expect, it } from 'vitest'
import { batchSaveSources } from './batchSave'

const CDN = 'https://video.twimg.com/a.mp4'
const PROXY = '/api/video?url=x'

describe('batchSaveSources', () => {
  it('hands an attachment tunnel over as it is', () => {
    expect(
      batchSaveSources({ directVideoUrl: CDN, directIsAttachment: true }, PROXY, 'a.mp4', true).handoff,
    ).toBe(CDN)
  })

  it('never reads a proxied video into the page when the browser can save it', () => {
    expect(batchSaveSources(undefined, PROXY, 'a.mp4', true).handoff).toBe(PROXY + '&dl=a.mp4')
  })

  it('never navigates to a raw CDN file, which would play instead of saving', () => {
    expect(
      batchSaveSources({ directVideoUrl: CDN, directIsAttachment: false }, PROXY, 'a.mp4', true).handoff,
    ).toBe(PROXY + '&dl=a.mp4')
  })

  it('reads in the page where there is no download manager', () => {
    expect(batchSaveSources({ directVideoUrl: CDN }, PROXY, 'a.mp4', false)).toEqual({
      handoff: null,
      fetch: [CDN, PROXY],
    })
    expect(batchSaveSources(undefined, undefined, 'a.mp4', true)).toEqual({ handoff: null, fetch: [] })
  })
})
