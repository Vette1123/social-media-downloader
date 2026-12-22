/** The argument and grouping rules of `pnpm cf:logs`, apart so they can be tested. */

export function parseLogArgs(argv) {
  const words = []
  const options = { days: 3, limit: 200, shapes: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--shapes') options.shapes = true
    else if (arg === '--days' || arg === '--limit') {
      const n = Number(argv[++i])
      if (!(n > 0)) throw new Error(`cf-logs: ${arg} needs a number above 0`)
      options[arg.slice(2)] = n
    } else words.push(arg)
  }
  return { text: words.join(' '), ...options }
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
