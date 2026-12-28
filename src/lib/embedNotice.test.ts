import { describe, expect, it } from 'vitest'

import { embedNotice, embedSite } from './embedNotice'

describe('embedNotice', () => {
  it('warns on an embed with nothing to save', () => {
    expect(embedNotice({ hasEmbed: true, hasVideo: false, hasAudio: false })).toBe('play_only')
  })
  it('points at the MP3 when only the audio can be saved', () => {
    expect(embedNotice({ hasEmbed: true, hasVideo: false, hasAudio: true })).toBe('audio_only')
  })
  it('stays quiet when the video downloads or there is no embed', () => {
    expect(embedNotice({ hasEmbed: true, hasVideo: true, hasAudio: true })).toBeNull()
    expect(embedNotice({ hasEmbed: false, hasVideo: false, hasAudio: true })).toBeNull()
  })
})

describe('embedSite', () => {
  it('names the site whose player is on the card', () => {
    expect(embedSite('https://player.vimeo.com/video/76979871')).toBe('Vimeo')
    expect(embedSite('https://www.dailymotion.com/embed/video/xc04nhi')).toBe('Dailymotion')
    expect(embedSite('https://www.youtube-nocookie.com/embed/kJQP7kiw5Fk')).toBe('YouTube')
  })
})
