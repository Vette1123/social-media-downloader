/** The URL slugs alone, so client code can name a page without its 42 KB of copy. */
export const PLATFORM_SLUGS = [
  'video-downloader',
  'tiktok-downloader',
  'twitter-video-downloader',
  'instagram-downloader',
  'youtube-downloader',
  'facebook-downloader',
  'pinterest-downloader',
  'reddit-video-downloader',
  'threads-video-downloader',
  'snapchat-downloader',
  'twitch-clip-downloader',
  'vimeo-downloader',
  'dailymotion-downloader',
  'linkedin-video-downloader',
  'telegram-downloader',
  'public-app-video-downloader',
  'douyin-downloader',
  'rednote-downloader',
  'sharechat-downloader',
] as const

export type PlatformSlug = (typeof PLATFORM_SLUGS)[number]
