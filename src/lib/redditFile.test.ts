import { describe, expect, it } from 'vitest'
import { isoSeconds } from './isoDuration'
import { parseRedditFileList, redditFileId } from './redditFile'
import { detectPlatform } from './validator'

// Cut from three real lists on 2027-01-02, in the order Reddit wrote them.
const track = (attributes: string, file: string) =>
  `<Representation ${attributes} mimeType="video/mp4">
     <AudioChannelConfiguration value="2" />
     <BaseURL>${file}</BaseURL><SegmentBase indexRange="918-997"><Initialization range="0-917" /></SegmentBase>
   </Representation>`
const list = (duration: string, ...tracks: string[]) =>
  `<MPD mediaPresentationDuration="${duration}" minBufferTime="PT4S"><Period duration="${duration}"><AdaptationSet maxHeight="1350">${tracks.join('\n')}</AdaptationSet></Period></MPD>`
const at = (id: string, file: string) => `https://v.redd.it/${id}/${file}`

describe('parseRedditFileList', () => {
  it('takes the tallest picture and the best sound of a 2026 video', () => {
    const xml = list(
      'PT1M17S',
      track('bandwidth="195402" height="276" width="220"', 'CMAF_220.mp4'),
      track('bandwidth="2326766" height="900" width="720"', 'CMAF_720.mp4'),
      track('bandwidth="1186984" height="600" width="480"', 'CMAF_480.mp4'),
      track('audioSamplingRate="48000" bandwidth="67856"', 'CMAF_AUDIO_64.mp4'),
      track('audioSamplingRate="48000" bandwidth="132331"', 'CMAF_AUDIO_128.mp4'),
    )
    expect(parseRedditFileList('2bbahy5bfvhh1', xml)).toEqual({
      videoUrl: at('2bbahy5bfvhh1', 'CMAF_720.mp4'),
      audioUrl: at('2bbahy5bfvhh1', 'CMAF_AUDIO_128.mp4'),
      duration: 77,
    })
  })

  it('reads the names of 2019, which have no extension', () => {
    const xml = list(
      'PT15.767S',
      track('bandwidth="1238954" height="480" width="480"', 'DASH_480'),
      track('audioSamplingRate="48000" bandwidth="130550"', 'audio'),
    )
    expect(parseRedditFileList('he6puue63u131', xml)).toEqual({
      videoUrl: at('he6puue63u131', 'DASH_480'),
      audioUrl: at('he6puue63u131', 'audio'),
      duration: 16,
    })
  })

  it('says a video of 2018 with no sound track is silent', () => {
    const xml = list(
      'PT13.7S',
      track('bandwidth="2197862" height="480" width="270"', 'DASH_2_4_M'),
      track('bandwidth="8533389" height="1080" width="608"', 'DASH_9_6_M'),
    )
    expect(parseRedditFileList('gyh95hiqc0b11', xml)).toMatchObject({
      videoUrl: at('gyh95hiqc0b11', 'DASH_9_6_M'),
      audioUrl: '',
    })
  })

  it('never takes captions for the sound', () => {
    const xml = list('PT17S', track('height="480"', 'DASH_480.mp4'), track('bandwidth="900"', 'wh_ben_en.vtt'))
    expect(parseRedditFileList('a', xml)?.audioUrl).toBe('')
  })

  it('takes nothing from a page that is no list, or a list that points elsewhere', () => {
    expect(parseRedditFileList('x', '<html>Access denied</html>')).toBeNull()
    expect(parseRedditFileList('x', list('PT1S', track('height="480"', 'https://other.example/a.mp4')))).toBeNull()
  })
})

describe('redditFileId', () => {
  it.each([
    'https://v.redd.it/2bbahy5bfvhh1',
    'v.redd.it/2bbahy5bfvhh1/DASH_720.mp4?source=fallback',
    ' https://www.reddit.com/video/2bbahy5bfvhh1 ',
  ])('reads %s', (url) => {
    expect(redditFileId(url)).toBe('2bbahy5bfvhh1')
    expect(detectPlatform(url.trim())).toBe('reddit')
  })

  it.each([
    'https://www.reddit.com/r/aww/comments/abc123/v/',
    'https://example.com/?u=https://v.redd.it/2bbahy5bfvhh1',
    'https://v.redd.it/',
  ])('leaves %s alone', (url) => expect(redditFileId(url)).toBeNull())
})

describe('isoSeconds', () => {
  it.each([
    ['PT1H2M3S', 3723],
    ['PT1M6S', 66],
    ['PT15.767S', 16],
    ['', 0],
    ['1:06', 0],
  ])('reads "%s"', (iso, seconds) => expect(isoSeconds(iso)).toBe(seconds))
})
