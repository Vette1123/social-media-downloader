import { describe, expect, it } from 'vitest'
import { missingWords, pageWords, queryGaps, wordTotals } from './query-gaps.mjs'

const html =
  '<title>Vimeo to MP4</title><meta name="description" content="A file for every player"/>' +
  '<script>const convert = 1</script><style>.apps{}</style><p>Don&#x27;t paste <b>twice</b> in بنك أبوظبي الأول</p>'

describe('query gaps', () => {
  it('reads text, title and description, never code or styles', () => {
    const page = pageWords(html)
    for (const w of ['vimeo', 'mp4', 'player', 'twice']) expect(page.has(w), w).toBe(true)
    for (const w of ['convert', 'apps', 'const']) expect(page.has(w), w).toBe(false)
  })

  it('names what the page never says, and skips filler', () => {
    expect(missingWords('how to convert vimeo to mp4', pageWords(html))).toEqual(['convert'])
    expect(missingWords('the players', pageWords(html))).toEqual([])
  })

  it('takes a converter for the page that converts', () => {
    expect(missingWords('vimeo converter', pageWords('<p>Convert Vimeo</p>'))).toEqual([])
  })

  it('takes Arabic spellings of one word for one word', () => {
    expect(missingWords('بنك ابو ظبي', pageWords(html))).toEqual([])
    expect(missingWords('تحميل فيديو', pageWords('<p>تحميل الفيديو</p>'))).toEqual([])
  })

  it('groups by page, most seen first, without scrapers and deep positions', () => {
    const row = (page, query, impressions, position = 8) => ({ page, query, impressions, position })
    const text = new Map([['/a', pageWords(html)], ['/b', pageWords('<p>facebook reels</p>')]])
    const gaps = queryGaps(
      [
        row('/a', 'vimeo convert', 8),
        row('/b', 'facebook reels apps', 3),
        row('/b', 'reels download apps', 9),
        row('/b', 'facebook reels', 50),
        row('/a', 'convert inurl:vimeo', 40),
        row('/a', 'lock screen', 40, 71),
        row('/gone', 'anything else', 99),
      ],
      text,
    )
    expect(gaps.map((g) => [g.page, g.impressions])).toEqual([['/b', 12], ['/a', 8]])
    expect(wordTotals(gaps[0])).toEqual([['apps', 12], ['download', 9]])
  })
})
