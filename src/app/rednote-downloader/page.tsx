import { PlatformLanding } from '@/components/PlatformLanding'
import { platformMetadata } from '@/lib/pageMetadata'

export const metadata = platformMetadata('rednote-downloader')

export default function Page() {
  return <PlatformLanding slug='rednote-downloader' />
}
