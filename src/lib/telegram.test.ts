import { afterEach, describe, expect, it, vi } from 'vitest'

// The webhook's own logic — token gate, secret gate, message shaping, reply
// failure handling — is what this file tests. The resolver chain has its own
// suites; here it is a deterministic stand-in.
vi.mock('./downloader', () => ({
  Downloader: class {
    async downloadVideo(url: string) {
      return {
        id: 'kinetic',
        title: url.includes('marks') ? 'Tom & Jerry <3' : 'A fine catch',
        url,
        thumbnail: '',
        duration: 0,
        author: 'someone',
        description: '',
        downloadUrl: url.includes('public.app')
          ? 'https://cdn.example/master.m3u8'
          : 'https://cdn.example/kinetic.mp4',
        isPhotoCarousel: false,
      }
    }
  },
}))

import { handleTelegram } from './telegram'

type SendHook = (url: string, body: unknown) => void

const sent: Array<{ url: string; body: { [k: string]: unknown } }> = []

function stubFetch(hook?: SendHook): ReturnType<typeof vi.fn> {
  return vi.fn(function stubbed(
    this: unknown,
    input: RequestInfo | URL,
    init?: { body?: string },
  ) {
    const url = String(input)
    const body = init?.body
    if (url.startsWith('https://api.telegram.org/')) {
      const parsed = JSON.parse(body ?? '{}')
      sent.push({ url, body: parsed })
      hook?.(url, parsed)
      return Promise.resolve(new Response('{}', { status: 200 }))
    }
    // The resolve: an og:video page the generic scrape can answer from.
    return Promise.resolve(
      new Response(
        `<html><head><meta property="og:video" content="https://cdn.example/kinetic.mp4"><meta property="og:title" content="A fine catch"></meta><meta property="og:image" content="https://cdn.example/poster.jpg"><meta property="og:description" content="tr"></head><body></body></html>`,
        { status: 200, headers: { 'content-type': 'text/html' } },
      ),
    )
  })
}

function update(text: string, languageCode?: string): Request {
  return new Request('https://www.socialdownloader.space/api/telegram', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      message: {
        chat: { id: 9001 },
        from: languageCode ? { language_code: languageCode } : undefined,
        text,
        date: Math.floor(Date.now() / 1000),
      },
    }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.TELEGRAM_BOT_TOKEN
  delete process.env.TELEGRAM_WEBHOOK_SECRET
  sent.length = 0
})

describe('the telegram webhook', () => {
  it('answers enabled:false with nothing sent when no token exists', async () => {
    const response = await handleTelegram(update('https://x.example/1'))
    expect(response.status).toBe(200)
    expect(JSON.stringify(await response.json())).toContain('"enabled":false')
    expect(sent).toHaveLength(0)
  })

  it('rejects a delivery whose secret header does not match', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    process.env.TELEGRAM_WEBHOOK_SECRET = 'whisper'
    const response = await handleTelegram(
      new Request('https://www.socialdownloader.space/api/telegram', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-telegram-bot-api-secret-token': 'wrong',
        },
        body: JSON.stringify({ message: { chat: { id: 1 }, text: 'hi' } }),
      }),
    )
    expect(response.status).toBe(401)
    expect(sent).toHaveLength(0)
  })

  it('sends a playlist-only video to the page that can join it', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal('fetch', stubFetch())
    await handleTelegram(update('https://public.app/video/sp_a1'))
    const message = sent.find((s) => s.url.includes('/sendMessage'))
    const reply = JSON.stringify(message?.body)
    expect(reply).toContain('https://www.socialdownloader.space/?url=https%3A%2F%2Fpublic.app%2Fvideo%2Fsp_a1')
    expect(reply).not.toContain('/api/video')
  })

  it('replies with a save button resolved through the same chain as the site', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    const fetchSpy = stubFetch()
    vi.stubGlobal('fetch', fetchSpy)

    const response = await handleTelegram(update('look at https://www.someblog.example/watch/1 please'))
    expect(response.status).toBe(200)

    const message = sent.find((s) => s.url.includes('/sendMessage'))
    expect(message).toBeTruthy()
    expect(message!.body.chat_id).toBe(9001)
    expect(String(message!.body.text)).toContain('A fine catch')
    const markup = message!.body.reply_markup as {
      inline_keyboard: Array<Array<{ text: string; url: string }>>
    }
    expect(markup.inline_keyboard[0][0].url).toBe(
      'https://www.socialdownloader.space/api/video?url=' +
        encodeURIComponent('https://cdn.example/kinetic.mp4'),
    )
    // The URL the user sent must survive into the reply, so the button is
    // traceable to its source when the message is forwarded.
    expect(String(message!.body.text)).toContain('someblog.example/watch/1')
  }, 15000)

  it('answers a plain greeting with instructions and no resolve', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    const fetchSpy = stubFetch()
    vi.stubGlobal('fetch', fetchSpy)

    await handleTelegram(update('hello'))
    expect(sent).toHaveLength(1)
    expect(String(sent[0].body.text)).toContain('Send me a link')
    // No video resolve happened: nothing fetched beyond the bot API reply.
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('swallows a fetch failure of its own reply rather than wedging the webhook', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('selection is not open')),
    )
    const response = await handleTelegram(update('hello again'))
    expect(response.status).toBe(200)
  })

  // Replies are parse_mode HTML: a raw `&` or `<` in a title or a link makes
  // Telegram reject the whole message, and the bot looks dead.
  it('escapes the title and link it echoes back', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal('fetch', stubFetch())
    await handleTelegram(update('https://example.com/marks?a=1&b=2'))
    const text = String(sent.at(-1)?.body.text)
    expect(text).toContain('Tom &amp; Jerry &lt;3')
    expect(text).toContain('https://example.com/marks?a=1&amp;b=2')
    expect(text).not.toMatch(/&(?!amp;|lt;|gt;)/)
  })

  // The greeting is the bot's landing page: it answers in the reader's language
  // and links the site, the same way the site links the bot.
  it("greets in the reader's language and links the site", async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal('fetch', stubFetch())
    await handleTelegram(update('/start', 'ar'))
    const text = String(sent.at(-1)?.body.text)
    expect(text).toContain('أرسل')
    expect(text).toContain('socialdownloader.space')
  })

  it('falls back to English for a language the site does not speak', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal('fetch', stubFetch())
    await handleTelegram(update('/start', 'de'))
    expect(String(sent.at(-1)?.body.text)).toContain('Send me a link')
  })

  it('answers /help with what works and what does not', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'token-1'
    vi.stubGlobal('fetch', stubFetch())
    await handleTelegram(update('/help', 'pt-br'))
    const text = String(sent.at(-1)?.body.text)
    expect(text).toContain('TikTok')
    expect(text).toMatch(/privad/i)
  })
})
