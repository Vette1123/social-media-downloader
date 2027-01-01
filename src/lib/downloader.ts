import { http } from "./httpClient";
import {
  isTelegramPrivateLink,
  parseTelegramEmbed,
  TELEGRAM_PRIVATE_CHANNEL,
  telegramEmptyReason,
  telegramPostRef,
  type TelegramPostRef,
} from "./telegramPost";
import { isPlaylistUrl, pickVariant } from "./mediaFetch";
import {
  isPublicShareLink,
  parsePublicEmbed,
  PUBLIC_POST_HAS_NO_MEDIA,
  PUBLIC_POST_NOT_FOUND,
  publicPostBehindShare,
  publicPostRef,
  type PublicPostRef,
} from "./publicPost";
import {
  DOUYIN_AGENT,
  DOUYIN_NOT_A_POST,
  DOUYIN_POST_NOT_FOUND,
  type DouyinPost,
  douyinPlayUrl,
  douyinPostId,
  douyinSharePage,
  isDouyinHome,
  isDouyinLink,
  isDouyinShareLink,
  parseDouyinShare,
} from "./douyinPost";
import { pageRelayUrl } from "./pageRelay";
import { parseRedditFileList, redditFileId, redditFileList } from "./redditFile";
import {
  isRednoteLink,
  parseRednotePage,
  REDNOTE_NOT_A_POST,
  REDNOTE_PHONE,
  REDNOTE_POST_NOT_FOUND,
  REDNOTE_UNSURE,
} from "./rednotePost";
import {
  isSharechatLink,
  parseSharechatPage,
  SHARECHAT_NOT_A_POST,
  SHARECHAT_POST_NOT_FOUND,
  sharechatPostId,
} from "./sharechatPost";
import {
  decodeEntities,
  firstTagAttr,
  hasTag,
  metaContent,
  mp4Hrefs,
  pageTitle,
  scriptContaining,
  textOfFirstWithClass,
} from "./htmlExtract";
import {
  extractMediaFromHtml,
  fetchThroughRelay,
  filenameTitle,
  isDirectMediaType,
  isWalled,
  looksLikeBotWall,
  isPassingStatus,
  OriginBlockedError,
  readCappedText,
  SiteNotAnsweringError,
  type ScrapedMedia,
} from "./pageScrape";
import { linkShape } from "./analyticsPrivacy";
import { resolveByRule } from "./siteRules";
import { VideoData, ImageData } from "./types";
import {
  parseVideoId,
  detectPlatform,
  parseInstagramShortcode,
  parseInstagramStory,
  parseYouTubeId,
  unwrapLoginWall,
  type SupportedPlatform,
} from "./validator";
import { htmlScrapingAvailable, nativeMediaAvailable } from "./nativeMedia";
import { getMediaReferer } from "./proxyHeaders";
import { fetchWithNodeFallback } from "./upstreamFetch";
import { tryYouTubeInnertube } from "./youtubeInnertube";
import { ytdlpInfo, ytdlpProbe } from "./ytdlp";
import { isTransientError, withRetry } from "./retry";

/**
 * Hosts the public cobalt instances will actually answer for.
 *
 * A public instance replies 400 to anything outside cobalt's service list, and
 * a refusal costs the same TLS handshake and HTTP exchange as an answer —
 * three instances deep, each retried twice on a transient failure, all billed
 * as CPU against a 10 ms budget. Measured in production on 2026-08-31: a
 * generic page cost 9 ms of CPU and logged three refusals; the same request
 * with an in-Worker answer costs 1 ms.
 *
 * Only the PUBLIC list is gated. A configured `COBALT_API_URL` or a discovered
 * self-hosted resolver is ours, and deploy/resolver runs yt-dlp, whose list is
 * far longer than cobalt's — so those are still tried for every URL.
 *
 * Bare registrable hosts, matched by suffix, so `www.`, `m.`, `vm.tiktok.com`
 * and every other subdomain falls out of the same entry.
 */
const COBALT_SERVICE_HOSTS = [
  "bilibili.com",
  "bilibili.tv",
  "b23.tv",
  "bsky.app",
  "dailymotion.com",
  "dai.ly",
  "facebook.com",
  "fb.watch",
  "instagram.com",
  "loom.com",
  "ok.ru",
  "pin.it",
  "redd.it",
  "reddit.com",
  "rutube.ru",
  "snapchat.com",
  "snd.sc",
  "soundcloud.com",
  "streamable.com",
  "tiktok.com",
  "tumblr.com",
  "twitch.tv",
  "twitter.com",
  "vimeo.com",
  "vk.com",
  "vk.ru",
  "vkvideo.ru",
  "x.com",
  "xhslink.com",
  "xiaohongshu.com",
  "youtu.be",
  "youtube.com",
];

/** Pinterest ships one domain per country — pinterest.co.uk, .fr, .de, … */
const PINTEREST_HOST = /(^|\.)pinterest\.[a-z]{2,3}(\.[a-z]{2})?$/i;

/** Whether the public cobalt instances serve this URL's host at all. */
export function publicCobaltServes(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (PINTEREST_HOST.test(hostname)) return true;
  return COBALT_SERVICE_HOSTS.some(
    (host) => hostname === host || hostname.endsWith(`.${host}`),
  );
}

/**
 * How long an instance that failed transiently is left out of the rotation.
 *
 * An instance answering 429 or 5xx is very likely still doing it a second
 * later, and each attempt is retried twice before the loop moves on — three
 * subrequests spent relearning what the previous request already found out.
 * Production logged exactly that: `rue-cobalt.xenon.zone` 530 on every resolve
 * in the window.
 *
 * Per isolate, so it dies with the isolate and costs nothing to keep. Five
 * minutes is long enough to matter under load and short enough that a
 * recovered instance is back before anyone notices it left.
 */
const COBALT_COOLDOWN_MS = 5 * 60_000;

/** How long TikTok's oembed title may trail the stream probe. */
const TIKTOK_META_GRACE_MS = 700;

/** `promise`, or `fallback` once `ms` has passed without it. */
export function settleWithin<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const cobaltCooldown = new Map<string, number>();

/**
 * How long a link every Cobalt instance refused for a reason about the link
 * itself is not sent to Cobalt again.
 *
 * Measured 2026-12-12 (Workers Logs, 48 h): every Instagram resolve that
 * reached Cobalt and failed spent p50 3.7 s there, both public instances
 * answering 400, and the app's silent second run (resolve.ts) asked both again
 * 500 ms later for the same answer. The second run exists for the crawler's
 * sake, which is past its cooldown by then; Cobalt's refusal of the same link
 * does not change in two minutes. Only `content`, `link` and `fetch.empty`
 * codes count: `fetch.fail`/`fetch.rate` are the instance's own trouble.
 */
const COBALT_MISS_MS = 2 * 60_000;
const cobaltMiss = new Map<string, { until: number; postClosed: string }>();

/**
 * A Cobalt POST answers in under a second when the instance is well; the old
 * 12 s timeout, retried twice, let one stalled instance cost 36 s.
 */
const COBALT_TIMEOUT_MS = 8000;

/** Cobalt's own error code from a refusal (`error.api.content.post.private`). */
export function cobaltErrorCode(e: unknown): string | undefined {
  const own = (e as { cobaltCode?: unknown })?.cobaltCode;
  if (typeof own === "string") return own;
  const data = (e as { response?: { data?: { error?: { code?: unknown } } } })
    ?.response?.data;
  const code = data?.error?.code;
  return typeof code === "string" ? code : undefined;
}

/** A refusal about the link, which no other instance or retry will change. */
export function isLinkRefusal(code: string | undefined): boolean {
  if (!code) return false;
  return (
    code.startsWith("error.api.content.") ||
    code.startsWith("error.api.link.") ||
    code === "error.api.fetch.empty"
  );
}

/**
 * Retry a 429/5xx, never a timeout: an instance that sat on the request for
 * COBALT_TIMEOUT_MS is not going to answer the next one sooner, and the next
 * instance is waiting.
 */
function isRetryableCobaltFailure(e: unknown): boolean {
  return (
    isTransientError(e) && (e as { code?: string })?.code !== "ECONNABORTED"
  );
}

/** Test seam, like resetCobaltCooldown. */
export function resetCobaltMiss(): void {
  cobaltMiss.clear();
}

/** One key per instance, so a trailing slash does not make two of them. */
const cobaltKey = (instance: string): string => instance.replace(/\/$/, "");

/** Test seam: the cooldown is module state and outlives a single test. */
export function resetCobaltCooldown(): void {
  cobaltCooldown.clear();
}

/**
 * How long to stop asking Instagram for the crawler view of a post after it
 * answers 429.
 *
 * This is the difference between a scratch Worker and a busy one, and it cost
 * an afternoon to see: a preview Worker on Cloudflare's network gets 200 and a
 * 731 KB page carrying `video_versions`, while production — whose egress
 * addresses have been serving this site all day — gets `429, 0 chars` for the
 * same URL in the same minute. The limit is on our address, not on the post.
 *
 * So the answer is to ask less, not to retry: every request that keeps asking
 * during the window is a doomed subrequest AND another mark against the
 * address. Per isolate, like the cobalt cooldown, and for the same reason —
 * approximately right in each isolate is the whole benefit, and shared state
 * would cost more than it saves.
 */
// One minute, not ten. The cooldown is per isolate while the address is shared,
// and the page relay that covered the window is walled as well (every relay try
// in Workers Logs, 3 days to 2026-12-04, answered 302 to /accounts/login). Ten
// minutes turned one 429 into ten minutes of "rate-limiting" give-ups for every
// reel this isolate saw, while visitors who clicked again a minute later on
// another isolate got their reel.
const IG_CRAWLER_COOLDOWN_MS = 60 * 1000;
let instagramCrawlerBlockedUntil = 0;

function instagramCrawlerCoolingDown(): boolean {
  return Date.now() < instagramCrawlerBlockedUntil;
}

/** Test seam: module state that outlives a single test. */
export function resetInstagramCrawlerCooldown(): void {
  instagramCrawlerBlockedUntil = 0;
}

/**
 * What a probe of a candidate stream found.
 *
 * `unreachable` is a maybe: this host could not fetch it, which a visitor on a
 * different network still might. `wrong-type` is a no: the bytes are not the
 * media that was asked for, so keeping the result as a fallback would ship the
 * wrong file rather than a slow one.
 */
type StreamVerdict = "ok" | "unreachable" | "wrong-type";

/**
 * What a probe of a candidate stream found, and how big it turned out to be.
 *
 * The size is free. The probe already asks for `bytes=0-1024`, and a server
 * answering a range request states the total in `Content-Range: bytes 0-1024/N`
 * — a number the code read past and dropped for as long as the probe has
 * existed. "How big is this" is the question a visitor on mobile data actually
 * wants answered before they commit, so it is worth carrying the eight bytes.
 *
 * Absent when the source declines to say, which a tunnel usually does; the card
 * shows nothing rather than a guess.
 */
interface StreamProbe {
  verdict: StreamVerdict;
  sizeBytes?: number;
  /** What the host answered; absent when the request itself failed. */
  status?: number;
}

/** A file refused by a fault that passes, rather than gone or forbidden. */
function isPassingProbe({ verdict, status }: StreamProbe): boolean {
  return (
    verdict === "unreachable" &&
    (status === undefined || isPassingStatus(status))
  );
}

/** How long a site gets before it is asked a second time. */
const SECOND_ASK_MS = 700;
/** A first answer slower than this already used the visitor's patience. */
const SECOND_ASK_LIMIT_MS = 5_000;

/**
 * Ask again, once, when the first answer is a passing fault and came quickly.
 */
async function askTwice<T>(
  ask: () => Promise<T>,
  isPassing: (answer: T) => boolean,
): Promise<T> {
  const started = Date.now();
  const first = await ask();
  if (!isPassing(first) || Date.now() - started > SECOND_ASK_LIMIT_MS) {
    return first;
  }
  await new Promise((resolve) => setTimeout(resolve, SECOND_ASK_MS));
  return ask();
}

/**
 * Total stream length from a partial response.
 *
 * `Content-Range: bytes 0-1024/12345678` states the whole; `Content-Length` on
 * a 200 is the whole by definition. A `*` total (a server that will not say)
 * and a `Content-Length` on a 206 (which describes the *slice*, not the file)
 * are both refused — reporting 1 KB for a 40 MB clip is worse than silence.
 */
function totalStreamBytes(response: Response): number | undefined {
  const range = response.headers.get("content-range");
  const total = range?.match(/\/(\d+)\s*$/)?.[1];
  if (total) return Number(total);
  if (response.status === 200) {
    const length = Number(response.headers.get("content-length"));
    if (length > 0) return length;
  }
  const estimated = Number(response.headers.get("estimated-content-length"));
  return estimated > 0 ? estimated : undefined;
}

/**
 * Whether the first bytes of a stream are a still image.
 *
 * The signatures are the four a social CDN ever answers with — JPEG, PNG, GIF
 * and WebP (RIFF....WEBP). Read from the bytes rather than the content type
 * because the case this exists for is a tunnel, and a tunnel declares
 * `application/octet-stream` for everything it carries.
 */
function looksLikeImageBytes(bytes: Uint8Array | undefined): boolean {
  if (!bytes || bytes.length < 4) return false;
  const [a, b, c, d] = bytes;
  if (a === 0xff && b === 0xd8 && c === 0xff) return true; // JPEG
  if (a === 0x89 && b === 0x50 && c === 0x4e && d === 0x47) return true; // PNG
  if (a === 0x47 && b === 0x49 && c === 0x46 && d === 0x38) return true; // GIF8
  if (bytes.length >= 12) {
    const riff = a === 0x52 && b === 0x49 && c === 0x46 && d === 0x46;
    const webp =
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    if (riff && webp) return true;
  }
  return false;
}

const COBALT_VIDEO_EXTENSIONS = ["mp4", "webm", "mkv", "mov", "m4v"];
const COBALT_IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "heic",
  "avif",
];
const COBALT_AUDIO_EXTENSIONS = ["mp3", "m4a", "opus", "ogg", "wav", "flac"];

/**
 * Platforms whose MP3 resolves through their own video extractor before Cobalt.
 * Their extractors return a stream with its sound and keep Cobalt last in the
 * chain, so asking Cobalt first only added its misses: Instagram MP3 took 9-12 s
 * against 1.3 s for the video (2026-12-10, GitHub #128).
 */
const VIDEO_FIRST_AUDIO: ReadonlySet<SupportedPlatform> = new Set([
  "instagram",
  "facebook",
]);

/**
 * What Cobalt actually put in the tunnel, from the filename it names.
 *
 * Cobalt answers `status: "tunnel"` whether it extracted the clip or gave up
 * and fell back to the post's cover image — the status says a tunnel exists,
 * not what is in it. The only thing in the response that distinguishes the two
 * is `filename`, and reading it costs nothing, which is the point: a Worker's
 * per-request budget is subrequests, so a free answer beats probing the bytes.
 * The byte probe stays as the net for instances that name a file badly.
 */
export function cobaltMediaKind(
  filename: unknown,
): "video" | "image" | "audio" | "unknown" {
  if (typeof filename !== "string") return "unknown";
  const ext = (filename.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();
  if (!ext) return "unknown";
  if (COBALT_VIDEO_EXTENSIONS.includes(ext)) return "video";
  if (COBALT_IMAGE_EXTENSIONS.includes(ext)) return "image";
  if (COBALT_AUDIO_EXTENSIONS.includes(ext)) return "audio";
  return "unknown";
}

/**
 * Referer for the codec probe in `checkVideoCodecCompatible`.
 *
 * Intentionally not `getMediaReferer` from proxyHeaders: that one matches exact
 * hosts (`tiktokcdn.com`), whereas the probe matches the bare substring
 * `tiktok`, which also covers regional CDN hosts such as `tiktokcdn-us.com`.
 * Over-matching costs nothing here — an unnecessary Referer is ignored — while
 * under-matching turns the probe into a 403 and drops a perfectly good HD URL.
 *
 * tikwm is checked first because it is the more specific host.
 */
function codecProbeReferer(url: string): string {
  if (url.includes("tikwm.com")) return "https://www.tikwm.com/";
  if (url.includes("tiktok")) return "https://www.tiktok.com/";
  return "";
}

/**
 * tikwm returns some media URLs as site-relative paths (`/video/media/...`) and
 * others already absolute. Promotes the former, passes the latter through, and
 * preserves `undefined` so callers can keep distinguishing "absent" from
 * "present but empty".
 */
function tikwmAbsoluteUrl(path: string | undefined): string | undefined {
  if (!path) return undefined;
  if (!path.startsWith("/")) return path;
  return "https://www.tikwm.com" + path;
}

/**
 * Pick a cover image the *browser* can load on its own.
 *
 * tikwm answers with two flavours of URL depending on the `web` flag: paths on
 * its own host (`/video/cover/<id>.webp`) or the signed `*.tiktokcdn-*.com`
 * originals. The tikwm-hosted covers are hotlink-gated and answer 403 to every
 * client — including our own /api/image proxy sending `Referer: tikwm.com` —
 * so as a `<video poster>` they render a dead box. The tiktokcdn originals load
 * straight from the browser with no proxy hop at all.
 *
 * Measured 2026-07-30 against a live post: tikwm cover 403 (direct, and via the
 * deployed proxy); tiktokcdn cover 200 image/jpeg direct.
 *
 * A tikwm-hosted path is still returned as a last resort — a poster that might
 * 403 beats no poster, and the caller treats '' as "no thumbnail at all".
 */
function pickTikwmCover(data: {
  cover?: string;
  origin_cover?: string;
  ai_dynamic_cover?: string;
}): string {
  const candidates = [data.origin_cover, data.cover, data.ai_dynamic_cover];
  for (const candidate of candidates) {
    const absolute = tikwmAbsoluteUrl(candidate);
    if (absolute && !absolute.includes("tikwm.com")) return absolute;
  }
  return tikwmAbsoluteUrl(data.cover) || "";
}

// Discover a self-hosted resolver's *current* base URL from a shared key/value
// store. Some free hosts hand the resolver a rotating/temporary public URL with
// no API to read it back, so the resolver publishes its own live URL to this
// store and we read it here — rotation heals with no env changes. Credentials
// come from env only; nothing sensitive lands in the repo. The value is
// cached in-process briefly so a burst of requests doesn't hammer the store.
let _resolverCache: { url: string | null; at: number } = { url: null, at: 0 };
const RESOLVER_DISCOVERY_TTL_MS = 60_000;

async function discoverResolverBase(): Promise<string | null> {
  const store = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!store || !token) return null;

  const now = Date.now();
  if (now - _resolverCache.at < RESOLVER_DISCOVERY_TTL_MS) {
    return _resolverCache.url;
  }

  const key = process.env.REGISTRY_KEY?.trim() || "resolver_url";
  try {
    const res = await http.get(`${store}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 6000,
    });
    // Upstash REST returns { result: <value> | null }.
    const value = res.data?.result;
    const url = typeof value === "string" && value ? value : null;
    _resolverCache = { url, at: now };
    return url;
  } catch {
    // On a store hiccup, keep serving the last known value rather than dropping
    // the fallback entirely (staleness is better than no resolver at all).
    _resolverCache = { url: _resolverCache.url, at: now };
    return _resolverCache.url;
  }
}

/**
 * The user agent every extractor sends unless a host demands otherwise. At
 * module scope because the helpers below the class need it too — the class
 * reads this same constant.
 */
const BROWSER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/**
 * What a browser sends when it navigates to a page, rather than the two
 * headers a fetch sends by default.
 *
 * Hosts that wall automated traffic check this set, and it costs nothing to
 * send. It is not a disguise — the address and the TLS handshake still say what
 * we are, and a host that fingerprints those is not fooled by headers.
 */
const BROWSER_PAGE_HEADERS: Record<string, string> = {
  "User-Agent": BROWSER_AGENT,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
};

/**
 * Read a recipe's page from wherever it will answer: the host itself first,
 * a relay only if that fails. See the call site in `tryPageScrape`.
 */
async function fetchPageDirectThenRelay(
  target: string,
): Promise<string | null> {
  try {
    const response = await fetchWithNodeFallback(target, {
      headers: BROWSER_PAGE_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) {
      const html = await readCappedText(response);
      // A stub is not the page; fall through to the relay rather than feeding
      // the recipe markup that cannot contain what it is looking for.
      if (!isWalled(html, response.headers.get("content-type"))) return html;
    }
  } catch {
    // Network failure is the same news as a wall here: try the relay.
  }
  return fetchThroughRelay(target);
}

/**
 * The first method to answer with a result, rather than the first in order.
 *
 * For candidates that are independent upstreams of comparable quality and are
 * both slow: trying them in turn makes every caller pay the first one's latency
 * even when the second would have answered sooner. A method that resolves null
 * or throws simply does not win the race; null comes back only when every one
 * of them has failed.
 *
 * The cost is one extra upstream call per resolve, which is why this is not the
 * default shape — it is worth it only where the alternative is a visitor
 * waiting on two sequential extractors.
 */
/**
 * The catch-all failure. For a named platform the post being private is a fair
 * guess. For `generic` — any site we have no bespoke extractor for — it is not:
 * most failures there are a page that publishes no media we can read, so blaming
 * the post (or implying a login) sends the visitor to check the wrong thing.
 */
export function noMediaMessage(platform: SupportedPlatform): string {
  if (platform === "generic") {
    return "No downloadable video or image was found at this link. The site may be unsupported by this extractor, or it may show the media only to signed-in viewers.";
  }
  return `Could not download this ${platform} content. The post may be private, region-locked, unavailable, or not supported by our extractor.`;
}

/**
 * How long a Cobalt TikTok tunnel may take to prove it streams before a second,
 * fresh resolve is started beside it. A healthy resolve plus first read takes
 * ~0.5 s from the Worker (measured 2026-11-19); a dead one stalls 6.4 s.
 */
export const TIKTOK_TUNNEL_HEDGE_MS = 1200;

/** Staggered Cobalt resolves per TikTok link; see tryTikTokCobalt. */
export const TIKTOK_TUNNEL_ATTEMPTS = 3;

export async function firstResult<T>(
  methods: Array<() => Promise<T | null>>,
): Promise<T | null> {
  try {
    return await Promise.any(
      methods.map(async (method) => {
        const result = await method();
        // Promise.any counts only rejections as losses, so "answered null" has
        // to become one.
        if (!result) throw new Error("no result");
        return result;
      }),
    );
  } catch {
    return null;
  }
}

/**
 * Sent to hosts that serve their real markup only to a link crawler.
 *
 * Threads (and Meta's surfaces generally) answer a browser user agent with the
 * client-rendered app shell, which contains no media at all. The crawler view
 * is the same page the site publishes for link previews.
 */
const LINK_CRAWLER_AGENT =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

/** Reddit's media through a host reddit does not block. See tryRedditMirror. */
const REDDIT_MIRROR = "https://vxreddit.com";

/** `r/<sub>/comments/<id>` (or `comments/<id>`) from a link that names a post, else "". */
export function redditPostPath(url: string): string {
  const named =
    /reddit\.com\/((?:(?:r|user|u)\/[\w.-]+\/)?comments\/\w+)/.exec(url)?.[1];
  if (named) return named;
  const gallery = /reddit\.com\/gallery\/(\w+)/.exec(url)?.[1];
  return gallery ? `comments/${gallery}` : "";
}
const DISCORD_CRAWLER_AGENT =
  "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)";

/**
 * The two link shapes Facebook's own share sheet produces — `fb.watch/<code>`
 * and `facebook.com/share/<v|r>/<code>`. Both answer a browser user agent with
 * 400 and only redirect for a crawler; see `resolveRedirect`, the only caller.
 *
 * Threads' `/share/<code>` (the app's Copy link) does the same: 200 and an app
 * shell for a browser, a 302 to `/@user/post/<id>` for a crawler.
 *
 * Instagram's share links are asked for as a browser first, and as the crawler
 * only when that names no post; see `resolveInstagramUrl`.
 */
export function isCrawlerOnlyShareLink(url: string): boolean {
  return (
    /facebook\.com\/share\/|fb\.watch\//i.test(url) || isThreadsShareLink(url)
  );
}

/**
 * A share link without what a paste added after its code. Facebook answers
 * `/share/v/<code>/<anything>` with an error instead of the login wall, so the
 * visitor read a guess where the plain link gets the real reason.
 */
export function trimFacebookShare(url: string): string {
  return url.replace(/(facebook\.com\/share\/[a-z]\/[\w-]+\/)[^?#]+/i, "$1");
}

/**
 * What a visitor sees when a Facebook share link opens only for a logged-in
 * account. `logged-in` files it under `private` (see analyticsErrors.ts).
 */
/**
 * What a visitor sees for a Facebook story, pasted directly or behind a share
 * link. Facebook sends every logged-out client (crawlers included) to its
 * login page for these.
 */
export const FACEBOOK_STORY =
  "This is a Facebook story — Facebook serves these only to a logged-in account, so they cannot be downloaded here. Public videos, reels and watch links work.";

export const FACEBOOK_SHARE_WALLED =
  "Facebook opens this link only for logged-in viewers, so it cannot be downloaded here. The post is friends-only, in a private group, or was deleted. Public videos, reels and watch links work.";

/**
 * A Facebook share link that Facebook answered without naming the post. A
 * public post's `/share/r|v/<code>` answers the link crawler with a 302 to
 * `/reel/<id>` or `/<page>/videos/<id>`; a gated one answers 200 with a
 * "log in to view" page and stays on `/share/`, for every crawler identity
 * (facebookexternalhit, WhatsApp, Telegram, Twitter, Slack, Discord, Google,
 * on www and m, measured 2026-11-20 on links pasted in public bug reports).
 * There is no post id to try anything on, so the chain stops here.
 *
 * `finalUrl` is where the redirect walk ended, after unwrapLoginWall.
 */
export function isWalledFacebookShare(finalUrl: string): boolean {
  return /^https?:\/\/([\w-]+\.)?(facebook\.com\/(share\/|login(\.php)?([/?#]|$))|fb\.watch\/)/i.test(
    finalUrl,
  );
}

/**
 * The give-up error for a link that a redirect walk moved somewhere else, with
 * the SHAPE of where it landed as `landed` (`resolveFailure` sends it on, the
 * client puts it on `resolve_failed`). A share link that Facebook answered and
 * every extractor then failed on was untraceable without it: the event only
 * named the `/share/r/*` that was pasted (#67, #69). A shape names no post.
 */
export function landedFailure(
  message: string,
  pasted: string,
  landedAt: string,
): Error & { landed?: string } {
  const failure: Error & { landed?: string } = new Error(message);
  if (landedAt !== pasted) failure.landed = linkShape(landedAt);
  return failure;
}

/**
 * A page its site answers 410 for: taken down on purpose. Only a 410; a 403 or 404
 * can be a wall against our address, so those still go to the relay.
 */
export const PAGE_GONE =
  "The site removed this page (it answers 410 Gone), so there is no video left to download.";

/**
 * A Spotlight link whose page Snapchat answers 404: the post was deleted.
 * Snapchat's own 404 page is a 240 KB shell with no media, so the generic scrape
 * ended it as a "may be private" guess (15 failures in 14 days).
 */
export const SNAPCHAT_SPOTLIGHT_GONE =
  "Snapchat answers 404 for this Spotlight. The creator deleted it, or Snapchat removed it.";

/**
 * `snapchat.com/@user/<id>` where the id is not a Spotlight: a Snap shared from
 * the app. The page is the creator's profile, whose 15 VideoObject entries are
 * other Spotlights, so scraping it would hand back the wrong video.
 */
export const SNAPCHAT_SNAP_SHARE =
  "A single Snap shared from the Snapchat app is not supported: its web page shows only the creator's profile. Spotlight links (snapchat.com/spotlight/...) can be downloaded.";

/**
 * The Spotlight's page opened and named a video file, and Snapchat's file host
 * refused it. The 403s logged on 2026-12-20/21 may not be this: the first ones
 * logged with a host were a snapchat.com page taken for the file (SNAPCHAT_PAGE).
 */
export const SNAPCHAT_FILE_REFUSED =
  "Snapchat opened this Spotlight's page but refused its video file. If it no longer plays in Snapchat, it was removed. If it still plays, try the link again later.";

/** A Snapchat `/@user/<id>` link that is not under `/spotlight/`. */
export function isSnapchatSnapShare(url: string): boolean {
  return /^(https?:\/\/)?(www\.)?snapchat\.com\/@[\w.-]+\/(?!spotlight\b|preview\b)[\w-]{20,}/i.test(url)
}

/** A Snapchat Spotlight link, with or without the `@user` segment. */
export function isSnapchatSpotlight(url: string): boolean {
  return /^(https?:\/\/)?(www\.)?snapchat\.com\/(?:@[\w.-]+\/)?spotlight\/[\w-]+/i.test(url)
}

/** A Snapchat `/t/<code>` share code. */
export function isSnapchatShortCode(url: string): boolean {
  return /^(https?:\/\/)?(www\.)?snapchat\.com\/t\/[\w-]+/i.test(url)
}

/**
 * A Snapchat share code that Snapchat itself answers 404, with no redirect: the
 * link expired or the post is gone. 22 of 28 Snapchat failures in 7 days were
 * `/t/*` links that ended as a guess ("may be private"); a dead code is a
 * verdict, and "unavailable" is a code the weekly watch treats as expected.
 */
export const SNAPCHAT_SHARE_GONE =
  "Snapchat says this share link was not found. It has expired, or the post was removed.";
/** A pin.it code Pinterest no longer knows: it answers with its home page. Maps to `unavailable`. */
export const PINTEREST_SHORT_GONE =
  "Pinterest no longer opens a pin for this short link. It expired or was removed, so it is no longer available.";

/**
 * The same home page without Pinterest's `show_error` marker, which a dead code
 * stopped carrying by 2026-12-30. It could still be a bot wall, so this is said
 * only after every other source has missed. Maps to `unavailable`.
 */
export const PINTEREST_SHORT_OPENS_HOME =
  "Pinterest opens its home page for this short link instead of a pin. The link was removed, or a letter in it is wrong.";

/** A pin.it link that was a board or profile share. Maps to `unsupported`. */
export const PINTEREST_SHORT_NOT_A_PIN =
  "This short link opens a Pinterest profile or board, not a single pin. Boards and profiles are not supported: open the pin itself and copy its share link.";

function isPinterestHome(landedAt: string): boolean {
  return /^https?:\/\/(?:[\w-]+\.)*pinterest\.[a-z.]+\/?(?:[?#]|$)/i.test(landedAt);
}

/**
 * Where a followed pin.it link ended, as a verdict. Measured 2026-12-12: a live
 * pin lands on `/pin/<id>/sent/`, a profile share on `/<user>/`, and a dead
 * code on the bare home page with `?show_error=true`. Null for a pin.
 */
export function pinterestShortVerdict(landedAt: string): string | null {
  let landed: URL
  try {
    landed = new URL(landedAt)
  } catch {
    return null
  }
  const path = landed.pathname
  // Any /pin/ path, id-first or slug--id: the id read is not this function's job.
  if (/\/pin\//.test(path)) return null
  // Pinterest's own `show_error` is proof of a dead code and stops the chain. A
  // bare home page may be a bot wall or a regional bounce, so the chain goes on
  // and tryPinterestPin says PINTEREST_SHORT_OPENS_HOME only when all else missed.
  if (/^\/?$/.test(path))
    return landed.searchParams.has('show_error') ? PINTEREST_SHORT_GONE : null
  return PINTEREST_SHORT_NOT_A_PIN
}

/** v.redd.it/<id> names no post, and Reddit has no file list there (any more). See tryRedditFile. */
export const REDDIT_FILE_LINK =
  "This link is the address of a video file, not of a Reddit post. Open the post on Reddit, tap Share, then copy the link.";

/** A Threads share code that no longer leads to a post. */
export const THREADS_SHARE_GONE =
  "Threads no longer opens a post for this link. It was deleted, or it is not visible to the public.";

/** A live share link, the control for threadsShareGone. When its post goes, the verdict just stops. */
export const THREADS_SHARE_CONTROL = "https://www.threads.com/share/D5fb90eNC";

/** Said only when the page Instagram sent carries the ruling itself (instagramGate). */
export const INSTAGRAM_POST_GATED =
  "Instagram shows this post only to people who are logged in. The post is up, but Instagram put a limit on it.";

/** The same, when the ruling's own title is "Age-restricted content". */
const INSTAGRAM_POST_AGE_GATED =
  "Instagram marks this post as age-restricted and shows it only to people who are logged in.";

const INSTAGRAM_THROTTLED =
  "Instagram is rate-limiting this downloader right now, so this post could not be read. Nothing is wrong with the post — give it a few minutes and try again.";

/** A sound's page lists the reels that use it and is no post itself. */
export const INSTAGRAM_SOUND =
  "This Instagram link opens a sound, not a single post. Open the reel you want in Instagram, tap Share, then Copy link.";

function isInstagramSound(url: string): boolean {
  return /instagram\.com\/reels?\/audio\//.test(url);
}

/**
 * An Instagram share link that named its post to nobody. A guess on purpose
 * ("may be private" files it as inconclusive): nothing answered about the post.
 */
export const INSTAGRAM_SHARE_UNREAD =
  "Instagram did not say which post this share link opens, so it could not be read. The post may be private, or the link may have stopped working.";

export function isThreadsShareLink(url: string): boolean {
  return /^(https?:\/\/)?([\w-]+\.)?threads\.(net|com)\/share\/[\w-]+/i.test(
    url,
  );
}

/**
 * A story link. Facebook redirects these to `login.php` for every client,
 * crawler included — there is no open surface to read, so the extractor says so
 * instead of trying four paths that cannot work.
 */
export function isFacebookStory(url: string): boolean {
  return /facebook\.com\/stories\//i.test(url);
}

/** A link that names a photo rather than a video. See `tryFacebookPhoto`. */
export function isFacebookPhotoLink(url: string): boolean {
  return /facebook\.com\/(?:photo(?:\.php)?\/?\?|[\w.-]+\/photos\/)/i.test(url);
}

/**
 * Facebook serves video thumbnails out of one CDN path segment, `/t15.`, which
 * is what separates a poster from the two other images on the same page: a
 * layout spacer on `static.xx.fbcdn.net` and the author's 40x40 avatar under
 * `/t39.`. Matching the segment rather than taking the first image is the
 * difference between a poster and a spacer gif.
 */
const FB_POSTER_URL = /https:\/\/[^"'\\\s]+\/t15\.[^"'\\\s]+/;

/**
 * The poster for a Facebook video, from either page shape.
 *
 * A watch page publishes `og:image`. The plugin embed publishes no meta tags at
 * all and paints the poster as an ordinary `<img>` instead — the same file the
 * canonical page names in `og:image`, checked against a live reel — so reading
 * it out of the markup is what keeps a reel's card from rendering an empty
 * poster box. A page with neither yields '', which the card already handles.
 */
/** How far past a `progressive_urls` list the id of its reel may sit. */
const FB_REEL_ID_SPAN = 20_000;
/** A reel's details end by here; the live page has them within 55 KB. */
const FB_REEL_SECTION_SPAN = 100_000;
/** How close the owner and caption sit to the `"id"` that ties them to a reel. */
const FB_OWNER_SPAN = 2_000;
const FB_CAPTION_SPAN = 12_000;

/** The first capture of `pattern`, undone from JSON-string escaping. */
function facebookField(section: string, pattern: RegExp): string {
  const raw = section.match(pattern)?.[1];
  return raw ? (JSON.parse(`"${raw}"`) as string) : "";
}

/**
 * The owner and caption of one reel. They sit past every source list, in a block
 * whose only link to the reel is its `"id"`, owner just before and caption just
 * after, so the first id with a named owner ahead of it is the one.
 */
function facebookStory(
  html: string,
  videoId: string,
): { author: string; caption: string } {
  const key = `"id":"${videoId}"`;
  for (let at = html.indexOf(key); at !== -1; at = html.indexOf(key, at + 1)) {
    // The nearest owner: the previous reel's can sit inside the same span.
    const owners = html
      .slice(Math.max(0, at - FB_OWNER_SPAN), at)
      .matchAll(
        /"owner":\{"__typename":"\w+"[^{}]*?"name":"((?:[^"\\]|\\.)*)"/g,
      );
    const raw = [...owners].at(-1)?.[1];
    if (!raw) continue;
    const author = JSON.parse(`"${raw}"`) as string;
    const caption = facebookField(
      html.slice(at, at + FB_CAPTION_SPAN),
      /"message":\{"text":"((?:[^"\\]|\\.)*)"/,
    );
    return { author, caption };
  }
  return { author: "", caption: "" };
}

/**
 * One reel from the page a logged-in session sees: its muxed MP4, HD else the
 * first quality listed, and the details the result card shows. That page has no
 * `browser_native_*` keys and also carries the reels queued after this one, so
 * each list is matched on the first `"id"` after it, and the details are read
 * only up to the next list. The URLs are signed and work without a cookie.
 */
export function facebookReelFromPage(
  html: string,
  videoId: string,
): {
  downloadUrl: string;
  thumbnail: string;
  caption: string;
  author: string;
  duration: number;
} | null {
  const lists = [...html.matchAll(/"progressive_urls":\[(.*?)\]/g)];
  for (const [index, list] of lists.entries()) {
    const end = list.index + list[0].length;
    const id = html.slice(end, end + FB_REEL_ID_SPAN).match(/"id":"(\d+)"/);
    if (id?.[1] !== videoId) continue;
    const sources = [
      ...list[1].matchAll(
        /"progressive_url":"([^"]+)"[^{}]*"metadata":\{"quality":"(\w+)"/g,
      ),
    ];
    const best = sources.find((source) => source[2] === "HD") ?? sources[0];
    if (!best) continue;
    const section = html.slice(
      end,
      lists[index + 1]?.index ?? end + FB_REEL_SECTION_SPAN,
    );
    const ms = Number(
      section.match(/"playable_duration_in_ms":(\d+)/)?.[1] ?? 0,
    );
    return {
      downloadUrl: JSON.parse(`"${best[1]}"`) as string,
      thumbnail: facebookField(
        section,
        /"preferred_thumbnail":\{"image":\{"uri":"([^"]+)"/,
      ),
      ...facebookStory(html, videoId),
      duration: Math.round(ms / 1000),
    };
  }
  return null;
}

/**
 * The canonical permalink of a post, or '' for any other link: a group's, a
 * page's (`/<page>/posts/<id>`) and the app's `story.php` / `permalink.php`,
 * which is what most `/share/` links to a post open. Rebuilt from its ids, so a
 * share link's tracking query never reaches Facebook.
 */
export function facebookPostUrl(url: string): string {
  const path = url.match(
    /^https?:\/\/(?:[\w-]+\.)?facebook\.com\/(groups\/[\w.-]+|[\w.-]+)\/(?:posts|permalink)\/(?:[^/?#]+\/)?(\d+|pfbid\w+)(?=[/?#]|$)/i,
  );
  if (path) return `https://www.facebook.com/${path[1]}/posts/${path[2]}/`;
  if (!/^https?:\/\/(?:[\w-]+\.)?facebook\.com\/(?:story|permalink)\.php\?/i.test(url)) return "";
  const query = new URL(url).searchParams;
  const post = query.get("story_fbid") ?? "";
  const owner = query.get("id") ?? "";
  if (!/^(\d+|pfbid\w+)$/i.test(post) || !/^\d+$/.test(owner)) return "";
  return `https://www.facebook.com/permalink.php?story_fbid=${post}&id=${owner}`;
}

/**
 * A Facebook profile or page rather than a post. `/share/<code>` opens one when
 * someone shares the page itself, and each ran the whole chain for 4 to 6 s and
 * ended "may be private".
 */
export function isFacebookProfile(url: string): boolean {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    if (!/(?:^|\.)facebook\.com$/i.test(hostname)) return false;
    if (/^\/(?:people\/[^/]+\/\d+|profile\.php)\/?$/i.test(pathname)) return true;
    if (["v", "fbid", "story_fbid"].some((key) => searchParams.has(key))) return false;
    return (
      /^\/[\w.-]+\/?$/.test(pathname) &&
      !/^\/(?:[\w-]+\.php|watch|reel|reels|photo|video|share|login|groups|events|marketplace|stories|help|privacy|home|checkpoint|unsupportedbrowser)\/?$/i.test(pathname)
    );
  } catch {
    return false;
  }
}

export const FACEBOOK_NOT_A_POST =
  "This Facebook link opens a profile or a page, not a single post. Open the video on Facebook, tap Share, then Copy link.";

const FACEBOOK_VIDEO_TAGS = ["og:url", "og:video", "og:video:url", "og:image"];

/**
 * The id of the video a post carries, from the link crawler's view. A page's
 * post lacks the field a group's has, so there the post's own tags name it, read
 * only when Facebook types the post as a video: a photo has the same tags.
 */
export function facebookPostVideoId(html: string): string {
  const native = html.match(/"browser_native_hd_url":(?:"[^"]*"|null),"id":"(\d+)"/)?.[1];
  if (native) return native;
  if (!metaContent(html, "og:type")?.startsWith("video")) return "";
  for (const tag of FACEBOOK_VIDEO_TAGS) {
    const id = metaContent(html, tag)?.match(
      /(?:\/(?:videos|reel)\/(?:[^/?#]+\/)?|[?&](?:v|video_id|media_id)=)(\d{6,})/,
    )?.[1];
    if (id) return id;
  }
  return "";
}

function facebookPoster(html: string): string {
  const og = metaContent(html, "og:image");
  if (og) return og;
  return decodeEntities(FB_POSTER_URL.exec(html)?.[0] ?? "");
}

/** Vimeo's config ships several thumbnail sizes under unpredictable keys. */
function vimeoThumb(thumbs: Record<string, string> | undefined): string {
  const t = thumbs ?? {};
  return t.base || t["1280"] || t["960"] || t["640"] || "";
}

/**
 * The `packaged-media-json` attribute of a reddit embed, parsed. Shortest
 * rendition first, so a caller picks by taking an end of the list.
 *
 * Read by locating the attribute rather than by scanning the page: it sits
 * past 300 KB of markup, and the value is one HTML-escaped JSON string with no
 * bare quote inside it, so the next `"` is reliably its end.
 */
function redditPackagedJson(html: string): {
  duration?: number;
  permutations?: Array<{
    source?: { url?: string; dimensions?: { height?: number } };
  }>;
} | null {
  const marker = 'packaged-media-json="';
  const start = html.indexOf(marker);
  if (start === -1) return null;
  const end = html.indexOf('"', start + marker.length);
  if (end === -1) return null;
  try {
    const parsed = JSON.parse(
      decodeEntities(html.slice(start + marker.length, end)),
    );
    return parsed?.playbackMp4s ?? null;
  } catch {
    return null;
  }
}

function redditPackagedMp4s(
  html: string,
): Array<{ url: string; height: number }> {
  const permutations = redditPackagedJson(html)?.permutations ?? [];
  return permutations
    .map((p) => ({
      url: decodeEntities(p?.source?.url ?? ""),
      height: p?.source?.dimensions?.height ?? 0,
    }))
    .filter((r) => r.url)
    .sort((a, b) => a.height - b.height);
}

function redditPackagedDuration(html: string): number {
  return redditPackagedJson(html)?.duration ?? 0;
}

/** The address of a picture, judged by its file name: `…/abc.jpg?width=640&s=…`. */
export function isImageLink(url: string): boolean {
  try {
    return /\.(?:jpe?g|png|gif|webp|avif)$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * The slug of a Twitch *clip*, from either shape Twitch hands out. Everything
 * else on the domain — VODs, channels, collections — returns null: their media
 * is an HLS manifest, which is not a file this deployment can produce.
 */
export function parseTwitchClipSlug(url: string): string | null {
  const patterns = [
    /clips\.twitch\.tv\/([\w-]+)/,
    /twitch\.tv\/(?:[\w-]+\/)?clip\/([\w-]+)/,
  ];
  for (const pattern of patterns) {
    const slug = pattern.exec(url)?.[1];
    if (slug) return slug;
  }
  return null;
}

/**
 * A pin as the widget API describes it. Only the fields read here are typed;
 * `video_list` is a map of rendition name to file, not an array.
 */
interface PinterestRendition {
  url?: string;
  width?: number;
  height?: number;
}
interface PinterestPin {
  description?: string;
  pinner?: { full_name?: string };
  images?: Record<string, PinterestRendition>;
  videos?: { video_list?: Record<string, PinterestRendition> };
  story_pin_data?: {
    pages?: Array<{
      blocks?: Array<{
        video?: { video_list?: Record<string, PinterestRendition> };
      }>;
    }>;
  };
}

/** The widget sends HTML text: an emoji arrives as `&#129321;`. */
function pinText(value: unknown): string {
  return decodeEntities(String(value ?? "")).trim();
}

/** Cut between code points: half an emoji shows as a broken one. */
function pinTitle(value: unknown): string {
  return Array.from(pinText(value)).slice(0, 100).join("") || "Pinterest pin";
}

/** Tallest rendition that is a file rather than a manifest. */
function tallestFile(
  list: Record<string, PinterestRendition> | undefined,
): string | null {
  const files = Object.values(list ?? {}).filter(
    (r): r is PinterestRendition & { url: string } =>
      Boolean(r?.url) && !/\.(m3u8|mpd)(\?|$)/i.test(r.url as string),
  );
  if (files.length === 0) return null;
  return files.sort((a, b) => (a.height ?? 0) - (b.height ?? 0)).pop()!.url;
}

/**
 * A video pin keeps its renditions in `videos`; an idea pin keeps one per page
 * block instead, which is why both are read before giving up.
 */
function bestPinterestVideo(pin: PinterestPin): string | null {
  const direct = tallestFile(pin.videos?.video_list);
  if (direct) return direct;
  for (const page of pin.story_pin_data?.pages ?? []) {
    for (const block of page.blocks ?? []) {
      const fromBlock = tallestFile(block.video?.video_list);
      if (fromBlock) return fromBlock;
    }
  }
  return null;
}

/** `orig` when the pin has one, else the largest sized rendition. */
function bestPinterestImage(pin: PinterestPin): string | null {
  const images = pin.images ?? {};
  if (images.orig?.url) return images.orig.url;
  return tallestFile(images);
}

// Loose shapes for Instagram's GraphQL / embed `shortcode_media` payload.
// Only the fields we actually read are typed; everything else is ignored.
interface IgMediaNode {
  __typename?: string;
  is_video?: boolean;
  video_url?: string;
  display_url?: string;
  thumbnail_src?: string;
  display_resources?: Array<{ src: string }>;
  video_duration?: number;
}

interface IgShortcodeMedia extends IgMediaNode {
  owner?: { username?: string; full_name?: string };
  edge_media_to_caption?: { edges?: Array<{ node?: { text?: string } }> };
  edge_sidecar_to_children?: { edges?: Array<{ node?: IgMediaNode }> };
}

/**
 * Minimal shape of one item from Instagram's private media APIs — the same
 * object comes back from `/api/v1/media/<id>/info/` (posts and reels) and from
 * `/api/v1/feed/reels_media/` (stories), which is why one interface covers
 * both. Only the fields we read are typed.
 */
interface IgRendition {
  url?: string;
  width?: number;
  height?: number;
}

interface IgMediaInfoItem {
  user?: { username?: string };
  caption?: { text?: string };
  video_versions?: IgRendition[];
  image_versions2?: { candidates?: IgRendition[] };
  video_duration?: number;
  carousel_media?: IgMediaInfoItem[];
}

/**
 * The biggest rendition in one of Instagram's lists.
 *
 * The lists are *usually* largest-first, and taking `[0]` relied on that. They
 * are not always: the media API returns `video_versions` ordered by encode
 * `type` (101, 102, 103…), which is a rendition family and not a size, so the
 * first entry can be the smaller file. Reading the dimensions costs nothing and
 * removes the assumption; a list with no dimensions falls back to first, which
 * is the old behaviour exactly.
 */
function igLargestRendition(
  list: IgRendition[] | undefined,
): string | undefined {
  const usable = (list ?? []).filter((r) => r?.url);
  if (usable.length === 0) return undefined;
  const area = (r: IgRendition) => (r.width ?? 0) * (r.height ?? 0);
  return usable.reduce((best, r) => (area(r) > area(best) ? r : best)).url;
}

// A story item is a media item that also carries its position in the reel.
interface IgStoryItem extends IgMediaInfoItem {
  pk?: string | number;
  id?: string;
}

/**
 * A shortcode is base64 (URL alphabet) over the media's numeric id, which is
 * what the private media API is keyed on — so this conversion is pure
 * arithmetic and needs no lookup request.
 */
const IG_SHORTCODE_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/**
 * BigInt rather than Number: a media id is ~19 digits and overflows a double
 * well before the last character. Written as `BigInt(64)` rather than the `64n`
 * literal because tsconfig targets ES2017 for the phones this site is built
 * for; the values themselves only ever exist server-side.
 */
export function instagramMediaId(shortcode: string): string | null {
  if (!shortcode) return null;
  const base = BigInt(64);
  let id = BigInt(0);
  for (const char of shortcode) {
    const value = IG_SHORTCODE_ALPHABET.indexOf(char);
    if (value === -1) return null;
    id = id * base + BigInt(value);
  }
  return id.toString();
}

/**
 * Whether a link names a video by its shape alone.
 *
 * `/reel/`, `/reels/` and `/tv/` are Instagram's video routes: a photo is never
 * served under one. That makes the answer to "is a still an acceptable result
 * for this link" knowable before a single request, which is what stops a cover
 * image being handed back as the download for a reel.
 */
export function instagramLinkIsVideo(url: string): boolean {
  return /instagram\.com\/(?:[\w.-]+\/)?(?:reel|reels|tv)\//.test(url);
}

/**
 * Whether a gallery offered for a video link is really just the poster.
 *
 * The last-resort branch of the Instagram chain hands back a gallery when no
 * stream could be had, on the reasoning that something beats nothing. For a
 * link whose shape names a video that reasoning fails at exactly one size: a
 * `/reel/` cannot be a carousel, so a single image is the cover and handing it
 * over is the JPEG-for-a-reel complaint all over again.
 *
 * Read from the production log on 2026-09-07 —
 * `embed:nothing crawler:nothing media-info:nothing cobalt:stills(1)` — which
 * is the bug arriving through a door the `expect: 'video'` probe was not
 * standing at, because a gallery never claims to be a stream.
 *
 * More than one image is left alone: that is a real carousel that something
 * mislabelled, and dropping it would lose content nobody could get otherwise.
 */
export function stillsAreJustTheCover(
  expectsVideo: boolean,
  imageCount: number,
): boolean {
  return expectsVideo && imageCount === 1;
}

/**
 * The `data-media-type` the embed page stamps on its container: `GraphImage`,
 * `GraphVideo` or `GraphSidecar`. It is present in the bare shell — the render
 * Instagram serves with no `gql_data` blob attached — which is exactly when
 * every other signal in the page is missing, so it is the only marker that is
 * there when it is needed. `none` when the post is unavailable.
 */
function instagramEmbedMediaType(html: string): string {
  return html.match(/data-media-type="([^"]+)"/)?.[1] ?? "";
}

/**
 * The post's own media, out of the view Instagram serves to link crawlers.
 *
 * Requesting the canonical post page with a crawler user agent returns a page
 * carrying the full `video_versions` / `image_versions2` payload logged out —
 * the surface that answers the reels the embed page refuses. The embed ships
 * `is_video: true` with no `video_url` for a good fraction of reels (verified
 * against live posts on 2026-09-06), and for those the only other logged-out
 * option was a public Cobalt instance, which answers some of them with the
 * cover JPEG. This reads the real MP4.
 *
 * Anchored on the post's own numeric media id, NOT on the first
 * `video_versions` in the page: the crawler view also embeds neighbouring posts
 * from the same account, so an unanchored scan can return a different clip.
 * The id is arithmetic over the shortcode (`instagramMediaId`), so anchoring
 * costs no extra request.
 *
 * Deliberately a bounded scan rather than a parse. The page is ~700 KB of
 * JSON-in-HTML and JSON.parse over that is real CPU on a Worker, while what is
 * wanted is one URL at a known key.
 */
export function parseInstagramCrawlerMedia(
  html: string,
  mediaId: string,
): { videoUrl: string; poster: string; duration: number } | null {
  const anchor = html.indexOf(`"pk":"${mediaId}"`);
  if (anchor === -1) return null;
  const videoUrl = igUrlAfterKey(html, anchor, "video_versions");
  const poster = igUrlAfterKey(html, anchor, "image_versions2");
  if (!videoUrl && !poster) return null;
  return { videoUrl, poster, duration: instagramUrlDuration(videoUrl) };
}

/**
 * The limit Instagram put on a post it will not show logged out, as
 * `type "title"`, or "" when the page carries no ruling. The page then holds
 * the post's id and caption with nothing where the media goes. Both values are
 * Instagram's own fixed wording, not the author's.
 */
function instagramGate(html: string, mediaId: string): string {
  const anchor = html.indexOf(`"pk":"${mediaId}"`);
  if (anchor === -1) return "";
  const near = html.slice(anchor, anchor + IG_CLUE_SPAN);
  const ruling = near.match(/"gating_ruling":\{([^{}]*)/)?.[1];
  if (!ruling) return "";
  const field = (key: string) => ruling.match(new RegExp(`"${key}":"([^"]{0,60})`))?.[1];
  return `${field("gating_type") ?? "unnamed"} "${field("title") ?? ""}"`;
}

/** How far past the post's id its own fields are listed. */
const IG_CLUE_SPAN = 4000;

/**
 * What a crawler page without a clip says about its post, for the log: field
 * NAMES and the private flag, never a value, so the line names no person.
 */
export function instagramPageClues(html: string, mediaId: string): string {
  const anchor = html.indexOf(`"pk":"${mediaId}"`);
  const near = anchor === -1 ? "" : html.slice(anchor, anchor + IG_CLUE_SPAN);
  const fields = [...new Set([...near.matchAll(/"(\w{2,40})":/g)].map((m) => m[1]))];
  const isPrivate = near.match(/"is_private":(true|false)/)?.[1] ?? "unsaid";
  const has = (needle: string) => (html.includes(needle) ? "yes" : "no");
  const gate = instagramGate(html, mediaId);
  const clip = instagramClipPlace(html, anchor);
  return `${gate ? `gate ${gate}, ` : ""}${clip ? `${clip}, ` : ""}private ${isPrivate}, og:title ${has("og:title")}, mp4 ${has(".mp4")}, fields ${fields.slice(0, 40).join(" ") || "none"}`;
}

/** What the first video list after the post's id holds, and how far past it. */
function instagramClipPlace(html: string, anchor: number): string {
  const at = anchor === -1 ? -1 : html.indexOf('"video_versions":', anchor);
  if (at === -1) return "";
  const value = html.slice(at + '"video_versions":'.length, at + 24);
  const codes = html.slice(anchor, at).split('"code":"').length - 1;
  return `clip ${clipListKind(value)} at +${at - anchor} after ${codes} codes`;
}

function clipListKind(value: string): string {
  if (value.startsWith("null")) return "null";
  if (value.startsWith("[]")) return "empty";
  return value.startsWith("[") ? "list" : "unread";
}

/**
 * The media id an Instagram cover link was minted for, or "". The page carries
 * the author's other posts too, so this tells their cover from the asked one's.
 */
export function instagramCoverOwner(link: string): string {
  try {
    const key = new URL(link).searchParams.get("ig_cache_key") ?? "";
    return /^\d+/.exec(atob(key.split(".")[0]))?.[0] ?? "";
  } catch {
    return "";
  }
}

/**
 * A clip's length, read off the CDN URL itself.
 *
 * The crawler view publishes no `video_duration` field — the string appears in
 * the page only as the name of an unrelated player feature flag, which is a
 * good way to read a number off nothing. What it does publish is the URL's
 * `efg` parameter: base64 JSON that Instagram's own encoder writes, carrying
 * `duration_s`. Decoding it costs no request and no scan.
 *
 * Zero when the parameter is missing or unreadable, which the card already
 * renders as "no duration" rather than as a wrong one.
 */
export function instagramUrlDuration(videoUrl: string): number {
  if (!videoUrl) return 0;
  try {
    const efg = new URL(videoUrl).searchParams.get("efg");
    if (!efg) return 0;
    const seconds = JSON.parse(atob(efg))?.duration_s;
    return typeof seconds === "number" && seconds > 0 ? seconds : 0;
  } catch {
    return 0;
  }
}

/**
 * Instagram writes one `og:title` for every post, shaped
 * `Martin Garrix on Instagram: "comment your favourite scene…"`. These two pull
 * the account and the caption back out of it, which is all the metadata the
 * crawler view is asked for — the alternative is scanning 700 KB for two more
 * keys.
 */
export function instagramCaptionAuthor(ogTitle: string): string {
  return ogTitle.match(/^(.+?) on Instagram/)?.[1]?.trim() || "Instagram";
}

export function instagramCaptionTitle(
  ogTitle: string,
  shortcode: string,
): string {
  const quoted = ogTitle.match(/on Instagram:\s*"([\s\S]*)"\s*$/)?.[1]?.trim();
  const text = quoted || ogTitle.trim();
  if (!text) return `Instagram video ${shortcode}`;
  return text.slice(0, 80).replace(/\s+/g, " ").trim();
}

/** How far past a key to look for its first `url`. One rendition list fits. */
const IG_KEY_SCAN_SPAN = 9000;
/** How far past the post's own id its media payload can start. */
const IG_ANCHOR_SPAN = 80_000;

/**
 * The first `"url"` value after `key`, JSON-unescaped.
 *
 * The payload is a JSON document embedded in the HTML, so a URL arrives with
 * its solidi escaped (`https:\/\/…`) and its `=` double-escaped
 * (`%3D`). Re-parsing it as a JSON string decodes every one of those
 * correctly, where a hand-rolled replace would miss the ones nobody thought of.
 */
function igUrlAfterKey(html: string, from: number, key: string): string {
  const at = html.indexOf(key, from);
  if (at === -1 || at - from > IG_ANCHOR_SPAN) return "";
  const raw = /"url":"(https:.*?)"/.exec(
    html.slice(at, at + IG_KEY_SCAN_SPAN),
  )?.[1];
  if (!raw) return "";
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return "";
  }
}

/**
 * One media-API item as a `shortcode_media` node.
 *
 * The two APIs describe the same media in different vocabularies: the private
 * one lists renditions (`video_versions`, `image_versions2.candidates`, largest
 * first), the GraphQL one names a single URL per field. Translating rather than
 * writing a second parser is what keeps carousels, captions and the
 * poster-is-not-a-photo rule in `parseInstagramMedia` alone.
 */
function igInfoNode(item: IgMediaInfoItem): IgMediaNode {
  const video = igLargestRendition(item.video_versions);
  return {
    is_video: Boolean(video),
    video_url: video,
    display_url: igLargestRendition(item.image_versions2?.candidates),
    video_duration: item.video_duration,
  };
}

function igInfoToShortcodeMedia(item: IgMediaInfoItem): IgShortcodeMedia {
  const children = item.carousel_media;
  return {
    ...igInfoNode(item),
    owner: { username: item.user?.username },
    edge_media_to_caption: { edges: [{ node: { text: item.caption?.text } }] },
    ...(children && children.length > 0
      ? {
          edge_sidecar_to_children: {
            edges: children.map((child) => ({ node: igInfoNode(child) })),
          },
        }
      : {}),
  };
}
interface IgReel {
  user?: { username?: string };
  items?: IgStoryItem[];
}

/**
 * How long to stop sending the session after Instagram answers
 * `checkpoint_required`.
 *
 * The lock is cleared by a human in a browser, never by us, so every request we
 * keep sending in the meantime is a failed download that also deepens the
 * automation signature that caused the lock. Isolate-local and deliberately so:
 * a cooldown that outlived the isolate would need shared state, and being
 * approximately right in each isolate is the whole benefit here.
 */
const IG_LOCK_COOLDOWN_MS = 30 * 60 * 1000;
let instagramLockedUntil = 0;

function noteInstagramSessionLocked(): void {
  instagramLockedUntil = Date.now() + IG_LOCK_COOLDOWN_MS;
}

function instagramSessionLocked(): boolean {
  return Date.now() < instagramLockedUntil;
}

/** Test seam: the cooldown is module state, and a test must be able to clear it. */
export function resetInstagramSessionLock(): void {
  instagramLockedUntil = 0;
}

/**
 * Why a private Instagram endpoint gave us nothing — the one line an operator
 * needs to tell three very different situations apart:
 *
 *   checkpoint_required  the account is LOCKED. Instagram wants a challenge
 *                        cleared in a browser before it answers anything, so
 *                        every credentialed call fails until someone signs in
 *                        as that account, clears it, and re-uploads the
 *                        cookies. No amount of retrying helps, and retrying is
 *                        what got it locked.
 *   HTML on a 200        the session was rejected outright (the ~600 KB login
 *                        wall) — the cookie is stale.
 *   anything else        Instagram refusing this particular media id.
 *
 * Distinguishing these took a full afternoon once; it should take one log line
 * from now on. See lessons/2026-08-15-instagram-logged-out-wall.md.
 */
function logInstagramRefusal(
  endpoint: string,
  subject: string,
  response: { status?: number; data?: unknown },
): void {
  const data = response.data as { message?: string } | string | undefined;
  const message = typeof data === "object" ? data?.message : undefined;
  if (message === "checkpoint_required") {
    noteInstagramSessionLocked();
    console.warn(
      `instagram ${endpoint}: the session's account is LOCKED (checkpoint_required). Every credentialed resolve fails until the challenge is cleared in a browser and IG_SESSIONID (plus its companion cookies) are re-uploaded. Holding the cookie back for ${IG_LOCK_COOLDOWN_MS / 60000} minutes.`,
    );
    return;
  }
  console.warn(
    `instagram ${endpoint}: no item for ${subject}`,
    response.status,
    typeof data === "string" ? "html (login wall — session stale)" : "json",
    message ?? "",
  );
}

/**
 * One story / highlight item mapped onto our shared shape. Both story routes
 * end here — the item fetched directly by its media id, and the one picked out
 * of a reel — so the two cannot drift apart. Null when the item carries neither
 * a video nor an image, which is the caller's cue to raise.
 */
function storyItemToVideoData(
  item: IgStoryItem,
  owner: string,
  originalUrl: string,
  fallbackId?: string,
): VideoData | null {
  const video = igLargestRendition(item.video_versions);
  const image = igLargestRendition(item.image_versions2?.candidates);
  const id = String(item.pk ?? fallbackId ?? Date.now());
  const common = {
    id,
    title: `Instagram story by @${owner}`,
    url: originalUrl,
    author: owner,
    description: "",
    isPhotoCarousel: false,
  };

  if (video) {
    return {
      ...common,
      thumbnail: image || "",
      duration: Math.round(item.video_duration || 0),
      downloadUrl: video,
    };
  }
  if (image) {
    return {
      ...common,
      thumbnail: image,
      duration: 0,
      downloadUrl: "",
      images: [{ id: `${id}_0`, url: image, thumbnail: image }],
    };
  }
  return null;
}

// Instagram's GraphQL endpoint rejects requests that don't carry its anti-CSRF
// tokens (csrftoken + lsd) — it bounces them to a "Page Not Found" HTML page.
// The tokens are harvested from a homepage GET and cached briefly here to avoid
// an extra round-trip on every request. Keyed by the session cookie in use so
// switching IG_SESSIONID invalidates a stale (anonymous) token set.
let igTokenCache: {
  csrf: string;
  lsd: string;
  sessionKey: string;
  expires: number;
} | null = null;

/**
 * The companion cookies a real Instagram session carries, and the env var each
 * is read from. See `Downloader.instagramCookie`.
 *
 * Roughly the order a browser sends them. `sessionid` is deliberately absent:
 * it comes from `IG_SESSIONID`, it is the one cookie that must exist for any of
 * this to run, and the getter appends it itself rather than letting it be
 * omitted by the same "blank means skip" rule as the rest.
 *
 * All of these are read out of devtools > Application > Cookies on the browser
 * that logged in. They are per-session and per-device, so they must come from
 * the *same* browser profile as the `sessionid` — mixing a `mid` from one
 * device with a `sessionid` from another is a worse signal than sending
 * neither.
 */
const IG_COOKIE_ORDER: readonly { name: string; env: string }[] = [
  // Meta's device cookie, set across facebook.com and instagram.com.
  { name: "datr", env: "IG_DATR" },
  // Instagram's own device id.
  { name: "ig_did", env: "IG_DID" },
  // Machine id. Stable per browser profile, and one of the oldest signals Meta
  // uses to tie requests together.
  { name: "mid", env: "IG_MID" },
  // Anti-CSRF token, sent in the cookie only (see instagramCookieWith).
  { name: "csrftoken", env: "IG_CSRFTOKEN" },
  // The logged-in account's numeric id. Always present alongside a real
  // sessionid, which is exactly why sending sessionid without it stands out.
  { name: "ds_user_id", env: "IG_DS_USER_ID" },
  // Regional routing hint, tying the session to the region it was created in.
  { name: "rur", env: "IG_RUR" },
  // Viewport size, e.g. 1920x1080. Pure telemetry and worthless on its own; it
  // is here because a browser sends it and this list exists to look like one.
  { name: "wd", env: "IG_WD" },
];

/**
 * A post page read in full that held no media (Telegram's and Threads' embed
 * views); the message says why, and no later method can do better.
 */
class EmptyPost extends Error {
  // resolveFailure answers 422 by this name; without it the link reads as our crash.
  name = "EmptyPost";
}

/** A Threads embed that rendered the post and held no video or photo. */
export const THREADS_POST_HAS_NO_MEDIA =
  "This Threads post has no video or image to download. It is text only, or its media was removed.";

/** Threads answered with its own error card in place of the post. Which of the two it is, it does not say. */
export const THREADS_POST_NOT_SHOWN =
  "Threads does not show this post outside the app. It was deleted, or its author limits who can see it.";

/** A Reddit post the mirror read in full and typed as text or a link. */
export const REDDIT_POST_HAS_NO_MEDIA =
  "This Reddit post has no video or image of its own. It is text, it links to another site, or its media was removed.";

/** Reddit gave the mirror nothing for this link. The mirror having a bad minute reads the same. */
export const REDDIT_POST_NOT_FOUND =
  "Reddit has no public post at this link. It was deleted or removed, or its community is closed to visitors. If it opens for you while you are logged out, try again in a few minutes.";

/** A strong hint, not proof: every later source is asked, and this is said only if none has the post. */
class PostNotFound extends Error {
  name = "PostNotFound";
}

/**
 * Vimeo's player or its public oEmbed answers 404 for the video. oEmbed's 404 also
 * covers a private video and an unlisted link without its key. Maps to `unavailable`.
 */
export const VIMEO_NOT_FOUND =
  "Vimeo shows no video to the public at this link. It was deleted or hidden by its owner, or part of the link is missing: an unlisted video opens only with its full link.";

/** A post the API read in full and found no media on. Maps to `unavailable`. */
export const TWEET_HAS_NO_MEDIA =
  "This X post has no video or image to download. It is text only, or its media was removed.";

/** FxTwitter's JSON says the post is gone (deleted, or its account suspended). */
export const TWEET_NOT_FOUND =
  "This X post was not found. It was deleted, or its account was suspended or removed.";

/** FxTwitter's JSON says the post sits behind a protected account. */
export const TWEET_PROTECTED =
  "This X post is private: its account is protected, so only approved followers can see it.";

/** Answers the X chain may end on, ranked over the "may be private" guess. */
const TWEET_VERDICTS = new Set([TWEET_NOT_FOUND, TWEET_PROTECTED, TWEET_HAS_NO_MEDIA]);

/** Link shorteners and share redirectors: no media of their own, only a hop. */
const SHORT_LINK_HOSTS = [
  "on.soundcloud.com",
  "snd.sc",
  "b23.tv",
  "share.google",
  "t.co",
  "bit.ly",
  "tinyurl.com",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "cutt.ly",
  "shorturl.at",
  "rebrand.ly",
  "lnkd.in",
  "tiny.cc",
];

/**
 * TikTok's three short shapes. Not in `isShortLink`: tikwm and Cobalt expand
 * these themselves, so they are followed only after both have missed.
 */
export function isTikTokShortLink(url: string): boolean {
  return /^(?:https?:\/\/)?(?:(?:vt|vm)\.tiktok\.com\/|(?:www\.)?tiktok\.com\/t\/)[\w-]+/i.test(
    url.trim(),
  );
}

/** A TikTok URL that names no post: its front page (or the For You feed). */
export function isTikTokHomePage(url: string): boolean {
  try {
    const { pathname } = new URL(url);
    return /^\/(?:foryou\/?)?$/.test(pathname);
  } catch {
    return false;
  }
}

/**
 * A TikTok page that is not a post: a profile, its LIVE, a sound or a tag. Short
 * codes land there when someone shares the page instead of a video, and each one
 * ended "TikTok might be blocking requests" after the whole chain (#70).
 */
export function isTikTokNonPost(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    return (
      /(?:^|\.)tiktok\.com$/i.test(hostname) &&
      /^\/(?:@[^/]+(?:\/live)?|music\/[^/]+|tag\/[^/]+)\/?$/i.test(pathname)
    );
  } catch {
    return false;
  }
}

export const TIKTOK_NOT_A_POST =
  "This TikTok link opens a profile, a sound or a LIVE, not a single post. Open the video in TikTok, tap Share, then Copy link.";

export const TIKTOK_LINK_RETIRED =
  "This TikTok link no longer points to a post. It has expired or the video was removed. Copy the link again from TikTok.";

/**
 * TikTok says nothing of a removed or private post except to a link crawler:
 * the preview page for a live post is titled "TikTok · <author>", for one it
 * will not show "Visit TikTok to discover videos!" (measured 2026-11-28: 7 of 8
 * live posts titled, a fake id, a fake author and a post tikwm also called
 * unparseable all generic). The oembed endpoint cannot say: it answers 200 with
 * no title for every id, real or not. No "unavailable" wording that the
 * classifier would read as "private", which comes first in its rules.
 */
export const TIKTOK_POST_GONE =
  "This TikTok video was removed or is not public. TikTok shows nothing for this link.";

/**
 * The post exists (its preview is live) but TikTok's own page will not play it:
 * Cobalt reads that page and answers `content.post.unavailable`. Said only once
 * every source has missed, because tikwm still reads some of these.
 */
export const TIKTOK_POST_CLOSED =
  "TikTok itself does not play this video to visitors. It was removed, is private, or is limited to some countries.";

/** TikTok flags the post as mature, which Cobalt reports as `content.post.age`. */
export const TIKTOK_POST_AGE =
  "TikTok marks this video as age-restricted and plays it only in a signed-in adult account, so there is no public file to save.";

/** Platforms whose own answer about a dead link outranks "no audio track" in MP3 mode. */
const AUDIO_KEEPS_VERDICT = new Set<SupportedPlatform>(["tiktok", "vimeo", "pinterest"]);

/** What Cobalt read on TikTok's own page, as the sentence a visitor gets. */
const COBALT_POST_VERDICTS = new Map([
  ["error.api.content.post.unavailable", TIKTOK_POST_CLOSED],
  ["error.api.content.post.age", TIKTOK_POST_AGE],
]);

const TIKTOK_PREVIEW_CONTROL =
  "https://www.tiktok.com/@scout2015/video/6718335390845095173";

/**
 * A live post's preview page carries "TikTok · <author>" in the title; a gone
 * one does not. Since 2026-12-04 a live title is prefixed ("Watch the full
 * video now! TikTok · Scout, ..."), which the old anchored match read as dead,
 * silencing every verdict (#70). The generic title is localized per visitor
 * ("Truy cập TikTok để khám phá video!"), so only the live shape is matched.
 */
export function tiktokPreviewIsLive(html: unknown): boolean {
  return typeof html === "string" && /<title>[^<]*TikTok\s*·/i.test(html);
}

/** The video id a dailymotion.com/video/… or dai.ly/… link names. */
export function parseDailymotionId(url: string): string | null {
  return (
    url.match(/(?:dailymotion\.com\/video|dai\.ly)\/([a-z0-9]+)/i)?.[1] ?? null
  );
}

export const DAILYMOTION_PRIVATE =
  "This Dailymotion video is private. Its owner shares it only with people they choose.";
export const DAILYMOTION_GONE =
  "This Dailymotion video was removed or is not available to watch. Dailymotion itself says so.";

/** A public page's reel, live on 2026-11-30. If it goes, the verdict goes quiet. */
const FACEBOOK_REEL_CONTROL = "https://www.facebook.com/reel/1536569814605331/";

/** A live reel names itself to the link crawler; a gone or private one does not. */
export function facebookReelIsLive(html: unknown): boolean {
  return typeof html === "string" && html.includes('property="og:title"');
}

/** The post an X link names. `/i/status/` and `/i/web/status/` carry no author; the id is enough. */
export function tweetPath(
  url: string,
): { username: string; tweetId: string } | null {
  const match = url.match(
    /(?:twitter|x)\.com\/(i(?=\/web\/)|[^/]+)(?:\/web)?\/status\/(\d+)/,
  );
  return match ? { username: match[1], tweetId: match[2] } : null;
}

/** A post's words without the link to its own media, which X puts last, or its author. */
function tweetTitle(text: unknown, username: string): string {
  const words = typeof text === "string" ? text : "";
  const title = words
    .replace(/(?:\s*https?:\/\/t\.co\/\w+)+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return title.slice(0, 80) || `Tweet by @${username}`;
}

export function isShortLink(url: string): boolean {
  // A hop on a site that also hosts posts: no host rule can say it.
  if (isThreadsShareLink(url)) return true;
  // Snapchat's app shares `snapchat.com/t/<code>`; the post is where it lands
  // (#124/#125: 9 codes in 2 days ended inconclusive with no landing logged).
  if (isSnapchatShortCode(url)) return true;
  try {
    const host = new URL(
      /^https?:\/\//i.test(url) ? url : `https://${url}`,
    ).hostname.toLowerCase();
    return SHORT_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * The embed view of a Threads post, built from its user and post id: a shared
 * `/post/<id>/media` view, an `m.` host or an encoded `%40` all used to have
 * `/embed` stuck on the raw link, which Threads answers with nothing.
 */
export function threadsEmbedUrl(url: string): string {
  const post = /threads\.(net|com)\/(?:@|%40)([\w.-]+)\/post\/([\w-]+)/i.exec(
    url,
  );
  if (post)
    return `https://www.threads.${post[1].toLowerCase()}/@${post[2]}/post/${post[3]}/embed`;
  return `${url.split(/[?#]/)[0].replace(/\/$/, "")}/embed`;
}

/**
 * The photos of a Threads embed, in post order. Post images are `t51.*-15`
 * files, or `t39.*-6` when the post came over from Facebook; avatars are `-19`
 * and `-1`. Either of Meta's two image hosts can serve them. Repeats (a carousel can list a photo
 * twice) are dropped. Empty for a text-only post.
 */
export function threadsEmbedImages(html: string): string[] {
  const urls = [
    ...html.matchAll(
      /<img[^>]+src="(https:\/\/[^"/]*\.(?:cdninstagram\.com|fbcdn\.net)\/v\/(?:t51\.[\d.]+-15|t39\.[\d.]+-6)\/[^"]+)"/g,
    ),
  ].map((m) => m[1].replace(/&amp;/g, "&"));
  return [...new Set(urls)];
}

/** The words on Threads' error card, or null when the embed is not one. They are Threads' own, never the post's. */
function threadsErrorCard(html: string): string | null {
  if (!html.includes('class="EmbedError"')) return null;
  const words = /class="ErrorText"[^>]*>([\s\S]{0,600}?)<\/div>/.exec(html)?.[1] ?? "";
  return decodeEntities(words.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 160) || "no words";
}

/** What an empty Threads embed did hold, for the log: text or not, and its kinds of picture. */
function threadsEmbedContents(html: string): string {
  const text = html.includes('class="BodyTextContainer"') ? "text" : "no text";
  const kinds = new Set([...html.matchAll(/\/(t\d+\.[\d.]+-\d+)\//g)].map((m) => m[1]));
  // A post picture the reader above did not take: which tag holds it says why.
  const holder = /<(\w+)[^<>]*\/(?:t51\.[\d.]+-15|t39\.[\d.]+-6)\//.exec(html)?.[1] ?? "no tag";
  // Meta's own block names (MediaContainer, LinkPreview…), never the post's words.
  const blocks = new Set([...html.matchAll(/class="([A-Z][A-Za-z]{3,40})"/g)].map((m) => m[1]));
  return `${text}, pictures ${[...kinds].slice(0, 6).join(" ") || "none"} in ${holder}, blocks ${[...blocks].slice(0, 12).join(" ") || "none"}`;
}

export class Downloader {
  // Preferred video quality for the extractors that expose a quality knob
  // (Cobalt's videoQuality, tikwm's hd flag). 'hd' = best available (default);
  // 'sd' = a smaller data-saver rendition. Extractors that only ever return a
  // single rendition ignore this.
  private readonly videoQuality: "hd" | "sd";

  // Extraction mode: 'auto' resolves the video (default), 'audio' pulls an
  // audio-only stream (MP3) — the "YouTube → MP3" flow, routed through Cobalt's
  // downloadMode:'audio' for every platform.
  private readonly mode: "auto" | "audio";

  // Pro requests try the operator's own instances first. See cobaltInstances.
  // Ordering is the whole of the entitlement: it changes which resolver is
  // asked first, never what a resolve is allowed to reach.
  private readonly priority: boolean;

  // Whether this instance may attach IG_SESSIONID. See instagramSessionId.
  private readonly credentialed: boolean;

  // Never ask any Cobalt instance. Set only by the MP3 fallback, which runs
  // after the audio attempt has already watched every instance fail — asking
  // them all again just to resolve the same URL doubled the worst-case wait
  // for an answer (measured: >150 s when the instances stall instead of
  // erroring) without changing what could be reached.
  private readonly skipCobalt: boolean;

  // The visitor's silent second resolve (lib/resolve.ts). It may ask the
  // Instagram crawler view past the cooldown, once: the first run's 429 is
  // what opened that window, so skipping it made the retry a certain failure.
  private readonly secondTry: boolean;

  /**
   * Set when every Cobalt instance refused this link for the link's own
   * reasons (see isLinkRefusal). /api/download hands it to the browser on a
   * failure, and the browser hands it back on its silent second run, which
   * then skips Cobalt. The isolate memo (cobaltMiss) alone missed in
   * production: the second run lands on another isolate.
   */
  cobaltRefusedAll = false;

  /** An instance read the post's own page and the platform refused to play it: why. */
  private cobaltPostClosed = "";
  /** Instagram's page named this post and the limit that hides its media. */
  private instagramGated = "";

  constructor(opts?: {
    quality?: "hd" | "sd";
    mode?: "auto" | "audio";
    priority?: boolean;
    credentialed?: boolean;
    skipCobalt?: boolean;
    secondTry?: boolean;
  }) {
    this.secondTry = opts?.secondTry === true;
    this.videoQuality = opts?.quality === "sd" ? "sd" : "hd";
    this.mode = opts?.mode === "audio" ? "audio" : "auto";
    this.priority = opts?.priority === true;
    // Defaults to false, so every construction site that does not think about
    // this — the CLI, tests, any future caller — resolves anonymously.
    this.credentialed = opts?.credentialed === true;
    this.skipCobalt = opts?.skipCobalt === true;
  }

  private readonly userAgent = BROWSER_AGENT;

  // Browser-renderable video codecs (bvc2 / ByteDance proprietary codec is NOT in this list)
  private readonly supportedVideoCodecs = [
    "avc1",
    "avc2",
    "avc3", // H.264
    "hvc1",
    "hev1", // H.265/HEVC
    "vp08",
    "vp09", // VP8/VP9
    "av01", // AV1
  ];

  // Cobalt instances, tried in order. Cobalt tunnels the media, so the URL it
  // returns plays cross-origin (unlike a raw CDN URL) — which is what makes it
  // work from datacenter hosts for TikTok, and as a login-free source
  // for YouTube/Twitter/Instagram/Facebook.
  //
  // The public instance is tried FIRST (it's warm and fast); self-hosted
  // instances (set COBALT_API_URL — e.g. a free Render deploy, see deploy/cobalt/)
  // are the FALLBACKS, used only when the public one fails or rate-limits. This
  // keeps a free fallback's cold-start latency and bandwidth off the hot path.
  //
  // COBALT_API_URL accepts a COMMA- or space-separated LIST, so the operator can
  // chain several private instances for resilience (each tunnels the media, so
  // any one that resolves the URL works).
  //
  // The public list is short on purpose — a dead instance only adds a timeout to
  // every request — but one entry is too short: a single instance means one
  // shared rate limit, and `error.too_many_requests` on it is a failed download
  // for the user with nothing behind it. Every entry below was verified on
  // 2026-08-15 *from a Worker on Cloudflare's network*, not just from a dev box,
  // because that is where these run and several instances refuse datacenter
  // egress outright (both kittycat.boo endpoints answer 403 there while working
  // fine locally). Re-probe with cobalt.directory's /api/tests, which reports
  // per-service results and flags the instances behind Turnstile — those need a
  // challenge token and are useless to us regardless of what they support.
  //
  // A Pro request flips this order. The private instances are ours: not
  // rate-limited and not shared with the public internet, which is worth more
  // to someone who paid than the public instance's warm start is.
  //
  // A dead entry is not redundancy: the cooldown benches it only *after* one
  // doomed subrequest, and every new isolate pays that again. Add one only after
  // probing from a Worker on Cloudflare's network: several instances answer
  // datacenter egress with 403 while working perfectly from a laptop.
  //
  // 2026-12-30: `cobaltapi.cjs.nz` went behind a Cloudflare challenge (403 on
  // the production calls that reached it) and left. `rue-cobalt.xenon.zone`,
  // dropped on 2026-09-06 while its backend was down (530), answers again and
  // came back. The others cobalt.directory lists as online need Turnstile.
  private static readonly publicCobaltInstances = [
    "https://co.otomir23.me/",
    "https://rue-cobalt.xenon.zone/",
  ];

  private get cobaltInstances(): string[] {
    const public_ = Downloader.publicCobaltInstances;
    const private_ = (process.env.COBALT_API_URL ?? "")
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (this.priority && private_.length > 0) {
      return [...private_, ...public_];
    }
    return [...public_, ...private_];
  }

  // Public Instagram web app id — required by the GraphQL/web-API endpoints.
  // This is the same id Instagram's own web client sends and is not a secret.
  private readonly instagramAppId = "936619743392459";

  // Optional Instagram session cookie (the `sessionid` value). Public posts
  // work without it, and the extractor degrades gracefully when it's absent or
  // expired. Use a burner account: Instagram may flag an account for automated
  // access from datacenter IPs.
  //
  // Two conditions, both required. IG_SESSIONID must be set on the deployment,
  // *and* this instance must have been constructed credentialed — which happens
  // only for a request whose token carries the `c` claim, which is minted only
  // from an `ig` grant written into a `users` row by hand.
  //
  // The second condition is the one that was missing. The env var alone used to
  // be the whole gate, which meant setting it attached the operator's cookie to
  // every visitor's Instagram resolve — "we send our credentials on your
  // behalf", for the entire internet. Narrowing it to a listed account is
  // strictly less exposure than the env var by itself.
  //
  // What must never happen: this becoming something anyone can obtain by
  // paying. Unauthorised access to another party's data is the acceptable-use
  // clause every merchant of record refuses to underwrite, and selling it is
  // what ended the store. `ig` is deliberately a separate grant from `pro` so
  // that no supporter, and no future entitlement, can reach it — see
  // migrations/0007 and `hasGrant`.
  private get instagramSessionId(): string {
    if (!this.credentialed) return "";
    // A locked account rejects every private call, so continuing to attach the
    // cookie only fails slower and looks more like a bot. See IG_LOCK_COOLDOWN_MS.
    if (instagramSessionLocked()) return "";
    return process.env.IG_SESSIONID?.trim() || "";
  }

  /**
   * Whether a session exists on this deployment at all, ignoring whether *this*
   * request may use it.
   *
   * Only for log lines, and only so they stop lying. `instagramSessionId` is
   * empty for two completely different reasons — nobody configured a cookie, or
   * the caller is anonymous and must never be sent ours — and reporting both as
   * "IG_SESSIONID is not set" sends whoever reads the log to check a secret
   * that is already there.
   */
  private get instagramSessionConfigured(): boolean {
    return Boolean(process.env.IG_SESSIONID?.trim());
  }

  /**
   * The whole Cookie header to send Instagram, assembled from one env var per
   * cookie.
   *
   * Instagram's web client never sends `sessionid` on its own, so a lone one
   * arriving from a datacenter IP is an anomaly before anything else about the
   * request is examined. Sending the set a browser actually sends is the
   * cheapest thing that extends how long a session survives. It does not make
   * one permanent — the ASN is still wrong, and no header fixes that.
   *
   * One variable per cookie rather than a single pasted header, because the
   * values are read out of devtools' Application > Cookies table, which is a
   * name/value grid with no header string to copy. `IG_COOKIE_ORDER` below is
   * the only list; adding a cookie Meta introduces later is one entry.
   *
   * Everything is optional except `sessionid`, which is what decides whether a
   * session is configured at all — an absent companion is simply omitted rather
   * than sent empty, since `mid=` with no value is a worse signal than no `mid`.
   */
  private get instagramCookie(): string {
    const sessionId = this.instagramSessionId;
    if (!sessionId) return "";
    const pairs = IG_COOKIE_ORDER.map(({ name, env }) => {
      const value = process.env[env]?.trim();
      return value ? `${name}=${value}` : "";
    }).filter(Boolean);
    return [...pairs, `sessionid=${sessionId}`].join("; ");
  }

  /**
   * The cookie header for a request, with a freshly harvested `csrftoken`
   * folded in only when one was not configured.
   *
   * A configured `csrftoken` wins: it was minted by the same browser session as
   * the `sessionid` beside it, whereas the harvested one comes from our own
   * homepage GET. Sending both would put two `csrftoken` pairs in one header,
   * which is malformed and reads as automation on its own.
   */
  private instagramCookieWith(csrf: string): string {
    const base = this.instagramCookie;
    if (!base) return "";
    if (!csrf || process.env.IG_CSRFTOKEN?.trim()) return base;
    return `${base}; csrftoken=${csrf}`;
  }

  // Main entry point: auto-detects platform and routes accordingly
  async downloadVideo(url: string, expanded = false): Promise<VideoData> {
    const platform = detectPlatform(url);

    // A short link names no post of its own (t.co even passes as X, whose
    // extractor needs a /status/ id), so nothing below can read it: follow it
    // once and start over on where it lands.
    if (!expanded && isShortLink(url)) {
      // A Threads code that got no redirect names no post, and nothing below can read it:
      // a throttle or a dropped request gets one more ask.
      const hop = await askTwice(
        () => this.followRedirect(url),
        (h) => isThreadsShareLink(h.url) && (h.status === undefined || isPassingStatus(h.status)),
      );
      if (isThreadsShareLink(hop.url) && !hop.answered)
        console.warn(`threads share: no redirect, status ${hop.status ?? "none"}`);
      if (await this.threadsShareGone(hop)) throw new Error(THREADS_SHARE_GONE);
      // A code Snapchat answers 404 with no redirect is dead: say so.
      if (isSnapchatShortCode(url) && hop.url === url && hop.status === 404)
        throw new Error(SNAPCHAT_SHARE_GONE);
      if (hop.url !== url) {
        if (!isSnapchatShortCode(url) && platform !== "threads")
          return this.downloadVideo(hop.url, true);
        // Name where the code led: the event kept only the pasted `/t/*`.
        try {
          return await this.downloadVideo(hop.url, true);
        } catch (e) {
          if (e instanceof Error) throw landedFailure(e.message, url, hop.url);
          throw e;
        }
      }
    }

    // A TikTok short link is read from its own redirect, before any extractor
    // sees it: the extractors do worse on a code than on the post it names, and
    // a retired code is known dead in one hop.
    if (!expanded && isTikTokShortLink(url)) {
      const landing = await this.expandTikTokShortLink(url);
      if (landing && /\/(?:video|photo)\/\d+/.test(landing))
        return this.downloadVideo(landing, true);
      // Only the home page means retired: a login or consent hop from a
      // datacenter IP is not a verdict, so it falls through to the chain.
      if (landing && isTikTokHomePage(landing))
        throw new Error(TIKTOK_LINK_RETIRED);
      if (landing && isTikTokNonPost(landing))
        throw new EmptyPost(TIKTOK_NOT_A_POST);
    }

    // Audio-only mode (the "→ MP3" flow) has its own chain: Cobalt's audio
    // tunnel first, except where VIDEO_FIRST_AUDIO says the platform's own
    // extractor is faster.
    if (this.mode === "audio") {
      return this.downloadAudio(url, platform);
    }

    if (platform === "tiktok") {
      return this.downloadTikTok(url);
    }

    if (platform === "twitter") {
      const methods = [
        () => this.tryVxTwitterMethod(url),
        // vxtwitter answers some posts with its HTML "Failed to scan" page
        // (rate limit / blocked edge); FxTwitter is a separate service and
        // reads the same post, so the chain no longer ends on one host.
        () => this.tryFxTwitterMethod(url),
        () => this.tryCobaltInstances(url),
      ];
      // An API that read the post (no media, deleted, protected) gave a
      // definite answer: it outranks the "may be private" guess if nothing
      // else resolves.
      let verdict: string | null = null;
      for (const method of methods) {
        try {
          const result = await method();
          if (result) return result;
        } catch (e) {
          if (e instanceof Error && TWEET_VERDICTS.has(e.message))
            verdict = e.message;
          console.warn("Twitter method failed, trying next...", e);
        }
      }
      throw new Error(
        verdict ??
          "Could not download Twitter/X content. The post may be private, age-restricted, or unavailable.",
      );
    }

    if (platform === "instagram") {
      return this.downloadInstagram(url);
    }

    if (platform === "youtube") {
      return this.downloadYouTube(url);
    }

    if (platform === "facebook") {
      return this.downloadFacebook(url);
    }

    // Pinterest, Reddit, Threads, Snapchat, Twitch, Vimeo, SoundCloud,
    // Dailymotion, LinkedIn — no bespoke extractor (LinkedIn has a small
    // embed read of its own); the rest resolve generically through Cobalt,
    // which tunnels the media so it plays/downloads from any IP.
    const genericPlatforms: SupportedPlatform[] = [
      "pinterest",
      "reddit",
      "threads",
      "snapchat",
      "twitch",
      "vimeo",
      "soundcloud",
      "dailymotion",
      "linkedin",
      "generic",
    ];
    if (genericPlatforms.includes(platform)) {
      return this.downloadGeneric(url, platform);
    }

    // Unreachable with every platform routed above — kept as the type-level
    // safety net so an added enum value fails loudly instead of silently.
    throw new Error(
      "Unsupported URL. Paste a public post or video link from any site.",
    );
  }

  /**
   * Audio-only extraction (MP3). Cobalt's downloadMode:'audio' returns an audio
   * tunnel for every supported platform, so this is one path regardless of the
   * source. Metadata is sparse from an audio tunnel, so title/author/thumbnail
   * are enriched from the platform's public oEmbed where we have one (YouTube,
   * TikTok) — the Recent list and result card then read like content, not a
   * bare file. Throws a clear message when no audio stream can be produced.
   */
  private async downloadAudio(
    url: string,
    platform: SupportedPlatform,
  ): Promise<VideoData> {
    // Video-first platforms and TikTok keep the video chain's verdict (private,
    // removed, rate limited): it is the same chain the video button runs, so it is
    // the honest answer, and "could not extract audio" would hide it.
    const result = VIDEO_FIRST_AUDIO.has(platform)
      ? await this.fallbackAudioViaVideo(url, true, true)
      : await this.audioCobaltFirst(url, platform);
    if (!result?.musicUrl) {
      throw new Error(
        "Could not extract audio from this link. The post may be private, region-locked, or the audio source may be unavailable (YouTube blocks audio extraction from some networks).",
      );
    }

    // Enrich sparse Cobalt metadata from the platform's public oEmbed.
    let meta: { title?: string; author?: string; thumbnail?: string } = {};
    if (platform === "youtube") {
      const videoId = parseYouTubeId(url);
      const canonical = videoId
        ? `https://www.youtube.com/watch?v=${videoId}`
        : url;
      meta = await this.fetchYouTubeMeta(videoId, canonical);
    } else if (platform === "tiktok") {
      meta = await this.fetchTikTokMeta(url);
    } else if (platform === "pinterest") {
      meta = (await this.withPinterestCard(result)) ?? {};
    }

    const baseTitle = meta.title || result.title || "Audio track";
    return {
      ...result,
      title: baseTitle.endsWith(" (audio)")
        ? baseTitle
        : `${baseTitle} (audio)`,
      author: meta.author || result.author || "Unknown",
      thumbnail: meta.thumbnail || result.thumbnail || "",
      downloadUrl: "",
      isPhotoCarousel: false,
    };
  }

  /** Cobalt's audio tunnel first, then Innertube (YouTube), then the video chain. */
  private async audioCobaltFirst(
    url: string,
    platform: SupportedPlatform,
  ): Promise<VideoData | null> {
    let result = await this.tryCobaltInstances(url);
    // Cobalt answering at all means it can read this link, even when its audio
    // tunnel then streams nothing: on 2026-11-20 every TikTok audio tunnel from
    // co.otomir23.me answered `200` with 0 bytes while the same post's video
    // tunnel streamed. The video fallback below may skip Cobalt only when it
    // had no answer.
    const cobaltAnswered = result !== null;

    // A tunnel is not an answer until it streams. For a long YouTube video
    // (2026-11-18, 1 h 51 min) the instance answered `200` with an empty body,
    // and the MP3 button waited ~15 s to save nothing. Read the first bytes so
    // a dead tunnel falls through to the sources below, and when they miss too
    // the visitor gets the honest message at once.
    if (
      result?.musicUrl &&
      (await this.probeStream(result.musicUrl)).verdict !== "ok"
    ) {
      result = null;
    }

    if (result?.musicUrl) return result;
    // Cobalt is the only audio path for most platforms, and for YouTube it is
    // also the least dependable one — the same public instance already
    // refuses YouTube *video* with error.api.youtube.login, so treating its
    // continued willingness to serve YouTube audio as guaranteed would be
    // optimistic. Innertube gives us a real second option: an audio-only
    // adaptive stream needs no muxing, so unlike video it comes back at full
    // quality.
    const viaInnertube = await this.tryYouTubeInnertubeAudio(url, platform);
    if (viaInnertube) return viaInnertube;
    return this.fallbackAudioViaVideo(url, cobaltAnswered, AUDIO_KEEPS_VERDICT.has(platform));
  }

  /**
   * YouTube audio via Innertube, used only when Cobalt could not supply a
   * track. Returns null for every other platform (Innertube is YouTube-only)
   * and for anything it cannot resolve, so the caller still raises its own
   * error message.
   */
  private async tryYouTubeInnertubeAudio(
    url: string,
    platform: SupportedPlatform,
  ): Promise<VideoData | null> {
    if (platform !== "youtube") return null;

    const videoId = parseYouTubeId(url);
    if (!videoId) return null;

    const canonical = `https://www.youtube.com/watch?v=${videoId}`;
    const result = await tryYouTubeInnertube(videoId, canonical, "audio");
    if (!result?.musicUrl) return null;

    // Matches the naming the Cobalt path applies, so the download filename is
    // the same whichever extractor answered.
    return { ...result, title: `${result.title} (audio)`, downloadUrl: "" };
  }

  /**
   * The MP3 flow's last line of defence: when no audio-specific extractor
   * answered, resolve the link through the ordinary video path and hand its
   * stream to the audio route.
   *
   * This is safe on every deployment because /api/audio already streams MP4
   * sources and browsers pull the audio track out of an mp4 container
   * themselves — the same behaviour the slideshow path relies on. It turns
   * "MP3" from a Cobalt-only feature into something that works anywhere the
   * video download works: Reddit, Pinterest, Threads, the whole generic long
   * tail, plus a native yt-dlp bestaudio track where binaries exist (probed
   * first; it avoids downloading video bytes nobody will keep).
   *
   * A fresh auto-mode instance does the resolving so this method can never
   * re-enter itself — `downloadAudio` only runs in 'audio' mode, which a new
   * Downloader never has.
   */
  private async fallbackAudioViaVideo(
    url: string,
    cobaltAnswered = false,
    keepVerdict = false,
  ): Promise<VideoData | null> {
    // A real audio-only stream when we can get one. Instant null on Cloudflare.
    if (nativeMediaAvailable()) {
      const probe = await ytdlpProbe(url, "audio");
      if (probe?.downloadUrl) {
        return {
          id: parseVideoId(url) || url.slice(-32),
          title: probe.title || filenameTitle(url),
          url,
          thumbnail: probe.thumbnail || "",
          duration: Math.round(probe.duration ?? 0),
          author: probe.uploader || new URL(url).hostname.replace(/^www\./, ""),
          description: "",
          downloadUrl: "",
          musicUrl: probe.downloadUrl,
          tunnel: false,
        };
      }
    }

    let resolved: VideoData | null = null;
    try {
      // skipCobalt: when the audio attempt watched every Cobalt instance miss,
      // the video resolve skips them and goes straight to the extractors that
      // have not had their turn. When Cobalt answered with an audio tunnel
      // that did not stream, its video tunnel is still worth asking: for
      // TikTok it is the only path that works from the Worker.
      const inner = new Downloader({
        quality: this.videoQuality,
        mode: "auto",
        skipCobalt: !cobaltAnswered,
      });
      // It skips Cobalt, so it is told what Cobalt already said.
      inner.cobaltPostClosed = this.cobaltPostClosed;
      resolved = await inner.downloadVideo(url);
    } catch (e) {
      if (keepVerdict) throw e;
      return null;
    }

    // A TikTok photo carousel carries its real soundtrack separately — prefer
    // that over any video. Otherwise the resolved video stream becomes the
    // audio source. downloadUrl is blanked either way: like the Innertube
    // audio path, this method's whole output is the audio track.
    const source = resolved.musicUrl || resolved.downloadUrl;
    if (!source) return null;
    return { ...resolved, musicUrl: source, downloadUrl: "", tunnel: false };
  }

  /**
   * Generic extractor for platforms without a bespoke path. Cobalt tunnels the
   * media through its own server, so the returned URL isn't bound to a signed
   * CDN session and streams from any IP — the only extraction path that works
   * on a datacenter host for these sources. Handles single videos and
   * image/gallery pickers (Cobalt returns a picker for multi-image posts).
   */
  private async downloadGeneric(
    url: string,
    platform: SupportedPlatform,
  ): Promise<VideoData> {
    /**
     * The platform's own endpoint, tried before Cobalt.
     *
     * These used to be Cobalt's job, and it is the reason this list exists at
     * all — but the one open public instance now answers `api.fetch.fail` or
     * `api.fetch.critical` for most of them (its address is blocked by the
     * origins), and with no self-hosted instance configured that left these
     * platforms with no working path. Each of these reads the surface the
     * platform serves to an embedder, which is open in a way the app shell is
     * not. Cobalt stays behind them: when it does answer it tunnels the media,
     * which is still the better result.
     */
    const ownEndpoint: Partial<
      Record<SupportedPlatform, () => Promise<VideoData | null>>
    > = {
      vimeo: () => this.tryVimeoFile(url),
      twitch: () => this.tryTwitchClip(url),
      threads: () => this.tryThreadsEmbed(url),
      pinterest: () => this.tryPinterestPin(url),
      reddit: () => this.tryRedditEmbed(url),
      linkedin: () => this.tryLinkedInPost(url),
    };

    const methods: Array<() => Promise<VideoData | null>> = [];
    const own = ownEndpoint[platform];
    if (own) methods.push(own);
    // Telegram has a landing page but no platform enum value (it detects as
    // generic), so it is keyed on the link: a public channel post reads from its embed page.
    const telegram = platform === "generic" ? telegramPostRef(url) : null;
    if (telegram) methods.push(() => this.tryTelegramPost(url, telegram));
    if (platform === "generic" && isTelegramPrivateLink(url)) {
      methods.push(async () => {
        throw new EmptyPost(TELEGRAM_PRIVATE_CHANNEL);
      });
    }
    // The Public app, keyed on the link the same way.
    const publicPost = platform === "generic" ? publicPostRef(url) : null;
    if (publicPost) methods.push(() => this.tryPublicPost(url, publicPost));
    else if (platform === "generic" && isPublicShareLink(url))
      methods.push(() => this.tryPublicShareLink(url));
    if (platform === "generic" && isDouyinLink(url))
      methods.push(() => this.tryDouyin(url));
    const rednote = platform === "generic" && isRednoteLink(url);
    if (rednote) methods.push(() => this.tryRednote(url));
    const sharechat = platform === "generic" && isSharechatLink(url);
    if (sharechat) methods.push(() => this.trySharechat(url));
    // Its Cloudflare rule answers our Worker 403 on every post (2026-12-27).
    if (platform === "generic" && /^https?:\/\/(?:www\.)?truthsocial\.com\//i.test(url))
      throw new OriginBlockedError("truthsocial.com");
    if (platform === "generic" && isImageLink(url))
      methods.push(() => this.tryImageLink(url));
    methods.push(async () =>
      this.withPinterestCard(await this.tryStreamingCobalt(url)),
    );
    // Behind Cobalt, not in front: Cobalt tunnels a real file when it can, and
    // Dailymotion's own media is HLS only. For the videos Cobalt tunnels empty
    // (issue #113) the API still knows whether the video is public.
    if (platform === "dailymotion") methods.push(() => this.tryDailymotion(url));
    // Last resort, and the only extractor that runs with nothing configured.
    // Cobalt's public instance serves a fixed platform list, so before this a
    // `generic` link had no path at all unless the operator had stood up a
    // resolver. Reading the page's own og:video/JSON-LD costs one fetch and a
    // handful of bounded regexes, and it is the honest majority of the long
    // tail: small hosts, blogs, and news sites publish their media URL.
    // Not RedNote: its photo posts came back as one still under the name of a video.
    // ShareChat's page lists other people's videos below the post, and the scraper takes one.
    if (!rednote && !sharechat) methods.push(() => this.tryPageScrape(url));
    // After tag-scraping: yt-dlp reads every player shape the scrapers can't,
    // at the cost of spawning a process. Gated on native media, so on Cloudflare
    // this is one env comparison returning null and the chain is unchanged;
    // locally it is what makes an arbitrary link resolve.
    if (nativeMediaAvailable()) {
      methods.push(() => this.tryNativeExtractor(url));
    }

    // A wall is definite news about one site, but it is news about *our fetch*:
    // a native extractor impersonates a browser and often gets through where
    // the direct fetch did not. So the error is held rather than thrown, every
    // remaining method still runs, and it only surfaces if nothing resolves —
    // which keeps today's message exactly as it is wherever nothing new works.
    let blocked: OriginBlockedError | SiteNotAnsweringError | null = null;
    let notFound = "";

    for (const method of methods) {
      try {
        const result = await method();
        // `embedUrl` counts: a video that can only be played (Vimeo without
        // progressive renditions) is still a better answer than an error.
        if (
          result &&
          (result.downloadUrl ||
            result.embedUrl ||
            (result.images?.length ?? 0) > 0)
        ) {
          return result;
        }
      } catch (e) {
        // The one failure worth surfacing verbatim: it is a definite answer
        // about a specific site, not another extractor declining to guess.
        if (
          e instanceof OriginBlockedError ||
          e instanceof SiteNotAnsweringError
        ) {
          blocked = e;
          continue;
        }
        // The post's own page said why there is nothing: no other method can do better.
        if (e instanceof EmptyPost) throw new Error(e.message);
        if (e instanceof PostNotFound) {
          notFound = e.message;
          continue;
        }
        console.warn(`${platform} method failed, trying next...`, e);
      }
    }
    // The platform's own answer about the post outranks a page we could not open.
    if (notFound) throw new Error(notFound);
    if (blocked) throw blocked;
    // Where the generic sentence would be false, say the truth instead:
    // "may be private" implies a login the reader could make, and for these
    // two the honest answer is that the file is simply not given out this way.
    const platformReason: Partial<Record<SupportedPlatform, string>> = {
      soundcloud:
        "SoundCloud delivers its audio as an HLS stream through its player, which this extractor cannot repackage as a single file yet.",
      linkedin:
        "LinkedIn serves its videos to signed-in members only; the public page publishes just a preview.",
    };
    throw new Error(platformReason[platform] || noMediaMessage(platform));
  }

  /**
   * The universal extractor: yt-dlp's own extractor set plus its generic one,
   * run from this process. Only ever reached where native binaries exist — see
   * the gate in downloadGeneric — so Cloudflare never spawns anything and the
   * Worker bundle's copy of this method always returns null without importing
   * the stubbed package.
   *
   * The URL comes back progressive by construction (ytdlpProbe filters for
   * http(s) video+audio in one file), so it re-serves through the same proxy
   * path a scraped URL takes, with real title/author/thumbnail attached.
   */
  private async tryNativeExtractor(url: string): Promise<VideoData | null> {
    const probe = await ytdlpProbe(url, "video");
    if (!probe?.downloadUrl) return null;
    return {
      id: parseVideoId(url) || url.slice(-32),
      title: probe.title || filenameTitle(url),
      url,
      thumbnail: probe.thumbnail || "",
      duration: Math.round(probe.duration ?? 0),
      author: probe.uploader || new URL(url).hostname.replace(/^www\./, ""),
      description: "",
      downloadUrl: probe.downloadUrl,
      isPhotoCarousel: false,
    };
  }

  /**
   * Fetch the page and take the media URL it publishes about itself.
   *
   * Note this deliberately ignores `htmlScrapingAvailable()`, which is off on
   * Cloudflare. That gate exists for the TikTok/Facebook strategies, and both
   * of its reasons are specific to them: multi-megabyte state blobs (this reads
   * at most MAX_SCAN_BYTES and never unescapes a state tree), and origins that
   * bot-wall a datacenter IP (TikTok and Facebook do; they also never reach
   * here, having bespoke extractors). The long-tail hosts on this path serve
   * their markup to anyone who asks.
   *
   * A live stream (m3u8/mpd) is rejected rather than returned: turning one into
   * a file needs ffmpeg, which no deployment target here has.
   */
  private async tryPageScrape(url: string): Promise<VideoData | null> {
    if (isSnapchatSnapShare(url)) throw new EmptyPost(SNAPCHAT_SNAP_SHARE);
    const host = new URL(url).hostname.replace(/^www\./, "");
    const siteDown = (what: string, status?: number): SiteNotAnsweringError => {
      console.warn(`page scrape: ${host} ${what} failed, status ${status ?? "none"}`);
      return new SiteNotAnsweringError(host);
    };
    const response = await askTwice(
      async () => {
        const answer = await fetchWithNodeFallback(url, {
          headers: BROWSER_PAGE_HEADERS,
          redirect: "follow",
          signal: AbortSignal.timeout(10000),
        }).catch(() => null);
        if (answer && isPassingStatus(answer.status)) {
          await answer.body?.cancel().catch(() => {});
        }
        return answer;
      },
      (answer) => answer === null || isPassingStatus(answer.status),
    );
    if (!response) throw siteDown("page");
    const contentType = response.headers.get("content-type") ?? "";
    const directMedia = isDirectMediaType(contentType);
    const isHtml = contentType.includes("html");
    if (!response.ok || directMedia || !isHtml) {
      await response.body?.cancel().catch(() => {});
    }
    // A /t/ share code lands here only after its redirect, so the landing
    // page is checked as well as the pasted link.
    if (isSnapchatSnapShare(response.url)) {
      await response.body?.cancel().catch(() => {});
      throw new EmptyPost(SNAPCHAT_SNAP_SHARE);
    }
    // Only a 404: a live Spotlight answers 200 and scrapes fine below.
    if (response.status === 404 && isSnapchatSpotlight(url)) {
      throw new EmptyPost(SNAPCHAT_SPOTLIGHT_GONE);
    }

    // A link can name a player's own file instead of a page, and that file can
    // refuse an address the site does not serve media to. The recipe may still
    // be able to rebuild a link that does serve from the id in the path, so it
    // gets its turn before the URL is written off. When no rule resolves it, the
    // same relayed-page read used after a walled 200 gets its turn too: origins
    // that answer a Worker with 403/451 still serve their markup to the relay.
    if (!response.ok) {
      const recipe = await resolveByRule(url, fetchPageDirectThenRelay);
      if (!recipe && response.status === 410) throw new EmptyPost(PAGE_GONE);
      const resolved = recipe
        ? { media: recipe, sizeBytes: recipe.sizeBytes }
        : await this.mediaFromRelay(url);
      const media = resolved?.media;
      if (!media && isPassingStatus(response.status)) {
        throw siteDown("page", response.status);
      }
      if (!media || media.isStream) return null;
      return {
        id: parseVideoId(url) || media.mediaUrl.slice(-32),
        title: media.title,
        url,
        thumbnail: media.thumbnail,
        duration: 0,
        author: new URL(url).hostname.replace(/^www\./, ""),
        description: "",
        downloadUrl: media.mediaUrl,
        sizeBytes: resolved?.sizeBytes,
      };
    }

    const finalUrl = response.url || url;

    // A direct media link pasted as-is: no page to scrape, and the URL is
    // already the answer. Nothing reads the body, so cancel it rather than
    // leaving a video streaming into a Worker that will never look at it.
    if (directMedia) {
      return {
        id: parseVideoId(url) || finalUrl.slice(-32),
        title: filenameTitle(finalUrl),
        url,
        thumbnail: "",
        duration: 0,
        author: new URL(url).hostname.replace(/^www\./, ""),
        description: "",
        downloadUrl: finalUrl,
        sizeBytes: totalStreamBytes(response),
      };
    }
    if (!isHtml) return null;

    const html = await readCappedText(response);
    // Redirects mean the final URL, not the pasted one, is what relative srcs
    // resolve against.
    let media = extractMediaFromHtml(html, finalUrl);

    // A page can advertise a URL that does not serve — one host publishes a
    // 2160p download link for every clip and answers it with an HTML error
    // page. Verified here rather than trusted, so the fallbacks below get their
    // turn instead of the visitor getting a dead player.
    let probedBytes: number | undefined;
    let failedProbe: StreamProbe | undefined;
    let failedHost = "";
    if (media && !media.isStream) {
      const { mediaUrl } = media;
      const probe = await askTwice(
        () =>
          this.probeStream(mediaUrl, {
            rejectHtml: true,
            // Some CDNs gate by Referer; when the CDN host has no mapping,
            // fall back to the page the URL came from.
            pageReferer: finalUrl,
          }),
        isPassingProbe,
      );
      if (probe.verdict !== "ok") {
        media = null;
        failedProbe = probe;
        failedHost = new URL(mediaUrl).hostname;
      }
      else probedBytes = probe.sizeBytes;
    }

    // Distinguish "this page has no video we can read" from "this site did not
    // show us the page at all", which are the same failure to the code above
    // and completely different news to the user.
    const walled = looksLikeBotWall(html);
    if (!media) {
      // The recipe first: it is host-specific (a no-op for any host without
      // one), it probes a ladder of renditions rather than trusting a link, and
      // it is the path that works on the hosts that wall hardest — those tend
      // to wall the watch page while leaving an embed open, and an embed is
      // enough to build the link.
      //
      // Its page is fetched DIRECTLY first, and only relayed if that comes up
      // empty. Handing it the relay alone was the bug: a walled host walls its
      // watch page, not its embed, so the direct fetch is the one that works —
      // while every free relay now refuses to fetch on behalf of a Worker at
      // all, which made the whole recipe path dead code.
      media = await resolveByRule(url, fetchPageDirectThenRelay);

      // Otherwise read the watch page from an address the site will answer and
      // extract from that exactly as if we had fetched it. A page can yield
      // nothing for reasons other than a wall — a challenge that is large
      // enough to look real, or a player config this build of the extractor
      // could not read — so the relay is worth one attempt whenever the direct
      // read came up empty.
      if (!media) {
        const relayed = await this.mediaFromRelay(url);
        if (relayed) {
          media = relayed.media;
          probedBytes = relayed.sizeBytes;
        }
      }

      const down =
        !media && failedProbe
          ? siteDown(`video file on ${failedHost}`, failedProbe.status)
          : null;
      // The page named the file, so it was no wall, whatever its size.
      if (down && failedProbe?.status === 403 && isSnapchatSpotlight(url)) {
        throw new EmptyPost(SNAPCHAT_FILE_REFUSED);
      }
      if (!media && walled) {
        throw new OriginBlockedError(
          new URL(url).hostname.replace(/^www\./, ""),
        );
      }
      if (down && failedProbe && isPassingProbe(failedProbe)) throw down;
    }

    if (!media || media.isStream) return null;

    return {
      id: parseVideoId(url) || media.mediaUrl.slice(-32),
      title: media.title,
      url,
      thumbnail: media.thumbnail,
      duration: 0,
      author: new URL(url).hostname.replace(/^www\./, ""),
      description: "",
      downloadUrl: media.mediaUrl,
      sizeBytes: media.sizeBytes ?? probedBytes,
    };
  }

  /**
   * Read a page through a relay and verify the media it names, since the
   * relayed markup is only as good as the URL it advertises.
   */
  private async mediaFromRelay(
    url: string,
  ): Promise<{ media: ScrapedMedia; sizeBytes?: number } | null> {
    const relayed = await fetchThroughRelay(url);
    if (!relayed) return null;
    const media = extractMediaFromHtml(relayed, url);
    if (!media) return null;
    let sizeBytes: number | undefined;
    if (!media.isStream) {
      const probe = await this.probeStream(media.mediaUrl, {
        rejectHtml: true,
        pageReferer: url,
      });
      if (probe.verdict !== "ok") return null;
      sizeBytes = probe.sizeBytes;
    }
    return { media, sizeBytes };
  }

  /**
   * Vimeo's own file, else Cobalt's, else the player. A plain CDN link is read
   * before it replaces a player that works: Cobalt's one for 76979871 was a 403.
   */
  private async tryVimeoFile(url: string): Promise<VideoData | null> {
    const own = await this.tryVimeo(url);
    if (!own || own.downloadUrl) return own;
    const file = await this.tryStreamingCobalt(url).catch(() => null);
    if (!file?.downloadUrl) return own;
    if (file.tunnel) return file;
    const probe = await this.probeStream(file.downloadUrl, { expect: "video" });
    return probe.verdict === "ok" ? file : own;
  }

  /**
   * Vimeo via the public player config (https://player.vimeo.com/video/<id>/
   * config). For public videos this returns direct progressive mp4 renditions
   * that stream from any IP — no login, no signed session. Honours the HD/SD
   * quality preference by picking the highest / lowest rendition.
   */
  private async tryVimeo(url: string): Promise<VideoData | null> {
    const id = url.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1];
    if (!id) return null;
    // An unlisted video opens only with the key its link carries: /<id>/<key> or ?h=<key>.
    const key = url.match(/vimeo\.com\/\d+\/([\da-f]{6,})\b|[?&]h=([\da-f]{6,})\b/i);
    const hash = key?.[1] ?? key?.[2];
    const withKey = hash ? `?h=${hash}` : "";
    const response = await http.get(
      `https://player.vimeo.com/video/${id}/config${withKey}`,
      {
        headers: {
          "User-Agent": this.userAgent,
          Referer: "https://vimeo.com/",
        },
        timeout: 15000,
        validateStatus: () => true,
      },
    );
    if (response.status !== 200) {
      console.warn(`vimeo: the player config answered ${response.status}`);
      // Only the 404 names the video ("This video does not exist"). A 403 says
      // "We're having a little trouble", and public videos get it too.
      if (response.status === 404) throw new PostNotFound(VIMEO_NOT_FOUND);
      return this.tryVimeoOembed(id, hash);
    }
    const data = response.data as {
      video?: {
        title?: string;
        duration?: number;
        owner?: { name?: string };
        thumbs?: Record<string, string>;
      };
      request?: {
        files?: {
          progressive?: Array<{ url?: string; height?: number }>;
        };
      };
    };

    // From Cloudflare, Vimeo answers its home page (200, HTML) for every id, live
    // or not (2026-12-30), and both became an empty player called "Vimeo Video".
    if (!data?.video) {
      const known = await this.tryVimeoOembed(id, hash);
      if (known) return known;
    }

    const v0 = data?.video ?? {};
    const progressive = (data?.request?.files?.progressive ?? []).filter(
      (f): f is { url: string; height?: number } => Boolean(f?.url),
    );

    // Vimeo has been retiring progressive renditions: many videos now ship only
    // DASH and HLS, which are manifests, and turning one into a file needs
    // ffmpeg. Rather than fail — or, as this used to do by falling through to
    // the page scraper, hand back the player page itself as if it were a video
    // — offer the embed. Playable, honestly not downloadable.
    if (progressive.length === 0) {
      return {
        id,
        title: v0.title || "Vimeo Video",
        url,
        thumbnail: vimeoThumb(v0.thumbs),
        duration: Math.round(v0.duration || 0),
        author: v0.owner?.name || "Vimeo",
        description: "",
        downloadUrl: "",
        embedUrl: `https://player.vimeo.com/video/${id}${withKey}`,
        isPhotoCarousel: false,
      };
    }

    const sorted = [...progressive].sort(
      (a, b) => (a.height ?? 0) - (b.height ?? 0),
    );
    const chosen =
      this.videoQuality === "sd" ? sorted[0] : sorted[sorted.length - 1];

    return {
      id,
      title: v0.title || "Vimeo Video",
      url,
      thumbnail: vimeoThumb(v0.thumbs),
      duration: Math.round(v0.duration || 0),
      author: v0.owner?.name || "Vimeo",
      description: "",
      downloadUrl: chosen.url,
      isPhotoCarousel: false,
    };
  }

  /**
   * The player with its real title and picture, from Vimeo's public oEmbed, which
   * answers Cloudflare too. Its 404 is a verdict; any other answer is none.
   */
  private async tryVimeoOembed(id: string, hash: string | undefined): Promise<VideoData | null> {
    const link = `https://vimeo.com/${id}${hash ? `/${hash}` : ""}`;
    // A timeout must not cost the visitor the plain player tryVimeo still has.
    const response = await http
      .get(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(link)}`, {
        headers: { "User-Agent": this.userAgent },
        timeout: 8000,
        validateStatus: () => true,
      })
      .catch(() => null);
    if (!response) return null;
    if (response.status === 404) throw new PostNotFound(VIMEO_NOT_FOUND);
    if (response.status !== 200) {
      console.warn(`vimeo: oembed answered ${response.status}`);
      return null;
    }
    const v = response.data as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
      duration?: number;
      domain_status_code?: number;
    };
    // The owner lets it play on chosen sites only, and ours is not one.
    if (v?.domain_status_code === 403) return null;
    return {
      id,
      title: v?.title || "Vimeo Video",
      url: link,
      thumbnail: v?.thumbnail_url || "",
      duration: Math.round(v?.duration || 0),
      author: v?.author_name || "Vimeo",
      description: "",
      downloadUrl: "",
      embedUrl: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}`,
      isPhotoCarousel: false,
    };
  }

  /**
   * Dailymotion's public data API, for a video Cobalt could not tunnel. Its
   * media is HLS only, which this deployment cannot save as one file, so a
   * public video gets the player (the Vimeo answer) and a private, removed or
   * refused one gets the API's own verdict instead of "may be private".
   * An API that does not answer returns null: no verdict is better than a guess.
   */
  private async tryDailymotion(url: string): Promise<VideoData | null> {
    const id = parseDailymotionId(url);
    if (!id) return null;
    const response = await http.get(
      `https://api.dailymotion.com/video/${id}?fields=id,title,thumbnail_720_url,duration,owner.screenname,private,status,access_error,allow_embed`,
      { timeout: 8000, validateStatus: () => true },
    );
    if (response.status === 404) throw new EmptyPost(DAILYMOTION_GONE);
    if (response.status !== 200) return null;
    const v = response.data as {
      title?: string;
      thumbnail_720_url?: string;
      duration?: number;
      "owner.screenname"?: string;
      private?: boolean;
      status?: string;
      access_error?: unknown;
      allow_embed?: boolean;
    };
    if (v.private) throw new EmptyPost(DAILYMOTION_PRIVATE);
    if (v.status !== "published" || v.access_error) throw new EmptyPost(DAILYMOTION_GONE);
    if (!v.allow_embed) return null;
    return {
      id,
      title: v.title || "Dailymotion Video",
      url,
      thumbnail: v.thumbnail_720_url || "",
      duration: Math.round(v.duration || 0),
      author: v["owner.screenname"] || "Dailymotion",
      description: "",
      downloadUrl: "",
      embedUrl: `https://www.dailymotion.com/embed/video/${id}`,
      isPhotoCarousel: false,
    };
  }

  /**
   * Twitch clips, via the same public GraphQL endpoint the Twitch web player
   * uses. A clip's renditions are plain MP4s on CloudFront, so unlike a VOD
   * (HLS, which needs ffmpeg to save) a clip is downloadable as-is.
   *
   * The `sourceURL` alone answers 401 — it has to carry the signature and token
   * from the same response, which is why the access token is asked for in the
   * one query rather than assumed unnecessary.
   *
   * VOD and channel links return null: their media is a manifest, and this
   * deployment cannot mux one into a file.
   */
  private async tryTwitchClip(url: string): Promise<VideoData | null> {
    const slug = parseTwitchClipSlug(url);
    if (!slug) return null;

    const response = await http.post(
      "https://gql.twitch.tv/gql",
      {
        query: `{ clip(slug: "${slug}") { title durationSeconds thumbnailURL broadcaster { displayName } videoQualities { quality sourceURL } playbackAccessToken(params: {platform:"web", playerBackend:"mediaplayer", playerType:"site"}) { signature value } } }`,
      },
      {
        // The web client's own id. Public, shipped in Twitch's own JS bundle,
        // and required on every unauthenticated GQL call.
        headers: { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" },
        timeout: 15000,
        validateStatus: () => true,
      },
    );
    if (response.status !== 200) return null;

    const clip = response.data?.data?.clip as
      | {
          title?: string;
          durationSeconds?: number;
          thumbnailURL?: string;
          broadcaster?: { displayName?: string };
          videoQualities?: Array<{ quality?: string; sourceURL?: string }>;
          playbackAccessToken?: { signature?: string; value?: string };
        }
      | undefined;

    const renditions = (clip?.videoQualities ?? [])
      .filter((q): q is { quality: string; sourceURL: string } =>
        Boolean(q?.sourceURL),
      )
      .sort((a, b) => parseInt(a.quality, 10) - parseInt(b.quality, 10));
    if (renditions.length === 0) return null;

    const chosen =
      this.videoQuality === "sd"
        ? renditions[0]
        : renditions[renditions.length - 1];
    const token = clip?.playbackAccessToken;
    if (!token?.signature || !token?.value) return null;

    return {
      id: slug,
      title: clip?.title || "Twitch clip",
      url,
      thumbnail: clip?.thumbnailURL || "",
      duration: Math.round(clip?.durationSeconds || 0),
      author: clip?.broadcaster?.displayName || "Twitch",
      description: "",
      downloadUrl: `${chosen.sourceURL}?sig=${token.signature}&token=${encodeURIComponent(token.value)}`,
      isPhotoCarousel: false,
    };
  }

  /**
   * Reddit, via the embed view of a post.
   *
   * Reddit's own pages and its JSON API both refuse us, and the raw
   * `v.redd.it` renditions are DASH: video and audio in separate files, which
   * needs muxing this deployment cannot do. The embed carries the answer to
   * both problems — a `packaged-media-json` attribute listing pre-muxed MP4s at
   * several heights, signed and served to anyone.
   *
   * The attribute sits ~310 KB into the page, past the generic scraper's scan
   * window, which is why this reads it deliberately rather than leaving reddit
   * to `tryPageScrape`.
   */
  private async tryRedditEmbed(url: string): Promise<VideoData | null> {
    // Share links (/s/…), redd.it and v.redd.it all redirect to the canonical
    // permalink, which is the only shape the embed host answers.
    const permalink = redditPostPath(url) ? url : await this.resolveRedirect(url);
    const path = redditPostPath(permalink);
    if (!path) {
      // Reddit refuses the Worker's expansion too; the mirror opens it from outside.
      const share = /reddit\.com\/((?:r|user|u)\/[\w.-]+\/s\/\w+)/.exec(url)?.[1];
      if (share) return this.tryRedditMirror(share, url, url);
      console.warn(`reddit: no post named, landed on ${linkShape(permalink) ?? "?"}`);
      // v.redd.it/<id> leads to reddit.com/video/<id>, which names no post either (#160).
      const fileId = redditFileId(permalink) ?? redditFileId(url);
      return fileId ? this.tryRedditFile(fileId, url) : null;
    }

    const response = await http.get(`https://embed.reddit.com/${path}/`, {
      headers: {
        "User-Agent": this.userAgent,
        Accept: "text/html,application/xhtml+xml",
        // The embed is meant to be framed by a third party, and answers as one.
        Referer: "https://www.reddit.com/",
      },
      timeout: 20000,
      validateStatus: () => true,
    });

    const html =
      response.status === 200 && typeof response.data === "string"
        ? response.data
        : "";
    const mp4s = redditPackagedMp4s(html);
    // Reddit answers 403 to every Cloudflare egress (see tryRedditMirror), so
    // in production this is the path that runs.
    if (mp4s.length === 0) return this.tryRedditMirror(path, permalink, url);

    const chosen = this.videoQuality === "sd" ? mp4s[0] : mp4s[mp4s.length - 1];
    const slug = /comments\/[\w]+\/([\w_]+)/.exec(permalink)?.[1] ?? "";
    const subreddit = /\/r\/([\w.-]+)/.exec(permalink)?.[1] ?? "reddit";

    return {
      id: /comments\/([\w]+)/.exec(permalink)?.[1] ?? path,
      // The embed page's own <title> is the site's name on every post, so the
      // permalink slug — which is the title, lowercased and hyphenated — is the
      // better source.
      title: slug
        ? slug.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
        : "Reddit video",
      url,
      thumbnail: decodeEntities(
        /https:\/\/(?:preview|external-preview)\.redd\.it\/[^"'\s\\]+/.exec(
          html,
        )?.[0] ?? "",
      ),
      duration: Math.round(redditPackagedDuration(html)),
      author: `r/${subreddit}`,
      description: "",
      downloadUrl: chosen.url,
      isPhotoCarousel: false,
    };
  }

  /**
   * A v.redd.it address that names no post (#160), from the video's own file list.
   * Picture and sound are two files there, so the mirror joins them, as it does for a
   * post; a silent video is one file and needs no mirror.
   */
  private async tryRedditFile(id: string, url: string): Promise<VideoData | null> {
    const response = await http.get(redditFileList(id), {
      headers: { "User-Agent": this.userAgent },
      timeout: 15000,
      validateStatus: () => true,
    });
    // 403 is how v.redd.it says there is no such file.
    if (response.status === 403 || response.status === 404)
      throw new EmptyPost(REDDIT_FILE_LINK);
    const file =
      response.status === 200 ? parseRedditFileList(id, String(response.data)) : null;
    if (!file) {
      console.warn(`reddit file list: answered ${response.status} and named no video`);
      return null;
    }
    const joined = new URLSearchParams({
      video_url: file.videoUrl,
      audio_url: file.audioUrl,
    });
    return {
      id,
      title: "Reddit video",
      url,
      thumbnail: "",
      duration: file.duration,
      author: "Reddit",
      description: "",
      downloadUrl: file.audioUrl
        ? `${REDDIT_MIRROR}/redditvideo.mp4?${joined}`
        : file.videoUrl,
      isPhotoCarousel: false,
    };
  }

  /**
   * Reddit through vxreddit, for when reddit refuses us.
   *
   * Since 2026-10-22 reddit answers 403 to Cloudflare egress on every surface
   * that carries media (lessons/2026-11-03-reddit-blocks-the-worker.md).
   * vxreddit is a public link-preview fixer whose backend runs outside
   * Cloudflare: for a link crawler it publishes `og:video`, a URL that muxes
   * the post's v.redd.it video and audio into one mp4 and redirects to the
   * render. Measured from the edge: page 200 in 3.7s, render 206 video/mp4.
   * A silent video is linked straight to v.redd.it, an image or gallery post is
   * a `summary_large_image` card with one `og:image` per photo, and a text or
   * link post is a `summary` card. All three hosts answer the edge (2026-12-26).
   *
   * ponytail: a third party we do not run. If it goes, Reddit is down again;
   * the self-hosted resolver in deploy/resolver is the upgrade path.
   */
  private async tryRedditMirror(
    path: string,
    permalink: string,
    url: string,
  ): Promise<VideoData | null> {
    // The mirror matches a share code with no slash after it.
    const page = path.includes("/s/") ? path : `${path}/`;
    const response = await http.get(`${REDDIT_MIRROR}/${page}`, {
      // It serves the preview card only to a client that looks like a crawler.
      headers: { "User-Agent": DISCORD_CRAWLER_AGENT, Accept: "text/html" },
      timeout: 15000,
      validateStatus: () => true,
    });
    if (response.status !== 200 || typeof response.data !== "string") {
      console.warn(`reddit mirror: answered ${response.status}`);
      return null;
    }
    const html = response.data;
    const metaAll = (property: string) =>
      [
        ...html.matchAll(
          new RegExp(
            `<meta[^>]+(?:property|name)="${property}"[^>]+content="([^"]*)"`,
            "g",
          ),
        ),
      ].map((m) => decodeEntities(m[1]));
    const meta = (property: string) => metaAll(property)[0] ?? "";

    const video = meta("og:video");
    // Only ever reddit's own media, so a hijacked or changed page cannot hand
    // our users a file from anywhere else.
    const isRedditVideo =
      video.startsWith("https://v.redd.it/") ||
      (video.startsWith(`${REDDIT_MIRROR}/redditvideo.mp4?`) &&
        video.includes("v.redd.it"));
    const card = meta("twitter:card");
    const photos =
      card === "summary_large_image"
        ? [...new Set(metaAll("og:image"))].filter((src) =>
            /^https:\/\/(?:i|preview)\.redd\.it\//.test(src),
          )
        : [];
    if (!isRedditVideo && photos.length === 0) {
      if (card === "summary" && !video) throw new EmptyPost(REDDIT_POST_HAS_NO_MEDIA);
      if (meta("og:description") === "Failed to get data from Reddit")
        throw new PostNotFound(REDDIT_POST_NOT_FOUND);
      console.warn(
        `reddit mirror: 200 without media, card ${card || "none"}, ${html.length} chars, asked ${linkShape(permalink) ?? "?"}`,
      );
      return null;
    }

    const subreddit = /\/r\/([\w.-]+)/.exec(permalink)?.[1] ?? "reddit";
    const slug = /comments\/[\w]+\/([\w_]+)/.exec(permalink)?.[1] ?? "";
    // A share code names no post; the mirror's own og:url does.
    const id =
      /comments\/(\w+)/.exec(permalink)?.[1] ??
      /comments\/(\w+)/.exec(meta("og:url"))?.[1] ??
      path;
    return {
      id,
      title:
        meta("og:title") ||
        (slug
          ? slug.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
          : "Reddit video"),
      url,
      thumbnail: meta("og:image"),
      duration: 0,
      author: `r/${subreddit}`,
      description: "",
      downloadUrl: isRedditVideo ? video : "",
      isPhotoCarousel: !isRedditVideo,
      images: isRedditVideo
        ? undefined
        : photos.map((src, i) => ({ id: `${id}_${i}`, url: src, thumbnail: src })),
    };
  }

  /**
   * Threads, via the `/embed` view of a post.
   *
   * The post URL itself answers with the app shell — a quarter-megabyte of
   * JavaScript and no media, which is why every scrape of it came up empty. The
   * embed view is server-rendered markup with a real `<video>` in it, and it is
   * only served to a client that identifies as a link crawler; a browser user
   * agent gets the shell here too.
   *
   * Extraction itself is `extractMediaFromHtml`, the same scorer the generic
   * page scrape uses — this method only knows which URL to ask for and how to
   * ask.
   */
  private async tryThreadsEmbed(url: string): Promise<VideoData | null> {
    // Only a post has an embed: `/share/<code>/embed` is a 404 every time.
    if (isThreadsShareLink(url)) return null;
    const embedUrl = threadsEmbedUrl(url);
    const askOnce = async (): Promise<{ status?: number; html?: string; landed?: string }> => {
      try {
        const response = await http.get(embedUrl, {
          headers: {
            "User-Agent": LINK_CRAWLER_AGENT,
            Accept: "text/html,application/xhtml+xml",
          },
          timeout: 15000,
          validateStatus: () => true,
        });
        if (response.status !== 200) {
          console.warn(`threads embed: answered ${response.status}`);
        }
        return {
          status: response.status,
          landed: response.request?.res?.responseUrl,
          html: typeof response.data === "string" ? response.data : "",
        };
      } catch (error) {
        console.warn("threads embed: request failed", error);
        return {};
      }
    };
    // Threads rate-limits its embed view the way it does the page: a 429, a 5xx
    // or a dropped request gets one more ask before the chain moves on.
    const answer = await askTwice(
      askOnce,
      (a) => a.status === undefined || isPassingStatus(a.status),
    );
    if (answer.status !== 200) return null;

    const html = answer.html ?? "";
    const refusal = threadsErrorCard(html);
    if (refusal) {
      console.warn(`threads embed: error card, "${refusal}"`);
      throw new EmptyPost(THREADS_POST_NOT_SHOWN);
    }
    const author =
      /threads\.(?:net|com)\/(?:@|%40)([\w.]+)/i.exec(url)?.[1] ?? "threads";
    const media = extractMediaFromHtml(html, embedUrl);
    if (!media || media.isStream) {
      if (threadsEmbedImages(html).length === 0) {
        console.warn(
          `threads embed: 200 without media, ${html.length} chars, ${threadsEmbedContents(html)}, asked ${linkShape(url) ?? "?"}, landed on ${linkShape(answer.landed) ?? "?"}`,
        );
      }
      return this.threadsPhotos(html, url, author);
    }

    return {
      id: /post\/([\w-]+)/.exec(url)?.[1] || media.mediaUrl.slice(-32),
      title:
        media.title === "Threads" ? `Threads post by @${author}` : media.title,
      url,
      thumbnail: media.thumbnail,
      duration: 0,
      author,
      description: "",
      downloadUrl: media.mediaUrl,
      isPhotoCarousel: false,
    };
  }

  /** A photo-only post: no <video> for the scorer, so read the photos. */
  private threadsPhotos(
    html: string,
    url: string,
    author: string,
  ): VideoData | null {
    const photos = threadsEmbedImages(html);
    // The embed rendered the post's text and nothing else: a text or link-card
    // post. The app shell (no BodyTextContainer) stays a null for Cobalt to try.
    if (photos.length === 0 && html.includes('class="BodyTextContainer"'))
      throw new EmptyPost(THREADS_POST_HAS_NO_MEDIA);
    if (photos.length === 0) return null;
    const id = /post\/([\w-]+)/.exec(url)?.[1] || Date.now().toString();
    return {
      id,
      title: `Threads post by @${author}`,
      url,
      thumbnail: photos[0],
      duration: 0,
      author,
      description: "",
      downloadUrl: "",
      isPhotoCarousel: true,
      images: photos.map((photo, i) => ({
        id: `${id}_${i}`,
        url: photo,
        thumbnail: photo,
      })),
    };
  }

  /**
   * A public Telegram channel post, from the embed page Telegram's own widget
   * loads (see lib/telegramPost). A clip is a direct file on Telegram's CDN; an
   * album is a gallery. A post with neither is a clean null.
   */
  private async tryTelegramPost(
    url: string,
    ref: TelegramPostRef,
  ): Promise<VideoData | null> {
    const response = await http.get(ref.embedUrl, {
      headers: { "User-Agent": this.userAgent, Accept: "text/html" },
      timeout: 15000,
      validateStatus: () => true,
    });
    if (response.status !== 200 || typeof response.data !== "string")
      return null;
    const media = parseTelegramEmbed(response.data);
    const reason = telegramEmptyReason(response.data, media);
    if (reason) throw new EmptyPost(reason);
    const author = media.author || ref.channel;
    const title = media.text?.slice(0, 100) || `Telegram post by ${author}`;
    const id = `telegram_${ref.channel}_${ref.id}`;
    const base = {
      id,
      title,
      url,
      duration: 0,
      author,
      description: media.text ?? "",
    };
    const [video] = media.videos;
    if (media.videos.length === 1 && media.photos.length === 0) {
      return {
        ...base,
        thumbnail: video.thumbnail ?? "",
        downloadUrl: video.url,
        isPhotoCarousel: false,
      };
    }
    // An album, or a mix of clips and photos: every item as one gallery.
    const items = [
      ...media.videos.map((v, i) => ({
        id: `${id}_v${i}`,
        url: v.url,
        thumbnail: v.thumbnail ?? v.url,
        kind: "video" as const,
      })),
      ...media.photos.map((photo, i) => ({
        id: `${id}_${i}`,
        url: photo,
        thumbnail: photo,
      })),
    ];
    if (items.length === 0) return null;
    return {
      ...base,
      thumbnail: items[0].thumbnail,
      downloadUrl: "",
      isPhotoCarousel: true,
      images: items,
    };
  }

  /**
   * A link that is the picture itself (i.redd.it, preview.redd.it, a CDN). Asked for
   * as an image on purpose: Reddit answers a page request for the same address with
   * an HTML viewer, which is why these used to read as a post with no media.
   */
  private async tryImageLink(url: string): Promise<VideoData | null> {
    const response = await fetchWithNodeFallback(url, {
      headers: { "User-Agent": this.userAgent, Accept: "image/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    await response?.body?.cancel().catch(() => {});
    const type = response?.headers.get("content-type") ?? "";
    if (!response?.ok || !type.startsWith("image/")) return null;
    const title = filenameTitle(url);
    return {
      id: url.slice(-32),
      title,
      url,
      thumbnail: url,
      duration: 0,
      author: new URL(url).hostname.replace(/^www\./, ""),
      description: "",
      downloadUrl: "",
      isPhotoCarousel: true,
      images: [{ id: "0", url, thumbnail: url }],
    };
  }

  /** A post of the Public app, from its embed page (see lib/publicPost). */
  private async tryPublicPost(
    url: string,
    ref: PublicPostRef,
  ): Promise<VideoData | null> {
    const response = await http.get(ref.embedUrl, {
      headers: { "User-Agent": this.userAgent, Accept: "text/html" },
      timeout: 15000,
      validateStatus: () => true,
    });
    if (response.status === 404 || response.status === 410)
      throw new EmptyPost(PUBLIC_POST_NOT_FOUND);
    if (response.status !== 200 || typeof response.data !== "string")
      return null;
    const media = parsePublicEmbed(response.data);
    if (!media.video && !media.image)
      throw new EmptyPost(PUBLIC_POST_HAS_NO_MEDIA);
    const id = `public_${ref.id}`;
    const image = media.image ?? "";
    const video = media.video ? await this.oneVariant(media.video) : "";
    return {
      id,
      title: media.title.slice(0, 100),
      url,
      thumbnail: image,
      duration: 0,
      author: media.author ?? "Public",
      description: media.title,
      downloadUrl: video,
      isPhotoCarousel: !media.video,
      images: media.video
        ? undefined
        : [{ id: `${id}_0`, url: image, thumbnail: image }],
    };
  }

  /**
   * One quality of an HLS master, so the preview has nothing to switch between:
   * Chrome's player stopped with a decode error four seconds in, at the first
   * switch, while each variant alone played on (2026-12-27). The master itself
   * when it cannot be read; the page can still join that.
   */
  private async oneVariant(url: string): Promise<string> {
    if (!isPlaylistUrl(url)) return url;
    try {
      const response = await http.get(url, {
        headers: { "User-Agent": this.userAgent },
        timeout: 8000,
      });
      const lightest = this.videoQuality === "sd";
      return pickVariant(String(response.data), url, lightest) ?? url;
    } catch {
      return url;
    }
  }

  /** The app's Share button copies a short link; the post is where it leads. */
  private async tryPublicShareLink(url: string): Promise<VideoData | null> {
    const response = await http.get(url, {
      headers: { "User-Agent": this.userAgent, Accept: "text/html" },
      timeout: 12000,
      validateStatus: () => true,
    });
    const ref = publicPostBehindShare(
      response.request?.res?.responseUrl || url,
      typeof response.data === "string" ? response.data : "",
    );
    if (ref) return this.tryPublicPost(url, ref);
    if (response.status === 404) throw new EmptyPost(PUBLIC_POST_NOT_FOUND);
    return null;
  }

  /** A RedNote post: the desktop page through our relay, then the phone page (see lib/rednotePost). */
  private async tryRednote(url: string): Promise<VideoData> {
    // The app copies an http:// short link, which the relay refuses.
    const link = url.replace(/^http:/i, "https:");
    const relayed = await pageRelayUrl(link, process.env.PAGE_RELAY_KEY);
    // Some notes open on a phone only, and the phone page is a login wall from about half of
    // Cloudflare's addresses. A second ask from the same Worker call meets the same answer.
    // ponytail: the relay asks as a desktop; teaching it to ask as a phone finds the rest.
    const pages = relayed ? [relayed, link] : [link];
    let hidden = false;
    for (const page of pages) {
      const response = await http
        .get(page, {
          headers: { "User-Agent": REDNOTE_PHONE, Accept: "text/html" },
          timeout: 12000,
          validateStatus: () => true,
        })
        .catch(() => null);
      const html = typeof response?.data === "string" ? response.data : "";
      const post = parseRednotePage(html);
      if (post === "profile") throw new EmptyPost(REDNOTE_NOT_A_POST);
      // Only the phone page is the whole answer: to a desktop, a phone-only note is missing too.
      if (post === "gone" && page === link) throw new EmptyPost(REDNOTE_POST_NOT_FOUND);
      if (!post || post === "gone") {
        hidden ||= post === "gone";
        const from = page === relayed ? "relay" : "phone page";
        console.warn(`rednote: ${post ?? "no post"} from the ${from}, status ${response?.status ?? "none"}`);
        continue;
      }
      const key = `rednote_${post.id}`;
      return {
        id: key,
        title: post.title.slice(0, 100),
        url,
        thumbnail: post.cover,
        duration: post.duration,
        author: post.author,
        description: post.description,
        downloadUrl: post.videoUrl,
        sizeBytes: post.videoBytes,
        isPhotoCarousel: post.photos.length > 0,
        images: post.videoUrl
          ? undefined
          : post.photos.map((photo, i) => ({
              id: `${key}_${i}`,
              url: photo.url,
              thumbnail: photo.preview,
            })),
      };
    }
    // Not a verdict, so the later methods are still asked.
    if (hidden) throw new PostNotFound(REDNOTE_UNSURE);
    throw new SiteNotAnsweringError("rednote.com");
  }

  /** A ShareChat post, from the page's own JSON-LD (see lib/sharechatPost). */
  private async trySharechat(url: string): Promise<VideoData> {
    const response = await http
      .get(url, {
        // A phone's short link is redirected to the app's own scheme.
        headers: { "User-Agent": this.userAgent, Accept: "text/html" },
        timeout: 15000,
        validateStatus: () => true,
      })
      .catch(() => null);
    const html = typeof response?.data === "string" ? response.data : "";
    const post = parseSharechatPage(html);
    if (!post) {
      const landed = response?.request?.res?.responseUrl || url;
      // A short link whose code has no post behind it is sent to the home page.
      const home = landed !== url && /^https?:\/\/[^/]+\/?(?:\?|$)/.test(landed);
      if (response?.status === 404 || response?.status === 410 || home)
        throw new EmptyPost(SHARECHAT_POST_NOT_FOUND);
      if (response?.status === 200 && !sharechatPostId(landed))
        throw new EmptyPost(SHARECHAT_NOT_A_POST);
      console.warn(`sharechat: no post in the page, status ${response?.status ?? "none"}, ${html.length} bytes`);
      throw new SiteNotAnsweringError("sharechat.com");
    }
    const id = sharechatPostId(response?.request?.res?.responseUrl || url) ?? "post";
    const key = `sharechat_${id}`;
    return {
      id: key,
      title: post.title.slice(0, 100),
      url,
      thumbnail: post.cover,
      duration: post.duration,
      author: post.author,
      description: post.title,
      downloadUrl: post.videoUrl,
      isPhotoCarousel: !post.videoUrl,
      images: post.videoUrl
        ? undefined
        : [{ id: `${key}_0`, url: post.photoUrl, thumbnail: post.cover || post.photoUrl }],
    };
  }

  /** A Douyin post, from the page its Share button leads to (see lib/douyinPost). */
  private async tryDouyin(url: string): Promise<VideoData | null> {
    const id = douyinPostId(url);
    if (!id && !isDouyinShareLink(url)) throw new EmptyPost(DOUYIN_NOT_A_POST);
    const response = await http.get(id ? douyinSharePage(id) : url, {
      headers: { "User-Agent": DOUYIN_AGENT, Accept: "text/html" },
      timeout: 15000,
      validateStatus: () => true,
    });
    const landed = response.request?.res?.responseUrl || url;
    if (isDouyinHome(landed)) throw new EmptyPost(DOUYIN_POST_NOT_FOUND);
    if (!id && landed !== url && !douyinPostId(landed))
      throw new EmptyPost(DOUYIN_NOT_A_POST);
    const html = typeof response.data === "string" ? response.data : "";
    const post = parseDouyinShare(html);
    if (post === "gone") throw new EmptyPost(DOUYIN_POST_NOT_FOUND);
    if (!post) {
      console.warn(`douyin: no post in the page, status ${response.status}, ${html.length} bytes`);
      return null;
    }
    const key = `douyin_${post.id}`;
    return {
      id: key,
      title: post.title.slice(0, 100),
      url,
      thumbnail: post.cover,
      duration: post.duration,
      author: post.author,
      description: post.title,
      downloadUrl: await this.douyinFile(post),
      isPhotoCarousel: post.photos.length > 0,
      images: post.videoId
        ? undefined
        : post.photos.map((photo, i) => ({ id: `${key}_${i}`, url: photo, thumbnail: photo })),
    };
  }

  /**
   * The signed file behind the play address. The page can read that file itself, but
   * not follow the redirect to it: the 302 carries no CORS header. When the redirect
   * cannot be read, the play address still works through our proxy.
   */
  private async douyinFile(post: DouyinPost): Promise<string> {
    if (!post.videoId) return "";
    const play = douyinPlayUrl(post.videoId, this.videoQuality === "sd" ? "540p" : "1080p");
    try {
      const response = await http.get(play, {
        headers: { "User-Agent": DOUYIN_AGENT },
        timeout: 8000,
        redirect: "manual",
        validateStatus: () => true,
      });
      const file = String(response.headers.location ?? "");
      return file.startsWith("https://") ? file : play;
    } catch {
      return play;
    }
  }

  /**
   * LinkedIn, via the same surface the link-preview crawlers read.
   *
   * A public post serves its media in the anonymous HTML's og: tags — the
   * every-crawler-gets-this view — while the app shell an authenticated
   * browser gets is a wall. Asking as a link crawler (the same trick
   * tryThreadsEmbed uses) keeps us on the open side of that wall. Private
   * posts render no og:video at all, so the failure is a clean null and the
   * chain moves on.
   */
  private async tryLinkedInPost(url: string): Promise<VideoData | null> {
    const canonical = url.split(/[?#]/)[0].replace(/\/$/, "");
    const response = await http.get(canonical, {
      headers: {
        "User-Agent": LINK_CRAWLER_AGENT,
        Accept: "text/html,application/xhtml+xml",
      },
      timeout: 15000,
      validateStatus: () => true,
    });
    if (response.status !== 200) return null;

    const html = typeof response.data === "string" ? response.data : "";
    // The cover-as-video rejection lives in extractMediaFromHtml (pageScrape) —
    // LinkedIn's og:video is its /dms/image/ poster, and tryPageScrape hit the
    // same trap on the same page.
    const media = extractMediaFromHtml(html, canonical);
    if (!media || media.isStream) return null;

    // Share links (lnkd.in/…) redirect to their post URL; the author slug
    // only makes sense on it. The slug runs `name_hash-stuff-activity-…`,
    // so the readable name is everything before the first underscore.
    const author =
      /linkedin\.com\/posts\/([^/?#]+)/.exec(canonical)?.[1]?.split("_")[0] ||
      "LinkedIn";
    return {
      id: /activity-(\d+)/.exec(canonical)?.[1] || media.mediaUrl.slice(-32),
      title: media.title,
      url,
      thumbnail: media.thumbnail,
      duration: 0,
      author,
      description: "",
      downloadUrl: media.mediaUrl,
      isPhotoCarousel: false,
    };
  }

  /**
   * Pinterest, via the widget API its own embed script calls.
   *
   * Pin pages are a megabyte of client-rendered markup with the media nowhere
   * in it; this endpoint answers with the pin as JSON — video renditions when
   * it is a video pin, image sizes when it is not. Both are useful: an image
   * pin becomes a one-image gallery rather than a failure.
   */
  private async tryPinterestPin(url: string): Promise<VideoData | null> {
    // A pin.it short link carries no id of its own: follow it to the pin, the
    // way Facebook's share links are followed. Without this every pin.it link
    // skipped the one extractor that reads pins and relied on Cobalt alone.
    let pinUrl = url;
    if (!/\/pin\/\d+/.test(url)) {
      const hop = await this.followRedirect(url);
      pinUrl = hop.url;
      // Pinterest answered and it is not a pin: say what it is, and stop the
      // chain (Cobalt and the page scrape cost ~25-50s to find nothing).
      const verdict = hop.answered ? pinterestShortVerdict(pinUrl) : null;
      if (verdict) throw new EmptyPost(verdict);
      if (!/\/pin\/\d+/.test(pinUrl))
        console.warn(`pinterest: no pin, status ${hop.status ?? "none"}, landed ${linkShape(pinUrl)}`);
      if (hop.answered && /\/\/pin\.it\//i.test(url) && isPinterestHome(pinUrl))
        throw new PostNotFound(PINTEREST_SHORT_OPENS_HOME);
    }
    const id = /\/pin\/(\d+)/.exec(pinUrl)?.[1];
    if (!id) return null;

    const response = await http.get(
      `https://widgets.pinterest.com/v3/pidgets/pins/info/?pin_ids=${id}`,
      {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        timeout: 15000,
        validateStatus: () => true,
      },
    );
    if (response.status !== 200) {
      console.warn(`pinterest: the pin widget answered ${response.status}`);
      return null;
    }

    // The endpoint has answered with both shapes over its life; neither is
    // documented, so read both rather than betting on one.
    const pin = (response.data?.data?.[0] ?? response.data?.data?.pins?.[0]) as
      PinterestPin | undefined;
    if (!pin) return null;

    const video = bestPinterestVideo(pin);
    const image = bestPinterestImage(pin);
    if (!video && !image) return null;

    return {
      id,
      title: pinTitle(pin.description),
      url,
      thumbnail: image || "",
      duration: 0,
      author: pinText(pin.pinner?.full_name) || "Pinterest",
      description: pinText(pin.description),
      downloadUrl: video || "",
      images:
        !video && image
          ? [{ id: `${id}_0`, url: image, thumbnail: image }]
          : undefined,
      isPhotoCarousel: false,
    };
  }

  /**
   * Cobalt calls a pin "pinterest_<id>" and knows no author and no cover. About 8% of
   * video pins end there, because the widget lists nothing for them (37 people in the
   * 30 days to 2027-01-02). Pinterest's oEmbed has the title, the author and the cover.
   */
  private async withPinterestCard(
    result: VideoData | null,
  ): Promise<VideoData | null> {
    const id = /^pinterest_(\d+)/.exec(result?.title ?? "")?.[1];
    if (!result || !id) return result;
    try {
      const pin = encodeURIComponent(`https://www.pinterest.com/pin/${id}/`);
      const { data } = await http.get(
        `https://www.pinterest.com/oembed.json?url=${pin}`,
        {
          // Without a browser's name it answers a Cloudflare address 403.
          headers: { "User-Agent": this.userAgent, Accept: "application/json" },
          timeout: 6000,
        },
      );
      const cover = String(data?.thumbnail_url ?? "");
      return {
        ...result,
        title: pinTitle(data?.title),
        author: pinText(data?.author_name) || "Pinterest",
        // It names the 236 px copy; the pin page itself shows the 736 px one.
        thumbnail: cover.startsWith("https://i.pinimg.com/")
          ? cover.replace("/236x/", "/736x/")
          : result.thumbnail,
      };
    } catch {
      return result;
    }
  }

  /**
   * YouTube extraction, in order of reliability:
   *   1. yt-dlp — runs locally from a residential IP that YouTube doesn't
   *      bot-block, so it yields real video + audio downloads.
   *   2. Cobalt — login-free public instance; works when its server isn't
   *      currently bot-blocked. Sparse metadata, so title/author/thumbnail are
   *      enriched from YouTube's public oEmbed endpoint.
   *   3. Embed fallback — when no extractor can produce a stream (e.g. on a
   *      datacenter host), return the official embed so the video
   *      is still viewable.
   */
  private async downloadYouTube(url: string): Promise<VideoData> {
    const videoId = parseYouTubeId(url);
    // Normalise to a canonical watch URL — short/shorts/embed links confuse
    // some extractors, and oEmbed expects a standard watch URL.
    const canonical = videoId
      ? `https://www.youtube.com/watch?v=${videoId}`
      : url;

    // 1) yt-dlp — extracts from this process's IP. Run locally / self-hosted
    //    (residential IP), YouTube doesn't bot-block it, so it succeeds where
    //    the public datacenter instances fail, and unlike Innertube below it
    //    can mux, so it is the only path that yields full resolution.
    //    Unavailable on workerd (no Python, no ffmpeg), hence the guard — which
    //    also skips the oEmbed round-trip that only this branch needs.
    if (videoId && nativeMediaAvailable()) {
      const meta = await this.fetchYouTubeMeta(videoId, canonical);
      const viaYtDlp = await this.tryYtDlpYouTube(videoId, canonical, meta);
      if (viaYtDlp) return viaYtDlp;
    }

    // 2) Innertube — YouTube's own player API, which (unlike Cobalt) answers a
    //    datacenter IP, and carries its own title/author/thumbnail so no
    //    separate metadata fetch is needed. Capped at 360p for video; see
    //    youtubeInnertube.ts for why, and why ANDROID_VR specifically.
    //
    //    It can also answer with audio and no video, and increasingly does:
    //    ANDROID_VR (the only client publishing a muxed stream) is bot-blocked
    //    from here for most videos, and the IOS client that answers in its
    //    place is adaptive-only. That half-answer is worth keeping rather than
    //    discarding — the embed fallback at the bottom hands it to the visitor
    //    as an MP3 — and keeping it costs nothing, because it rode along on the
    //    player call we already made.
    const viaInnertube = videoId
      ? await tryYouTubeInnertube(videoId, canonical, this.mode)
      : null;
    if (viaInnertube?.downloadUrl) return viaInnertube;
    if (this.mode === "audio" && viaInnertube?.musicUrl) return viaInnertube;

    const meta = await this.fetchYouTubeMeta(videoId, canonical);

    const methods: Array<() => Promise<VideoData | null>> = [
      () => this.tryCobaltInstances(canonical),
    ];

    for (const method of methods) {
      try {
        const result = await method();
        if (result && result.downloadUrl) {
          // Reject dead/region-locked stream URLs — and anything that turns out
          // not to be a video at all — so the UI never shows a broken player.
          // Fall through to the next extractor instead.
          const probe = await this.probeStream(result.downloadUrl, {
            expect: "video",
          });
          if (probe.verdict !== "ok") {
            console.warn("YouTube candidate stream unusable, trying next...");
            continue;
          }
          result.sizeBytes ??= probe.sizeBytes;
          // YouTube never yields a photo gallery.
          result.isPhotoCarousel = false;
          result.images = undefined;
          // Prefer the richer oEmbed metadata over the extractor's guesses.
          if (meta.title) result.title = meta.title;
          if (meta.author) result.author = meta.author;
          if (meta.thumbnail) result.thumbnail = meta.thumbnail;
          if (videoId) result.id = videoId;
          return result;
        }
      } catch (e) {
        console.warn("YouTube method failed, trying next...", e);
      }
    }

    // No extractor could produce a downloadable VIDEO. That is now the common
    // case rather than the rare one: probed from a Cloudflare edge, ANDROID_VR
    // answers most videos `LOGIN_REQUIRED — "Sign in to confirm you're not a
    // bot"`, no other client publishes a muxed progressive stream at all, and
    // the public Cobalt instances answer `error.api.youtube.login`. Muxing the
    // adaptive tracks back together needs ffmpeg, which workerd cannot run, so
    // full video here genuinely needs yt-dlp on a residential IP.
    //
    // The audio is a different story: the IOS client still answers OK with
    // unsigned audio-only URLs for the same videos ANDROID_VR refuses, and step
    // 2 above already kept that half-answer. Handing it over turns a dead end
    // ("playable, not downloadable") into a finished MP3 — which for a music
    // video is usually what the visitor came for.
    if (videoId) {
      return {
        id: videoId,
        title: meta.title || viaInnertube?.title || "YouTube Video",
        url: canonical,
        thumbnail: meta.thumbnail || viaInnertube?.thumbnail || "",
        duration: viaInnertube?.duration ?? 0,
        author: meta.author || viaInnertube?.author || "YouTube",
        description: "",
        downloadUrl: "",
        // Surfaces as `audioUrl` in the payload (see handleDownload), so the
        // card shows a working MP3 button beside the embed.
        musicUrl: viaInnertube?.musicUrl,
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
      };
    }

    throw new Error(
      "Could not process this YouTube link. Please double-check the URL and try again.",
    );
  }

  /**
   * Facebook: try the login-free extractors in order of reliability.
   *   1. The public video plugin page (`/plugins/video.php`) ships the stream
   *      config for any public video without a login wall.
   *   2. Direct scraping of the watch/reel page JSON (`browser_native_*_url`).
   *   3. Cobalt instances as the community fallback.
   *
   * fb.watch and /share/ links are resolved to their canonical URL first.
   *
   * A photo link takes a fourth path of its own — see `tryFacebookPhoto` — and
   * a story takes none at all: Facebook serves those only to a logged-in
   * session, so the honest answer is the reason rather than four failed
   * attempts and a generic error.
   */
  private async downloadFacebook(url: string): Promise<VideoData> {
    if (isFacebookStory(url)) throw new Error(FACEBOOK_STORY);

    let resolvedUrl = url;
    if (
      url.includes("fb.watch") ||
      url.includes("/share/") ||
      url.includes("fb.com")
    ) {
      const hop = await this.followRedirect(trimFacebookShare(url));
      // A share link can lead to a story (via /login.php?next=…/stories/…,
      // unwrapped by followRedirect): name it, not "friends-only or deleted".
      if (hop.answered && isFacebookStory(hop.url)) {
        throw new Error(FACEBOOK_STORY);
      }
      // Only an answer Facebook gave counts: a timeout also leaves the link on
      // /share/, and that is not the post's fault.
      if (
        hop.answered &&
        isCrawlerOnlyShareLink(url) &&
        isWalledFacebookShare(hop.url)
      ) {
        throw new Error(FACEBOOK_SHARE_WALLED);
      }
      if (hop.answered && isFacebookProfile(hop.url)) {
        throw new Error(FACEBOOK_NOT_A_POST);
      }
      resolvedUrl = hop.url;
    }

    const post = facebookPostUrl(resolvedUrl);
    const viaPost = post ? [() => this.tryFacebookPost(post, url)] : [];
    const viaPlugin = () => this.tryFacebookPlugin(resolvedUrl, url);
    // tryFacebookScrape pulls the whole post page and scans it; it is skipped
    // where that cannot work. See htmlScrapingAvailable().
    const methods: Array<() => Promise<VideoData | null>> = [
      // The plugin always refuses a group permalink, so the post goes first there.
      ...(post.includes("/groups/") ? [...viaPost, viaPlugin] : [viaPlugin, ...viaPost]),
      ...(htmlScrapingAvailable()
        ? [() => this.tryFacebookScrape(resolvedUrl, url)]
        : []),
      () => this.tryCobaltInstances(resolvedUrl),
      // After every anonymous route, so a public reel never spends the session.
      () => this.tryFacebookSession(resolvedUrl, url),
      // Last, and only for a link that names a photo: every page here publishes
      // an `og:image`, so running this any earlier — or on any other link —
      // would answer a private *video* with its poster frame and call that a
      // success.
      () => this.tryFacebookPhoto(resolvedUrl, url),
    ];

    for (const method of methods) {
      try {
        const result = await method();
        if (result?.downloadUrl) {
          // A video answer is a video answer: whatever gallery an extractor
          // guessed at alongside it is dropped, as it always has been.
          result.isPhotoCarousel = false;
          result.images = undefined;
          return result;
        }
        if (result?.images?.length) return result;
      } catch (e) {
        console.warn("Facebook method failed, trying next...", e);
      }
    }

    if (this.facebookPostWalled || (await this.facebookReelGone(resolvedUrl)))
      throw new Error(FACEBOOK_SHARE_WALLED);

    throw landedFailure(
      "Could not download this Facebook video. The post may be private, age-restricted, or unavailable.",
      url,
      resolvedUrl,
    );
  }

  /**
   * Facebook answered the link crawler 200 with none of the post's tags, as it
   * does for every gated link (see isWalledFacebookShare); a public post always
   * carries them. Read only once every other route has refused the post.
   */
  private facebookPostWalled = false;

  /**
   * A video inside a post, in a public group or on a page. The plugin refuses the
   * permalink but serves the video behind it, and only the crawler's view names
   * that video. The file URLs on that page are for crawlers alone, so the id is
   * all it gives.
   */
  private async tryFacebookPost(
    postUrl: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    const { html, status } = await this.getCrawlerPage(postUrl);
    const videoId = facebookPostVideoId(html);
    if (!videoId) {
      this.facebookPostWalled = status === 200 && html !== "" && !/property=["']?og:/i.test(html);
      // What the page said, never which page: enough to tell a wall from a photo.
      const tags = FACEBOOK_VIDEO_TAGS.map((tag) => `${tag} ${linkShape(metaContent(html, tag)) ?? "none"}`);
      console.warn(
        `facebook post: no video named, status ${status}, ${html.length} chars, og:type ${metaContent(html, "og:type") || "none"}, ${tags.join(", ")}`,
      );
      return null;
    }
    // The two routes a direct link to that video has. Cobalt reads no permalink,
    // so it has to be given the video here.
    const videoUrl = `https://www.facebook.com/watch/?v=${videoId}`;
    const video =
      (await this.tryFacebookPlugin(videoUrl, originalUrl)) ??
      (await this.tryCobaltInstances(videoUrl).catch(() => null));
    if (!video) {
      console.warn("facebook post: the player and Cobalt both refused the video it names");
      return null;
    }
    const caption = metaContent(html, "og:description") || "";
    return {
      ...video,
      id: videoId,
      title: caption.replace(/\s+/g, " ").trim().slice(0, 100) || video.title,
      description: caption,
    };
  }

  /**
   * A Facebook photo, from the `og:image` its page publishes to link crawlers.
   *
   * Only ever tried for a link that names a photo (`/photo/?fbid=`,
   * `/<page>/photos/…`); see the call site. The crawler view is used because
   * the same page answers a browser with a client-rendered shell.
   */
  private async tryFacebookPhoto(
    resolvedUrl: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    if (
      !isFacebookPhotoLink(originalUrl) &&
      !isFacebookPhotoLink(resolvedUrl)
    ) {
      return null;
    }
    const response = await http.get(resolvedUrl, {
      headers: { "User-Agent": LINK_CRAWLER_AGENT, Accept: "text/html" },
      timeout: 15000,
      validateStatus: () => true,
    });
    const html = typeof response.data === "string" ? response.data : "";
    const image = metaContent(html, "og:image");
    if (!image) return null;

    const id = parseVideoId(originalUrl) || Date.now().toString();
    return {
      id,
      title: (metaContent(html, "og:title") || "Facebook Photo").slice(0, 100),
      url: originalUrl,
      thumbnail: image,
      duration: 0,
      author: "Facebook",
      description: metaContent(html, "og:description") || "",
      downloadUrl: "",
      isPhotoCarousel: true,
      images: [{ id: `${id}_0`, url: image, thumbnail: image }],
    };
  }

  /**
   * Instagram: resolve any share/short link to its canonical post URL, then
   * try several login-free extractors in order of reliability:
   *   1. Instagram's own web GraphQL endpoint (richest metadata, carousels)
   *   2. The public embed page (resilient for public single posts)
   *   3. Cobalt instances (last-resort community fallback)
   *
   * Instagram posts are mapped onto the same VideoData shape as everything
   * else: a single primary video goes in `downloadUrl`, while photos (and the
   * frames of a carousel) populate `images[]`. `isPhotoCarousel` is left false
   * on purpose — IG carousels are plain image sets, not music-backed TikTok
   * slideshows, so they should reuse the generic gallery, not the ffmpeg
   * slideshow renderer.
   */
  private async downloadInstagram(url: string): Promise<VideoData> {
    // Stories & highlights use a different (login-gated) endpoint than shortcode
    // posts — detect and route them out first. `/s/…` share links redirect to a
    // canonical /stories/highlights/… URL, so resolve those before parsing.
    // The code itself names the highlight, so most need no request at all.
    let story = parseInstagramStory(url);
    if (!story && url.includes("/s/")) {
      story = parseInstagramStory(await this.resolveRedirect(url));
    }
    if (story) return this.downloadInstagramStory(story, url);

    let resolvedUrl = url;
    let shareThrottled = false;
    if (url.includes("/share/") || url.includes("instagr.am")) {
      const landed = await this.resolveInstagramUrl(url);
      resolvedUrl = landed.url;
      shareThrottled = landed.throttled;
    }

    if (isInstagramSound(resolvedUrl)) throw new EmptyPost(INSTAGRAM_SOUND);

    const shortcode =
      parseInstagramShortcode(resolvedUrl) || parseInstagramShortcode(url);

    // The chain, ordered by what each surface answers:
    //   1. The embed page — first and alone, for a link that has not already
    //      named itself a video. Fast, login-free, no authenticated hit;
    //      resolves public posts and carousels (and bails rather than
    //      misrendering a video as a photo when its JSON doesn't parse).
    //      Verified 2026-08-15 from Cloudflare's own network against four
    //      famous public posts. A post Instagram will not serve logged-out
    //      returns the same "the link to this photo or video may be broken"
    //      shell as a deleted one, with `contextJSON: null` — that shell is NOT
    //      evidence the surface is gone, which is exactly the trap in
    //      lessons/2026-08-15-instagram-logged-out-wall.md. For a `/reel/` or
    //      `/tv/` link the embed is skipped instead of run first: it ships
    //      `is_video: true` with no `video_url` by design, and it proved so
    //      useless for reels that it once misrendered them as JPEGs
    //      (lessons/2026-09-06-the-tunnel-that-served-a-jpeg.md) — fetching 260
    //      KB to learn the URL's own shape again is cost without answer.
    //   2. Then the video-hunters, RACED rather than tried in turn — the shape
    //      TikTok already runs (see downloadTikTok), measured there before it
    //      was measured here. Sequentially they read, worst case, embed + a
    //      series of slow misses + Cobalt, and a visitor paid all of it; raced,
    //      the answer arrives with the fastest of the three:
    //      - the crawler view — the surface that answers the reels the embed
    //        will not (~700 KB, login-free, every visitor). It is also the one
    //        Instagram rate-limits (IG_CRAWLER_COOLDOWN_MS), so during a 429
    //        window it no-ops here without costing a doomed request.
    //      - the private media API — the only path that resolves what Instagram
    //        will not serve anonymously, and the only one the session buys
    //        anything on. No-ops (returns null, sends nothing) for an
    //        uncredentialed resolve.
    //      - Cobalt — the datacenter-reachable rescue. Instagram's own signed
    //        video CDN URLs are frequently refused with an HTTP 500/403 when
    //        re-fetched from a datacenter IP, even though
    //        extraction succeeded — so the /api/video proxy can't stream them
    //        and the player is dead. Cobalt re-extracts the clip and hands
    //        back a URL that DOES stream from any IP. It is also the one that
    //        answers a reel with the post's cover JPEG when its own extraction
    //        failed, which is why every stream below is type-checked.

    // Whether a still image can possibly be the right answer for this link.
    // `/reel/` and `/tv/` settle it before any request; for a `/p/` URL the
    // embed page's own `data-media-type` settles it, so this is refined as the
    // chain runs.
    let expectsVideo =
      instagramLinkIsVideo(url) || instagramLinkIsVideo(resolvedUrl);

    // One word per method, for the give-up line at the bottom.
    const outcomes: string[] = [];

    // What the judged methods park for the give-up path. Two facts survive a
    // fully-lost race: a video URL a method extracted but we could not confirm
    // reachable from HERE (returned anyway, per prior behavior), and a gallery
    // that arrived for a link that promised a video. Held in one mutable object
    // because runAndJudge is a closure — a bare `let` only a closure writes is
    // narrowed to `never` by the type checker.
    const held: {
      unverified: VideoData | null;
      stills: VideoData | null;
    } = { unverified: null, stills: null };

    // Who judged each method: the walk pulls the sequential loop's per-result
    // logic out so the SAME judgement (probe, catch, park, outcome word) runs
    // when the method is a racer — `firstResult` keeps the first VERIFIED
    // answer, and a judged null is just another loser.
    const runAndJudge = async (method: {
      name: string;
      run: () => Promise<VideoData | null>;
    }): Promise<VideoData | null> => {
      try {
        const result = await method.run();
        if (!result) {
          outcomes.push(`${method.name}:nothing`);
          return null;
        }
        // IG never uses the TikTok-style slideshow render path.
        result.isPhotoCarousel = false;

        if (result.downloadUrl) {
          // Confirm the stream actually serves bytes from THIS host, and that
          // those bytes are a video, before committing to it. Instagram's
          // signed CDN URLs often 500/403 when re-fetched from a datacenter IP
          // even though extraction worked — which renders a dead
          // player. And a Cobalt tunnel that failed to extract the clip streams
          // the cover JPEG perfectly happily, which is worse: it passes a
          // reachability check and downloads as a picture named .mp4.
          const probe = await this.probeStream(result.downloadUrl, {
            expect: "video",
          });
          if (probe.verdict === "ok") {
            result.sizeBytes ??= probe.sizeBytes;
            return result;
          }
          if (probe.verdict === "wrong-type") {
            // Not a maybe. Never hold it as a fallback.
            outcomes.push(`${method.name}:not-a-video`);
            return null;
          }
          held.unverified ??= result;
          outcomes.push(`${method.name}:unreachable`);
          return null;
        }

        if ((result.images?.length ?? 0) > 0) {
          if (!expectsVideo) return result;
          outcomes.push(`${method.name}:stills(${result.images?.length})`);
          held.stills ??= result;
          return null;
        }
        outcomes.push(`${method.name}:empty`);
        return null;
      } catch (e) {
        outcomes.push(
          `${method.name}:threw(${e instanceof Error ? e.message.slice(0, 40) : "?"})`,
        );
        return null;
      }
    };

    // Phase 1 — the embed, alone and only for a link that has not already
    // named itself a video: a /reel/ or /tv/ URL answers that question in its
    // own shape, and for reels the embed ships nothing extractable, so
    // fetching it pays 260 KB and a subrequest for an answer the URL already
    // carried. For a /p/ link it is still the cheap first answer, and the one
    // that tells the chain a photo-titled post is actually a video.
    if (!expectsVideo) {
      const embedResult = await runAndJudge({
        name: "embed",
        run: async () => {
          if (!shortcode) return null;
          const embed = await this.tryInstagramEmbed(shortcode, url);
          expectsVideo = expectsVideo || embed.isVideo;
          return embed.data;
        },
      });
      if (embedResult) return embedResult;
    }

    // Phase 2 — the video-hunters, raced rather than tried in turn, the shape
    // TikTok's resolver already runs (see downloadTikTok). Sequentially, a reel
    // landed on the crawler's 429 cooldown and failed whole, and a healthy reel
    // paid every upstream's silence before Cobalt was even asked; raced, the
    // answer arrives with whichever verifies first, and a rate-limited crawler
    // costs the window's no-op instead of the resolve.
    const racers: Array<{
      name: string;
      run: () => Promise<VideoData | null>;
    }> = [
      {
        name: "crawler",
        run: () =>
          shortcode && expectsVideo
            ? this.tryInstagramCrawlerView(shortcode, url)
            : Promise.resolve(null),
      },
      {
        name: "media-info",
        run: () =>
          shortcode
            ? this.tryInstagramMediaInfo(shortcode, url)
            : Promise.resolve(null),
      },
      { name: "cobalt", run: () => this.tryCobaltInstances(resolvedUrl) },
    ];
    const raced = await firstResult(
      racers.map((method) => () => runAndJudge(method)),
    );
    if (raced) return raced;

    // No method produced a verified-reachable stream. If we did extract a video
    // URL (just couldn't confirm it here), return it anyway — it may still play
    // for the client, and this is no worse than the prior behavior.
    if (held.unverified) {
      console.warn(
        `Instagram fell back to an unverified stream: ${outcomes.join(" ")}`,
      );
      return held.unverified;
    }
    // A gallery for a video link is the last thing tried, never the first: it
    // is the poster, and handing it over as though it were the clip is the
    // failure this whole chain was rebuilt to stop.
    //
    // One still is not a gallery, it is the cover. Read from production on
    // 2026-09-07, this is how the JPEG-for-a-reel bug came back wearing
    // different clothes: with the crawler view rate-limited (`crawler:nothing`
    // after a 429) and the embed carrying no video_url, Cobalt answered with
    // `images: [cover]` — which walks straight past the `expect: 'video'` probe
    // that guards a *tunnel*, because it never claims to be a stream at all.
    //
    // A `/reel/` link cannot be a carousel, so for a link whose shape names a
    // video a single image is always the poster and never the answer. Falling
    // through to the honest error below is better: "we are being rate-limited,
    // try again" is something a visitor can act on, and a picture named after
    // the reel they asked for is the complaint that started all of this.
    if (
      held.stills &&
      !stillsAreJustTheCover(expectsVideo, held.stills.images?.length ?? 0)
    ) {
      console.warn(
        `Instagram gave a reel its cover image: ${outcomes.join(" ")}`,
      );
      return held.stills;
    }
    if (held.stills) {
      console.warn(
        `Instagram refused a cover-only reel: ${outcomes.join(" ")}`,
      );
    }

    // Rate-limited rather than unavailable, and the two need different words:
    // this post is fine and will work in a few minutes, which is worth saying
    // instead of listing reasons ("private, deleted, region-locked") that are
    // all wrong and all alarming.
    // A 429 on the embed is the same news for a carousel, which never reaches
    // the crawler view.
    const embedThrottled = outcomes.some((o) => /^embed:threw\(.*code 429/.test(o));
    if (embedThrottled || (expectsVideo && instagramCrawlerCoolingDown())) {
      throw new Error(INSTAGRAM_THROTTLED);
    }

    // No post was ever named, so nothing below is known about it.
    if (!shortcode && url.includes("/share/")) {
      if (shareThrottled) throw landedFailure(INSTAGRAM_THROTTLED, url, resolvedUrl);
      throw landedFailure(INSTAGRAM_SHARE_UNREAD, url, resolvedUrl);
    }

    // A credentialed request whose session is locked reached here as if it were
    // anonymous. Say so, rather than describing this post as the unusual one:
    // for a grant holder every login-gated post fails until the lock clears.
    if (this.credentialed && instagramSessionLocked()) {
      throw new Error(
        "Could not download this Instagram post. It needs a logged-in Instagram account, and this downloader’s account has been asked by Instagram to verify itself — that has to be done before login-only posts work again. Public posts, reels and carousels are unaffected.",
      );
    }

    // Every login-free path failed. The most common cause now is a login-gated
    // post (Instagram serves these only to authenticated users); resolving them
    // requires a valid IG_SESSIONID. Surface that distinctly so the operator
    // knows whether to configure/refresh the cookie.
    if (!this.instagramSessionId) {
      if (/age.?restrict/i.test(this.instagramGated)) throw new Error(INSTAGRAM_POST_AGE_GATED);
      if (this.instagramGated) throw new Error(INSTAGRAM_POST_GATED);
      console.warn(
        this.instagramSessionConfigured
          ? "Instagram extraction failed on an anonymous request. A session IS configured; it is withheld by design from requests without the `ig` grant. Public posts resolve without it, so this is a post Instagram will not serve logged-out — not a missing secret."
          : "Instagram extraction failed and IG_SESSIONID is not set — login-gated posts require it.",
      );
      throw new Error(
        "Could not download this Instagram post. Public posts, reels and carousels work — this one is private, age- or region-restricted, or has been deleted, and Instagram serves those only to a logged-in account.",
      );
    }
    throw new Error(
      "Could not download Instagram content. The post may be private or unavailable, or the configured Instagram session (IG_SESSIONID) may have expired.",
    );
  }

  /**
   * Instagram story / highlight extractor. Stories are only served to
   * authenticated accounts, so this REQUIRES a configured IG_SESSIONID — without
   * it we surface a clear, specific message rather than a generic failure. With
   * a session it resolves the user's (or highlight's) reel via the private
   * reels_media API and returns the matching item's video or image.
   *
   * Best-effort: Instagram rotates these endpoints, and stories expire after
   * 24h, so failures degrade to an explanatory error.
   */
  private async downloadInstagramStory(
    story: { username?: string; storyPk?: string; highlightId?: string },
    originalUrl: string,
  ): Promise<VideoData> {
    if (this.credentialed && instagramSessionLocked()) {
      throw new Error(
        "Instagram has asked this downloader’s Instagram account to verify itself, so story and highlight downloads are paused until that is done. Public posts, reels and carousels are unaffected.",
      );
    }

    if (!this.instagramSessionId) {
      if (this.instagramSessionConfigured) {
        console.warn(
          "Instagram story requested anonymously. A session IS configured but never attaches to a request without the `ig` grant.",
        );
      }
      throw new Error(
        "This is an Instagram story/highlight — Instagram only serves these to a logged-in account, so downloading them needs a configured Instagram session (IG_SESSIONID). Public posts and reels work without one.",
      );
    }

    const { csrf } = await this.getInstagramTokens();
    const cookie = this.instagramCookieWith(csrf);
    const headers: Record<string, string> = {
      "User-Agent": this.userAgent,
      "X-IG-App-ID": this.instagramAppId,
      Accept: "*/*",
      Referer: "https://www.instagram.com/",
      Cookie: cookie,
    };

    // A /stories/<user>/<pk>/ link carries the item's OWN media id, so ask for
    // that item directly and skip resolving the account behind it. This is the
    // fast path and, more importantly, the reliable one: the username lookup
    // below answers 429 far more often than not, which is why story links
    // failed for a credentialed request while highlight links — which never
    // need a username — worked. See
    // lessons/2026-08-15-instagram-logged-out-wall.md.
    if (story.storyPk) {
      const direct = await this.instagramMediaItem(story.storyPk, headers);
      const parsed =
        direct &&
        storyItemToVideoData(
          direct,
          direct.user?.username || story.username || "instagram",
          originalUrl,
          story.storyPk,
        );
      if (parsed) return parsed;
    }

    // Resolve which reel to fetch: a highlight id directly, or the user id
    // behind a username.
    let reelId: string;
    if (story.highlightId) {
      reelId = `highlight:${story.highlightId}`;
    } else if (story.username) {
      const userId = await this.resolveInstagramUserId(story.username, headers);
      if (!userId) {
        throw new Error(
          "Could not resolve that Instagram account (it may be private, or the session has expired).",
        );
      }
      reelId = userId;
    } else {
      throw new Error("Unrecognised Instagram story link.");
    }

    const reels = await http.get(
      `https://www.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(
        reelId,
      )}`,
      { headers, timeout: 20000, validateStatus: () => true },
    );

    const reelMap = (reels.data?.reels ?? {}) as Record<string, IgReel>;
    const reel: IgReel | undefined =
      reelMap[reelId] ?? (Object.values(reelMap)[0] as IgReel | undefined);
    const items = (reel?.items ?? []) as IgStoryItem[];
    if (items.length === 0) {
      logInstagramRefusal("reels_media", reelId, reels);
      throw new Error(
        "No story items are available — the story may have expired (stories last 24 hours) or the account has none right now.",
      );
    }

    // Prefer the exact item the link points at; otherwise take the first.
    const item =
      (story.storyPk &&
        items.find(
          (it) =>
            String(it.pk) === story.storyPk ||
            String(it.id ?? "").startsWith(story.storyPk as string),
        )) ||
      items[0];

    const parsed = storyItemToVideoData(
      item,
      reel?.user?.username || story.username || "instagram",
      originalUrl,
      story.storyPk,
    );
    if (parsed) return parsed;
    throw new Error("Could not extract media from that story item.");
  }

  /**
   * The numeric user id behind a username, via the same blended search the web
   * client's search box calls.
   *
   * NOT `web_profile_info`: that is the obvious endpoint and it rate-limits to
   * 429 under any real use, taking the whole story path down with it. Search
   * matches on substrings, so only an exact username counts — otherwise
   * `/stories/nasa/…` could resolve to `nasa_fanpage`.
   */
  private async resolveInstagramUserId(
    username: string,
    headers: Record<string, string>,
  ): Promise<string> {
    const response = await http.get(
      `https://www.instagram.com/api/v1/web/search/topsearch/?context=blended&query=${encodeURIComponent(
        username,
      )}`,
      { headers, timeout: 15000, validateStatus: () => true },
    );
    const users = response.data?.users;
    if (!Array.isArray(users)) return "";
    const wanted = username.toLowerCase();
    for (const entry of users) {
      const user = entry?.user;
      if (String(user?.username ?? "").toLowerCase() === wanted) {
        return String(user?.pk ?? "");
      }
    }
    return "";
  }

  /**
   * Checks whether a video URL uses a browser-compatible codec.
   * TikTok's HDplay sometimes uses bvc2 (ByteDance proprietary codec) which browsers cannot render.
   * In that case we fall back to the standard play URL (H.264/avc1).
   */
  private async checkVideoCodecCompatible(url: string): Promise<boolean> {
    try {
      const referer = codecProbeReferer(url);
      const response = await http.get(url, {
        headers: {
          Range: "bytes=0-65535",
          "User-Agent": this.userAgent,
          ...(referer ? { Referer: referer } : {}),
        },
        responseType: "arraybuffer",
        // Short on purpose: this probe sits between the visitor and their
        // result, and its own failure path is "assume the codec is fine". A
        // slow CDN is therefore worth abandoning rather than waiting out —
        // measured, the probe answers in 0.2–1.4s when it answers at all.
        timeout: 2500,
        maxRedirects: 5,
      });
      const bytes = Buffer.from(response.data as ArrayBuffer);
      return this.supportedVideoCodecs.some((codec) =>
        bytes.includes(Buffer.from(codec)),
      );
    } catch {
      // If the check fails we optimistically assume the codec is fine
      return true;
    }
  }

  /**
   * Confirms a candidate stream URL actually serves bytes before we hand it to
   * the client. Public Cobalt/Piped instances sometimes return dead or
   * region-locked URLs (e.g. an LBRY mirror that 401s); worse, a Cobalt
   * instance that failed to extract a video still answers its tunnel with
   * `200 Content-Length: 0` — a status check alone passes that empty tunnel
   * through and the user ends up downloading a 0 KB file.
   *
   * So we require the probe to actually yield bytes. We stream the response and
   * read only the FIRST chunk (then tear the connection down) — confirming the
   * stream is live without buffering the whole file. (Cobalt tunnels ignore the
   * Range header and would otherwise stream the entire video into memory here,
   * and then again when the client fetches it for real.)
   *
   * `rejectHtml` additionally refuses a response that is a web page. Bytes are
   * the right test for a tunnel (which declares no useful type), but a URL
   * scraped off a page can be answered with an error page, and an error page
   * has bytes too.
   *
   * `expect: 'video'` refuses a response that is a *picture*. That is not
   * hypothetical tidiness: a public Cobalt instance that cannot extract a reel
   * still answers `status: "tunnel"` and streams the post's cover JPEG, and
   * "does it serve bytes" says yes to a JPEG. `/api/video` then labels it
   * `video/mp4`, so the visitor downloads an image named `.mp4` — pasting a
   * video link and getting a picture. See
   * lessons/2026-09-06-the-tunnel-that-served-a-jpeg.md.
   *
   * The verdict is three-valued on purpose. "Unreachable" is a maybe — the
   * caller keeps such a result as a last resort, because a URL this host
   * cannot fetch may still play for the visitor. "Wrong type" is a no: those
   * bytes are not the media that was asked for, and holding them as a fallback
   * is how the JPEG shipped.
   */
  /**
   * Cobalt's answer, kept only when the file behind it has bytes. Its tunnel is
   * a promise: a Dailymotion one answered 200 with Content-Length 0, and that
   * empty file was saved and counted as a download (2026-11-30). One instance's
   * empty tunnel says nothing about the next one's, so the rest are still asked.
   */
  private async tryStreamingCobalt(url: string): Promise<VideoData | null> {
    return this.tryCobaltInstances(url, async (result) => {
      const stream = result.downloadUrl || result.musicUrl;
      // Only a tunnel: a plain CDN link that refuses us may still serve the visitor.
      if (!result.tunnel || !stream || result.isPhotoCarousel) return true;
      const probe = await this.probeStream(
        stream,
        result.downloadUrl ? { expect: "video" } : undefined,
      );
      if (probe.verdict !== "ok") return false;
      result.sizeBytes ??= probe.sizeBytes;
      return true;
    });
  }

  private async probeStream(
    url: string,
    opts?: { rejectHtml?: boolean; expect?: "video"; pageReferer?: string },
  ): Promise<StreamProbe> {
    // Native fetch rather than axios: axios's `responseType: 'stream'` hands
    // back a Node Readable, which its fetch adapter cannot produce and which
    // does not exist on workerd. A web ReadableStream works identically on both
    // runtimes, and reading one chunk from it costs no meaningful CPU.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12000);
    try {
      const referer = getMediaReferer(url) || opts?.pageReferer || "";
      const headers: Record<string, string> = {
        Range: "bytes=0-1024",
        "User-Agent": this.userAgent,
      };
      if (referer) headers.Referer = referer;

      const response = await fetchWithNodeFallback(url, {
        headers,
        redirect: "follow",
        signal: abort.signal,
      });

      const statusOk = response.status === 200 || response.status === 206;
      const contentType = (
        response.headers.get("content-type") ?? ""
      ).toLowerCase();
      const isPage = contentType.includes("text/html");
      // An explicit Content-Length: 0 is the empty-tunnel signature — reject early.
      if (!statusOk || response.headers.get("content-length") === "0") {
        await response.body?.cancel();
        return { verdict: "unreachable", status: response.status };
      }
      if (
        (opts?.rejectHtml && isPage) ||
        (opts?.expect === "video" &&
          (isPage || contentType.startsWith("image/")))
      ) {
        await response.body?.cancel();
        return { verdict: "wrong-type" };
      }
      const sizeBytes = totalStreamBytes(response);
      if (!response.body) {
        return { verdict: "unreachable", status: response.status };
      }

      // Reachable on the first non-empty chunk; unreachable if the body ends
      // empty, errors, or stalls. One chunk is enough — the rest of the file is
      // never pulled, and cancelling tears the connection down so the upstream
      // stops sending. The chunk is also the only honest answer about *what*
      // this is: a tunnel declares no content type, so the bytes have to say.
      const reader = response.body.getReader();
      try {
        const { value, done } = await reader.read();
        if (done || (value?.byteLength ?? 0) === 0) {
          return { verdict: "unreachable", status: response.status };
        }
        if (opts?.expect === "video" && looksLikeImageBytes(value)) {
          return { verdict: "wrong-type" };
        }
        return { verdict: "ok", sizeBytes };
      } finally {
        await reader.cancel().catch(() => {});
      }
    } catch {
      return { verdict: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  private async downloadTikTok(url: string): Promise<VideoData> {
    const videoId = parseVideoId(url);
    if (!videoId) {
      throw new Error("Could not extract video ID from URL");
    }

    // tikwm and Cobalt are raced, not tried in turn.
    //   - tikwm gives the richest result (carousels, music, a non-IP-bound URL)
    //     when reachable, but it now queues every request: measured 2026-08-14,
    //     13.2s wall for one post against 2.1s of its own `processed_time`.
    //   - Cobalt *tunnels* the media through its own server, so the URL it
    //     returns isn't bound to TikTok's signed CDN session and plays from any
    //     IP (the raw playAddr that snaptik/direct-scrape hand back 403s when
    //     re-fetched from a different host — which is why TikTok broke on
    //     a datacenter host). Measured 8.3s for the same post.
    //
    // In sequence that was ~16s of cold resolve, because the visitor paid
    // tikwm's queue in full before Cobalt was even asked. Raced, the answer
    // arrives with the faster of the two, and tikwm still wins whenever it is
    // the faster — which is the only condition under which its richer payload
    // was worth waiting for.
    const raced = await firstResult([
      () => this.tryTikwmMethod(url),
      () => this.tryTikTokCobalt(url),
    ]);
    if (raced) return raced;

    // Everything below is a fallback for when both of those miss, and stays
    // sequential: each is either free (yt-dlp, absent on workerd) or expensive
    // and unlikely (the public scrapers).
    //   - yt-dlp — fast + reliable locally (residential IP), unavailable on
    //     workerd, where it returns null.
    //   - the remaining public scrapers as last resorts (snaptik ships
    //     obfuscated JS, ssstik needs a rotating token). Skipped where page
    //     scraping cannot work — see htmlScrapingAvailable() — because they are
    //     the expensive half of this list and, on a datacenter IP, the half
    //     that always misses.
    const methods = [
      () => this.tryYtDlpTikTok(url),
      ...(htmlScrapingAvailable()
        ? [
            () => this.trySnaptikMethod(url),
            () => this.trySSSMethod(url),
            () => this.tryDirectTikTokScraping(url),
          ]
        : []),
    ];

    for (const method of methods) {
      try {
        const result = await method();
        if (result) {
          console.log("Successfully downloaded video using method");
          return result;
        }
      } catch (error) {
        console.warn("Method failed, trying next...", error);
        continue;
      }
    }

    // A short link both could not read: follow it ourselves. Most are retired
    // codes, which TikTok answers with a redirect to its home page.
    if (isTikTokShortLink(url)) {
      const target = await this.resolveRedirect(url);
      if (target !== url) {
        if (/\/(?:video|photo)\/\d+/.test(target))
          return this.downloadVideo(target, true);
        if (isTikTokNonPost(target)) throw new EmptyPost(TIKTOK_NOT_A_POST);
        throw new Error(TIKTOK_LINK_RETIRED);
      }
    }

    if (await this.tiktokPostGone(url)) throw new Error(TIKTOK_POST_GONE);
    if (this.cobaltPostClosed) throw new Error(this.cobaltPostClosed);

    throw new Error(
      "All download methods failed. TikTok might be blocking requests or the video is private.",
    );
  }

  /**
   * True only when Threads answered a share link without naming its post WHILE
   * a known-good share link still redirects. Without the control, a Threads
   * that blocks the crawler would read as "deleted" for every link.
   */
  private async threadsShareGone(hop: {
    url: string;
    answered: boolean;
  }): Promise<boolean> {
    // A dead code stays where it is, or lands on the home page with an error (#173).
    const lost = (landed: string) =>
      isThreadsShareLink(landed) || /\bthreads\.(?:com|net)\/\?error/i.test(landed);
    if (!hop.answered || !lost(hop.url)) return false;
    const control = await this.followRedirect(THREADS_SHARE_CONTROL);
    return control.answered && !lost(control.url);
  }

  /**
   * True only when TikTok's preview page shows nothing for this post WHILE it
   * shows a known-good control post. Without the control, a blocked or
   * rate-limited crawler would read as "removed" for every link.
   */
  private async tiktokPostGone(url: string): Promise<boolean> {
    // A link that names no post (a short code that would not expand) has no
    // preview of its own to judge.
    if (!/tiktok\.com\/@[^/]+\/(?:video|photo)\/\d+/i.test(url)) return false;
    return this.previewGone(url, TIKTOK_PREVIEW_CONTROL, tiktokPreviewIsLive);
  }

  /** The same verdict for a Facebook reel, the one shape it was measured on. */
  private async facebookReelGone(url: string): Promise<boolean> {
    if (!/facebook\.com\/reel\/\d+/i.test(url)) return false;
    return this.previewGone(url, FACEBOOK_REEL_CONTROL, facebookReelIsLive);
  }

  /** The link crawler's page is empty for this post WHILE the control's is not. */
  private async previewGone(
    url: string,
    controlUrl: string,
    isLive: (html: unknown) => boolean,
  ): Promise<boolean> {
    const preview = async (
      target: string,
    ): Promise<{ live: boolean | null; title: string }> => {
      try {
        const response = await http.get(target, {
          headers: {
            "User-Agent": LINK_CRAWLER_AGENT,
            "Accept-Language": "en-US,en;q=0.9",
          },
          timeout: 4000,
        });
        const html = response.data;
        const title =
          typeof html === "string" ? pageTitle(html)?.slice(0, 100) : undefined;
        return { live: isLive(html), title: title ?? "(no title)" };
      } catch (e) {
        return { live: null, title: `threw ${e instanceof Error ? e.message.slice(0, 40) : "?"}` };
      }
    };
    const [target, control] = await Promise.all([
      preview(url),
      preview(controlUrl),
    ]);
    if (target.live === false && control.live === true) return true;
    // The quiet branch, named: a dead control or a retitled preview silences
    // every verdict at once (issue #70 reopened with none since 2026-11-30).
    if (control.live !== true) {
      console.warn(
        `preview verdict: control not live (${controlUrl.slice(0, 60)})`,
        `control "${control.title}"`,
        `target "${target.title}"`,
      );
    }
    return false;
  }

  /**
   * yt-dlp TikTok path. Used as the reliable fallback when the public scraper
   * services fail. Probes availability/reachability via a quick info fetch
   * (which also yields title/author/thumbnail/duration); on success returns a
   * result whose video/audio point at the same-origin /api/tiktok streaming
   * endpoint, which lets yt-dlp do the actual fetch server-side (TikTok's CDN
   * URLs are signed against the extracting session and can't be replayed by the
   * plain media proxy). Returns null when yt-dlp is unavailable or
   * the video can't be reached here, so the next method gets a turn.
   */
  private async tryYtDlpTikTok(url: string): Promise<VideoData | null> {
    const info = await ytdlpInfo(url);
    if (!info) return null;

    const encoded = encodeURIComponent(url);
    return {
      id: parseVideoId(url) || Date.now().toString(),
      title: info.title || "TikTok Video",
      url,
      thumbnail: info.thumbnail || "",
      duration: Math.round(info.duration || 0),
      author: info.uploader || "Unknown",
      description: info.title || "",
      downloadUrl: `/api/tiktok?url=${encoded}&kind=video`,
      musicUrl: `/api/tiktok?url=${encoded}&kind=audio`,
      isPhotoCarousel: false,
    };
  }

  /**
   * TikTok via Cobalt — the reliable path on datacenter hosts. Cobalt
   * tunnels the media through its own server, so the returned URL plays from any
   * IP, unlike TikTok's signed CDN URLs (which 403 when re-fetched elsewhere).
   * The tunnel serves browser-friendly H.264 with range support, so it drives
   * both the preview and the download through the existing /api/video proxy.
   *
   * Cobalt's metadata is sparse (it only names the file `tiktok_<author>_<id>`),
   * so title/author/thumbnail are enriched from TikTok's public oembed endpoint.
   */
  private async tryTikTokCobalt(url: string): Promise<VideoData | null> {
    // co.otomir23.me hands back a dead tunnel about one resolve in six
    // (measured 2026-11-19: 500 after 6.35 s on the first read), and asking
    // again gets a fresh one that streams at once. So another resolve starts
    // the moment a tunnel fails, or once it has stalled past the hedge;
    // whichever streams first wins. Only a tunnel that came back and did not
    // stream earns the retry: a link Cobalt has nothing for costs one call.
    // Dead tunnels are independent (about one in five), so up to
    // TIKTOK_TUNNEL_ATTEMPTS are staggered: each starts when the one before it
    // fails or stalls past the hedge, and none starts once any has streamed.
    let settled = false;
    const attempt = async () => {
      if (settled) return null;
      const result = await this.tryTikTokCobaltOnce(url);
      if (result === "nothing") {
        settled = true;
        return null;
      }
      if (result) settled = true;
      return result;
    };
    const attempts = [attempt()];
    for (let i = 1; i < TIKTOK_TUNNEL_ATTEMPTS; i++) {
      const previous = attempts[i - 1];
      const hedge = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), TIKTOK_TUNNEL_HEDGE_MS),
      );
      attempts.push(Promise.race([previous, hedge]).then(() => attempt()));
    }
    return firstResult(attempts.map((p) => () => p));
  }

  /** One Cobalt resolve whose tunnel has been seen to stream, or why not. */
  private async tryTikTokCobaltOnce(
    url: string,
  ): Promise<VideoData | null | "nothing"> {
    const result = await this.tryCobaltInstances(url);
    if (!result) return "nothing";

    // Recover author + numeric id from Cobalt's `tiktok_<author>_<id>` filename
    // (the title is that filename minus extension). Falls back to the URL.
    const fnMatch = result.title.match(/^tiktok_(.+)_(\d+)$/);
    const fnAuthor = fnMatch?.[1];
    const videoId = fnMatch?.[2] || parseVideoId(url) || result.id;
    result.id = videoId;
    const canonical = fnAuthor
      ? `https://www.tiktok.com/@${fnAuthor}/video/${videoId}`
      : url;

    // A tunnel is a promise, not a file: Cobalt says "tunnel" at once and only
    // asks TikTok when the tunnel is read. On 2026-11-19 one answered 500 after
    // 6.4 s on every read while still winning the race above in a fraction of a
    // second, and the resolve cache served it for its whole TTL. Reading the
    // first bytes here turns a dead tunnel into "no answer", and nothing that
    // does not play is ever cached. The oembed lookup runs alongside the read
    // rather than after it; neither needs the other.
    const stream = result.downloadUrl || result.musicUrl;
    const needsProbe = Boolean(stream) && !result.isPhotoCarousel;
    // The title is nice to have; the file is the answer. oembed gets the
    // probe's time plus TIKTOK_META_GRACE_MS and the filename stands in after
    // that (measured: TikTok success p50 2.8 s with this lookup awaited).
    const metaLookup = this.fetchTikTokMeta(canonical);
    const probe = needsProbe
      ? await this.probeStream(
          stream!,
          result.downloadUrl ? { expect: "video" } : undefined,
        )
      : null;
    if (probe) {
      if (probe.verdict !== "ok") return null;
      result.sizeBytes ??= probe.sizeBytes;
    }
    const meta = await settleWithin(metaLookup, TIKTOK_META_GRACE_MS, {});

    if (meta.title) result.title = meta.title;
    else if (fnAuthor) result.title = `TikTok by @${fnAuthor}`;
    if (meta.author) result.author = meta.author;
    else if (fnAuthor) result.author = fnAuthor;
    if (meta.thumbnail) result.thumbnail = meta.thumbnail;

    return result;
  }

  /**
   * TikTok title/author/thumbnail from the public oembed endpoint (no login or
   * key required). Best-effort — returns an empty object on any failure so the
   * caller keeps whatever metadata it already had.
   */
  private async fetchTikTokMeta(
    url: string,
  ): Promise<{ title?: string; author?: string; thumbnail?: string }> {
    try {
      const response = await http.get(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
        {
          headers: { "User-Agent": this.userAgent, Accept: "application/json" },
          timeout: 3000,
        },
      );
      return {
        title: response.data?.title,
        author: response.data?.author_name,
        thumbnail: response.data?.thumbnail_url,
      };
    } catch {
      return {};
    }
  }

  // Try every cobalt instance in order.
  private async tryCobaltInstances(
    url: string,
    accept?: (result: VideoData) => Promise<boolean>,
  ): Promise<VideoData | null> {
    // The MP3 fallback's inner resolve arrives here already knowing Cobalt
    // missed this URL — see skipCobalt.
    if (this.skipCobalt) return null;
    const missKey = `${this.mode}|${this.videoQuality}|${url}`;
    const missed = cobaltMiss.get(missKey);
    if (missed && missed.until > Date.now()) {
      this.cobaltPostClosed ||= missed.postClosed;
      console.warn(
        "cobalt: skipped, every instance refused this link moments ago",
      );
      return null;
    }
    const errors: string[] = [];
    let refusals = 0;
    // A self-hosted resolver that self-registers its (possibly rotating) URL is
    // discovered at request time and appended after the static list — so it's
    // reached even when its public URL has changed and no env was updated. Deduped
    // against the configured instances so a stable URL isn't tried twice.
    const discovered = await discoverResolverBase();
    const configured = new Set(
      this.cobaltInstances.map((i) => i.replace(/\/$/, "")),
    );
    const all =
      discovered && !configured.has(discovered.replace(/\/$/, ""))
        ? [...this.cobaltInstances, discovered]
        : this.cobaltInstances;

    // A public instance refuses a host outside cobalt's service list with a
    // 400, and that refusal costs the same handshake as an answer. Ours are
    // generic, so they stay in the list whatever the host is.
    const publicInstances = new Set(
      Downloader.publicCobaltInstances.map(cobaltKey),
    );
    const eligible = publicCobaltServes(url)
      ? all
      : all.filter((instance) => !publicInstances.has(cobaltKey(instance)));
    if (eligible.length === 0) return null;

    // Skip an instance that failed transiently a moment ago — but only while
    // another one is left to try. If every instance is cooling down, they are
    // all tried again rather than failing the resolve on the strength of a
    // memo.
    const now = Date.now();
    const ready = eligible.filter(
      (instance) => (cobaltCooldown.get(cobaltKey(instance)) ?? 0) <= now,
    );
    const instances = ready.length > 0 ? ready : eligible;
    // Prefer an instance that *tunnels* over one that hands back a raw CDN
    // redirect. Both are usable, but only a tunnel streams from any IP with
    // Content-Disposition set, which lets the browser pull the file straight
    // from the instance — a redirect has to be re-streamed through our own
    // proxy for referer/content-type, putting every byte of the download on our
    // host. So a redirect is held as a fallback and the remaining instances are
    // still tried; it is only used if nothing tunnels.
    // Only a raw-CDN redirect is deferred, identified by `tunnel === false`.
    // That flag is set explicitly on the tunnel/redirect branch alone, so a
    // `picker` result (photo carousel) leaves it undefined and is returned
    // immediately like any other terminal answer.
    let redirectFallback: VideoData | null = null;
    for (const instance of instances) {
      try {
        const result = await this.tryCobaltInstance(instance, url);
        if (!result) continue;
        if (result.tunnel === false) {
          redirectFallback ??= result;
          continue;
        }
        if (accept && !(await accept(result))) {
          errors.push(`${instance}: the tunnel does not stream`);
          continue;
        }
        return result;
      } catch (e) {
        // Only a transient failure earns a cooldown. A 400 is about the URL,
        // not the instance, and benching a healthy instance over one
        // unsupported link would cost the next request its best source.
        if (isTransientError(e)) {
          cobaltCooldown.set(
            cobaltKey(instance),
            Date.now() + COBALT_COOLDOWN_MS,
          );
        }
        const code = cobaltErrorCode(e);
        if (isLinkRefusal(code)) refusals++;
        this.cobaltPostClosed ||= COBALT_POST_VERDICTS.get(code ?? "") ?? "";
        errors.push(`${instance}: ${e}`);
      }
    }
    if (redirectFallback) return redirectFallback;
    if (refusals > 0 && refusals === instances.length) {
      cobaltMiss.set(missKey, {
        until: Date.now() + COBALT_MISS_MS,
        postClosed: this.cobaltPostClosed,
      });
      this.cobaltRefusedAll = true;
    }
    console.warn("All cobalt instances failed:", errors);
    return null;
  }

  private async tryCobaltInstance(
    baseUrl: string,
    url: string,
  ): Promise<VideoData | null> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    // When the (self-hosted) instance requires auth, forward the key so only
    // this app can use it. No-op for the open public instance.
    if (process.env.COBALT_API_KEY) {
      headers.Authorization = `Api-Key ${process.env.COBALT_API_KEY}`;
    }

    // Audio mode asks Cobalt for an audio-only MP3 tunnel (the "→ MP3" flow);
    // otherwise a normal video tunnel at the preferred quality.
    const body =
      this.mode === "audio"
        ? {
            url,
            downloadMode: "audio",
            audioFormat: "mp3",
            filenameStyle: "basic",
          }
        : {
            url,
            videoQuality: this.videoQuality === "sd" ? "480" : "max",
            filenameStyle: "basic",
          };

    // Retry transient failures (429 / 5xx / cold-start timeouts) before giving
    // up on this instance and moving to the next.
    const response = await withRetry(
      () => http.post(baseUrl, body, { headers, timeout: COBALT_TIMEOUT_MS }),
      { retries: 2, isRetryable: isRetryableCobaltFailure },
    ).catch((e: unknown) => {
      // Cobalt explains a 400 in its body; without this the log only ever
      // said "status code 400", which is how a month of Instagram refusals
      // went unread.
      const code = cobaltErrorCode(e);
      if (code && e instanceof Error) e.message += ` (${code})`;
      throw e;
    });

    const data = response.data;

    if (data.status === "error") {
      // Carries a response so isTransientError reads it as a refusal, not a
      // network failure that earns the instance a cooldown.
      throw Object.assign(
        new Error(
          `Cobalt error: ${data.error?.code ?? JSON.stringify(data.error)}`,
        ),
        { cobaltCode: data.error?.code, response: { status: 400, data } },
      );
    }

    if (data.status === "tunnel" || data.status === "redirect") {
      const isAudio = this.mode === "audio";
      const kind = cobaltMediaKind(data.filename);
      const common = {
        id: Date.now().toString(),
        title: data.filename?.replace(/\.[^.]+$/, "") || "Social Media Video",
        url,
        duration: 0,
        author: "Unknown",
        description: "",
        isPhotoCarousel: false,
      };

      // A tunnel carrying a PICTURE. Cobalt answers `tunnel` whether it
      // extracted the clip or gave up and fell back to the post's cover, so
      // this is the difference between a video and a still — and it used to be
      // read as a video, which is how a reel came out of /api/video as a JPEG
      // named .mp4. Returned as an image so a genuine single-photo post still
      // resolves; the caller decides whether a still answers the link it was
      // given. See lessons/2026-09-06-the-tunnel-that-served-a-jpeg.md.
      if (kind === "image") {
        return {
          ...common,
          thumbnail: data.url,
          downloadUrl: "",
          images: [
            { id: `${common.id}_0`, url: data.url, thumbnail: data.url },
          ],
        };
      }

      return {
        ...common,
        thumbnail: "",
        // In audio mode the tunnel is an MP3 — hand it back as the music track
        // (no video), so the API serves it through the audio path.
        downloadUrl: isAudio ? "" : data.url,
        ...(isAudio ? { musicUrl: data.url } : {}),
        // A tunnel streams from any IP with Content-Disposition: attachment, so
        // the browser can download it directly (bypassing our proxy). A
        // `redirect` is a raw CDN URL — do NOT mark it direct-safe.
        tunnel: data.status === "tunnel",
      };
    }

    if (data.status === "picker") {
      const items = (data.picker ?? []) as Array<{
        type: string;
        url: string;
        thumb?: string;
      }>;
      const videos = items.filter((p) => p.type === "video");

      // Every item, in the order the post publishes them, each labelled with
      // what it is. Two things used to be lost here: a `gif` item was dropped
      // on the floor, and the second and later VIDEOS of a carousel were
      // dropped too — a post of three clips handed back one. The gallery can
      // carry a video now, so it carries all of them.
      const gallery: ImageData[] = items.map((item, i) => ({
        id: `item_${i}`,
        url: item.url,
        thumbnail: item.thumb || item.url,
        kind: item.type === "video" ? "video" : "image",
      }));

      return {
        id: Date.now().toString(),
        title: data.filename?.replace(/\.[^.]+$/, "") || "Social Media Content",
        url,
        thumbnail: items[0]?.thumb || "",
        duration: 0,
        author: "Unknown",
        description: "",
        // The first VIDEO, or nothing. Never `items[0]`: on an all-photo picker
        // that handed a JPEG back as the primary stream, which /api/video then
        // labelled video/mp4.
        downloadUrl: videos[0]?.url ?? "",
        images: gallery.length > 0 ? gallery : undefined,
        // Only a set that is entirely photos is a slideshow — that flag routes
        // to the ffmpeg renderer, which has nothing to do with a clip.
        isPhotoCarousel: gallery.length > 0 && videos.length === 0,
      };
    }

    console.warn("Cobalt unexpected status:", data.status, data);
    return null;
  }

  // Twitter/X: use vxtwitter API (open source, no auth required)
  private async tryVxTwitterMethod(url: string): Promise<VideoData | null> {
    // Extract username and tweet ID from URL
    const post = tweetPath(url);
    if (!post) throw new Error("Could not parse Twitter URL");
    const { username, tweetId } = post;

    const response = await http.get(
      `https://api.vxtwitter.com/${username}/status/${tweetId}`,
      {
        headers: {
          "User-Agent": "SocialMediaDownloader/1.0",
          Accept: "application/json",
        },
        timeout: 20000,
      },
    );

    const data = response.data;
    // "Failed to scan your link" comes back as an HTML page, not a post: that
    // says nothing about the post, so it is no answer rather than "no media".
    if (!data || typeof data !== "object") return null;

    // Find best video media
    const mediaItems = (data.media_extended ?? data.media ?? []) as Array<{
      type: string;
      url: string;
      thumbnail_url?: string;
      altText?: string;
    }>;

    const isVideo = (m: { type: string }) =>
      m.type === "video" || m.type === "gif";
    const videoItem = mediaItems.find(isVideo);
    const photoItems = mediaItems.filter((m) => m.type === "image");

    if (!videoItem && photoItems.length === 0) {
      throw new Error(TWEET_HAS_NO_MEDIA);
    }

    const downloadUrl = videoItem?.url || "";
    // Every attachment, in the order the tweet shows them. A tweet can carry
    // four clips, and the gallery used to be built from the photos alone — so
    // the first clip became `downloadUrl` and the other three were dropped with
    // nothing anywhere saying so. Same defect as the Instagram carousel; the
    // gallery carries video now, so it carries all of it.
    const images: ImageData[] = mediaItems
      .filter((m) => isVideo(m) || m.type === "image")
      .map((item, i) => ({
        id: `tw_media_${i}`,
        url: item.url,
        thumbnail: item.thumbnail_url || item.url,
        kind: isVideo(item) ? ("video" as const) : ("image" as const),
      }));
    // One clip on its own is not a gallery — it is the tweet, and
    // `downloadUrl` already carries it.
    const gallery =
      images.length === 1 && images[0].kind === "video" ? [] : images;

    return {
      id: tweetId,
      title: tweetTitle(data.text, data.user_screen_name || username),
      url,
      thumbnail: videoItem?.thumbnail_url || photoItems[0]?.url || "",
      duration: 0,
      author: data.user_name || username,
      description: data.text || "",
      downloadUrl,
      images: gallery.length > 0 ? gallery : undefined,
      isPhotoCarousel: photoItems.length > 0 && !videoItem,
    };
  }

  // Twitter/X second opinion: FxTwitter's API, same post, different host.
  private async tryFxTwitterMethod(url: string): Promise<VideoData | null> {
    const post = tweetPath(url);
    if (!post) throw new Error("Could not parse Twitter URL");
    const { username, tweetId } = post;

    const response = await http.get(
      `https://api.fxtwitter.com/${username}/status/${tweetId}`,
      {
        headers: {
          "User-Agent": "SocialMediaDownloader/1.0",
          Accept: "application/json",
        },
        timeout: 20000,
        validateStatus: (status) => status < 500,
      },
    );
    // Only FxTwitter's own JSON verdict counts: a bare 404 from a blocked
    // edge says nothing about the post.
    const verdict = response.data?.message;
    if (response.status === 404 && verdict === "NOT_FOUND")
      throw new Error(TWEET_NOT_FOUND);
    if (response.status === 401 && verdict === "PRIVATE_TWEET")
      throw new Error(TWEET_PROTECTED);
    const tweet = response.data?.tweet;
    if (!tweet || typeof tweet !== "object") return null;

    const all = (tweet.media?.all ?? []) as Array<{
      type: string;
      url: string;
      thumbnail_url?: string;
    }>;
    const isVideo = (m: { type: string }) =>
      m.type === "video" || m.type === "gif";
    const videoItem = all.find(isVideo);
    const photoItems = all.filter((m) => m.type === "photo");
    if (!videoItem && photoItems.length === 0) {
      throw new Error(TWEET_HAS_NO_MEDIA);
    }

    const images: ImageData[] = all
      .filter((m) => isVideo(m) || m.type === "photo")
      .map((item, i) => ({
        id: `tw_media_${i}`,
        url: item.url,
        thumbnail: item.thumbnail_url || item.url,
        kind: isVideo(item) ? ("video" as const) : ("image" as const),
      }));
    const gallery =
      images.length === 1 && images[0].kind === "video" ? [] : images;
    const text = typeof tweet.text === "string" ? tweet.text : "";

    return {
      id: tweetId,
      title: tweetTitle(text, tweet.author?.screen_name || username),
      url,
      thumbnail: videoItem?.thumbnail_url || photoItems[0]?.url || "",
      duration: 0,
      author: tweet.author?.name || username,
      description: text,
      downloadUrl: videoItem?.url || "",
      images: gallery.length > 0 ? gallery : undefined,
      isPhotoCarousel: photoItems.length > 0 && !videoItem,
    };
  }

  private async trySnaptikMethod(url: string): Promise<VideoData | null> {
    try {
      // Step 1: Get the main page to extract necessary tokens
      await http.get("https://snaptik.app/", {
        headers: { "User-Agent": this.userAgent },
      });

      // Step 2: Submit the URL
      const formData = new URLSearchParams();
      formData.append("url", url);

      const response = await http.post(
        "https://snaptik.app/abc2.php",
        formData,
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": this.userAgent,
            Referer: "https://snaptik.app/",
            Origin: "https://snaptik.app",
          },
          timeout: 30000,
        },
      );

      if (response.data && typeof response.data === "string") {
        // Look for download links
        const downloadLinks = mp4Hrefs(response.data);

        if (downloadLinks.length > 0) {
          const videoId = parseVideoId(url) || "unknown";
          return {
            id: videoId,
            title: "TikTok Video (Snaptik)",
            url: url,
            thumbnail: "",
            duration: 0,
            author: "Unknown",
            description: "Downloaded via Snaptik",
            downloadUrl: downloadLinks[0], // Use the first (usually highest quality) link
          };
        }
      }
    } catch {
      throw new Error("Snaptik method failed");
    }
    return null;
  }

  private async trySSSMethod(url: string): Promise<VideoData | null> {
    try {
      const response = await http.post(
        "https://ssstik.io/abc",
        {
          id: url,
          locale: "en",
          tt: "RFBiZ3Bi",
        },
        {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": this.userAgent,
            Accept: "application/json, text/plain, */*",
            Origin: "https://ssstik.io",
            Referer: "https://ssstik.io/en",
          },
          timeout: 30000,
        },
      );

      if (response.data && response.data.url) {
        const videoId = parseVideoId(url) || "unknown";
        return {
          id: videoId,
          title: response.data.title || "TikTok Video (SSSt)",
          url: url,
          thumbnail: response.data.cover || "",
          duration: response.data.duration || 0,
          author: response.data.author || "Unknown",
          description: response.data.title || "Downloaded via SSSTik",
          downloadUrl: response.data.url,
        };
      }
    } catch {
      throw new Error("SSSTik method failed");
    }
    return null;
  }

  private async tryTikwmMethod(url: string): Promise<VideoData | null> {
    try {
      const response = await http.post(
        "https://www.tikwm.com/api/",
        {
          url: url,
          count: 12,
          cursor: 0,
          // NO `web: 1`. That flag switches every URL in the response over to
          // tikwm's own host: the cover becomes a hotlink-gated path that 403s
          // for everyone (killing the preview poster) and `origin_cover` /
          // `ai_dynamic_cover` come back empty, so there is no absolute cover
          // left to fall back to. Without the flag we get the signed tiktokcdn
          // originals, which the browser loads directly (200) and which our
          // /api/video proxy can still range-fetch — verified against the
          // deployed Worker: 206 with a correct Content-Range.
          hd: this.videoQuality === "sd" ? 0 : 1,
        },
        {
          headers: {
            "Content-Type": "application/json",
            "User-Agent": this.userAgent,
            Accept: "application/json, text/plain, */*",
            Origin: "https://www.tikwm.com",
            Referer: "https://www.tikwm.com/",
          },
          // tikwm answers in ~1-3 s; 30 s only held a dead resolve open.
          timeout: 8000,
        },
      );

      if (response.data && response.data.code === 0 && response.data.data) {
        const data = response.data.data;
        const videoId = parseVideoId(url) || "unknown";

        const thumbnail = pickTikwmCover(data);

        // Check if this is a photo carousel (slideshow)
        const isPhotoCarousel =
          data.images && Array.isArray(data.images) && data.images.length > 0;

        let images: ImageData[] = [];
        if (isPhotoCarousel) {
          images = data.images.map((img: string, index: number) => ({
            id: `${videoId}_img_${index}`,
            url: img,
            thumbnail: img,
          }));
        }

        let downloadUrl: string | undefined;

        // Photo carousels: skip tikwm's `play` URL — for slideshow posts it
        // points to an audio-only MP4 with no image frames. The /api/slideshow
        // route renders a proper images+music MP4 on demand instead.
        if (!isPhotoCarousel) {
          const hdplayUrl = tikwmAbsoluteUrl(data.hdplay);
          const playUrl = tikwmAbsoluteUrl(data.play);
          const wmplayUrl = tikwmAbsoluteUrl(data.wmplay);

          if (hdplayUrl) {
            // Verify the HD URL uses a browser-renderable codec.
            // TikTok sometimes encodes with bvc2 (ByteDance proprietary) which no browser supports,
            // causing the video element to render audio-only ("shows as mp3").
            const hdCompatible =
              await this.checkVideoCodecCompatible(hdplayUrl);
            if (hdCompatible) {
              downloadUrl = hdplayUrl;
            } else {
              console.log(
                `[tikwm] hdplay uses unsupported codec for ${videoId} — falling back to play (H.264)`,
              );
              downloadUrl = playUrl || wmplayUrl || hdplayUrl;
            }
          } else {
            downloadUrl = playUrl || wmplayUrl;
          }
        }

        // Slideshow soundtrack (TikTok photo carousels always have a music track)
        const musicUrl =
          tikwmAbsoluteUrl(data.music_info?.play) ||
          tikwmAbsoluteUrl(data.music);
        const musicTitle = data.music_info?.title;
        const musicAuthor = data.music_info?.author;

        return {
          id: videoId,
          title: data.title || "TikTok Video",
          url: url,
          thumbnail,
          duration: data.duration || 0,
          author: data.author?.nickname || "Unknown",
          description: data.title || "",
          downloadUrl: downloadUrl ?? "",
          images,
          isPhotoCarousel,
          musicUrl,
          musicTitle,
          musicAuthor,
        };
      }
    } catch (e) {
      throw new Error(
        `Tikwm method failed: ${e instanceof Error ? e.message : e}`,
      );
    }
    return null;
  }

  private async tryDirectTikTokScraping(
    url: string,
  ): Promise<VideoData | null> {
    try {
      // First resolve any shortened URLs
      const resolvedUrl = await this.resolveUrl(url);

      const response = await http.get(resolvedUrl, {
        headers: {
          "User-Agent": this.userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
          "Accept-Encoding": "gzip, deflate, br",
          Connection: "keep-alive",
          "Upgrade-Insecure-Requests": "1",
        },
        timeout: 30000,
      });

      // Pull the state blob TikTok inlines into the page. Only the one script
      // carrying the marker is materialised — the page ships megabytes of
      // markup, so building a DOM to find it would cost orders of magnitude
      // more CPU than locating the marker directly.
      const content = scriptContaining(response.data, "webapp.video-detail");
      if (content) {
        // Extract video URLs from the script content
        const videoUrlMatch = content.match(/"playAddr":"([^"]+)"/);
        const downloadUrlMatch = content.match(/"downloadAddr":"([^"]+)"/);

        if (videoUrlMatch || downloadUrlMatch) {
          const videoId = parseVideoId(url) || "unknown";
          const downloadUrl = (
            downloadUrlMatch?.[1] ||
            videoUrlMatch?.[1] ||
            ""
          ).replace(/\\u002F/g, "/");

          return {
            id: videoId,
            title: "TikTok Video (Direct)",
            url: url,
            thumbnail: "",
            duration: 0,
            author: "Unknown",
            description: "Downloaded via direct scraping",
            downloadUrl: downloadUrl,
          };
        }
      }
    } catch {
      throw new Error("Direct scraping method failed");
    }
    return null;
  }

  // Follow redirects on Instagram share/short links to the canonical post URL.
  // A share link that names no post to a browser is asked for once more as the
  // link crawler, which is what opens Facebook's and Threads' share links.
  private async resolveInstagramUrl(url: string): Promise<{ url: string; throttled: boolean }> {
    const browser = await this.followRedirect(url);
    const answered = parseInstagramShortcode(browser.url) || isInstagramSound(browser.url);
    if (!url.includes("/share/") || answered) {
      return { url: browser.url, throttled: false };
    }
    const crawler = await this.followRedirect(url, true);
    console.warn(
      `instagram share link named no post to a browser: ${browser.status ?? "no answer"} at ${linkShape(browser.url)}; crawler ${crawler.status ?? "no answer"} at ${linkShape(crawler.url)}`,
    );
    return {
      url: crawler.url === url ? browser.url : crawler.url,
      throttled: crawler.status === 429,
    };
  }

  /**
   * Generic redirect follower — resolves short/share links (fb.watch,
   * facebook.com/share/…, instagram share links) to their canonical URL.
   *
   * A Meta share link is asked for as a link crawler, and with HEAD. Measured
   * 2026-08-14 against a live reel share link — the shape the mobile app's
   * "Copy link" produces, so most of what visitors paste:
   *
   *   browser user agent  -> 400, and the link stays a /share/ URL, which the
   *                          video plugin answers with an error page
   *   crawler user agent  -> 302 to https://www.facebook.com/reel/<id>, which
   *                          the plugin answers with hd_src + sd_src
   *
   * HEAD because only the final URL is wanted and the share page is half a
   * megabyte of markup that nothing here reads.
   */
  private async resolveRedirect(url: string): Promise<string> {
    return (await this.followRedirect(url)).url;
  }

  /**
   * Where a TikTok short code points, from its own `Location` header. Only the
   * 302 is read (never the page behind it): following it with a GET pulled the
   * whole video page, which a datacenter IP gets challenged on or times out on,
   * and the walk then "resolved" to the unchanged short link. Returns the post
   * URL without its tracking query, the landing URL when it is not a post (a
   * retired code lands on the home page), or null when nothing answered.
   */
  private async expandTikTokShortLink(url: string): Promise<string | null> {
    let current = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    // Every quiet return says what TikTok answered: 14 of 20 TikTok failures
    // (3 days to 2026-12-04) were codes that came back empty here, unlogged.
    const quiet = (why: string) =>
      console.warn(`tiktok short link not expanded: ${url.slice(0, 60)} ${why}`);
    for (let hop = 0; hop < 3; hop++) {
      try {
        const response = await http.get(current, {
          redirect: "manual",
          validateStatus: () => true,
          headers: { "User-Agent": this.userAgent },
          timeout: 6000,
        });
        const location = response.headers.get("location");
        if (response.status < 300 || response.status >= 400 || !location) {
          quiet(`hop ${hop} answered ${response.status}${location ? "" : ", no location"} at ${current.slice(0, 100)}`);
          return hop === 0 ? null : current;
        }
        current = new URL(location, current).toString();
        const post = current.match(
          /^(https?:\/\/[^/]+\/@[^/]*\/(?:video|photo)\/\d+)/i,
        );
        if (post) return post[1];
      } catch (e) {
        quiet(`hop ${hop} threw ${e instanceof Error ? e.message.slice(0, 60) : "?"}`);
        return null;
      }
    }
    quiet(`3 hops ended at ${current.slice(0, 100)}`);
    return current;
  }

  /**
   * resolveRedirect, plus whether the host actually answered (a 2xx at the end
   * of the walk). A thrown request or an error status leaves `url` unchanged
   * and `answered` false, so a caller can tell "Facebook said nothing" from
   * "Facebook said no".
   */
  private async followRedirect(
    url: string,
    asCrawler = isCrawlerOnlyShareLink(url),
  ): Promise<{ url: string; answered: boolean; status?: number }> {
    try {
      const send = asCrawler ? "head" : "get";
      const response = await http[send](url, {
        maxRedirects: 5,
        validateStatus: () => true,
        headers: {
          "User-Agent": asCrawler ? LINK_CRAWLER_AGENT : this.userAgent,
        },
        timeout: 12000,
      });
      // Unwrapped, not merely returned: a logged-out share link ends at the
      // login wall, and the canonical post is in its `next` parameter. Without
      // this the shortcode is lost and every extractor that needs one is
      // skipped. See unwrapLoginWall.
      return {
        url: unwrapLoginWall(response.request?.res?.responseUrl || url),
        answered: response.status >= 200 && response.status < 300,
        status: response.status,
      };
    } catch {
      return { url, answered: false };
    }
  }

  /**
   * yt-dlp YouTube path. Probes availability via a quick info fetch (which also
   * confirms the video is reachable from here); on success returns a result
   * whose video/audio point at the same-origin /api/youtube streaming endpoint
   * and whose embedUrl drives a lightweight preview (so previewing doesn't
   * trigger a full download). Returns null to fall back to the public
   * extractors when yt-dlp is unavailable or blocked.
   */
  private async tryYtDlpYouTube(
    videoId: string,
    canonical: string,
    meta: { title?: string; author?: string; thumbnail?: string },
  ): Promise<VideoData | null> {
    const info = await ytdlpInfo(canonical);
    if (!info) return null;
    return {
      id: videoId,
      title: meta.title || info.title || "YouTube Video",
      url: canonical,
      thumbnail: meta.thumbnail || info.thumbnail || "",
      duration: Math.round(info.duration || 0),
      author: meta.author || info.uploader || "YouTube",
      description: "",
      downloadUrl: `/api/youtube?id=${videoId}&kind=video`,
      musicUrl: `/api/youtube?id=${videoId}&kind=audio`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
    };
  }

  /**
   * Fetch YouTube title/author/thumbnail from the public oEmbed endpoint.
   * No login or API key required. Falls back to the deterministic ytimg
   * thumbnail (always available for public videos) when oEmbed is unavailable.
   */
  private async fetchYouTubeMeta(
    videoId: string | null,
    canonicalUrl: string,
  ): Promise<{ title?: string; author?: string; thumbnail?: string }> {
    const fallbackThumb = videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : "";
    try {
      const response = await http.get(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          canonicalUrl,
        )}&format=json`,
        {
          headers: { "User-Agent": this.userAgent, Accept: "application/json" },
          timeout: 12000,
        },
      );
      const data = response.data;
      return {
        title: data?.title,
        author: data?.author_name,
        thumbnail: data?.thumbnail_url || fallbackThumb,
      };
    } catch {
      return { thumbnail: fallbackThumb };
    }
  }

  /**
   * Facebook's public video plugin embed. It is designed to be embedded on
   * third-party sites, so it renders the stream config for any public video
   * without a login wall. We parse the same `*_url` keys the watch page ships.
   */
  private async tryFacebookPlugin(
    resolvedUrl: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
      resolvedUrl,
    )}`;
    const response = await http.get(embedUrl, {
      headers: {
        "User-Agent": this.userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
      },
      timeout: 20000,
    });
    const html = typeof response.data === "string" ? response.data : "";
    return this.parseFacebookHtml(html, originalUrl);
  }

  /**
   * A reel Facebook walls for logged-out visitors, read as the operator's
   * session. Same gate as Instagram: only an instance built `credentialed`,
   * which means an `ig` grant, and the result bypasses both cache tiers. Never
   * sellable; see `instagramSessionId`.
   *
   * The page URL is rebuilt from the id, so the cookie can only ever go to
   * www.facebook.com, whatever host the link arrived on.
   */
  private async tryFacebookSession(
    resolvedUrl: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    const cookie = this.credentialed ? process.env.FB_COOKIE?.trim() : "";
    const videoId = parseVideoId(resolvedUrl);
    if (!cookie || !videoId || !/^\d+$/.test(videoId)) return null;

    const response = await http.get(
      `https://www.facebook.com/reel/${videoId}/`,
      {
        headers: {
          "User-Agent": this.userAgent,
          Cookie: cookie,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Sec-Fetch-Dest": "document",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-Site": "none",
        },
        timeout: 20000,
      },
    );
    const html = typeof response.data === "string" ? response.data : "";
    const reel = facebookReelFromPage(html, videoId);
    if (!reel) {
      // A dead or checkpointed session looks exactly like a missing reel.
      console.warn(
        `facebook session: no source for ${videoId} (page ${html.length} bytes, login form: ${html.includes("login_form")})`,
      );
      return null;
    }
    const caption = reel.caption.replace(/\s+/g, " ").trim();
    return {
      id: videoId,
      title: caption.slice(0, 100) || "Facebook Video",
      url: originalUrl,
      thumbnail: reel.thumbnail,
      duration: reel.duration,
      author: reel.author || "Facebook",
      description: caption,
      downloadUrl: reel.downloadUrl,
    };
  }

  /**
   * Direct scrape of the public Facebook watch/reel page. The page embeds the
   * video config JSON containing the HD/SD source URLs.
   */
  private async tryFacebookScrape(
    resolvedUrl: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    const response = await http.get(resolvedUrl, {
      headers: {
        "User-Agent": this.userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Upgrade-Insecure-Requests": "1",
      },
      timeout: 20000,
    });
    const html = typeof response.data === "string" ? response.data : "";
    return this.parseFacebookHtml(html, originalUrl);
  }

  /**
   * Pull a playable video URL + metadata out of Facebook page/plugin HTML.
   * Facebook ships several source keys; we prefer HD, then SD, then the
   * generic playable_url. Values are JSON-escaped (%, \/, \uXXXX), so we
   * decode them before use.
   */
  private parseFacebookHtml(
    html: string,
    originalUrl: string,
  ): VideoData | null {
    if (!html) return null;

    const pickUrl = (...keys: string[]): string => {
      for (const key of keys) {
        // Match "key":"<value>" capturing up to the next unescaped quote.
        const re = new RegExp(`"${key}":"(.*?)"(?:,|\\})`);
        const m = html.match(re);
        if (m && m[1]) {
          const decoded = this.decodeFacebookString(m[1]);
          if (decoded.startsWith("http")) return decoded;
        }
      }
      return "";
    };

    const downloadUrl = pickUrl(
      "browser_native_hd_url",
      "playable_url_quality_hd",
      "hd_src_no_ratelimit",
      "hd_src",
      "browser_native_sd_url",
      "playable_url",
      "sd_src_no_ratelimit",
      "sd_src",
    );

    if (!downloadUrl) return null;

    // The plugin page carries no og tags at all and titles itself "Facebook",
    // which is worse than the generic name — so a bare host name is discarded
    // rather than shown as the video's title.
    const pageName = pageTitle(html) || "";
    const ogTitle =
      metaContent(html, "og:title") ||
      (/^facebook$/i.test(pageName.trim()) ? "" : pageName);
    const ogDescription = metaContent(html, "og:description") || "";

    const title =
      (ogTitle || ogDescription || "Facebook Video")
        .slice(0, 100)
        .replace(/\s+/g, " ")
        .trim() || "Facebook Video";

    return {
      id: parseVideoId(originalUrl) || Date.now().toString(),
      title,
      url: originalUrl,
      thumbnail: facebookPoster(html),
      duration: 0,
      author: "Facebook",
      description: ogDescription,
      downloadUrl,
    };
  }

  // Decode the JSON-string escaping Facebook ships in its embedded config.
  private decodeFacebookString(raw: string): string {
    return raw
      .replace(/\\u0025/g, "%")
      .replace(/\\u002F/gi, "/")
      .replace(/\\\//g, "/")
      .replace(/\\u0026/gi, "&")
      .replace(/\\u003D/gi, "=")
      .replace(/\\u003F/gi, "?")
      .replace(/\\u([\dA-Fa-f]{4})/g, (_, h) =>
        String.fromCharCode(parseInt(h, 16)),
      )
      .replace(/\\/g, "");
  }

  /**
   * Harvest the anti-CSRF tokens (csrftoken + lsd) the GraphQL endpoint
   * requires, from a homepage GET. When IG_SESSIONID is configured the GET is
   * authenticated, so the returned csrftoken is bound to that session (required
   * for login-gated posts). Cached briefly to avoid an extra round-trip on
   * every request. Returns empty strings on failure — the caller still tries
   * the request (it simply won't succeed for gated posts).
   */
  private async getInstagramTokens(): Promise<{ csrf: string; lsd: string }> {
    const now = Date.now();
    if (
      igTokenCache &&
      igTokenCache.sessionKey === this.instagramSessionId &&
      igTokenCache.expires > now
    ) {
      return { csrf: igTokenCache.csrf, lsd: igTokenCache.lsd };
    }

    let csrf = "";
    let lsd = "";
    try {
      const response = await http.get("https://www.instagram.com/", {
        headers: {
          "User-Agent": this.userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          // The full set here too, not just the session. This GET is the first
          // request of every credentialed resolve, so a bare `sessionid` on it
          // would be the anomaly the rest of the header work exists to avoid.
          ...(this.instagramCookie ? { Cookie: this.instagramCookie } : {}),
        },
        timeout: 12000,
        validateStatus: () => true,
      });
      const html: string =
        typeof response.data === "string" ? response.data : "";
      // csrftoken is set via Set-Cookie; fall back to the inline copy in the
      // page's shared-data blob.
      const setCookie = (response.headers["set-cookie"] as string[]) || [];
      for (const cookie of setCookie) {
        const m = /csrftoken=([^;]+)/.exec(cookie);
        if (m) {
          csrf = m[1];
          break;
        }
      }
      if (!csrf) csrf = html.match(/"csrf_token":"([^"]+)"/)?.[1] || "";
      lsd =
        html.match(/"LSD",\[\],\{"token":"([^"]+)"/)?.[1] ||
        html.match(/name="lsd"\s+value="([^"]+)"/)?.[1] ||
        "";
    } catch {
      // network error — return whatever we have (likely empty); the GraphQL
      // call will fail and the caller falls through to the next method.
    }

    igTokenCache = {
      csrf,
      lsd,
      sessionKey: this.instagramSessionId,
      expires: now + 5 * 60 * 1000,
    };
    return { csrf, lsd };
  }

  /**
   * The credentialed Instagram extractor: the private media API the logged-in
   * web client itself calls, keyed on the numeric media id the shortcode
   * encodes (`instagramMediaId`, no lookup request needed).
   *
   * This exists because the GraphQL extractor below stopped resolving posts —
   * Instagram now answers its `doc_id` with `{"errors":[{"message":"execution
   * error"}],"data":null}` whether or not a session is attached, which left a
   * credentialed resolve with nothing the anonymous path did not already have.
   * That is what made the session look broken: it was valid, and every path
   * that could have used it was dead.
   *
   * Session-only by design, and not merely as a policy: without cookies the
   * same endpoint answers 200 with a ~600 KB login wall carrying no media, so
   * for an anonymous resolve this is a large download that cannot succeed.
   * Returning null up front keeps it off the free path entirely.
   */
  /**
   * One item from `/api/v1/media/<id>/info/`, the endpoint Instagram's own web
   * client calls. Posts, reels and story items all live behind it and all come
   * back in the same `items[0]` shape, which is why both the post extractor and
   * the story extractor route through here.
   *
   * A rejected session answers with HTML (or JSON with no items); both become
   * null so the caller falls through to its next method — the graceful
   * degradation the credential gate promises.
   */
  private async instagramMediaItem(
    mediaId: string,
    headers: Record<string, string>,
  ): Promise<IgStoryItem | null> {
    const response = await http.get(
      `https://www.instagram.com/api/v1/media/${encodeURIComponent(mediaId)}/info/`,
      { headers, timeout: 20000, validateStatus: () => true },
    );
    const item = response.data?.items?.[0] as IgStoryItem | undefined;
    if (!item) logInstagramRefusal("media/info", mediaId, response);
    return item ?? null;
  }

  private async tryInstagramMediaInfo(
    shortcode: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    if (!this.instagramSessionId) return null;
    const mediaId = instagramMediaId(shortcode);
    if (!mediaId) return null;

    const { csrf } = await this.getInstagramTokens();
    const item = await this.instagramMediaItem(mediaId, {
      "User-Agent": this.userAgent,
      "X-IG-App-ID": this.instagramAppId,
      Accept: "*/*",
      Referer: `https://www.instagram.com/p/${shortcode}/`,
      Cookie: this.instagramCookieWith(csrf),
    });
    if (!item) return null;

    const parsed = this.parseInstagramMedia(
      igInfoToShortcodeMedia(item),
      shortcode,
      originalUrl,
    );
    if (!parsed.downloadUrl && (parsed.images?.length ?? 0) === 0) return null;
    return parsed;
  }

  // REMOVED 2026-08-15: the web GraphQL extractor (`/graphql/query/` with
  // doc_id 8845758582119845). Instagram retired the persisted query — the
  // endpoint answers every request with
  //   {"errors":[{"message":"execution error","severity":"CRITICAL"}],"data":null}
  // and it is the *query id* that is refused, not the post: it fails identically
  // for a live post, a deleted one, anonymously, and with a valid session. A
  // doc_id harvested fresh from Instagram's own bundle that same day
  // (PolarisPostRootQuery_instagramRelayOperation = 28067070969622724) is refused
  // the same way for a logged-out caller, so re-pointing it buys nothing either.
  // It only cost two round-trips per Instagram resolve. See
  // lessons/2026-08-15-instagram-logged-out-wall.md.

  /**
   * Primary Instagram extractor: the public embed page. It is designed to be
   * publicly embeddable, so it serves a full `shortcode_media` graph (photos,
   * reels/videos and multi-item carousels) without a login. The browser-like
   * `Sec-Fetch-*` headers matter — Instagram returns 403 without them.
   *
   * First parses the rich JSON the page ships (handles carousels); otherwise
   * falls back to scraping the rendered single image/video element.
   *
   * Reports what the post IS alongside what it could extract. The page stamps
   * `data-media-type` on its container whether or not the JSON blob came with
   * it, so this is the one place that can tell the caller "the link you were
   * given is a video" for a `/p/` URL — which decides whether a still is an
   * acceptable answer further down the chain.
   */
  private async tryInstagramEmbed(
    shortcode: string,
    originalUrl: string,
  ): Promise<{ data: VideoData | null; isVideo: boolean }> {
    const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
    const response = await http.get(embedUrl, {
      headers: {
        "User-Agent": this.userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
      },
      timeout: 20000,
    });

    const html = typeof response.data === "string" ? response.data : "";
    if (!html) return { data: null, isVideo: false };

    // What the page says the post is, before anything is extracted from it.
    // `GraphVideo` is a single clip; a `GraphSidecar` may still contain one,
    // which the JSON below settles.
    const declaredType = instagramEmbedMediaType(html);
    const isVideo = declaredType === "GraphVideo";
    const bail = { data: null, isVideo };

    // 1) Best case: the embed page ships the full shortcode_media JSON.
    const media = this.extractEmbeddedShortcodeMedia(html);
    if (media) {
      const parsed = this.parseInstagramMedia(media, shortcode, originalUrl);
      // The embed JSON marks a reel/video as is_video=true but ships NO video_url
      // (the clip loads via client JS) — only a poster display_url. parseInstagram-
      // Media refuses to emit that poster as a photo, so `parsed` comes back with
      // no downloadUrl. Defer to the crawler-view extractor (which returns the
      // real video URL) instead of returning an empty result here — and
      // crucially, do NOT fall through to the scrape fallback below, which would
      // re-emit the poster as a single photo. This is the case that misrendered
      // reels.
      const containsVideo = this.mediaContainsVideo(media);
      if (containsVideo && !parsed.downloadUrl) {
        return { data: null, isVideo: isVideo || containsVideo };
      }
      if (parsed.downloadUrl || (parsed.images?.length ?? 0) > 0) {
        return { data: parsed, isVideo: isVideo || containsVideo };
      }
    }

    // 2) Fallback: scrape the rendered embed for a single image / video.
    const imgSrc = firstTagAttr(html, "img", "src", "EmbeddedMediaImage");
    const videoSrc = firstTagAttr(html, "video", "src");
    const username =
      textOfFirstWithClass(html, "UsernameText") ||
      textOfFirstWithClass(html, "Username") ||
      "Unknown";

    if (!imgSrc && !videoSrc) return bail;

    // CRITICAL: Instagram video embeds ship NO usable <video src> (the clip is
    // loaded by client JS), only the poster frame as img.EmbeddedMediaImage. So
    // when the rich JSON above didn't parse, blindly returning that poster would
    // misrender a reel as a single photo. If the page says the post is a video,
    // bail so the caller falls through to an extractor that returns the real
    // stream instead of emitting a bogus image.
    //
    // `data-media-type` leads, and the string probes are the backstop rather
    // than the test. Every one of those strings lives in the `gql_data` blob,
    // so they can only fire when that blob is present — which is precisely when
    // this fallback is NOT running. The attribute is in the bare shell.
    const looksLikeVideo =
      !videoSrc &&
      (isVideo ||
        declaredType === "GraphSidecar" ||
        /"is_video"\s*:\s*(true|1)/.test(html) ||
        /"video_url"\s*:\s*"/.test(html) || // a real URL value, not "video_url":null
        html.includes("video_view_count") || // video-only metadata fields
        html.includes("video_duration") ||
        hasTag(html, "video"));
    if (looksLikeVideo) return bail;

    const scraped: VideoData = {
      id: shortcode,
      title: `Instagram post by @${username}`,
      url: originalUrl,
      thumbnail: imgSrc || "",
      duration: 0,
      author: username,
      description: "",
      downloadUrl: videoSrc || "",
      images:
        !videoSrc && imgSrc
          ? [{ id: `${shortcode}_0`, url: imgSrc, thumbnail: imgSrc }]
          : undefined,
      isPhotoCarousel: false,
    };
    return { data: scraped, isVideo };
  }

  /**
   * The reel Instagram will not put in its embed, out of the page it shows to
   * link crawlers.
   *
   * Logged out and login-free, so it runs for every visitor — unlike the media
   * API, which is one real account's session and gated behind the `ig` grant.
   * Asked for with a crawler user agent because that is the only request shape
   * that gets the media payload: the same URL asked as a browser answers with
   * a shell that carries none (measured 2026-09-06 — 911 KB with
   * `video_versions` for a crawler, 618 KB without for a browser).
   *
   * Placed AFTER the embed on purpose. The embed answers most posts in a
   * quarter of the bytes; this exists for the ones it will not.
   */
  private async tryInstagramCrawlerView(
    shortcode: string,
    originalUrl: string,
  ): Promise<VideoData | null> {
    const mediaId = instagramMediaId(shortcode);
    if (!mediaId) return null;
    const pageUrl = `https://www.instagram.com/reel/${shortcode}/`;
    let page = { status: 0, html: "", upstreamLocation: "", region: "", location: "" };
    // Instagram is rate-limiting this address. Asking again inside the window
    // buys a doomed 731 KB request and another mark against us, so the window
    // goes straight to the relay instead (lib/pageRelay.ts).
    const askDirect = this.secondTry || !instagramCrawlerCoolingDown();
    if (askDirect) {
      page = await this.getCrawlerPage(pageUrl);
      if (page.status === 429) {
        instagramCrawlerBlockedUntil = Date.now() + IG_CRAWLER_COOLDOWN_MS;
        console.warn(
          `instagram crawler view: ${shortcode} answered 429 — rate limited, holding off for ${IG_CRAWLER_COOLDOWN_MS / 1000} s`,
        );
      }
    }
    // The relay stands in only for a request the direct view did not answer
    // because of the limit; a direct 302 or miss is that post's own answer.
    if (!askDirect || page.status === 429) {
      const relayed = await pageRelayUrl(pageUrl, process.env.PAGE_RELAY_KEY);
      if (!relayed) return null;
      page = await this.getCrawlerPage(relayed);
      if (page.status !== 200) {
        // A 302 to /accounts/login/ is Instagram walling the relay's address,
        // not the relay breaking; the relay says where and from which region.
        console.warn(
          `instagram crawler view: the page relay answered ${page.status} for ${shortcode}`,
          `→ ${page.upstreamLocation || "no location"}`,
          `(region ${page.region || "?"})`,
        );
      }
    }
    // Four different silences, and telling them apart from the outside is
    // impossible — which is exactly the trap the 2026-08-13 lesson names about
    // a `doc_id` that started failing with a 200. One line, once, per failure.
    const { html } = page;
    if (page.status !== 200 || !html) {
      if (page.status !== 429) {
        // The 302 is the commonest failure (231 in 3 days) and its target was
        // never recorded; it tells a login wall from a plain redirect.
        console.warn(
          `instagram crawler view: ${shortcode} answered ${page.status}, ${html.length} chars`,
          page.location ? `→ ${page.location.slice(0, 120)}` : "",
          this.secondTry ? "(second try)" : "",
        );
      }
      return null;
    }

    const found = parseInstagramCrawlerMedia(html, mediaId);
    if (!found?.videoUrl) {
      this.instagramGated ||= instagramGate(html, mediaId);
      console.warn(
        `instagram crawler view: no clip for ${shortcode} in ${html.length} chars`,
        `anchor ${html.includes(`"pk":"${mediaId}"`) ? "found" : "MISSING"}`,
        `video_versions ${html.includes("video_versions") ? "present" : "absent"}`,
        found?.poster ? "poster only" : "nothing",
        instagramPageClues(html, mediaId),
      );
      return null;
    }

    // ponytail: logged, not refused. A cover can be uploaded on its own id, so
    // refuse only once the log shows a mismatch that was the wrong clip.
    const coverOwner = instagramCoverOwner(found.poster);
    if (coverOwner && coverOwner !== mediaId) {
      console.warn(
        `instagram crawler view: the cover for ${shortcode} carries another id,`,
        instagramClipPlace(html, html.indexOf(`"pk":"${mediaId}"`)),
      );
    }

    const caption = decodeEntities(metaContent(html, "og:title") || "");
    return {
      id: shortcode,
      title: instagramCaptionTitle(caption, shortcode),
      url: originalUrl,
      thumbnail: found.poster,
      duration: Math.round(found.duration),
      author: instagramCaptionAuthor(caption),
      description: caption,
      downloadUrl: found.videoUrl,
      isPhotoCarousel: false,
    };
  }

  /** One crawler-view page, from Instagram itself or the relay that signs for it. */
  private async getCrawlerPage(
    url: string,
  ): Promise<{
    status: number;
    html: string;
    upstreamLocation: string;
    region: string;
    location: string;
  }> {
    const response = await http.get(url, {
      headers: {
        "User-Agent": LINK_CRAWLER_AGENT,
        Accept: "text/html,application/xhtml+xml",
      },
      timeout: 20000,
      validateStatus: () => true,
    });
    return {
      status: response.status,
      html: typeof response.data === "string" ? response.data : "",
      // Only the relay sets these (reely-resolver-relay page.ts).
      upstreamLocation: response.headers.get("x-upstream-location") ?? "",
      region: response.headers.get("x-deno-region") ?? "",
      location: response.headers.get("location") ?? "",
    };
  }

  // Map an Instagram `shortcode_media` object onto our shared VideoData shape.
  private parseInstagramMedia(
    media: IgShortcodeMedia,
    shortcode: string,
    originalUrl: string,
  ): VideoData {
    const username = media.owner?.username || "Unknown";
    const caption =
      media.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() || "";
    const title = caption
      ? caption.slice(0, 80).replace(/\s+/g, " ").trim()
      : `Instagram post by @${username}`;

    const images: ImageData[] = [];
    let downloadUrl = "";

    const children = media.edge_sidecar_to_children?.edges;
    if (Array.isArray(children) && children.length > 0) {
      // Carousel: every slide, in the order the post publishes them. The first
      // clip is also the primary `downloadUrl` so the big button still works,
      // and the rest are gallery entries of kind `video` — they used to be
      // thrown away, so a post of three clips downloaded as one.
      //
      // A video slide is only ever emitted with a real video_url; its poster
      // display_url is never passed off as a photo (see the single-media note
      // below).
      children.forEach((edge, i) => {
        const node = edge?.node;
        if (!node) return;
        if (node.is_video) {
          if (!node.video_url) return;
          if (!downloadUrl) downloadUrl = node.video_url;
          images.push({
            id: `${shortcode}_${i}`,
            url: node.video_url,
            thumbnail: node.display_url || "",
            kind: "video",
          });
        } else if (node.display_url) {
          images.push({
            id: `${shortcode}_${i}`,
            url: node.display_url,
            thumbnail: node.display_resources?.[0]?.src || node.display_url,
            kind: "image",
          });
        }
      });
      // A carousel of one clip is not a gallery — it is the clip, which
      // `downloadUrl` already carries.
      if (images.length === 1 && images[0].kind === "video") images.length = 0;
    } else if (media.is_video && media.video_url) {
      downloadUrl = media.video_url;
    } else if (!media.is_video && media.display_url) {
      // Photo only. A video whose video_url is absent (the embed JSON ships
      // is_video=true with just a poster display_url) deliberately yields
      // NOTHING here — passing its poster off as a photo is exactly what
      // misrendered reels as single images. The caller detects the empty
      // result and defers to the crawler-view extractor, which returns the
      // real stream.
      images.push({
        id: `${shortcode}_0`,
        url: media.display_url,
        thumbnail: media.display_url,
        kind: "image",
      });
    }

    const thumbnail =
      media.display_url || media.thumbnail_src || images[0]?.thumbnail || "";

    // A carousel container carries no duration of its own — the clip inside it
    // does, and the embed's children do not carry one either. Reading only the
    // container reported every carousel video as 0:00; the URL itself is the
    // last resort and answers when neither field is present.
    const firstVideoChild = children
      ?.map((edge) => edge?.node)
      .find((node) => node?.is_video && node.video_url);

    return {
      id: shortcode,
      title,
      url: originalUrl,
      thumbnail,
      duration: Math.round(
        media.video_duration ||
          firstVideoChild?.video_duration ||
          instagramUrlDuration(downloadUrl),
      ),
      author: username,
      description: caption,
      downloadUrl,
      images: images.length > 0 ? images : undefined,
      isPhotoCarousel: false,
    };
  }

  // True when a `shortcode_media` graph is (or contains) a video. Used by the
  // embed extractor to decide whether a parse that produced no playable video
  // URL should defer to a richer extractor (GraphQL) rather than be mistaken for
  // a photo — the embed ships is_video=true with no video_url for reels/videos.
  private mediaContainsVideo(media: IgShortcodeMedia): boolean {
    if (media.is_video) return true;
    const children = media.edge_sidecar_to_children?.edges;
    return (
      Array.isArray(children) &&
      children.some((edge) => Boolean(edge?.node?.is_video))
    );
  }

  // Pull the embedded `shortcode_media` JSON out of an embed page's HTML.
  private extractEmbeddedShortcodeMedia(html: string): IgShortcodeMedia | null {
    // Preferred path: the embed ships `"contextJSON":"<json-encoded-json>"`.
    // The value is a JSON-encoded string whose contents are themselves JSON,
    // so a double JSON.parse decodes every escape (quotes, slashes, \uXXXX)
    // correctly — far more robust than hand-rolled unescaping.
    const fromContext = this.extractContextJson(html);
    if (fromContext) return fromContext;

    // Fallback: balance-match the raw `shortcode_media` object. Handles the
    // raw (already-unescaped) variant some payloads ship.
    const key = '"shortcode_media":';
    const keyIdx = html.indexOf(key);
    if (keyIdx !== -1) {
      const braceStart = html.indexOf("{", keyIdx + key.length);
      if (braceStart !== -1) {
        const json = this.extractBalancedJson(html, braceStart);
        if (json) {
          try {
            return JSON.parse(json) as IgShortcodeMedia;
          } catch {
            // fall through
          }
        }
      }
    }
    return null;
  }

  // Decode the embed page's `contextJSON` blobs and return the first that
  // contains a shortcode_media. The page can ship several contextJSON strings
  // (e.g. a NavigationMetrics telemetry one), so we scan all of them rather
  // than assuming the media blob comes first.
  private extractContextJson(html: string): IgShortcodeMedia | null {
    const key = '"contextJSON":';
    let searchFrom = 0;
    while (true) {
      const idx = html.indexOf(key, searchFrom);
      if (idx === -1) break;
      const quoteStart = html.indexOf('"', idx + key.length);
      if (quoteStart === -1) break;

      // Read the JSON string token (respecting backslash escapes).
      let i = quoteStart + 1;
      let escaped = false;
      for (; i < html.length; i++) {
        const ch = html[i];
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') break;
      }
      searchFrom = i + 1;

      const token = html.slice(quoteStart, i + 1);
      try {
        const inner = JSON.parse(token) as string; // first decode → JSON text
        const obj = JSON.parse(inner) as {
          gql_data?: { shortcode_media?: IgShortcodeMedia };
          context?: { media?: IgShortcodeMedia };
        };
        const media = obj?.gql_data?.shortcode_media || obj?.context?.media;
        if (media) return media;
      } catch {
        // not the media blob — try the next contextJSON occurrence
      }
    }
    return null;
  }

  // Return the balanced `{...}` substring starting at `start`, respecting
  // nested braces and string literals.
  private extractBalancedJson(text: string, start: number): string | null {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return null;
  }

  private async resolveUrl(url: string): Promise<string> {
    try {
      if (
        url.includes("vm.tiktok.com") ||
        url.includes("vt.tiktok.com") ||
        url.includes("/t/")
      ) {
        const response = await http.head(url, {
          maxRedirects: 5,
          validateStatus: () => true,
          headers: { "User-Agent": this.userAgent },
          timeout: 10000,
        });
        return response.request.res.responseUrl || url;
      }
    } catch {
      // If resolve fails, return original URL
    }
    return url;
  }
}
