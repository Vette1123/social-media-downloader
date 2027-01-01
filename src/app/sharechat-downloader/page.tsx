import { PlatformLanding } from '@/components/PlatformLanding'
import { platformMetadata } from '@/lib/pageMetadata'

export const metadata = platformMetadata('sharechat-downloader')

export default function Page() {
  return <PlatformLanding slug='sharechat-downloader' />
}
