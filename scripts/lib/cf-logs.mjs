/** The argument and grouping rules of `pnpm cf:logs`, apart so they can be tested. */

export function parseLogArgs(argv) {
  const words = []
  const options = { days: 3, limit: 200, shapes: false, at: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--shapes') options.shapes = true
    else if (arg === '--at') {
      // No zone means UTC, like the times this prints. Date.parse would take it as this PC's own.
      const time = String(argv[++i]).replace(' ', 'T')
      const at = Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(time) ? time : time + 'Z')
      if (Number.isNaN(at)) throw new Error('cf-logs: --at needs a time, such as 2026-12-24T06:19:41Z')
      options.at = at
    }
    else if (arg === '--days' || arg === '--limit') {
      const n = Number(argv[++i])
      if (!(n > 0)) throw new Error(`cf-logs: ${arg} needs a number above 0`)
      options[arg.slice(2)] = n
    } else words.push(arg)
  }
  return { text: words.join(' '), ...options }
}

/**
 * The whole line. `console.warn('failed:', reasons)` reaches Workers Logs as the
 * message plus numbered fields beside it, and the reason is in the numbered ones.
 */
export function logText(event) {
  const rest = Object.entries(event.source ?? {})
    .filter(([key]) => /^\d+$/.test(key))
    .map(([, value]) => (typeof value === 'string' ? value : JSON.stringify(value)))
  const message = String(event.$metadata?.message ?? '')
  return [message, ...rest.filter((part) => !message.includes(part))].join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * A log line with everything that names one post masked, so the same failure on
 * 40 links counts as 40 of one thing. Path words (`share`, `reel`) are kept; a
 * segment with a digit or a capital in it is an id, a code or a user name.
 */
export function logShape(message) {
  return message
    .replace(/\?[^\s"']*/g, '')
    .replace(/\/(?=[^/\s"']*[\dA-Z@])[^/\s"']+/g, '/*')
    .replace(/\b\d{4,}\b/g, '#')
    .slice(0, 240)
}
