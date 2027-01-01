/** `errorMessages` and `analyticsErrors` recognise these words. */
const DAILY_LIMIT_MESSAGE = 'The downloader used up its requests for today (Cloudflare error 1027).'

/**
 * The error a refused answer becomes, with its status where retry.ts looks for it.
 *
 * Cloudflare's error 1027 is a 429 too, but it is our Worker's daily limit, not a platform
 * slowing us down: it lasts until 00:00 UTC, so it gets its own sentence.
 */
export function refusalError(status: number, body: string, otherwise = `HTTP ${status}`) {
  const capped = status === 429 && /\berror 1027\b/i.test(body)
  return Object.assign(new Error(capped ? DAILY_LIMIT_MESSAGE : otherwise), { response: { status } })
}

export function isDailyLimit(error: unknown): error is Error {
  return error instanceof Error && error.message === DAILY_LIMIT_MESSAGE
}

/**
 * Read POST /api/download's answer. The route always answers JSON, but a WAF
 * challenge or an edge error page in front of it answers HTML, and
 * `response.json()` on that throws "Unexpected token '<'": a message that names
 * nothing and is filed as our fault. This names the status instead, so
 * `failureCode` can tell a challenge (403, unavailable) from a crash (5xx, ours).
 */
export async function readResolveAnswer<T>(response: Response): Promise<T> {
  const text = await response.text()
  try {
    return JSON.parse(text) as T
  } catch {
    // Our route never sends this, so the connection dropped part-way. With no status on
    // it, the error is retried like any other dropped connection (resolve.ts).
    if (response.ok) throw new Error('The answer was cut off on the way (network error). Please try again.')
    throw refusalError(
      response.status,
      text,
      `The server answered HTTP ${response.status} instead of a result. Please try again.`,
    )
  }
}
