import { PlatformLanding } from '@/components/PlatformLanding'
import { platformMetadata } from '@/lib/pageMetadata'

export const metadata = platformMetadata('public-app-video-downloader')

export default function Page() {
  return <PlatformLanding slug='public-app-video-downloader' />
}
