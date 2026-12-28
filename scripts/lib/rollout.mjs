/**
 * Waits until a release answers everywhere, not only once.
 *
 * For about 45 s after a deploy, Cloudflare answers some requests with the
 * version before it. On 2026-12-28 a deploy that added a page failed its smoke
 * test that way: pass 1 read the old sitemap, and pass 2, eight seconds later,
 * the old 404 for a page pass 1 had already seen.
 *
 * So one good round proves nothing: `clean` good rounds in a row do. It gives
 * up at `maxMs` and says so. The caller then runs its checks anyway, and a page
 * that is really missing still fails them.
 *
 * `now` and `sleep` are injectable for the test.
 */
export async function waitForRollout(
  roundIsGood,
  {
    clean = 3,
    gapMs = 5_000,
    maxMs = 90_000,
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  const started = now()
  let streak = 0
  for (;;) {
    streak = (await roundIsGood()) ? streak + 1 : 0
    const waitedMs = now() - started
    if (streak >= clean) return { settled: true, waitedMs }
    if (waitedMs + gapMs > maxMs) return { settled: false, waitedMs }
    await sleep(gapMs)
  }
}
