import { dn } from '@/lib/i18nDeep'
/**
 * What to say about a link that is not a post.
 *
 * The two commonest things anybody pastes by mistake are a profile and a
 * playlist, and until now both took the same road as a broken link: a full
 * resolve, four extractors, and then *"Could not download this generic content.
 * The post may be private, region-locked, unavailable, or not supported."* Every
 * clause of that is wrong for `instagram.com/nasa`. We know exactly what that
 * link is before making a single request.
 *
 * Worse, a YouTube playlist got the same answer — while the site has a feature
 * that turns a playlist into a queue. The visitor was being told no by the one
 * product that says yes.
 *
 * So this runs on the pasted text before anything is resolved. It is pure and
 * it never guesses: anything it does not positively recognise falls through to
 * the normal path, because a false positive here would refuse a real post.
 */

import { detectImportSource } from './importSources'
import { isTelegramChannelLink, isTelegramPrivateLink } from './telegramPost'
import { parseYouTubeId, unwrapRedirect, wrapperMiss } from './validator'

export type AdviceKind =
  /** A playlist, board, subreddit or channel the queue importer can expand. */
  | 'collection'
  /** Someone's page. There is nothing here to download; a post is one click in. */
  | 'profile'
  /** A real post, of a kind that holds no file this site reads. */
  | 'post'
  /** A sound's page, which lists the reels that use it. */
  | 'sound'
  /** The site itself, with no path at all. */
  | 'home'
  /** Never a post: search results, a map, a file address that has run out. */
  | 'other'

export interface LinkAdvice {
  kind: AdviceKind
  /** What went wrong, in the visitor's terms. */
  title: string
  /** What to do about it. */
  hint: string
}

/** Path segments that are Instagram routes rather than usernames. */
const IG_ROUTES = new Set([
  'p',
  'reel',
  'reels',
  'tv',
  'stories',
  'explore',
  'accounts',
  'direct',
  's',
])

/** Likewise for X, where a bare segment is a handle but these are pages. */
const X_ROUTES = new Set([
  'i',
  'home',
  'explore',
  'search',
  'settings',
  'messages',
  'notifications',
  'compose',
])

function segments(pathname: string): string[] {
  return pathname.split('/').filter(Boolean)
}

function host(u: URL): string {
  return u.hostname.replace(/^www\./i, '').toLowerCase()
}

function isHostOf(h: string, domain: string): boolean {
  return h === domain || h.endsWith(`.${domain}`)
}

/**
 * Whether a URL names somebody's page rather than one of their posts.
 *
 * Each platform is matched on its own shape rather than by a shared "one path
 * segment" rule, because that rule is wrong on half of them: `vimeo.com/76979871`
 * is a video, `youtu.be/dQw4w9WgXcQ` is a video, and both are one segment.
 *
 * Returns the name with its article attached — "an Instagram", "a TikTok" —
 * because the article is a property of the word, not of its first letter: "an
 * X profile" is right and any rule based on spelling gets it wrong.
 */
function profileTitle(u: URL): string | null {
  const h = host(u)
  const segs = segments(u.pathname)

  if (isTelegramChannelLink(u.href)) return dn('That is a Telegram channel, not a post')

  if (isHostOf(h, 'instagram.com')) {
    if (segs.length === 1 && !IG_ROUTES.has(segs[0].toLowerCase())) return dn('That is an Instagram profile, not a post')
    return null
  }
  if (isHostOf(h, 'tiktok.com')) {
    // @handle alone. A video is /@handle/video/<id>.
    if (segs.length === 1 && segs[0].startsWith('@')) return dn('That is a TikTok profile, not a post')
    return null
  }
  if (isHostOf(h, 'youtube.com')) {
    if (segs.length === 1 && segs[0].startsWith('@')) return dn('That is a YouTube profile, not a post')
    if (segs.length === 2 && ['c', 'channel', 'user'].includes(segs[0])) return dn('That is a YouTube profile, not a post')
    return null
  }
  if (isHostOf(h, 'x.com') || isHostOf(h, 'twitter.com')) {
    if (segs.length === 1 && !X_ROUTES.has(segs[0].toLowerCase())) return dn('That is an X profile, not a post')
    return null
  }
  if (isHostOf(h, 'facebook.com')) {
    // /watch/?v=<id> and /photo/?fbid=<id> are posts whose id sits in the query.
    if (u.searchParams.has('v') || u.searchParams.has('fbid')) return null
    if (segs.length === 1 && !segs[0].includes('.php')) return dn('That is a Facebook profile, not a post')
    // The same page on its Reels, Videos or Photos tab, or under a numeric id.
    if (segs.length === 2 && /^(?:reels|videos|photos)$/.test(segs[1])) return dn('That is a Facebook profile, not a post')
    if (segs[0] === 'profile.php' && u.searchParams.has('id')) return dn('That is a Facebook profile, not a post')
    return null
  }
  if (isHostOf(h, 'pinterest.com') || /(^|\.)pinterest\.[a-z.]+$/.test(h)) {
    // A board is /<user>/<board>/ and the importer handles it; one segment is
    // the person.
    if (segs.length === 1) return dn('That is a Pinterest profile, not a post')
    return null
  }
  if (isHostOf(h, 'snapchat.com')) {
    // /add/<user> is the add-friend link and /u/<user> or /@user the public
    // profile; a post is /spotlight/<id>, /t/<code>, /p/<id> or /@user/spotlight/<id>.
    // 10 of 17 failed Snapchat resolves in Nov 2026 were /add/ links.
    const [first = ''] = segs
    if (first === 'add' || first === 'u') return dn('That is a Snapchat profile, not a post')
    if (segs.length === 1 && first.startsWith('@')) return dn('That is a Snapchat profile, not a post')
    return null
  }
  if (isHostOf(h, 'dailymotion.com')) {
    // One visitor pasted a /user/ link 17 times on 2026-12-22.
    if (segs.length === 2 && segs[0] === 'user') return dn('That is a Dailymotion channel, not a post')
    return null
  }
  if (isHostOf(h, 'threads.net') || isHostOf(h, 'threads.com')) {
    if (segs.length === 1 && segs[0].startsWith('@')) return dn('That is a Threads profile, not a post')
    return null
  }
  return null
}

const OPEN_THE_POST = dn('Open the post you want on that site and paste the link from its address bar.')

/** Pages that only list posts, each by its own path. */
const RESULT_PAGES: Array<[RegExp, RegExp]> = [
  [/^google\.[a-z.]+$/, /^\/search\/?$/],
  [/(?:^|\.)youtube\.com$/, /^\/results\/?$/],
  [/(?:^|\.)(?:x|twitter)\.com$/, /^\/search\/?$/],
  [/(?:^|\.)tiktok\.com$/, /^\/(?:search|discover|tag)(?:\/|$)/],
  [/(?:^|\.)facebook\.com$/, /^\/search(?:\/|$)/],
]

/**
 * The rest of what people paste that no site publishes a file for, each seen failing as
 * "no video was found, the site may be unsupported" in the 30 days to 2026-12-27.
 */
function otherAdvice(u: URL): LinkAdvice | null {
  const h = host(u)
  const [first, second] = segments(u.pathname)

  // 27 people in the 45 days to 2026-12-27, each handed our own share image as the result.
  if (isHostOf(h, 'socialdownloader.space')) {
    return {
      kind: 'home',
      title: dn('That is the site itself, not a post'),
      hint: dn('Paste the link to the video, reel or photo you want, copied from the app or site it is on.'),
    }
  }
  if (RESULT_PAGES.some(([site, path]) => site.test(h) && path.test(u.pathname))) {
    return { kind: 'other', title: dn('That is a list of results, not a post'), hint: OPEN_THE_POST }
  }
  if (h === 'drive.google.com') {
    return {
      kind: 'other',
      title: dn('That is a Google Drive link, not a post'),
      hint: dn('Open it in Google Drive and use the download button there. If there is no button, the owner turned downloads off.'),
    }
  }
  if (isTelegramPrivateLink(u.href)) {
    return {
      kind: 'other',
      title: dn('That is a link to a private Telegram channel or group'),
      hint: dn('Only its members can open it, inside Telegram. Paste the link to a post in a public channel.'),
    }
  }
  // A Mix (list=RD…) is made up for each viewer, so the importer leaves it alone.
  if (isHostOf(h, 'youtube.com') && first === 'playlist') {
    return { kind: 'other', title: COLLECTION_TITLE.youtube, hint: OPEN_THE_POST }
  }
  // Likewise a showcase or a group: many videos, and no feed for the importer to read.
  if (h === 'vimeo.com' && /^(?:showcase|album|groups)$/.test(first ?? '') && segments(u.pathname).length < 3) {
    return { kind: 'other', title: COLLECTION_TITLE.vimeo, hint: OPEN_THE_POST }
  }
  if (
    h === 'maps.app.goo.gl' ||
    h.startsWith('maps.google.') ||
    (/^(?:goo\.gl|google\.[a-z.]+)$/.test(h) && first === 'maps')
  ) {
    return {
      kind: 'other',
      title: dn('That is a Google Maps link, not a post'),
      hint: dn('Nothing on a map can be saved here. Paste the link to a video, reel or photo post.'),
    }
  }
  // The Google app shares a page as google.com/url?url=…; 3 people in the 14 days to
  // 2026-12-29 pasted one that held words and no address (issue #73).
  if (/^google\.[a-z.]+$/.test(h) && wrapperMiss(u.href)) {
    return { kind: 'other', title: dn('That is a Google link with no post in it'), hint: OPEN_THE_POST }
  }
  // v19-webapp-prime.tiktok.com/video/…: signed for one browser's cookie, for a few hours.
  if (/^v\d+[\w-]*\.(?:\w+\.)?tiktok\.com$/.test(h)) {
    return {
      kind: 'other',
      title: dn('That is a temporary TikTok file address, not a post'),
      hint: dn('It works only in the browser that opened it. Open the video on TikTok, tap Share, then Copy link, and paste that.'),
    }
  }
  if (isHostOf(h, 'tiktok.com') && first === 'music') {
    return { kind: 'sound', title: dn('That is a TikTok sound, not a post'), hint: OPEN_THE_POST }
  }
  if ((isHostOf(h, 'x.com') || isHostOf(h, 'twitter.com')) && first === 'i' && second === 'broadcasts') {
    return { kind: 'post', title: dn('That is an X live broadcast, which has no file to save'), hint: OPEN_THE_POST }
  }
  return null
}

/** Every platform whose front page someone might paste. */
const KNOWN_HOSTS = [
  'instagram.com',
  'tiktok.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'pinterest.com',
  'reddit.com',
  'vimeo.com',
  'threads.net',
  'threads.com',
  'twitch.tv',
  'snapchat.com',
]

/**
 * Advice for a link that cannot be a post, or null to resolve it normally.
 *
 * Null is the default and the safe answer: a link this does not recognise takes
 * the road it always took. Refusing a real post to show a tidier message would
 * be a far worse trade than occasionally letting a profile through.
 */
export function linkAdvice(raw: string): LinkAdvice | null {
  // A search or a redirect can carry a real post, and then the post is what counts.
  const text = unwrapRedirect(raw.trim())
  if (!text) return null

  let u: URL
  try {
    u = new URL(text.startsWith('http') ? text : `https://${text}`)
  } catch {
    return null
  }

  // A collection first: it is the one case with a real answer rather than a
  // redirect, and `detectImportSource` is the same function the importer uses,
  // so the two can never disagree about what is expandable. A video copied from inside
  // a playlist (watch?v=…&list=…) names both, and the video is what was shared.
  const source = detectImportSource(text)
  if (source && !(source.kind === 'youtube' && parseYouTubeId(text))) {
    return {
      kind: 'collection',
      title: COLLECTION_TITLE[source.kind],
      hint: 'Supporters can expand it into rows in the batch queue. Or open any single post from it and paste that link instead.',
    }
  }

  const profile = profileTitle(u)
  if (profile) {
    return {
      kind: 'profile',
      title: profile,
      hint: 'Open the video, reel or photo you want and paste the link to that. Profile pages hold no file to download.',
    }
  }

  const h = host(u)
  // youtube.com/post/<id> took the whole generic chain and failed as "generic".
  if (isHostOf(h, 'youtube.com') && segments(u.pathname)[0] === 'post') {
    return {
      kind: 'post',
      title: 'That is a YouTube community post, not a video',
      hint: 'Open the video or Short you want and paste the link to that. A community post holds text and pictures, and only YouTube videos and Shorts work here.',
    }
  }

  // Hours of stream, published only as thousands of segments. Clips are files and work.
  if (isHostOf(h, 'twitch.tv') && /^\/(?:videos|\w+\/v(?:ideo)?)\/\d+/.test(u.pathname)) {
    return {
      kind: 'post',
      title: 'That is a full Twitch stream, not a clip',
      hint: 'Only Twitch clips can be saved here. Open the clip you want, or make one from the stream, and paste the link to that.',
    }
  }

  if (isHostOf(h, 'instagram.com') && /^\/reels?\/audio\//.test(u.pathname)) {
    return {
      kind: 'sound',
      title: 'That is an Instagram sound, not a post',
      hint: OPEN_THE_POST,
    }
  }

  if (segments(u.pathname).length === 0 && KNOWN_HOSTS.some((k) => isHostOf(h, k))) {
    return {
      kind: 'home',
      title: 'That is the site itself, not a post',
      hint: OPEN_THE_POST,
    }
  }

  return otherAdvice(u)
}

const COLLECTION_TITLE: Record<string, string> = {
  youtube: dn('That link is a whole playlist, not one post'),
  reddit: dn('That link is a whole feed, not one post'),
  pinterest: dn('That link is a whole board, not one post'),
  vimeo: dn('That link is a whole channel, not one post'),
}
