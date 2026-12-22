import { execFileSync } from 'node:child_process'
import type { Locale } from '@/lib/i18n'

// Single source of truth for "when was this site last updated".
//
// Evaluated once per build (both the sitemap and the JSON-LD graph are
// statically prerendered). The dates come from git, not the clock: a deploy
// happens several times a day and mostly changes no page, and Google stops
// trusting a lastmod that moves when the content did not. The deploy job checks
// out full history so this works; the build date is only the fallback.
//
// SOURCE_DATE_EPOCH (seconds) is honoured when present so reproducible builds
// can pin the value.
function resolveBuildDate(): Date {
  const epoch = process.env.SOURCE_DATE_EPOCH
  if (epoch) {
    const seconds = Number(epoch)
    if (Number.isFinite(seconds)) return new Date(seconds * 1000)
  }
  return new Date()
}

export const buildDate = resolveBuildDate()

/** When any of these files last changed in a commit. For sitemap `<lastmod>`. */
export function lastChanged(paths: readonly string[]): Date {
  try {
    const stamp = execFileSync(
      'git',
      ['log', '-1', '--format=%cI', '--', ...paths],
      { encoding: 'utf8' },
    ).trim()
    if (stamp) return new Date(stamp)
  } catch {
    // No git in this environment: fall through.
  }
  console.warn(`No git history for ${paths.join(', ')}; using the build date`)
  return buildDate
}

interface DatedLine {
  text: string
  /** Seconds since the epoch of the commit that last wrote this line. */
  time: number
}

const blamed = new Map<string, DatedLine[]>()

/** Every line of a file with the commit time that last wrote it. One git call per file. */
function datedLines(file: string): DatedLine[] {
  const known = blamed.get(file)
  if (known) return known
  const lines: DatedLine[] = []
  try {
    const porcelain = execFileSync('git', ['blame', '--line-porcelain', '--', file], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    let time = 0
    for (const row of porcelain.split('\n')) {
      if (row.startsWith('committer-time ')) time = Number(row.slice(15))
      else if (row.startsWith('\t')) lines.push({ text: row.slice(1), time })
    }
  } catch {
    // No git here: blockChanged falls back to the file, then to the build date.
  }
  blamed.set(file, lines)
  return lines
}

/**
 * When one block of a file last changed: from the line that starts with `open`
 * to the next that starts with `close`. A line only ever deleted leaves no date.
 */
function blockChanged(file: string, open: string, close: string): Date {
  const lines = datedLines(file)
  const start = lines.findIndex((line) => line.text.startsWith(open))
  const end = lines.findIndex((line, i) => i > start && line.text.startsWith(close))
  if (start < 0 || end < 0) return lastChanged([file])
  return new Date(Math.max(...lines.slice(start, end).map((line) => line.time)) * 1000)
}

/**
 * When one platform page's words last changed, in one language.
 *
 * All 70 pages once shared the date of `platforms.ts`, so a TikTok edit re-dated
 * LinkedIn, and a translation edit moved nothing: Google had last fetched the
 * Arabic Twitter page five weeks before. The shared template is left out on
 * purpose, because a markup change is not new content.
 */
export function platformChanged(locale: Locale, slug: string): Date {
  return locale === 'en'
    ? blockChanged('src/lib/platforms.ts', `    slug: '${slug}'`, '  },')
    : blockChanged(`src/content/locales/${locale}.json`, `    "${slug}": {`, '    }')
}

/** When the home page's words last changed, in one language. */
export function homeChanged(locale: Locale): Date {
  const dates =
    locale === 'en'
      ? [
          blockChanged('src/lib/pageCopy.ts', '  home: {', '  },'),
          lastChanged(['src/lib/homepageFaqs.ts']),
        ]
      : [
          blockChanged(`src/content/locales/${locale}.json`, '    "home": {', '    }'),
          blockChanged(`src/content/locales/${locale}.json`, '  "homeFaqs": ', '  ]'),
        ]
  return new Date(Math.max(...dates.map(Number)))
}

/** `YYYY-MM-DD` — for schema.org `dateModified` on the application. */
export const contentDay = lastChanged([
  'src/app/page.tsx',
  'src/lib/homepageFaqs.ts',
  'src/lib/platforms.ts',
  'src/components/PlatformLanding.tsx',
])
  .toISOString()
  .slice(0, 10)
