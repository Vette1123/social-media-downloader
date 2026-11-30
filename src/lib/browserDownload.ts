/**
 * Handing a file to the browser's own download manager.
 *
 * A hidden iframe rather than an anchor: `download` is ignored cross-origin, so
 * an anchor would navigate the tab. An attachment never becomes a document, so
 * the iframe stays blank; a document appearing in it means an error page came
 * back instead of a file, and that is the only outcome a page can observe.
 */
const FRAME_LIFETIME_MS = 120_000

/** Whether the frame ended up showing a page instead of saving a file. */
export function frameShowsPage(frame: Pick<HTMLIFrameElement, 'contentWindow'>): boolean {
  try {
    const href = frame.contentWindow?.location.href
    return !!href && href !== 'about:blank'
  } catch {
    // Unreadable means cross-origin, and only a loaded document is that: the
    // browser's error page, or a tunnel's.
    return true
  }
}

export function startBrowserDownload(url: string, onFail?: () => void): void {
  const frame = document.createElement('iframe')
  frame.style.display = 'none'
  // Some origins serve a truncated file to any request carrying a referrer
  // that is not their own, and ours always is.
  frame.referrerPolicy = 'no-referrer'
  frame.addEventListener('load', () => {
    if (frameShowsPage(frame)) onFail?.()
  })
  frame.src = url
  document.body.appendChild(frame)
  setTimeout(() => frame.remove(), FRAME_LIFETIME_MS)
}
