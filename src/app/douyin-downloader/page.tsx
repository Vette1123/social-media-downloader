import { PlatformLanding } from '@/components/PlatformLanding'
import { platformMetadata } from '@/lib/pageMetadata'

export const metadata = platformMetadata('douyin-downloader')

export default function Page() {
  return <PlatformLanding slug='douyin-downloader' />
}
