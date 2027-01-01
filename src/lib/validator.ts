import { isTelegramPostLink } from './telegramPost'

export type SupportedPlatform =
  | 'tiktok'
  | 'twitter'
  | 'instagram'
  | 'facebook'
  | 'youtube'
  | 'pinterest'
  | 'reddit'
  | 'threads'
  | 'snapchat'
  | 'twitch'
  | 'vimeo'
  | 'soundcloud'
  | 'dailymotion'
  | 'linkedin'
  | 'generic'
  | 'unknown'

const platformPatterns: Record<
  Exclude<SupportedPlatform, 'unknown' | 'generic'>,
  RegExp[]
> = {
  tiktok: [
    /^(https?:\/\/)?(www\.)?tiktok\.com\/@[\w.-]*\/video\/\d+/,
    // Photo carousels: same id space, and tikwm/Cobalt resolve them like videos
    /^(https?:\/\/)?(www\.)?tiktok\.com\/@[\w.-]*\/photo\/\d+/,
    /^(https?:\/\/)?(www\.)?tiktok\.com\/[\w.-]+\/video\/\d+/,
    /^(https?:\/\/)?vm\.tiktok\.com\/[\w\d]+/,
    /^(https?:\/\/)?vt\.tiktok\.com\/[\w\d]+/,
    /^(https?:\/\/)?m\.tiktok\.com\/v\/\d+/,
    /^(https?:\/\/)?(www\.)?tiktok\.com\/t\/[\w\d]+/,
  ],
  twitter: [
    /^(https?:\/\/)?(www\.|mobile\.)?(twitter|x)\.com\/(?:i\/web|[\w]+)\/status\/\d+/,
    /^(https?:\/\/)?t\.co\/[\w\d]+/,
  ],
  instagram: [
    // Post / reel / IGTV, with or without a leading /<username>/ segment
    /^(https?:\/\/)?(www\.)?instagram\.com\/(?:[\w.-]+\/)?(?:p|reel|reels|tv)\/[\w-]+/,
    // instagr.am short domain
    /^(https?:\/\/)?(www\.)?instagr\.am\/(?:p|reel|reels|tv)\/[\w-]+/,
    // Story items and highlights (resolved via a logged-in session — see
    // Downloader.downloadInstagramStory).
    /^(https?:\/\/)?(www\.)?instagram\.com\/stories\/highlights\/\d+/,
    /^(https?:\/\/)?(www\.)?instagram\.com\/stories\/[\w.-]+\/\d+/,
    // …and the bare-account form, which is what "copy link" on a profile ring
    // gives you. Without it the link missed every platform and fell through to
    // the generic extractor, which answers "could not download this generic
    // content" — a dead end for a link we can actually resolve.
    /^(https?:\/\/)?(www\.)?instagram\.com\/stories\/[\w.-]+\/?$/,
    // New-style share links (resolved to a canonical URL before extraction)
    /^(https?:\/\/)?(www\.)?instagram\.com\/share\/[\w-]+/,
    /^(https?:\/\/)?(www\.)?instagram\.com\/s\/[\w-]+/,
  ],
  youtube: [
    // Standard watch URL (?v=…) — also covers music.youtube.com and m.youtube.com
    /^(https?:\/\/)?(www\.|m\.|music\.)?youtube\.com\/watch\?[^ ]*v=[\w-]{11}/,
    // youtu.be short links
    /^(https?:\/\/)?youtu\.be\/[\w-]{11}/,
    // Shorts, embeds, and live URLs
    /^(https?:\/\/)?(www\.|m\.)?youtube\.com\/(?:shorts|embed|live|v)\/[\w-]{11}/,
    // youtube-nocookie embeds
    /^(https?:\/\/)?(www\.)?youtube-nocookie\.com\/embed\/[\w-]{11}/,
  ],
  facebook: [
    // Short watch links
    /^(https?:\/\/)?(www\.)?fb\.watch\/[\w-]+/,
    // /watch/?v=… and ?v=… variants
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/watch\/?\?[^ ]*v=\d+/,
    // /<page>/videos/<id> and /<page>/videos/<slug>/<id>
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/[\w.-]+\/videos\/(?:[\w.-]+\/)?\d+/,
    // Reels
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/reel\/\d+/,
    // Share links, resolved to canonical before extraction. Every letter
    // Facebook's share sheet uses is accepted — /v/ and /r/ are video and reel,
    // /p/ is a post, which is frequently a post *of* a video.
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/share\/[a-z]\/[\w-]+/,
    // …and the letterless /share/<code> the share sheet now hands out
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/share\/[\w-]{5,}\/?(?:[?#]|$)/,
    // A post on a profile or page, which carries its video inline
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/[\w.-]+\/posts\/[\w-]+/,
    // The same post inside a group
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/groups\/[\w.-]+\/(?:posts|permalink|videos)\/[\w-]+/,
    // Photos, which resolve to the image rather than to a video
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/photo(?:\.php)?\/?\?[^ ]*fbid=\d+/,
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/[\w.-]+\/photos\/[\w.-]+\/\d+/,
    // Stories. Accepted so the extractor can say what is actually wrong with
    // them — Facebook serves these only to a logged-in session.
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/stories\/\d+/,
    // Story / permalink video and bare ?v= on the root domain
    /^(https?:\/\/)?(www\.|web\.|m\.|mbasic\.)?facebook\.com\/(?:[\w.-]+\/)?(?:video\.php|story\.php|permalink\.php)\?[^ ]*v?=?\d+/,
  ],
  // The platforms below are resolved through the generic Cobalt/yt-dlp path
  // (see Downloader.downloadGeneric) — no bespoke extractor, so the patterns
  // only need to recognise a shareable post/clip URL.
  // Any country subdomain (fr., de., br., in.): a localized pin fell through
  // to the generic resolver, which cannot read Pinterest.
  pinterest: [
    /^(https?:\/\/)?([\w-]+\.)?pinterest\.[a-z.]+\/pin\/\d+/i,
    /^(https?:\/\/)?pin\.it\/[\w]+/,
  ],
  reddit: [
    /^(https?:\/\/)?(www\.|old\.|new\.|m\.)?reddit\.com\/(?:r|user|u)\/[\w.-]+\/comments\/[\w]+/,
    // The same post by its id alone, as a gallery's own link writes it.
    /^(https?:\/\/)?(www\.|old\.|new\.|m\.)?reddit\.com\/(?:comments|gallery)\/[\w]+/,
    // New-style share links: /r/<sub>/s/<id>
    /^(https?:\/\/)?(www\.)?reddit\.com\/(?:r|user|u)\/[\w.-]+\/s\/[\w]+/,
    /^(https?:\/\/)?v\.redd\.it\/[\w]+/,
    // Where v.redd.it/<id> lands in a browser.
    /^(https?:\/\/)?(www\.)?reddit\.com\/video\/[\w]+/,
    /^(https?:\/\/)?redd\.it\/[\w]+/,
  ],
  // Any subdomain (the app shares m. and www.) and an encoded `%40` for the @:
  // both fell through to the generic resolver, which cannot read Threads.
  threads: [
    /^(https?:\/\/)?([\w-]+\.)?threads\.(net|com)\/(?:@|%40)[\w.-]+\/post\/[\w-]+/i,
    /^(https?:\/\/)?([\w-]+\.)?threads\.(net|com)\/t\/[\w-]+/i,
    // The app's Copy link: a 302 to the post, followed by the downloader.
    /^(https?:\/\/)?([\w-]+\.)?threads\.(net|com)\/share\/[\w-]+/i,
  ],
  snapchat: [
    /^(https?:\/\/)?(www\.)?snapchat\.com\/(?:spotlight|t|p|add|u)\/[\w.@/-]+/,
    /^(https?:\/\/)?story\.snapchat\.com\/[\w/@-]+/,
    // What the Snapchat app shares now: snapchat.com/@user/spotlight/<id>.
    /^(https?:\/\/)?(www\.)?snapchat\.com\/@[\w.-]+\/spotlight\/[\w-]+/,
    // A single Snap shared from the app: snapchat.com/@user/<id>. Its page is
    // the creator's profile, so the extractor declines it (SNAPCHAT_SNAP_SHARE);
    // detecting it here keeps the refusal on Snapchat instead of `generic`.
    /^(https?:\/\/)?(www\.)?snapchat\.com\/@[\w.-]+\/[\w-]+/,
  ],
  twitch: [
    /^(https?:\/\/)?(www\.|m\.)?twitch\.tv\/[\w]+\/clip\/[\w-]+/,
    /^(https?:\/\/)?clips\.twitch\.tv\/[\w-]+/,
    /^(https?:\/\/)?(www\.|m\.)?twitch\.tv\/videos\/\d+/,
  ],
  vimeo: [
    /^(https?:\/\/)?(www\.|player\.)?vimeo\.com\/(?:video\/)?\d+/,
  ],
  // SoundCloud and Dailymotion have no bespoke extractor either — they sit in
  // Cobalt's own service list, so recognition is what buys anything here: the
  // narration, the Recent label and the result card name the platform instead
  // of reading "Web".
  soundcloud: [
    // A track, playlist or artist/track pair — a bare profile URL stays
    // generic on purpose: there is nothing saveable at the top of a profile.
    /^(https?:\/\/)?(www\.)?soundcloud\.com\/[\w.-]+\/[\w.-]+/,
    // The app's Copy link: a redirect to the track
    /^(https?:\/\/)?on\.soundcloud\.com\/[\w-]+/,
    // snd.sc short links
    /^(https?:\/\/)?snd\.sc\/[\w-]+/,
  ],
  dailymotion: [
    /^(https?:\/\/)?(www\.)?dailymotion\.com\/video\/[\w]+/,
    // dai.ly short links
    /^(https?:\/\/)?dai\.ly\/[\w]+/,
  ],
  // LinkedIn is in neither cobalt list; it gets its own embed read
  // (tryLinkedInPost) the way Threads does.
  linkedin: [
    // Posts: /posts/<author-slug>/<post-slug> — the slug runs multisegment, so
    // the range spills across slashes until the next key path. Any subdomain:
    // public pages live on a country host (fr.linkedin.com).
    /^(https?:\/\/)?([\w-]+\.)?linkedin\.com\/posts\/[\w\-%./]+/,
    // Feed updates, incl. urn:… shapes
    /^(https?:\/\/)?([\w-]+\.)?linkedin\.com\/feed\/update\/[\w:%./-]+/,
    // Pulse articles that carry a video lead
    /^(https?:\/\/)?([\w-]+\.)?linkedin\.com\/pulse\/[\w\-%./]+/,
    // lnkd.in share links (the app's "copy link")
    /^(https?:\/\/)?lnkd\.in\/[\w-]+/,
  ],
}

export function detectPlatform(url: string): SupportedPlatform {
  if (!url || typeof url !== 'string') return 'unknown'
  const trimmed = url.trim()
  for (const [platform, patterns] of Object.entries(platformPatterns)) {
    if (patterns.some((p) => p.test(trimmed))) {
      return platform as SupportedPlatform
    }
  }
  // Any other well-formed http(s) link is resolved through the generic tunnel
  // path (self-hosted resolver via COBALT_API_URL). Non-URL text stays unknown
  // so it still surfaces the "unsupported link" message.
  return isHttpUrl(trimmed) ? 'generic' : 'unknown'
}

// True only for a syntactically valid http/https URL with a real host.
function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.startsWith('http') ? value : `https://${value}`)
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      u.hostname.includes('.')
    )
  } catch {
    return false
  }
}

export function validateUrl(url: string): boolean {
  return detectPlatform(url) !== 'unknown'
}

/**
 * Hosts nobody can read, so a failure there is never "private". They reach the
 * generic extractor (a Telegram invite, a search page, a shop), whose give-up line guesses
 * "may be private" and was filed as private on 66% of generic failures.
 */
const UNSUPPORTED_HOSTS = [
  't.me',
  'telegram.me',
  'google.com',
  'bing.com',
  'wikipedia.org',
  'amazon.com',
  'github.com',
  'whatsapp.com',
  'wa.me',
  'discord.com',
  'discord.gg',
  'chatgpt.com',
]

/** True for a link on a host we know has nothing to extract. */
export function isUnsupportedHost(url: string | undefined): boolean {
  if (!url || detectPlatform(url) !== 'generic') return false
  try {
    const trimmed = url.trim()
    const { href, hostname: host } = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
    if (isTelegramPostLink(href)) return false
    return UNSUPPORTED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
  } catch {
    return false
  }
}

export function parseVideoId(url: string): string | null {
  const patterns = [
    /\/video\/(\d+)/,
    /tiktok\.com\/@[\w.-]*\/photo\/(\d+)/,
    /\/v\/(\d+)/,
    /vm\.tiktok\.com\/([\w\d]+)/,
    /vt\.tiktok\.com\/([\w\d]+)/,
    /\/t\/([\w\d]+)/,
    /\/status\/(\d+)/,
    /\/p\/([\w-]+)/,
    /\/reel\/([\w-]+)/,
    /\/videos\/(\d+)/,
    /v=(\d+)/,
    /fb\.watch\/([\w\d-]+)/,
  ]

  for (const pattern of patterns) {
    const match = url.match(pattern)
    if (match && match[1]) {
      return match[1]
    }
  }

  return null
}

/**
 * Extracts the Instagram shortcode (the alphanumeric id in /p/<code>,
 * /reel/<code>, /reels/<code>, /tv/<code>) from a post URL. Tolerates an
 * optional leading /<username>/ segment and trailing query/hash. `/share/reel/…`
 * is not one: that code names a share, not a post. Nor is `/reels/audio/<id>`,
 * a sound page.
 */
export function parseInstagramShortcode(url: string): string | null {
  const patterns = [
    /instagram\.com\/(?:(?!share\/)[\w.-]+\/)?(?:p|reel|reels|tv)\/(?!audio\/)([\w-]+)/,
    /instagr\.am\/(?:p|reel|reels|tv)\/([\w-]+)/,
  ]
  for (const pattern of patterns) {
    const match = url.match(pattern)
    if (match && match[1]) return match[1]
  }
  return null
}

/**
 * The post a Meta login wall was standing in front of.
 *
 * Following an Instagram share link logged-out ends at
 * `https://www.instagram.com/accounts/login/?next=%2Freel%2FABC%2F`, so the
 * redirect follower's "final URL" is the wall. The shortcode is gone with it,
 * which skipped both the embed extractor and the media API and left Cobalt as
 * the only path — for the one link shape the mobile app's Copy link produces.
 * `next` still carries the real path, and reading it costs nothing.
 *
 * Facebook writes the same wall at `/login/` or `/login.php` with an absolute
 * `next` (a share link to a story ends at `/login.php?next=…/stories/…`), so
 * all three are accepted. Anything that is not a login wall comes back
 * unchanged.
 */
export function unwrapLoginWall(finalUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(finalUrl)
  } catch {
    return finalUrl
  }
  if (!/^\/(?:accounts\/login\/?|login(?:\.php|\/)?)$/.test(parsed.pathname)) return finalUrl

  const next = parsed.searchParams.get('next')
  if (!next) return finalUrl
  if (next.startsWith('/')) return `${parsed.origin}${next}`
  // An absolute `next` must stay on the host that issued the wall — a
  // redirect parameter is attacker-controlled on any other site, and this
  // value is fetched.
  try {
    const absolute = new URL(next)
    return absolute.origin === parsed.origin ? absolute.toString() : finalUrl
  } catch {
    return finalUrl
  }
}

function decodeBase64Url(code: string): string {
  try {
    return atob(code.replace(/-/g, '+').replace(/_/g, '/'))
  } catch {
    return ''
  }
}

/**
 * Recognise an Instagram story or highlight URL and pull out what we need to
 * fetch it. Returns null for ordinary post/reel URLs.
 *   /stories/<username>/<storyPk>/        → { username, storyPk }
 *   /stories/<username>/                  → { username }
 *   /stories/highlights/<highlightId>/    → { highlightId }
 *
 * The bare-username form is what you get by copying the address bar while a
 * story is open in some clients, and by tapping "copy link" on a profile ring.
 * Without it that link fell through to the generic extractor and failed with
 * "could not download this generic content", which tells the user nothing —
 * the story extractor already treats `storyPk` as optional and takes the
 * newest item when it is missing.
 */
export function parseInstagramStory(
  url: string,
): { username?: string; storyPk?: string; highlightId?: string } | null {
  const hi = url.match(/instagram\.com\/stories\/highlights\/(\d+)/)
  if (hi) return { highlightId: hi[1] }
  // The app's share link for a highlight, /s/<code>?story_media_id=…: the code is
  // base64 of "highlight:<id>". Its redirect ends at the login wall from here, so
  // reading the code is the only way to know what the link is.
  const share = /instagram\.com\/s\/([\w-]+)/.exec(url)?.[1]
  if (share) {
    const id = /^highlight:(\d+)/.exec(decodeBase64Url(share))?.[1]
    if (id) return { highlightId: id }
  }
  const st = url.match(/instagram\.com\/stories\/([\w.-]+)\/(\d+)/)
  if (st) return { username: st[1], storyPk: st[2] }
  // `highlights` is a path segment, not an account, so it must not fall through
  // to here as a username once the id-bearing form above has missed.
  const user = url.match(/instagram\.com\/stories\/([\w.-]+)\/?(?:[?#]|$)/)
  if (user && user[1] !== 'highlights') return { username: user[1] }
  return null
}

/**
 * Extracts the 11-character YouTube video id from any common URL shape:
 * watch?v=…, youtu.be/…, /shorts/…, /embed/…, /live/…, /v/….
 */
export function parseYouTubeId(url: string): string | null {
  const patterns = [
    /youtu\.be\/([\w-]{11})/,
    /[?&]v=([\w-]{11})/,
    /\/shorts\/([\w-]{11})/,
    /\/embed\/([\w-]{11})/,
    /\/live\/([\w-]{11})/,
    /\/v\/([\w-]{11})/,
  ]
  for (const pattern of patterns) {
    const match = url.match(pattern)
    if (match && match[1]) return match[1]
  }
  return null
}

/**
 * The link inside whatever was pasted or sent. Share sheets send "Look at this
 * https://…", a chat adds a closing bracket, a copied address bar drops the
 * scheme — and `detectPlatform` is anchored, so each of those used to answer
 * "Invalid URL" for a link that was fine. Returns the input untouched when it is
 * already a single link, a cleaned `https://…` link when one is embedded, or
 * null when there is none.
 */
// Outbound-link wrappers: a Google result, or a link tapped inside Facebook,
// Instagram or a YouTube description, copies as the wrapper with the real link
// in one query parameter. host -> [path, param]. Google carries it on any path
// (/url, /imgres, /amp/s/…, /search), so its path matches everything.
const REDIRECT_WRAPPERS: Array<[RegExp, RegExp, string]> = [
  [/^(?:www\.)?google\.[a-z.]+$/, /^\/imgres$/, 'imgurl'],
  [/^(?:www\.)?google\.[a-z.]+$/, /^\//, 'url'],
  [/^(?:www\.)?google\.[a-z.]+$/, /^\//, 'q'],
  [/^lm?\.facebook\.com$/, /^\/l\.php$/, 'u'],
  [/^l\.instagram\.com$/, /^\/?$/, 'u'],
  [/^(?:www\.|m\.)?youtube\.com$/, /^\/redirect$/, 'q'],
  // Our own link with a post in it, as the Telegram bot sends and the address bar shows.
  [/^(?:www\.)?socialdownloader\.space$/, /^\//, 'url'],
  // The page Reddit opens around a picture: its address is what people copy.
  [/^(?:www\.)?reddit\.com$/, /^\/media\/?$/, 'url'],
]

// A copied address bar drops the scheme on the wrapper or on the link inside it.
// Anything that already names a scheme (javascript:, intent:) keeps it.
function withScheme(link: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`
}

/** The raw target a wrapper link carries, or null when `link` is not a wrapper. */
function wrappedTarget(link: string): { raw: string | null } | null {
  let parsed: URL
  try {
    parsed = new URL(withScheme(link))
  } catch {
    return null
  }
  let seen = false
  for (const [host, path, param] of REDIRECT_WRAPPERS) {
    if (!host.test(parsed.hostname) || !path.test(parsed.pathname)) continue
    if (!parsed.searchParams.has(param)) continue
    seen = true
    const raw = parsed.searchParams.get(param)
    if (raw) return { raw }
  }
  return seen ? { raw: null } : null
}

// The Google app on iOS (`?url=…&gsessionid=…`, #73) can hand over a target
// encoded once more than a browser does, or a Google wrapper inside another.
function decodedTarget(raw: string): string | null {
  let value = raw
  for (let i = 0; i < 2 && /^https?%3A/i.test(value); i++) {
    try {
      value = decodeURIComponent(value)
    } catch {
      return null
    }
  }
  const inner = withScheme(value)
  if (/^https?:\/\//i.test(inner) && isHttpUrl(inner)) return inner
  // Shared text around the link ("Look at this https://…"), which is not a URL as a whole.
  const quoted = /https?:\/\/[^\s"'<>]+/i.exec(value)?.[0]
  if (quoted) return isHttpUrl(quoted) ? quoted : null
  // The same text with the scheme left off ("Look at this instagram.com/reel/…").
  return findLink(value)
}

export function unwrapRedirect(link: string): string {
  let current = link
  // Three levels is any real chain; more is a loop someone built on purpose.
  for (let depth = 0; depth < 3; depth++) {
    const target = wrappedTarget(current)
    const inner = target?.raw ? decodedTarget(target.raw) : null
    if (!inner) break
    current = inner
  }
  return current
}

/**
 * What a wrapper link held when it could not be unwrapped, for the failure
 * event: a shape key alone said only `?url&gsessionid`, which left #73 to be
 * guessed at twice. Never the value itself, only its kind.
 */
export function wrapperMiss(link: string): string | undefined {
  const target = wrappedTarget(link)
  if (!target) return undefined
  const raw = target.raw?.trim()
  if (!raw) return 'empty'
  if (raw.startsWith('/')) return 'relative'
  const scheme = raw.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase()
  if (scheme && scheme !== 'http' && scheme !== 'https') return `scheme:${scheme.slice(0, 12)}`
  return decodedTarget(raw) ? 'web' : 'text'
}

export function extractLink(text: string | null | undefined): string | null {
  const link = findLink(text)
  return link ? cleanLink(link) : null
}

function cleanLink(link: string): string {
  return vimeoVideo(twitchVod(cutGluedText(fullTikTok(unwrapRedirect(link)))))
}

/** TikTok Lite copies lite.tiktok.com/t/<code>; the same code opens on www, and only that is known downstream. */
function fullTikTok(link: string): string {
  return link.replace(/^((?:https?:\/\/)?)lite\.tiktok\.com\/t\//i, '$1www.tiktok.com/t/')
}

/**
 * A Vimeo video reached through a channel, a group, a showcase, its owner's manage
 * page or a review link; only vimeo.com/<id> is known downstream. The second group
 * is the key of an unlisted video. A review link's key opens the review page only.
 */
function vimeoVideo(link: string): string {
  return link.replace(
    /^(?:https?:\/\/)?(?:www\.)?vimeo\.com\/(?:channels\/[\w-]+|groups\/[\w-]+\/videos|(?:showcase|album)\/\d+\/video|manage\/videos|[\w-]+\/review(?=\/\d+\/[\da-f]+))\/(\d+)(?![\w-]).*$/i,
    (whole, id: string) => {
      const key = /\/manage\/videos\/\d+\/([\da-f]{6,})\b/i.exec(whole)?.[1]
      return `https://vimeo.com/${id}${key ? `/${key}` : ''}`
    },
  )
}

/** The Twitch app shares a VOD as /<channel>/v/<id>; only /videos/<id> is known downstream. */
function twitchVod(link: string): string {
  return link.replace(/(\btwitch\.tv)\/\w+\/v(?:ideo)?\/(\d+)/i, '$1/videos/$2')
}

/**
 * A TikTok short code followed by more path is a share sentence that lost its
 * spaces ("…/ZSGtyX1dU/PostinganinidibagikanviaTikTok"). TikTok answers that
 * with its home page, so a live video was reported as expired (2026-12-21,
 * Arabic and Indonesian share text). A code never has a second segment.
 */
function cutGluedText(link: string): string {
  return link.replace(
    /^((?:https?:\/\/)?(?:(?:vt|vm)\.tiktok\.com|(?:www\.)?tiktok\.com\/t)\/[\w-]+)(?![\w-])(\/?)[^/?#\s].*$/i,
    '$1$2',
  )
}

const BARE_LINK =
  /(?:^|[\s(<"'])((?:www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+|[a-z0-9-]+(?:\.[a-z0-9-]+)+\/)[^\s<>"']*)/i

/** Zero-width and direction marks: an Arabic chat wraps a copied link in them. */
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

/** TikTok Lite ends the share text of every video with a link to the app itself. */
const APP_PROMO = /^https?:\/\/(?:www\.)?tiktok\.com\/tiktoklite\b/i

/** Whitespace, or a comma with another link right after it. */
const BETWEEN_LINKS = /\s+|,(?=https?:\/\/|www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+\/)/i

function findLink(text: string | null | undefined): string | null {
  if (!text || typeof text !== 'string') return null
  const trimmed = text.replace(INVISIBLE, '').trim()
  if (!trimmed) return null
  // Several links pasted with nothing between them are one long "link" to every
  // anchored pattern, so take the first.
  const tokens = linkTokens(trimmed)
  if (tokens.length > 1) return trimTail(tokens[0])
  if (!/\s/.test(trimmed) && detectPlatform(trimmed) !== 'unknown') {
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  }
  const withScheme = trimmed.match(/https?:\/\/[^\s<>"']+/i)
  if (withScheme) return trimTail(withScheme[0])
  // No scheme: only a www. host, or a host with a path, counts — "hello.world"
  // in a sentence is not a link.
  const bare = trimmed.match(BARE_LINK)
  if (!bare) return null
  const candidate = `https://${trimTail(bare[1])}`
  return isHttpUrl(candidate) ? candidate : null
}

// Sentence punctuation and a closing bracket are not part of a link.
function trimTail(link: string): string {
  return link.replace(/[.,;:!?)\]}>'"،؛؟]+$/, '')
}

/**
 * Every distinct link in pasted text, in order: what "3 links" counts and what the
 * queue runs. The words around a link are not links.
 */
export function linksIn(text: string): string[] {
  const parts = text.replace(INVISIBLE, '').split(BETWEEN_LINKS)
  const links = parts.flatMap((part) => {
    const found = linkTokens(part)
    if (found.length > 0) return found.map((link) => cleanLink(trimTail(link)))
    const bare = part.match(BARE_LINK)?.[1]
    const link = bare ? `https://${trimTail(bare)}` : ''
    return isHttpUrl(link) ? [cleanLink(link)] : []
  })
  return [...new Set(links)].filter((link) => !APP_PROMO.test(link))
}

/**
 * Every `http(s)://` link in the text, in order. A new scheme starts a new link
 * even with no space before it (a paste of several share links run together),
 * except right after `=`, `?` or `&`, where it is a query value of the link
 * before, e.g. a login wall's `?next=https://…`.
 */
export function linkTokens(text: string): string[] {
  if (!text) return []
  const starts = [...text.matchAll(/https?:\/\//gi)]
    .map((m) => m.index ?? 0)
    .filter((i) => i === 0 || !/[=?&]/.test(text[i - 1]))
  const out: string[] = []
  starts.forEach((start, n) => {
    const piece = text.slice(start, starts[n + 1] ?? text.length)
    const link = piece.match(/^[^\s<>"']+/)?.[0]
    if (link) out.push(cutGluedText(fullTikTok(link)))
  })
  return out
}
