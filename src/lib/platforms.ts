
export type { PlatformSlug } from '@/lib/platformSlugs'
import type { PlatformSlug } from '@/lib/platformSlugs'

export interface PlatformSeoCard {
  title: string
  body: string
}

export interface PlatformFaq {
  q: string
  a: string
}

export interface PlatformStep {
  name: string
  text: string
}

export interface Platform {
  slug: PlatformSlug
  name: string
  brandLabel: string
  metaTitle: string
  metaDescription: string
  h1: string
  tagline: string
  intro: string
  accent: {
    chip: string
    grad: string
    ring: string
    glow: string
  }
  urlExamples: string[]
  cards: PlatformSeoCard[]
  faqs: PlatformFaq[]
  featureList: string[]
  /** Where that app's Share button is, then what to do on this site. 3-4 steps. */
  steps: PlatformStep[]
}

export const platforms: Platform[] = [
  {
    slug: 'video-downloader',
    name: 'Any Site',
    brandLabel: 'Any video downloader',
    metaTitle: 'Any Video Downloader — Paste Any Link, Save HD MP4 & MP3',
    metaDescription:
      'Paste a link from any website and save the video in HD, extract MP3 audio, or grab embedded media — free, no login, nothing to install, no limits.',
    h1: 'Any Video Downloader — Paste Any Link',
    tagline:
      'One paste box for every site: resolve the video, the audio, or the images from any public link.',
    intro:
      'Paste any public video link — from the fourteen dedicated platforms or anywhere else. The extractor reads what the page itself publishes (og:video, JSON-LD, player configs, direct files) and verifies it serves real media before offering it, so what you get is a file that plays rather than an error page renamed .mp4. If a page serves its video to the public, this usually resolves it. No login, nothing installed.',
    steps: [
      {
        name: 'Copy the video link',
        text: 'Open the page that has the video. Copy its address from the browser bar, or use the Share button on that site if it has one.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality or format on offer.',
      },
      {
        name: 'Save the file',
        text: 'Save it. If the page has no public video, the tool says so instead of giving you a broken file.',
      },
    ],
    accent: {
      chip: 'bg-cyan-600 text-white',
      grad: 'from-cyan-400 via-sky-500 to-blue-600',
      ring: 'ring-cyan-400/30',
      glow: 'shadow-cyan-500/30',
    },
    urlExamples: [
      'example.com/videos/any-clip',
      'site.org/watch/…',
      'blog.example.com/post-with-video',
      'any direct .mp4 / .webm link',
    ],
    cards: [
      {
        title: '🌐 Beyond the big fourteen',
        body: 'Small video hosts, blogs, news sites, forums — if the page publishes its media, the generic extractor finds the best rendition and hands you the file.',
      },
      {
        title: '🛡️ Verified before offered',
        body: 'Every scraped URL is probed first: it must serve actual media bytes, not an HTML error page. What lands in your downloads folder plays.',
      },
      {
        title: '🎵 MP3 from any resolved link',
        body: 'Wherever the video resolves, the soundtrack comes with it — extract audio as MP3 even on platforms without a dedicated downloader.',
      },
      {
        title: '🔗 One box for any link',
        body: 'Paste the link of a public video from any site. You don’t pick a site first: the tool reads the address and chooses how to fetch it.',
      },
      {
        title: '📋 Up to 20 links at once',
        body: 'Paste a list of links and each one is checked in turn. The ones that work are saved to Recent, ready to download with one tap.',
      },
      {
        title: '📱 Nothing to install',
        body: 'It runs in the browser on iPhone, Android, Windows and Mac. Copy the link in any app, come back here and press Paste.',
      },
    ],
    faqs: [
      {
        q: 'Does this work with any website?',
        a: 'It works wherever a page serves its media publicly. Dedicated support covers TikTok, X, Instagram, Facebook, YouTube, Pinterest, Reddit, Threads, Snapchat, Twitch, Vimeo, Dailymotion, LinkedIn and Telegram; beyond those, the extractor reads whatever the page publishes, which resolves most smaller video hosts, blogs and news pages.',
      },
      {
        q: 'What if a site blocks automated access?',
        a: 'Some hosts serve a block page instead of the real markup to datacenter IPs. Those links are retried at an address the site does answer — an embed or player page usually stays open when the watch page does not — and when neither works, the error says the host blocked us rather than guessing at some other cause.',
      },
      {
        q: 'Can I download from sites that require a login?',
        a: 'No. Only what a logged-out visitor can already see is reachable — private accounts, paywalls and DRM streams are out of reach by design.',
      },
      {
        q: 'How do I get the best quality from a random site?',
        a: 'Leave quality on HD. When a page offers several renditions, the extractor ranks them by resolution and picks the highest verified one rather than trusting whichever URL appears first.',
      },
      {
        q: 'Why did my link fail?',
        a: 'The three common reasons: the media is login-gated, the page never exposes a direct file (it streams through an obfuscated player), or the host blocks automated fetches entirely. The error message tells you which one it was.',
      },
    ],
    featureList: [
      'Download videos from any public web page, not just major platforms',
      'Reads og:video, JSON-LD contentUrl, <video> sources and player configs',
      'Ranks multiple renditions by resolution and picks the best verified one',
      'MP3 extraction on every link that resolves as video',
      'Host-specific recipes that read an embed page when the watch page is walled',
    ],
  },
  {
    slug: 'tiktok-downloader',
    name: 'TikTok',
    brandLabel: 'TikTok video downloader',
    metaTitle: 'TikTok Video Downloader — HD MP4, MP3 & Slideshow',
    metaDescription:
      'Download public TikTok videos in HD, extract the soundtrack as MP3, or save every image from a photo carousel — free, no login, no app install.',
    h1: 'TikTok Video Downloader — HD, MP3 & Slideshow',
    tagline:
      'Save TikTok videos in 1080p, extract MP3 audio, and download photo carousels with their original music.',
    intro:
      'Paste any public tiktok.com or vm.tiktok.com link to download the video in its original quality, pull the soundtrack as an MP3, or save every image from a TikTok photo carousel — individually or as a single ZIP. Everything happens in your browser, no app to install and no sign-up.',
    steps: [
      {
        name: 'Copy the TikTok link',
        text: 'Open the video in TikTok and tap the Share arrow, then Copy link. The link looks like tiktok.com/@user/video/… or vm.tiktok.com/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the TikTok link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality, or the MP3 if you only want the sound.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#010101] text-white',
      grad: 'from-pink-500 via-fuchsia-500 to-rose-500',
      ring: 'ring-pink-500/30',
      glow: 'shadow-pink-500/30',
    },
    urlExamples: [
      'tiktok.com/@user/video/…',
      'vm.tiktok.com/…',
      'tiktok.com/t/…',
      'm.tiktok.com/v/…',
    ],
    cards: [
      {
        title: '🎬 HD video, original quality',
        body: 'Get public TikTok clips at their source 1080p quality — the real MP4, not a screen recording, so it stays sharp when you archive or re-watch it.',
      },
      {
        title: '🎵 MP3 from any TikTok',
        body: 'Pull the soundtrack from any video or slideshow as an MP3. Trending sound? Grab it in seconds without screen-recording.',
      },
      {
        title: '🖼️ Photo carousels',
        body: 'TikTok slideshows return as a full gallery. Preview each image, pick favorites, then save individually or as a ZIP — original music included.',
      },
      {
        title: '🔗 Short links and share text',
        body: 'vm.tiktok.com and vt.tiktok.com links from the Share button work as copied. If the app adds a sentence around the link, paste it all: the link is picked out for you.',
      },
      {
        title: '📋 Several TikToks at once',
        body: 'Paste up to 20 links in one go. Each is checked in turn and saved to Recent, so you can download them one after another.',
      },
    ],
    faqs: [
      {
        q: 'Does the downloaded TikTok video have a watermark?',
        a: 'This app adds no watermark or logo of its own. It saves the file TikTok serves for the public post, without re-encoding it, and it does not claim to remove anything TikTok itself drew on the video.',
      },
      {
        q: 'What quality are downloaded TikTok videos?',
        a: 'The source file TikTok serves for a public post — up to 1080p HD, not a re-encode or a screen recording.',
      },
      {
        q: 'Can I download a TikTok photo carousel (slideshow)?',
        a: 'Yes. Paste the slideshow URL and the app lists every image, the background track, and — when TikTok provides one — the rendered slideshow video, so you can grab the photos, the MP3, or the MP4 in one flow.',
      },
      {
        q: 'How do I extract MP3 audio from a TikTok video?',
        a: 'Paste the TikTok URL, click Download, then use the Extract Audio button. The MP3 is delivered straight to your device — no screen-recording needed.',
      },
      {
        q: 'Why does my TikTok link fail to process?',
        a: 'Make sure the post is public and the URL is the share link (tiktok.com/@user/video/… or vm.tiktok.com/…). Private, deleted, region-locked, or age-restricted posts cannot be fetched.',
      },
    ],
    featureList: [
      'Download public TikTok videos at their original HD quality',
      'Extract MP3 audio from any TikTok video or slideshow',
      'Save TikTok photo carousels — individually or as a ZIP',
      'Preview the video and audio before downloading',
      'No login, no app install, no daily download limit',
    ],
  },
  {
    slug: 'twitter-video-downloader',
    name: 'Twitter / X',
    brandLabel: 'Twitter/X video downloader',
    metaTitle: 'Twitter Video Downloader — Save X Videos & GIFs in HD MP4',
    metaDescription:
      'Save any Twitter or X video in HD, including GIF videos and longer posts. Paste a twitter.com or x.com status URL and download the MP4 instantly — no login.',
    h1: 'Twitter Video Downloader — X Videos & GIFs as HD MP4',
    tagline:
      'Save Twitter videos, X clips, and GIF tweets as MP4 in their original quality.',
    intro:
      'Use this Twitter downloader on any twitter.com or x.com post link: it finds the video or GIF so you can preview it and save the MP4 to your device. It works online: no login, no extensions, nothing installed.',
    steps: [
      {
        name: 'Copy the X link',
        text: 'Open the post on X and tap the share icon under it, then Copy link. The link looks like x.com/user/status/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the X link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-black text-white',
      grad: 'from-sky-500 via-blue-500 to-indigo-500',
      ring: 'ring-sky-500/30',
      glow: 'shadow-sky-500/30',
    },
    urlExamples: [
      'x.com/user/status/…',
      'twitter.com/user/status/…',
      'mobile.twitter.com/…',
      't.co/…',
    ],
    cards: [
      {
        title: '🎬 Twitter to MP4 in HD',
        body: 'Get the highest available bitrate of any tweet video — including longer-form posts and clips on X Premium accounts.',
      },
      {
        title: '🌀 GIF tweets → MP4',
        body: 'Twitter "GIFs" are really H.264 MP4s. The tool extracts them as a clean MP4 you can replay, edit, or convert.',
      },
      {
        title: '🔁 twitter.com & x.com',
        body: 'Both legacy twitter.com URLs and the new x.com URLs are supported. Paste either — the underlying status ID is what matters.',
      },
      {
        title: '🖼️ Several videos or photos in one post',
        body: 'A post with more than one attachment lists every video and photo in the order X shows them, so you can pick the ones to save.',
      },
      {
        title: '🎵 Just the sound as MP3',
        body: 'Switch the format next to the paste box to MP3 and the sound of the post’s video is saved as an audio file, for a clip you only want to listen to.',
      },
      {
        title: '📱 Links from the X app',
        body: 'In the X app, tap the share icon under a post, then Copy link. That x.com link works as copied, and so does a t.co short link. A link to a profile is not a post, and the tool asks for the post link.',
      },
    ],
    faqs: [
      {
        q: 'Which Twitter and X links work?',
        a: 'x.com/user/status/…, twitter.com/user/status/…, x.com/i/web/status/… and t.co short links. Both domains open the same post. X has no separate reels or video section: a video is a normal post, so its status link is the one to paste. A profile link such as x.com/name is not a post.',
      },
      {
        q: 'Can I download a Twitter GIF as a video?',
        a: 'Yes. Twitter GIFs are stored as H.264 MP4s — the tool downloads them as clean MP4 files in their original quality.',
      },
      {
        q: 'Can I download Twitter videos in HD?',
        a: 'Yes. You get the video file X serves for the post, saved as it is and not re-encoded, so a clip uploaded in HD arrives in HD. The tool adds no watermark. A low quality clip stays low quality, because the file is the one the poster uploaded.',
      },
      {
        q: 'Can I save a post with several videos or photos?',
        a: 'Yes. A post with more than one attachment lists each video and photo, so you can save the ones you want. A post with only text has no media, and the tool says so.',
      },
      {
        q: 'Do I need to log in, and why does my link fail?',
        a: 'No login, no follow and no API key. The tool reads what a logged-out visitor sees. A protected account is reported as private, a deleted or suspended post as not found, and a text-only post as having no video or image.',
      },
    ],
    featureList: [
      'Download Twitter and X videos in HD',
      'Save GIF tweets as clean MP4 files',
      'Works with both twitter.com and x.com URLs',
      'No login, no Twitter API key, no install',
      'Preview the video before downloading',
    ],
  },
  {
    slug: 'instagram-downloader',
    name: 'Instagram',
    brandLabel: 'Instagram reels & photo downloader',
    metaTitle: 'Instagram Reels & Photo Downloader — Free, No Login',
    metaDescription:
      'Download Instagram reels in HD, save single photos, or pull every image from a carousel post — no Instagram login, no app install. Free, no daily limit.',
    h1: 'Instagram Reels & Photo Downloader — Free, No Login',
    tagline:
      'Save Instagram reels, photos, and carousel posts in their original resolution.',
    intro:
      'Paste a public Instagram URL — a reel, a single photo, or a carousel — and the tool extracts the media in its original resolution. Carousels return every image individually so you can pick the ones you want or save them all as a ZIP. No Instagram login required.',
    steps: [
      {
        name: 'Copy the Instagram link',
        text: 'Open the reel or post in Instagram and tap the paper-plane icon, then Copy link. On a computer, copy the address from the browser bar. It looks like instagram.com/reel/… or instagram.com/p/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Instagram link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview. For a carousel, pick single images or save them all as a ZIP. For a reel, pick the quality.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip:
        'bg-gradient-to-br from-[#FEDA75] via-[#D62976] to-[#4F5BD5] text-white',
      grad: 'from-fuchsia-500 via-pink-500 to-orange-500',
      ring: 'ring-fuchsia-500/30',
      glow: 'shadow-fuchsia-500/30',
    },
    urlExamples: [
      'instagram.com/p/…',
      'instagram.com/reel/…',
      'instagram.com/reels/…',
      'instagram.com/tv/…',
    ],
    cards: [
      {
        title: '🎬 Reels in HD',
        body: 'Save public Instagram reels in their full source resolution — vertical, square, or landscape — as the original MP4, not a re-encode.',
      },
      {
        title: '🖼️ Single photos',
        body: 'Public Instagram photo posts return at full size — no thumbnail compression, no UI screenshot needed.',
      },
      {
        title: '🗂️ Photo carousels',
        body: 'Carousel posts come through as a gallery. Pick the images you want and save them one by one, or download the whole set as a ZIP.',
      },
      {
        title: '📸 Reel cover photo',
        body: 'Want the cover, not the clip? Once a reel resolves, tap Save thumbnail to keep its cover image as a photo. No screenshot, no crop.',
      },
    ],
    faqs: [
      {
        q: 'Can I download Instagram reels in HD?',
        a: 'Yes — reels are saved at their source resolution and the original aspect ratio is preserved.',
      },
      {
        q: 'Does it work on Instagram photo carousels?',
        a: 'Yes. Paste a /p/ URL containing multiple photos and every image is listed individually — download them all as a ZIP or just the ones you want.',
      },
      {
        q: 'Do I need to log into Instagram?',
        a: 'No. The tool only accesses publicly visible posts. Private accounts, stories, and DMs are out of scope.',
      },
      {
        q: 'Can I download a reel cover photo?',
        a: 'Yes. Paste the reel link and, once the preview shows, tap Save thumbnail under it. The cover image saves as a photo; the reel itself downloads separately.',
      },
      {
        q: 'Does Instagram see who downloaded a post?',
        a: 'No. There is no "downloaded by" signal exposed to creators. That said, please respect the original creator and Instagram\'s terms when re-using content.',
      },
    ],
    featureList: [
      'Download Instagram reels in HD',
      'Save single Instagram photos at full resolution',
      'Pull every image from a carousel — individually or as ZIP',
      'No Instagram login required',
      'Public posts only — private accounts and stories not supported',
    ],
  },
  {
    slug: 'youtube-downloader',
    name: 'YouTube',
    brandLabel: 'YouTube & Shorts downloader',
    metaTitle: 'YouTube & Shorts Downloader — MP4 HD & MP3 Audio',
    metaDescription:
      'Download YouTube videos and Shorts in HD as MP4, or extract the audio as MP3. Paste youtube.com/watch, youtu.be, or /shorts/ links — no install.',
    h1: 'YouTube & Shorts Downloader — MP4 HD & MP3',
    tagline:
      'Save YouTube videos and Shorts as HD MP4 or extract clean MP3 audio.',
    intro:
      'Paste any youtube.com/watch?v=…, youtu.be/…, or /shorts/… link. The tool resolves the stream so you can preview it, save the MP4 in HD, or pull the soundtrack as an MP3 — useful for podcasts, lectures, or trending audio. Age-restricted, private, and members-only videos aren\'t supported.',
    steps: [
      {
        name: 'Copy the YouTube link',
        text: 'Open the video or Short in YouTube and tap Share under it, then Copy. The link looks like youtu.be/… or youtube.com/shorts/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the YouTube link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality, or the MP3 if you only want the sound.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#FF0000] text-white',
      grad: 'from-red-500 via-rose-500 to-pink-500',
      ring: 'ring-red-500/30',
      glow: 'shadow-red-500/30',
    },
    urlExamples: [
      'youtube.com/watch?v=…',
      'youtu.be/…',
      'youtube.com/shorts/…',
      'm.youtube.com/watch?v=…',
    ],
    cards: [
      {
        title: '🎬 HD MP4 video',
        body: 'Get the highest available MP4 quality — up to 1080p where the source supports it — without a browser extension or installed app.',
      },
      {
        title: '🎵 MP3 audio extract',
        body: 'Pull just the soundtrack as a clean MP3, for music, lectures and podcasts. A supporter feature on YouTube, which now keeps its audio behind a login.',
      },
      {
        title: '⚡ Shorts ready',
        body: 'Vertical YouTube Shorts (/shorts/…) are first-class citizens — saved in their native 9:16 aspect ratio at source resolution.',
      },
      {
        title: '📚 Whole playlists, one paste',
        body: 'Supporters can paste a playlist?list=… link and it expands into individual videos automatically — de-duplicated and queued in order.',
      },
      {
        title: '🔗 Every YouTube link shape',
        body: 'youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…, /embed/ and /live/ links, and the m. and music. versions of watch links all work. A channel or profile link is not a video, and the tool says so.',
      },
      {
        title: '📲 Share, Copy link, paste',
        body: 'In the YouTube app tap Share under a video or Short, then Copy link, and paste it above. It runs in the browser on iPhone, Android and computers, with no app to install.',
      },
    ],
    faqs: [
      {
        q: 'Can I download YouTube Shorts?',
        a: 'Yes. Paste any youtube.com/shorts/… link, or the youtu.be/… link the Share button copies, and the tool resolves the stream so you can preview it and save the MP4. Shorts are YouTube’s version of reels and keep their vertical shape.',
      },
      {
        q: 'How do I download a YouTube Short as MP3 or audio?',
        a: 'Paste the Short link and switch the format to MP3. MP3 from YouTube is a supporter feature, because YouTube keeps its audio behind a login. Saving the Short as a video stays free.',
      },
      {
        q: 'Which YouTube links work?',
        a: 'youtube.com/watch?v=…, youtu.be/…, youtube.com/shorts/…, /embed/ and /live/ links, including the m. and music. versions. A playlist link expands into one row per video for supporters. A channel or profile link is not a video, so paste the link to one video.',
      },
      {
        q: "What's the maximum quality?",
        a: 'Up to 1080p MP4 when the source supports it. Some videos top out at 720p depending on the original upload.',
      },
      {
        q: 'Why can some videos not be saved?',
        a: 'Age-restricted, private, members-only and region-blocked videos cannot be fetched. When YouTube restricts free extraction for a video, the tool falls back to an embedded preview so you can still watch it inline.',
      },
    ],
    featureList: [
      'Download YouTube videos as HD MP4',
      'Save YouTube Shorts in native vertical format',
      'Extract MP3 audio from any video',
      'Preview before downloading',
      'No browser extension, no install',
    ],
  },
  {
    slug: 'facebook-downloader',
    name: 'Facebook',
    brandLabel: 'Facebook video & reels downloader',
    metaTitle: 'Facebook Reels Downloader — HD Reels & Videos, No App',
    metaDescription:
      'Download Facebook reels and videos in HD. Copy the link from the Share menu, paste it here and save the MP4 on any phone or computer: no app, no login.',
    h1: 'Facebook Reels & Video Downloader — HD, No App',
    tagline:
      'Download Facebook videos, watch clips, and reels in HD straight to your device.',
    intro:
      'Paste any public Facebook video, watch clip, or reel URL — facebook.com/…/videos/…, fb.watch/…, or facebook.com/reel/… — and the tool extracts the HD stream for preview and download. No Facebook login, no extension, no app required. Private posts and videos from private groups can\'t be fetched.',
    steps: [
      {
        name: 'Copy the Facebook link',
        text: 'Open the public video or reel on Facebook and tap Share, then Copy link. The link looks like fb.watch/… or facebook.com/reel/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Facebook link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality, or the MP3 if you only want the sound.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#1877F2] text-white',
      grad: 'from-blue-500 via-sky-500 to-cyan-500',
      ring: 'ring-blue-500/30',
      glow: 'shadow-blue-500/30',
    },
    urlExamples: [
      'facebook.com/.../videos/…',
      'fb.watch/…',
      'facebook.com/reel/…',
      'facebook.com/watch/?v=…',
    ],
    cards: [
      {
        title: '🎬 HD video & watch clips',
        body: 'Public Facebook videos and Watch clips come through at the source resolution they were uploaded with — typically 720p or 1080p.',
      },
      {
        title: '🎞️ Reels — native vertical',
        body: 'Facebook Reels are saved in their native 9:16 vertical format, ready for re-sharing or archiving.',
      },
      {
        title: '🔗 fb.watch short links',
        body: 'Short fb.watch URLs work the same as full facebook.com URLs — the tool resolves the short link to the underlying video automatically.',
      },
      {
        title: '👥 Public Page and group posts',
        body: 'A video inside a public post (facebook.com/<page>/posts/… or a public group post) resolves the same as a direct video link. Posts you need to be logged in or a member to see can’t be read.',
      },
      {
        title: '📎 Share links from the app',
        body: 'The facebook.com/share/… links the Share menu copies for videos, reels and posts are followed to the real video automatically, so you can paste what the app gives you.',
      },
      {
        title: '🖼️ Photo posts too',
        body: 'A facebook.com/photo link or a photo post resolves to the image, so one box covers a video, a reel or a picture.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a Facebook reel on Android or iPhone?',
        a: 'Open the reel, tap Share, then Copy link. Open this page in your phone’s browser, paste the link and save the file. It works online, so there is no application to install. The reel keeps its native vertical 9:16 format.',
      },
      {
        q: 'Can I download videos from Facebook Watch, Pages and groups?',
        a: 'Yes, when they are public. Watch clips (facebook.com/watch/?v=…), videos on Pages and videos inside public posts or public group posts all resolve. If you have to log in or join the group to see it, the tool can’t read it.',
      },
      {
        q: 'Can I download a private Facebook video, a private group video or a story?',
        a: 'No. The tool opens a post the way a logged-out visitor would, so private videos, private-group videos and Facebook stories (which Facebook shows only to a logged-in account) fail with a clear message. It never asks for your Facebook password.',
      },
      {
        q: 'Which Facebook links work?',
        a: 'facebook.com/…/videos/…, fb.watch/…, facebook.com/reel/…, facebook.com/watch/?v=…, facebook.com/share/… links and public post links all work. Paste whichever the Share menu gives you.',
      },
      {
        q: 'Can I download Facebook reels without a watermark, and will the poster know?',
        a: 'Yes, without a watermark: you save the file Facebook serves for the video, and the tool adds no logo to it. A logo the creator edited into the video stays there. There is no “downloaded by” notice, so the poster is not told. Please respect the creator and Facebook’s terms when re-using their content.',
      },
    ],
    featureList: [
      'Download Facebook videos in HD',
      'Save Facebook Reels in native vertical format',
      'Works with fb.watch short links',
      'Public posts only — no login, no extension',
      'Preview the video before downloading',
    ],
  },
  {
    slug: 'pinterest-downloader',
    name: 'Pinterest',
    brandLabel: 'Pinterest video & image downloader',
    metaTitle: 'Pinterest Video & Image Downloader — Save Pins, No Login',
    metaDescription:
      'Download Pinterest videos and pin images in full quality. Paste a pinterest.com/pin/ or pin.it link and save the media instantly — free, no login, no app.',
    h1: 'Pinterest Video & Image Downloader — Free, No Login',
    tagline:
      'Save Pinterest video pins and full-resolution images straight to your device.',
    intro:
      'Paste any pinterest.com/pin/… or pin.it/… link and the tool resolves the underlying media — an idea-pin video or a full-size image — so you can preview and download it directly. It works online: no Pinterest login, no browser extension, nothing installed. Private boards and secret pins can’t be fetched.',
    steps: [
      {
        name: 'Copy the Pinterest link',
        text: 'Open the pin in Pinterest and tap Share, then Copy link. The link looks like pin.it/… or pinterest.com/pin/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Pinterest link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the video quality or the full-size image.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#E60023] text-white',
      grad: 'from-red-500 via-rose-500 to-red-600',
      ring: 'ring-red-500/30',
      glow: 'shadow-red-500/30',
    },
    urlExamples: [
      'pinterest.com/pin/…',
      'pin.it/…',
      'pinterest.co.uk/pin/…',
      'pinterest.de/pin/…',
    ],
    cards: [
      {
        title: '🎬 Video pins in HD',
        body: 'Pinterest idea-pin videos are saved at their source quality as a clean MP4 — no screen-recording, no re-encode.',
      },
      {
        title: '🖼️ Full-resolution images',
        body: 'Image pins download at full size, not the compressed thumbnail the app shows — ideal for mood boards and references.',
      },
      {
        title: '🔗 pin.it short links',
        body: 'Short pin.it URLs work the same as full pinterest.com links — the tool resolves the short link to the underlying pin automatically.',
      },
      {
        title: '📚 Download a whole board',
        body: 'A board link expands into its pins through the board’s public feed — every pin becomes a row you can resolve in one run.',
      },
      {
        title: '🎞️ Video pins, idea pins and image pins',
        body: 'A video pin saves as the tallest MP4 file Pinterest offers. An idea pin saves its first video. A pin that is only a picture saves the original image. Want only the cover of a video pin? Tap Save thumbnail once the preview shows.',
      },
      {
        title: '🧼 No watermark or logo added',
        body: 'The file is what Pinterest serves for that pin. This tool stamps nothing on it and does not re-encode it, so a saved image or video is clean for a reference folder or a mood board.',
      },
    ],
    faqs: [
      {
        q: 'Can I download Pinterest videos, idea pins and reels?',
        a: 'Yes. Paste the pin link and the tool resolves the MP4 so you can preview it and save it. Pinterest has no separate reel link: its short vertical videos are video pins and idea pins, and each has a normal pin link that works here.',
      },
      {
        q: 'How do I download Pinterest images without an app?',
        a: 'Open the pin, tap Share, then Copy link, paste it into the box on this page and save the image. It runs in any phone or desktop browser, with no app, no extension and no Pinterest account. The file is the original-size image, not the compressed preview shown in the feed.',
      },
      {
        q: 'Which Pinterest links work, and do pin.it links?',
        a: 'Links to a single pin: pinterest.com/pin/…, a country domain such as pinterest.co.uk/pin/…, and pin.it/… short links, which the tool follows to the pin. Copy the link from the pin’s Share menu, not from a search page or a profile.',
      },
      {
        q: 'Does it remove the Pinterest watermark?',
        a: 'There is nothing to remove: the tool saves the file Pinterest serves for the pin and adds no watermark or logo.',
      },
      {
        q: 'Can I download a whole board or a profile?',
        a: 'A board link expands into its pins for supporters: paste it and each pin becomes its own queue row. A profile link is not a pin, so the tool asks for a pin or board link instead. Private boards and secret pins can’t be fetched.',
      },
    ],
    featureList: [
      'Download Pinterest video pins in HD',
      'Save Pinterest images at full resolution',
      'Works with pin.it short links',
      'No Pinterest login, no extension, no install',
      'Preview the media before downloading',
    ],
  },
  {
    slug: 'reddit-video-downloader',
    name: 'Reddit',
    brandLabel: 'Reddit video downloader',
    metaTitle: 'Reddit Video Downloader — Save v.redd.it Videos with Audio',
    metaDescription:
      'Download Reddit videos in HD with sound, plus photos, galleries and GIFs. Paste a reddit.com or v.redd.it link: the audio is merged in, no login.',
    h1: 'Reddit Video Downloader — HD, With Sound',
    tagline:
      'Save Reddit videos with the audio track merged back in — the way they should download.',
    intro:
      'Reddit hosts a post’s video and its audio as two separate streams, which is why a naive “save video” grabs a silent clip. Paste any reddit.com/r/…/comments/… or v.redd.it/… link and the tool resolves both streams and merges them so you get the video with sound. It works online: no login, no extension, nothing installed.',
    steps: [
      {
        name: 'Copy the Reddit link',
        text: 'Open the post in Reddit and tap Share, then Copy link. On a computer, copy the address from the browser bar. It looks like reddit.com/r/…/comments/… or v.redd.it/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Reddit link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it. The video and its sound come merged in one file.',
      },
    ],
    accent: {
      chip: 'bg-[#FF4500] text-white',
      grad: 'from-orange-500 via-orange-600 to-red-500',
      ring: 'ring-orange-500/30',
      glow: 'shadow-orange-500/30',
    },
    urlExamples: [
      'reddit.com/r/sub/comments/…',
      'v.redd.it/…',
      'reddit.com/r/sub/s/…',
      'redd.it/…',
    ],
    cards: [
      {
        title: '🔊 Video with sound',
        body: 'Reddit splits video and audio into separate files. The tool fetches both and merges them, so your download isn’t a silent clip.',
      },
      {
        title: '🎬 HD quality',
        body: 'Clips are saved at the highest resolution the original post offers — up to 1080p on hosted v.redd.it videos.',
      },
      {
        title: '🔗 Every Reddit link',
        body: 'Full comment permalinks, /s/ share links, and bare v.redd.it / redd.it short URLs are all supported — paste any of them.',
      },
      {
        title: '📚 Import whole subreddits',
        body: 'Paste a subreddit or user page and the media posts become queue rows — videos and images only, pinned mod posts skipped.',
      },
      {
        title: '📱 Copy link, paste, save',
        body: 'In the Reddit app tap Share, then Copy link on the post, or copy the address on a computer. Paste it above and save one MP4 with the sound already in it. No Reddit account, nothing to install.',
      },
      {
        title: '🎚️ HD or Data saver',
        body: 'HD saves the tallest merged rendition Reddit lists for the post. Data saver saves the smallest, for a lighter file.',
      },
      {
        title: '🖼️ Photos, galleries and GIFs',
        body: 'Photo and gallery posts save as images, one at a time or all together. Reddit-hosted GIFs come through as MP4, and a crosspost resolves to the original hosted video.',
      },
    ],
    faqs: [
      {
        q: 'Why do Reddit videos download without sound elsewhere?',
        a: 'Reddit stores the video and audio as two separate streams. A plain “save” grabs only the video. This tool fetches both and merges them so the download has sound.',
      },
      {
        q: 'How do I download a Reddit video by link?',
        a: 'Open the post, tap Share, then Copy link. Paste it into the box on this page, pick HD or Data saver and save. You get one MP4 with the sound merged in, free and with no Reddit login.',
      },
      {
        q: 'What Reddit URL formats work?',
        a: 'reddit.com/r/…/comments/… permalinks (also on old.reddit.com and m.reddit.com), reddit.com/user/…/comments/… posts, reddit.com/gallery/… links, /s/ share links from the app, v.redd.it/… video links and redd.it/… short links. A v.redd.it link is followed to its post first. A subreddit or user page link expands into a queue for supporters.',
      },
      {
        q: 'Can I download Reddit photos, galleries and GIFs?',
        a: 'Yes. Paste the post link: a photo saves as an image, and a gallery opens in full so you can save one photo or all of them. A GIF that Reddit plays as a video saves as MP4, and a plain GIF file stays a GIF.',
      },
      {
        q: 'Which Reddit posts cannot be downloaded?',
        a: 'Text and link posts have no video. Posts in private or quarantined communities, age-gated posts and deleted posts cannot be fetched, and the tool never asks for your Reddit login. A video that Reddit only embeds from another site is not a Reddit video: paste that site’s own link instead.',
      },
    ],
    featureList: [
      'Download Reddit videos with the audio merged in',
      'Save v.redd.it clips in HD',
      'Works with permalinks, /s/ share links and redd.it',
      'Photos, galleries and GIFs save too',
      'No login, no app, no extension',
    ],
  },
  {
    slug: 'threads-video-downloader',
    name: 'Threads',
    brandLabel: 'Threads video & photo downloader',
    metaTitle: 'Threads Video Downloader — Videos & Photos, No Login',
    metaDescription:
      'Download videos and photos from Threads (threads.net) in full quality. Paste a threads.net/@user/post link and save the media instantly — free, no login.',
    h1: 'Threads Video & Photo Downloader — Free, No Login',
    tagline:
      'Save videos and photos from Threads posts in their original quality.',
    intro:
      'Paste any threads.net (or threads.com) post URL — threads.net/@username/post/… — and the tool resolves the attached media so you can preview and download the video or photo directly. It works online: no Threads or Instagram login, no extension, nothing installed. Private profiles can’t be fetched.',
    steps: [
      {
        name: 'Copy the Threads link',
        text: 'Open the post in Threads and tap the paper-plane icon, then Copy link. The link looks like threads.net/@user/post/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Threads link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-black text-white',
      grad: 'from-zinc-400 via-zinc-200 to-white',
      ring: 'ring-white/30',
      glow: 'shadow-white/20',
    },
    urlExamples: [
      'threads.net/@user/post/…',
      'threads.com/@user/post/…',
      'threads.net/t/…',
      'www.threads.net/@user/post/…',
    ],
    cards: [
      {
        title: '🎬 Videos in HD',
        body: 'Threads video posts are saved at their source resolution as a clean MP4 — no re-encode, no quality loss.',
      },
      {
        title: '🖼️ Photos at full size',
        body: 'Single photos and image posts download at full resolution, not the compressed inline preview.',
      },
      {
        title: '🧵 threads.net & threads.com',
        body: 'Both the threads.net and newer threads.com domains work, along with short /t/ links — paste whichever you copied.',
      },
      {
        title: '📱 Links from the Threads app',
        body: 'In the Threads app tap the paper-plane icon under a post, then Copy link. That share link is followed to the real post, so it works as copied. No Threads or Instagram login.',
      },
      {
        title: '📝 Text-only posts say so',
        body: 'A post with no video or photo returns a plain message that it has nothing to download, instead of an empty file.',
      },
    ],
    faqs: [
      {
        q: 'Can I download videos from Threads?',
        a: 'Yes. Paste a public Threads post link and the tool resolves the video so you can preview and save the MP4. In the app, tap the paper-plane icon, Copy link, then paste it here. No login is needed.',
      },
      {
        q: 'How do I download Threads photos and images?',
        a: 'Paste the post link. A post made of photos lists the photos its embed view shows, and a single photo saves at full size. A post with a video saves that video, and a long carousel may give you fewer photos than the post holds.',
      },
      {
        q: 'Do I need a Threads or Instagram login?',
        a: 'No. Only publicly visible posts are accessed. Posts from private profiles can’t be downloaded.',
      },
      {
        q: 'Which Threads links work?',
        a: 'threads.net/@user/post/…, threads.com/@user/post/…, short threads.net/t/… links and the threads.com/share/… links the app copies. A profile link such as threads.net/@user is not a post, and the tool asks for the post link.',
      },
      {
        q: 'Can I download a Threads video without a watermark, and in what quality?',
        a: 'Yes, without a watermark: you get the file Threads serves for the post, saved as is. The app does not re-encode it, and the resolution is whatever the poster uploaded.',
      },
    ],
    featureList: [
      'Download Threads videos in HD',
      'Save Threads photos at full resolution',
      'Works with threads.net and threads.com URLs',
      'No Threads or Instagram login required',
      'Preview the media before downloading',
    ],
  },
  {
    slug: 'snapchat-downloader',
    name: 'Snapchat',
    brandLabel: 'Snapchat Spotlight downloader',
    metaTitle: 'Snapchat Spotlight Downloader — Save Videos, No Login',
    metaDescription:
      'Download public Snapchat Spotlight videos in HD. Paste a snapchat.com/spotlight or story.snapchat.com link and save the MP4 instantly — free, no login, no app.',
    h1: 'Snapchat Spotlight Downloader — HD, No Login',
    tagline:
      'Save public Snapchat Spotlight clips and public stories straight to your device.',
    intro:
      'Paste a public Snapchat link — snapchat.com/spotlight/… or story.snapchat.com/… — and the tool resolves the clip so you can preview and download the MP4. No Snapchat login, no app, no extension. Private snaps and disappearing messages are not accessible — only content Snapchat publishes publicly.',
    steps: [
      {
        name: 'Copy the Snapchat link',
        text: 'Open the public Spotlight or story in Snapchat and tap Share, then Copy link. The link looks like snapchat.com/spotlight/… or story.snapchat.com/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Snapchat link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#FFFC00] text-black',
      grad: 'from-yellow-300 via-yellow-400 to-amber-400',
      ring: 'ring-yellow-400/40',
      glow: 'shadow-yellow-400/30',
    },
    urlExamples: [
      'snapchat.com/@name/spotlight/…',
      'snapchat.com/spotlight/…',
      'story.snapchat.com/…',
      'snapchat.com/t/…',
    ],
    cards: [
      {
        title: '🎬 Spotlight in HD',
        body: 'Public Snapchat Spotlight clips are saved at their source resolution as a clean, vertical MP4 — ready to re-share or archive.',
      },
      {
        title: '📖 Public stories',
        body: 'Public profile stories on story.snapchat.com resolve the same way — preview the clip, then download it.',
      },
      {
        title: '🔗 Links from the app',
        body: 'The Snapchat app shares Spotlights as snapchat.com/@name/spotlight/…, and older ones as snapchat.com/spotlight/… or snapchat.com/t/…. Paste whichever you have.',
      },
      {
        title: '🎵 Spotlight sound as MP3',
        body: 'Want only the sound? Switch the format to MP3 before you paste, and the audio of the clip is saved instead of the video.',
      },
      {
        title: '📱 Save a Spotlight to your phone',
        body: 'In Snapchat, tap Share on the Spotlight, then Copy link. Open this page in your phone’s browser, paste the link and save the video to your iPhone or Android. Nothing to install.',
      },
      {
        title: '🔒 Public content only',
        body: 'Only content Snapchat publishes publicly can be fetched. Private snaps, chats, and disappearing messages are never accessible.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a Snapchat Spotlight video?',
        a: 'Open the Spotlight, tap Share, then Copy link. Paste the link into the box on this page and save the MP4. It is free, and you don’t need a Snapchat login or an app.',
      },
      {
        q: 'Can I download someone’s private snaps or chats?',
        a: 'No. Only publicly published content (Spotlight and public profile stories) can be accessed. Private snaps and messages are never in scope.',
      },
      {
        q: 'Will the other person know I saved their Spotlight clip?',
        a: 'There’s no “downloaded by” notification for public Spotlight content. Please respect the creator and Snapchat’s terms when re-using it.',
      },
      {
        q: 'What Snapchat URL formats are supported?',
        a: 'snapchat.com/@name/spotlight/… (what the app shares now), snapchat.com/spotlight/…, story.snapchat.com/…, and short snapchat.com/t/… links. A profile link such as snapchat.com/add/… names a person, not a clip, so open the Spotlight first and copy its link.',
      },
      {
        q: 'Why does my Snapchat link fail to process?',
        a: 'Usually the Spotlight was deleted or the story expired, and the tool tells you when Snapchat says so. A single Snap shared from the app does not work either: its web page shows only the creator’s profile, not the Snap.',
      },
    ],
    featureList: [
      'Download public Snapchat Spotlight clips in HD',
      'Save public profile stories as MP4',
      'Native vertical format preserved',
      'No Snapchat login, no app, no extension',
      'Public content only — private snaps never accessed',
    ],
  },
  {
    slug: 'twitch-clip-downloader',
    name: 'Twitch',
    brandLabel: 'Twitch clip downloader',
    metaTitle: 'Twitch Clip Downloader: Download Twitch Clips in HD MP4',
    metaDescription:
      'Download Twitch clips as HD MP4. Paste a clips.twitch.tv or twitch.tv/…/clip/ link, check the preview and save the clip: free, no login, no watermark.',
    h1: 'Twitch Clip Downloader: Save Clips as HD MP4',
    tagline:
      'Download any public Twitch clip as an MP4 in its original quality.',
    intro:
      'Paste a Twitch clip link (clips.twitch.tv/… or twitch.tv/<channel>/clip/…) and the tool finds the clip’s own file, so you can preview it and download the MP4. No Twitch login, no extension, nothing installed. Full streams (VODs) are not a file, so they can’t be saved here: make a clip of the part you want.',
    steps: [
      {
        name: 'Copy the Twitch link',
        text: 'Open the clip on Twitch and click Share, then Copy link. The link looks like clips.twitch.tv/… or twitch.tv/channel/clip/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Twitch link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#9146FF] text-white',
      grad: 'from-violet-500 via-purple-500 to-fuchsia-500',
      ring: 'ring-violet-500/30',
      glow: 'shadow-violet-500/30',
    },
    urlExamples: [
      'clips.twitch.tv/…',
      'twitch.tv/channel/clip/…',
      'm.twitch.tv/clip/…',
    ],
    cards: [
      {
        title: '🎬 Clips in HD',
        body: 'Twitch clips are saved at their source resolution as a clean MP4 — perfect for compilations, reactions, or re-sharing off-platform.',
      },
      {
        title: '📼 What about full streams?',
        body: 'A past broadcast (twitch.tv/videos/…) is hours of video cut into thousands of pieces, not a file, and it can’t be saved here. Open it on Twitch, press the Clip button at the moment you want, and paste the link to that clip.',
      },
      {
        title: '🔗 Clip & channel links',
        body: 'Both clips.twitch.tv short links and full twitch.tv/<channel>/clip/… URLs are supported — paste whichever you copied.',
      },
      {
        title: '🎞️ Clip, VOD or live stream',
        body: 'A clip is a short MP4 file, up to 60 seconds, that Twitch keeps: that is what gets saved here. A VOD and a live stream have no file to download. The Clip button on Twitch cuts just the part you want out of either one.',
      },
      {
        title: '🎚️ HD or Data saver',
        body: 'HD saves the highest rendition Twitch lists for the clip. Data saver saves the smallest one, for a lighter file on a slow connection.',
      },
    ],
    faqs: [
      {
        q: 'Can I download Twitch clips?',
        a: 'Yes — paste a clips.twitch.tv or twitch.tv/<channel>/clip/… link and the tool resolves the MP4 so you can preview and save it.',
      },
      {
        q: 'Which Twitch links work?',
        a: 'clips.twitch.tv/<slug> and twitch.tv/<channel>/clip/<slug> links. On Twitch, open the clip, click Share, then Copy link. A channel link such as twitch.tv/name, a live stream, or a past broadcast (twitch.tv/videos/…) holds no clip to save.',
      },
      {
        q: 'Can I download a full Twitch VOD?',
        a: 'Not here. Twitch publishes a VOD as thousands of pieces and not as one file, so this tool saves clips only. Make a clip of the part you want and paste its link. If the stream is yours, Twitch lets you download it from your Creator Dashboard, under Video Producer.',
      },
      {
        q: 'What quality are downloaded clips?',
        a: 'HD saves the highest rendition Twitch lists for the clip, often 1080p for clips cut from HD streams. Data saver saves the smallest. The file is the clip as Twitch keeps it, with nothing added.',
      },
      {
        q: 'Why does my Twitch link fail?',
        a: 'The clip may be deleted or region restricted, or the link may be a channel, a live stream or a full broadcast instead of a clip. Anything behind a login cannot be fetched, and the tool never asks for your Twitch password.',
      },
    ],
    featureList: [
      'Download Twitch clips in HD MP4',
      'Pick HD or a lighter file',
      'Works with clips.twitch.tv and channel clip links',
      'No Twitch login, no extension, no install',
      'Preview the clip before downloading',
    ],
  },
  {
    slug: 'vimeo-downloader',
    name: 'Vimeo',
    brandLabel: 'Vimeo video downloader',
    metaTitle: 'Vimeo to MP4 Converter & Downloader — Free, in HD',
    metaDescription:
      'Turn a public Vimeo link into an MP4 file. Paste the vimeo.com link, pick HD or Data saver and save the video — free, no login, nothing to install.',
    h1: 'Vimeo to MP4 Downloader — Download Vimeo Videos in HD',
    tagline:
      'Save public Vimeo videos as MP4 in the highest quality the source offers.',
    intro:
      'Paste a public vimeo.com link and get the video as an MP4 you can preview and save. The tool reads Vimeo’s own player configuration and returns the direct progressive MP4, in the best rendition the video offers (commonly up to 1080p). It works online: no Vimeo login, no extension, nothing installed. Private, password-protected and domain-restricted videos can’t be fetched, and neither can the few videos Vimeo only streams.',
    steps: [
      {
        name: 'Copy the Vimeo link',
        text: 'Open the video on Vimeo and click the Share icon, then copy the link. The link looks like vimeo.com/123456789.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Vimeo link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick HD for the highest MP4 rendition or Data saver for a smaller file.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#1AB7EA] text-white',
      grad: 'from-sky-400 via-cyan-500 to-blue-500',
      ring: 'ring-sky-500/30',
      glow: 'shadow-sky-500/30',
    },
    urlExamples: [
      'vimeo.com/123456789',
      'player.vimeo.com/video/…',
      'vimeo.com/channels/…/…',
      'www.vimeo.com/…',
    ],
    cards: [
      {
        title: '🎬 HD MP4 downloads',
        body: 'Public Vimeo videos are saved at the highest progressive rendition available — commonly up to 1080p — as a clean MP4.',
      },
      {
        title: '⚡ Direct from Vimeo',
        body: 'The video is resolved through Vimeo’s own player config, so you get a real progressive file — not a screen-recording or re-encode.',
      },
      {
        title: '🎚️ Quality aware',
        body: 'Choose HD for the best rendition or Data saver for a lighter file — the tool picks the matching progressive source.',
      },
      {
        title: '📚 Channels & users in one run',
        body: 'A Vimeo channel or user link expands into their public videos through the feed — queue them all instead of pasting one by one.',
      },
      {
        title: '🔄 Vimeo to MP4 with no converter',
        body: 'There is nothing to convert or upload. Vimeo publishes a ready-made MP4 for most public videos, and the tool saves that file straight to your device. Free, with no account.',
      },
      {
        title: '▶️ When a video can only be played',
        body: 'Some Vimeo videos ship only as adaptive streams with no MP4 file. For those the tool shows the player so you can watch the video, and says it cannot be saved as a file.',
      },
    ],
    faqs: [
      {
        q: 'How do I convert a Vimeo link to MP4?',
        a: 'Paste the vimeo.com link above, check the preview, choose HD or Data saver and save. There is no conversion step: Vimeo publishes a ready-made MP4 for most public videos and the tool downloads that file. If a video has none, it can only be played, not saved.',
      },
      {
        q: 'Which Vimeo links work?',
        a: 'vimeo.com/<number>, player.vimeo.com/video/<number> and www.vimeo.com links. Copy the address from the browser bar or from the Share dialog on Vimeo. A channel or user page link expands into a queue of their public videos instead of one video.',
      },
      {
        q: 'What quality do I get?',
        a: 'The highest progressive rendition the video offers — often up to 1080p. Use the Data saver option for a smaller file.',
      },
      {
        q: 'Why does a Vimeo video only stream and not download?',
        a: 'A few Vimeo videos are delivered only as adaptive DASH with no progressive MP4. Those can’t be saved as a single file.',
      },
      {
        q: 'Why does my Vimeo link fail, and which videos cannot be saved?',
        a: 'Private, password-protected and domain-restricted videos cannot be fetched, and the tool never asks for a Vimeo login. A deleted video, or a link that is not a vimeo.com/<number> video page, fails too. A video that only streams shows the player instead of a file.',
      },
    ],
    featureList: [
      'Download public Vimeo videos as HD MP4',
      'Direct progressive file via Vimeo’s player config',
      'HD or Data-saver quality selection',
      'No Vimeo login, no extension, no install',
      'Preview the video before downloading',
    ],
  },
  {
    slug: 'dailymotion-downloader',
    name: 'Dailymotion',
    brandLabel: 'Dailymotion video downloader',
    metaTitle: 'Dailymotion Video Downloader — Save Videos as MP4',
    metaDescription:
      'Download public Dailymotion videos as MP4. Paste a dailymotion.com or dai.ly link and save the video file instantly — free, no login, no app install.',
    h1: 'Dailymotion Video Downloader — Save as MP4, No Login',
    tagline:
      'Save public Dailymotion videos as MP4 files you can keep on your phone or computer.',
    intro:
      'Paste any public dailymotion.com/video/… or dai.ly/… link and the tool resolves the video, shows a preview, and lets you save it as a file. No Dailymotion account, no extension, nothing installed. Some videos, mostly newer uploads, only stream: those open in a player here, with no file to save. Videos that need a login or are restricted to certain viewers can’t be fetched.',
    steps: [
      {
        name: 'Copy the Dailymotion link',
        text: 'Open the video on Dailymotion and click Share, then copy the link. It looks like dailymotion.com/video/x8abc12 or dai.ly/x8abc12.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the Dailymotion link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Pick quality or format',
        text: 'Check the preview, then pick the quality you want.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#0D0D0D] text-[#00AAFF]',
      grad: 'from-sky-400 via-blue-500 to-slate-900',
      ring: 'ring-sky-500/30',
      glow: 'shadow-sky-500/30',
    },
    urlExamples: [
      'dailymotion.com/video/x8abc12',
      'dai.ly/x8abc12',
      'www.dailymotion.com/video/…',
    ],
    cards: [
      {
        title: '🎬 Video saved as MP4',
        body: 'Public Dailymotion videos are resolved to a single video file you can preview first and then save. It is already an MP4, so no converter is needed.',
      },
      {
        title: '🔗 Short links work too',
        body: 'Both the full dailymotion.com/video/… address and the dai.ly/… short link from the Share button are recognised.',
      },
      {
        title: '🎚️ Quality aware',
        body: 'Choose HD for the best version the source offers or Data saver for a lighter file.',
      },
      {
        title: '🎵 Audio as MP3',
        body: 'Switch the format to MP3 and a Dailymotion link gives you just the soundtrack, for talks, music and shows you only want to listen to.',
      },
      {
        title: '📋 Several videos at once',
        body: 'Paste up to 20 Dailymotion links in one go. Each is checked in turn and saved to Recent, ready to download with one tap.',
      },
    ],
    faqs: [
      {
        q: 'Can I download any Dailymotion video?',
        a: 'Not every one. A public video can be saved when Dailymotion gives it out as a file. Many newer uploads only stream, so you get a player here and a note that there is no file. Videos that need a login, or that the uploader restricts to certain viewers or regions, can’t be fetched.',
      },
      {
        q: 'Which Dailymotion links work?',
        a: 'Links in the form dailymotion.com/video/<id> and the dai.ly/<id> short links. The ID is the code that starts with x, such as x8abc12, so dailymotion.com/video/x8abc12 and dai.ly/x8abc12 open the same video. A channel page or playlist address has no single video ID, so paste the link to one video.',
      },
      {
        q: 'How do I copy a Dailymotion link from the app?',
        a: 'In the Dailymotion app, open the video, tap Share, then Copy link. The app copies a dai.ly/… short link, and it works here exactly as copied.',
      },
      {
        q: 'Does it work on iPhone and Android?',
        a: 'Yes. It runs in the browser on iPhone, Android and computers, so nothing is installed. On iPhone, Safari puts the MP4 in Downloads in the Files app, and from there you can save it to Photos.',
      },
      {
        q: 'Can I save only the audio from a Dailymotion video?',
        a: 'Yes, when the video itself can be saved. Switch the format next to the paste box to MP3, then paste the link, and you get the soundtrack as an MP3 file. Pick MP3 again on a Dailymotion result and the site remembers it for your next Dailymotion links on this device.',
      },
    ],
    featureList: [
      'Download public Dailymotion videos as MP4',
      'Works with dailymotion.com and dai.ly links',
      'HD or Data-saver quality selection',
      'No Dailymotion login, no extension, no install',
      'Preview the video before downloading',
      'Save just the soundtrack as MP3',
    ],
  },
  {
    slug: 'linkedin-video-downloader',
    name: 'LinkedIn',
    brandLabel: 'LinkedIn video downloader',
    metaTitle: 'Free LinkedIn Video Downloader: Save Videos from Posts',
    metaDescription:
      'Download videos from public LinkedIn posts. Paste a linkedin.com/posts or feed/update link and save the video file — free, no login, no app install.',
    h1: 'LinkedIn Video Downloader — Public Posts, No Login',
    tagline:
      'Save the video from a public LinkedIn post as a file you can keep.',
    intro:
      'Paste the link of a public LinkedIn post — linkedin.com/posts/…, linkedin.com/feed/update/… or a lnkd.in share link — and the tool reads the video the post publishes, shows a preview, and lets you save it. Posts that can only be viewed while signed in can’t be fetched.',
    steps: [
      {
        name: 'Copy the post link',
        text: 'On the post, open the three-dot menu and choose Copy link to post. The link looks like linkedin.com/posts/… or lnkd.in/….',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the LinkedIn link into the box at the top of this page. The tool reads it and shows a preview.',
      },
      {
        name: 'Check the preview',
        text: 'If the post is public and carries a video, the preview appears. If not, you will see a message saying why.',
      },
      {
        name: 'Save the file',
        text: 'Save it to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#0A66C2] text-white',
      grad: 'from-sky-500 via-blue-600 to-blue-800',
      ring: 'ring-blue-500/30',
      glow: 'shadow-blue-500/30',
    },
    urlExamples: [
      'linkedin.com/posts/name_title-activity-123…',
      'linkedin.com/feed/update/urn:li:activity:…',
      'lnkd.in/…',
    ],
    cards: [
      {
        title: '🎬 Video from public posts',
        body: 'When a public post carries a video, the tool reads it from the page the post publishes and saves it as a file.',
      },
      {
        title: '🔗 Share links work too',
        body: 'Post links, feed update links and lnkd.in share links from the Copy link option are all recognised.',
      },
      {
        title: '🚪 Honest about limits',
        body: 'LinkedIn shows some videos only to signed-in members. Those can’t be fetched, and the tool says so instead of failing silently.',
      },
    ],
    faqs: [
      {
        q: 'Can I download any LinkedIn video?',
        a: 'Only videos in public posts that the post page itself publishes. Posts that can be viewed only while signed in can’t be fetched.',
      },
      {
        q: 'Which LinkedIn links work?',
        a: 'linkedin.com/posts/…, linkedin.com/feed/update/…, linkedin.com/pulse/… articles with a lead video, and lnkd.in share links.',
      },
      {
        q: 'Do I need a LinkedIn account?',
        a: 'No. The tool never asks for your LinkedIn login and doesn’t use your account. It only reads what a public post publishes.',
      },
      {
        q: 'Why does my LinkedIn link say no video was found?',
        a: 'The post may not contain a video, or LinkedIn may show it only to signed-in members. Open the link in a logged-out browser window: if you can’t see the video there, the tool can’t fetch it either.',
      },
      {
        q: 'What do I get when it works?',
        a: 'The video file the post publishes, with a preview first. LinkedIn decides the resolution, so the tool doesn’t offer a choice of quality.',
      },
    ],
    featureList: [
      'Download videos from public LinkedIn posts',
      'Works with post, feed update and lnkd.in links',
      'No LinkedIn login, no extension, no install',
      'Clear message when a post needs a login',
      'Preview the video before downloading',
    ],
  },
  {
    slug: 'telegram-downloader',
    name: 'Telegram',
    brandLabel: 'Telegram video downloader',
    metaTitle: 'Telegram Video Downloader — Save Public Channel Posts',
    metaDescription:
      'Download the video or photos from a public Telegram channel post. Paste a t.me link and save the MP4 or images — free, no login, no app install.',
    h1: 'Telegram Video Downloader — Public Channel Posts, No Login',
    tagline:
      'Save the video or photos from a public Telegram channel post as files you can keep.',
    intro:
      'Paste a link to a post in a public Telegram channel — t.me/<channel>/<number> — and the tool resolves it, shows a preview, and lets you save a video clip as an MP4 or the photos as images. No Telegram account, no extension, nothing installed. Private chats, groups and channels that are not public can’t be fetched.',
    steps: [
      {
        name: 'Copy the post link',
        text: 'In Telegram, open the post in a public channel, tap or right-click it and choose Copy Post Link. It looks like t.me/channelname/123.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the link into the box at the top of this page. The tool reads the post and shows a preview.',
      },
      {
        name: 'Check the preview',
        text: 'A post with a video shows the clip. A post with photos shows each picture, so you can choose what to save.',
      },
      {
        name: 'Save the file',
        text: 'Save the MP4 or the images to your phone or computer. No login and no app needed.',
      },
    ],
    accent: {
      chip: 'bg-[#26A5E4] text-white',
      grad: 'from-cyan-400 via-sky-500 to-blue-600',
      ring: 'ring-sky-500/30',
      glow: 'shadow-sky-500/30',
    },
    urlExamples: [
      't.me/channelname/123',
      't.me/s/channelname/123',
      'telegram.me/channelname/123',
    ],
    cards: [
      {
        title: '🎬 Clips saved as MP4',
        body: 'A public post that contains a video clip resolves to a video file you can preview first and then save.',
      },
      {
        title: '🖼️ Photos and albums',
        body: 'A post with one photo or an album gives you each image to save, without a screenshot.',
      },
      {
        title: '🚪 Honest about limits',
        body: 'Only public channel posts are readable. Private chats, groups and non-public channels can’t be fetched, and the tool says so.',
      },
    ],
    faqs: [
      {
        q: 'Can I download any Telegram video?',
        a: 'Only from posts in public channels, the ones you can also open at t.me/<channel>/<number> without signing in. Private chats, groups and channels that need an invite can’t be fetched.',
      },
      {
        q: 'Which Telegram links work?',
        a: 'Post links in the form t.me/<channel>/<number>, the t.me/s/<channel>/<number> web preview form, and telegram.me links. A link to a whole channel, an invite link or a t.me/c/… private link isn’t a single public post.',
      },
      {
        q: 'Do I need a Telegram account?',
        a: 'No. The tool never asks for your Telegram login and doesn’t use your account. It only reads what a public post publishes. To save TikTok, Instagram, YouTube or X videos without leaving Telegram, send the link to our bot, @SocialDownloaderSpaceBot.',
      },
      {
        q: 'Why does my Telegram link fail to process?',
        a: 'The channel may not be public, the post may have no video or photo, or Telegram may not show a very large video in its public preview. Open the link in a logged-out browser: if you can’t see the media there, the tool can’t fetch it either.',
      },
      {
        q: 'What do I get when it works?',
        a: 'The video file or the photos the post publishes, with a preview first. Telegram decides the quality, so the tool doesn’t offer a choice.',
      },
    ],
    featureList: [
      'Download videos and photos from public Telegram channel posts',
      'Works with t.me, t.me/s and telegram.me post links',
      'No Telegram login, no extension, no install',
      'Clear message when a post is not public',
      'Preview the media before downloading',
    ],
  },
  {
    slug: 'public-app-video-downloader',
    name: 'Public App',
    brandLabel: 'Public App video downloader',
    metaTitle: 'Public Video Downloader — Save Public App Videos by Link',
    metaDescription:
      'Download a video or photo from the Public App. Paste a public.app link and save the MP4 to your phone or computer: free, no login, nothing to install.',
    h1: 'Public App Video Downloader — Paste a Link, Save the MP4',
    tagline:
      'Save a video or photo from Public, the Indian local news and video app, as a file you can keep.',
    intro:
      'Paste the link of a post on the Public App — public.app/video/sp_… — and the tool reads the post, shows its cover and title, and saves the video as one MP4. A photo post gives you the photo. No Public account, no extension, nothing installed. It works in the browser of an Android phone, an iPhone or a computer.',
    steps: [
      {
        name: 'Copy the video link',
        text: 'In the Public App, open the video, tap Share and copy the link: it starts with link.publicapp.co.in and ends in a short code. On the website, copy the address of the video page, which starts with public.app/video/sp_ and ends in letters and numbers.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the link into the box at the top of this page. The tool reads the post and shows its title and cover.',
      },
      {
        name: 'Press download',
        text: 'Public publishes a video as short pieces. Your browser fetches them, joins them and shows the progress while it does.',
      },
      {
        name: 'Save the MP4',
        text: 'The finished video lands in your downloads as one MP4, ready to play offline or send on WhatsApp.',
      },
    ],
    accent: {
      chip: 'bg-[#0B7A44] text-white',
      grad: 'from-emerald-400 via-emerald-500 to-teal-600',
      ring: 'ring-emerald-500/30',
      glow: 'shadow-emerald-500/30',
    },
    urlExamples: ['public.app/video/sp_…', 'link.publicapp.co.in/…'],
    cards: [
      {
        title: '🎬 One MP4, with sound',
        body: 'The pieces of the video are joined into a single file with its original picture and sound. Nothing is compressed again.',
      },
      {
        title: '🖼️ Photo posts too',
        body: 'Many posts on Public are a photo with a headline. Paste the link and save the photo in the size it was published.',
      },
      {
        title: '📱 Made for a phone browser',
        body: 'No app and no sign-in. The video goes from Public straight to your phone and is joined there.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a Public App video by link?',
        a: 'Open the video in the Public App, tap Share and copy the link. Paste it into the box at the top of this page and press download. The video is saved as an MP4 in your downloads.',
      },
      {
        q: 'Which Public links work?',
        a: 'Links to a single post: the short one the app copies when you tap Share (link.publicapp.co.in) and the address on the website (public.app/video). A link to a profile, a city page or the home page of Public names no single video, so there is nothing to save from it.',
      },
      {
        q: 'Do I need a Public account?',
        a: 'No. The tool never asks for your phone number or your Public login. It reads only what the post shows to anyone who opens the link.',
      },
      {
        q: 'What quality does the video have?',
        a: 'The sharpest version Public publishes for that post. Many clips are recorded on a phone and published small, and the tool can’t add detail that isn’t there.',
      },
      {
        q: 'Why does my Public link fail?',
        a: 'The author may have deleted the post, or the app removed it; the tool says so when that happens. If the link opens normally in your browser, check that you copied all of it and try again.',
      },
    ],
    featureList: [
      'Download Public App videos as one MP4 with sound',
      'Save the photo from a photo post',
      'Works with public.app/video links and the short links the app shares',
      'No Public login, no extension, no install',
      'Clear message when a post was deleted',
    ],
  },
  {
    slug: 'douyin-downloader',
    name: 'Douyin',
    brandLabel: 'Douyin video downloader',
    metaTitle: 'Douyin Video Downloader — Save 抖音 Videos in HD MP4',
    metaDescription:
      'Download Douyin (抖音) videos in HD, every photo of a photo post, or only the sound. Paste a v.douyin.com link: free, no Douyin account, no app to install.',
    h1: 'Douyin Video Downloader — MP4, Photos & Audio',
    tagline:
      'Save videos and photo posts from Douyin, the Chinese TikTok, with a link and no Douyin account.',
    intro:
      'Paste a link from Douyin (抖音) — v.douyin.com/… from the Share button, or the address of the video on douyin.com — and the tool finds the post and saves the video as an MP4 at up to 1080p. A photo post gives you every photo. You need no Douyin account, no Chinese phone number and no app.',
    steps: [
      {
        name: 'Copy the Douyin link',
        text: 'In Douyin, open the video, tap the Share arrow (分享) and choose Copy link (复制链接). On a computer, copy the address of the video page on douyin.com.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste what you copied into the box at the top of this page. Douyin wraps the link in a line of Chinese text: paste all of it, the link is picked out for you.',
      },
      {
        name: 'Check the preview',
        text: 'The tool shows the title, the author and the cover, so you can see it found the right post before you save it.',
      },
      {
        name: 'Save the file',
        text: 'Save the video, the photos or only the sound to your phone or computer.',
      },
    ],
    accent: {
      chip: 'bg-[#FE2C55] text-white',
      grad: 'from-rose-500 via-pink-500 to-cyan-400',
      ring: 'ring-rose-500/30',
      glow: 'shadow-rose-500/30',
    },
    urlExamples: ['v.douyin.com/…', 'douyin.com/video/…', 'douyin.com/note/…'],
    cards: [
      {
        title: '🎬 Up to 1080p, one MP4',
        body: 'You get the video file Douyin holds for the post, with its sound, in a format every phone and computer plays. Nothing is compressed again.',
      },
      {
        title: '🖼️ Photo posts, every picture',
        body: 'Many Douyin posts are a set of photos with music. Paste the link to see all of them, then save the ones you want or the whole set as a ZIP.',
      },
      {
        title: '📋 Paste the whole share text',
        body: 'The Share button copies a code, a line of Chinese and the link together. There is nothing to clean up: paste it as it is.',
      },
      {
        title: '🌏 Nothing in Chinese to click',
        body: 'You don’t have to find your way around Douyin’s Chinese menus to save a video. This page is in your language and asks for the link only.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a Douyin video by link?',
        a: 'Tap Share (分享) on the video in Douyin and choose Copy link (复制链接). Paste it into the box at the top of this page and press download. The video is saved as an MP4 on your device.',
      },
      {
        q: 'Do I need a Douyin account or a Chinese phone number?',
        a: 'No. The tool never asks for a login. It reads only what a public post shows to anyone who opens its share link.',
      },
      {
        q: 'Can I download a Douyin video without a watermark?',
        a: 'Yes, without a watermark: you save the video file the author uploaded, and the tool adds no logo to it. Text or a logo the author edited into the video stays there.',
      },
      {
        q: 'Is Douyin the same as TikTok?',
        a: 'No. Both belong to ByteDance, but they are separate apps with separate videos, and a Douyin link does not open in TikTok. For tiktok.com links, use the TikTok page of this site.',
      },
      {
        q: 'Why does my Douyin link fail?',
        a: 'The author may have deleted the post or limited who can see it; the tool says so when that happens. A link to a profile, a sound or a LIVE names no single video: open one video, tap Share and copy that link.',
      },
    ],
    featureList: [
      'Download Douyin videos as MP4 at up to 1080p',
      'Save every photo of a Douyin photo post, one by one or as a ZIP',
      'Save only the sound of a Douyin video',
      'Works with v.douyin.com short links and the full share text',
      'No Douyin account, no Chinese phone number, no install',
    ],
  },
  {
    slug: 'rednote-downloader',
    name: 'RedNote',
    brandLabel: 'RedNote downloader',
    metaTitle: 'RedNote Downloader Without Watermark — Videos & Photos',
    metaDescription:
      'Download RedNote (Xiaohongshu, 小红书) videos and photos without the logo. Paste an xhslink.com link: free, no RedNote account and no app to install.',
    h1: 'RedNote Downloader — Videos & Photos, No Watermark',
    tagline:
      'Save videos and photo posts from RedNote, also called Xiaohongshu, with a link and no account.',
    intro:
      'Paste a link from RedNote (Xiaohongshu, 小红书), either xhslink.com/… from the Share button or the address of the post on rednote.com or xiaohongshu.com. The tool opens the post and saves the video as an MP4 without the RedNote logo. A photo post gives you every photo at full size. You need no account, no phone number and no app.',
    steps: [
      {
        name: 'Copy the RedNote link',
        text: 'In RedNote, open the post, tap the Share arrow and choose Copy link (复制链接). On a computer, copy the address of the post on rednote.com or xiaohongshu.com.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste what you copied into the box at the top of this page. RedNote puts the link inside a line of text: paste all of it, the link is picked out for you.',
      },
      {
        name: 'Check the preview',
        text: 'The tool shows the title, the author and the cover, so you can see it found the right post before you save it.',
      },
      {
        name: 'Save the file',
        text: 'Save the video, or the photos one by one or as a ZIP, to your phone or computer.',
      },
    ],
    accent: {
      chip: 'bg-[#FF2442] text-white',
      grad: 'from-red-500 via-rose-500 to-orange-400',
      ring: 'ring-red-500/30',
      glow: 'shadow-red-500/30',
    },
    urlExamples: ['xhslink.com/…', 'rednote.com/explore/…', 'xiaohongshu.com/explore/…'],
    cards: [
      {
        title: '🎬 The video without the logo',
        body: 'A video saved inside RedNote gets the RedNote logo and the author’s name drawn on it. Here you get the file without them, with its sound, as one MP4.',
      },
      {
        title: '🖼️ Every photo, full size',
        body: 'Most RedNote posts are a set of photos. Paste the link to see them all, then save the ones you want or the whole set as a ZIP. No logo is added in the corner.',
      },
      {
        title: '🔗 All of its links work',
        body: 'RedNote has changed its name and its links. Posts from rednote.com and xiaohongshu.com open here, and so do the short xhslink.com, xhslink.cn and r.rednote.com links.',
      },
      {
        title: '🌏 No account, no phone number',
        body: 'RedNote often asks a browser to log in before it shows a post. This page asks you for the link only, in your language.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a RedNote video?',
        a: 'Open the post in RedNote, tap Share and choose Copy link. Paste it into the box at the top of this page and press download. The video is saved as an MP4 on your device.',
      },
      {
        q: 'Can I save RedNote videos and photos without a watermark?',
        a: 'Yes, without the watermark RedNote adds: the tool picks the file that has no RedNote logo, and it adds no logo of its own. If RedNote offers only the copy with the logo, that is the one you get. Text or a logo the author edited into the post stays there.',
      },
      {
        q: 'Is RedNote the same as Xiaohongshu?',
        a: 'Yes. Xiaohongshu (小红书, “little red book”) is the Chinese name of the app, and RedNote is its international name. Links from both names work here.',
      },
      {
        q: 'What is an xhslink.com link?',
        a: 'It is the short link RedNote’s Share button copies. It leads to the post, so you can paste it here as it is, without opening it first.',
      },
      {
        q: 'Why does my RedNote link fail?',
        a: 'The author may have deleted the post or limited who can see it. Some posts open only inside the RedNote app, and the tool tells you when it was not shown the post. A link to a profile names no single post: open one post, tap Share and copy that link.',
      },
    ],
    featureList: [
      'Download RedNote videos as MP4 without the RedNote logo',
      'Save every photo of a RedNote post at full size, one by one or as a ZIP',
      'Works with xhslink.com, rednote.com and xiaohongshu.com links',
      'Paste the whole share text: the link is picked out for you',
      'No RedNote account, no phone number, no install',
    ],
  },
  {
    slug: 'sharechat-downloader',
    name: 'ShareChat',
    brandLabel: 'ShareChat video downloader',
    metaTitle: 'ShareChat Video Download by Link — MP4 & Photos, Free',
    metaDescription:
      'Download ShareChat videos, status clips and photos by link. Paste a sharechat.com link and save the MP4 or the picture: free, no login, no app to install.',
    h1: 'ShareChat Video Download by Link — Status & Photos',
    tagline:
      'Save ShareChat videos, status clips and photos to your phone with a link and no login.',
    intro:
      'Paste a ShareChat link, either the short b.sharechat.com/… one from the Share button or the address of the post on sharechat.com. The tool opens the post and saves the video as one MP4 with its sound. A photo post gives you the picture, in a larger size than the page shows. It works for posts in Hindi, Tamil, Telugu, Bengali and every other language on ShareChat.',
    steps: [
      {
        name: 'Copy the ShareChat link',
        text: 'In ShareChat, open the post, tap Share and choose Copy link. In a browser, copy the address of the post on sharechat.com.',
      },
      {
        name: 'Paste it into the box',
        text: 'Paste the link into the box at the top of this page. If the app copied some text with it, paste all of it: the link is picked out for you.',
      },
      {
        name: 'Check the preview',
        text: 'The tool shows the title, the author and the cover, so you can see it found the right post before you save it.',
      },
      {
        name: 'Save the file',
        text: 'Save the video or the photo to your phone or computer. It is then yours to send or to set as a status.',
      },
    ],
    accent: {
      chip: 'bg-amber-700 text-white',
      grad: 'from-amber-500 via-orange-500 to-rose-400',
      ring: 'ring-amber-500/30',
      glow: 'shadow-amber-500/30',
    },
    urlExamples: ['sharechat.com/post/…', 'sharechat.com/video/…', 'b.sharechat.com/…'],
    cards: [
      {
        title: '🎬 One MP4 with sound',
        body: 'You get the video file ShareChat plays on its page, in a format every phone opens. Nothing is compressed again and the tool adds no logo.',
      },
      {
        title: '💬 Ready for WhatsApp status',
        body: 'Good morning clips, love songs, festival wishes: save the video once, then set it as your status or send it in any chat from your gallery.',
      },
      {
        title: '🖼️ Photo posts too',
        body: 'Paste the link of a picture, a quote or a greeting card, and you save the image itself instead of a screenshot of the app.',
      },
      {
        title: '🔓 No ShareChat login',
        body: 'You need no account and no phone number. The tool reads only what a public post shows to anyone who opens its link.',
      },
    ],
    faqs: [
      {
        q: 'How do I download a ShareChat video by link?',
        a: 'Open the post in ShareChat, tap Share and choose Copy link. Paste it into the box at the top of this page and press download. The video is saved as an MP4 on your device.',
      },
      {
        q: 'Can I put a ShareChat video on my WhatsApp status?',
        a: 'Yes. Save the MP4 here, open WhatsApp, go to Status and pick the video from your gallery. WhatsApp may cut a long video into parts.',
      },
      {
        q: 'Can I download ShareChat photos?',
        a: 'Yes. Paste the link of a photo post and save the picture. It comes as the image file ShareChat holds, larger than the one on the page.',
      },
      {
        q: 'Does the video have a ShareChat watermark?',
        a: 'The tool adds no logo. You save the same file that ShareChat plays on its page, so text or a logo that is already part of that video stays there.',
      },
      {
        q: 'Why does my ShareChat link fail?',
        a: 'The author may have deleted the post or limited who can see it; the tool says so when that happens. A link to a profile or a chat room names no single post: open one post, tap Share and copy that link.',
      },
    ],
    featureList: [
      'Download ShareChat videos as one MP4 with sound',
      'Save the picture of a ShareChat photo post',
      'Save status clips to set on WhatsApp',
      'Works with sharechat.com links and short b.sharechat.com links',
      'No ShareChat account, no phone number, no install',
    ],
  },
]

export const platformsBySlug: Record<PlatformSlug, Platform> = platforms.reduce(
  (acc, p) => {
    acc[p.slug] = p
    return acc
  },
  {} as Record<PlatformSlug, Platform>,
)
