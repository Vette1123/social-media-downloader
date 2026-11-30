/**
 * Handing a file to the browser's own download manager.
 *
 * A hidden iframe rather than an anchor: `download` is ignored cross-origin, so
 * an anchor would navigate the tab. An attachment never becomes a document, so
 * the iframe stays blank; a document appearing in it means an error page came
 * back instead of a file, and that is the only outcome a page can observe.
 */
// Longer than the longest wait for the browser's own prompt.
const FRAME_LIFETIME_MS = 30 * 60_000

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

/** The longest a prompt is waited for; a forgotten one must not hold a run. */
const PROMPT_WAIT_MS = 60_000
/** A phone has no other window to be working in, so there it is a real prompt. */
const PROMPT_WAIT_TOUCH_MS = 10 * 60_000

export function onTouch(): boolean {
  return !!window.matchMedia?.('(pointer: coarse)').matches
}

function promptWaitMs(): number {
  return onTouch() ? PROMPT_WAIT_TOUCH_MS : PROMPT_WAIT_MS
}

const PROMPT_POLL_MS = 250

/**
 * Watches for the browser's own "download multiple files?" prompt, which holds
 * every later file until it is answered. No API reports it, but on Android it
 * takes the page's focus while leaving the page visible. Someone working in
 * another window looks the same, so one wait that times out ends the watching.
 */
export function promptWatch(
  doc: Pick<Document, 'hasFocus' | 'visibilityState'> = document,
  waitMs = promptWaitMs(),
) {
  let watching = doc.hasFocus()
  const pending = () => watching && doc.visibilityState === 'visible' && !doc.hasFocus()
  return {
    /** Resolves once the prompt is gone. `onAsk` runs if there was one. */
    async settled(onAsk: () => void, signal?: AbortSignal): Promise<void> {
      if (!pending()) return
      onAsk()
      const giveUpAt = Date.now() + waitMs
      // Focus alone ends it: a screen that went off is not an answer.
      while (watching && !doc.hasFocus() && !signal?.aborted) {
        if (Date.now() >= giveUpAt) watching = false
        await new Promise((resume) => setTimeout(resume, PROMPT_POLL_MS))
      }
    },
  }
}
