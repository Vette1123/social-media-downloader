/**
 * A picture's bytes: straight from its host, or through `/api/image` when that host
 * lets a page show the picture but not read it.
 *
 * YouTube and X allow both. Pinterest and Snapchat do not, so in the 45 days to
 * 2026-12-27 "Save thumbnail" never once worked for them (30 failures, 11 people).
 */
export async function fetchPicture(url: string): Promise<Response> {
  // Already ours: asking again would only repeat the same answer.
  if (url.startsWith('/')) return fetch(url)
  const direct = await fetch(url).catch(() => null)
  return direct?.ok ? direct : fetch(`/api/image?url=${encodeURIComponent(url)}`)
}
