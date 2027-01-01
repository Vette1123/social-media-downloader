import { afterEach, expect, it, vi } from 'vitest'

import * as stub from '../../cloudflare/stubs/ytdlp.js'
import * as real from './ytdlp'

afterEach(() => vi.unstubAllEnvs())

// wrangler.jsonc gives the Worker the stub, so it must answer what the real module would.
it('answers on Cloudflare what the real yt-dlp module answers there', async () => {
  vi.stubEnv('DEPLOY_TARGET', 'cloudflare')
  const link = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'
  expect(Object.keys(stub).sort()).toEqual(['ytdlpInfo', 'ytdlpProbe'])
  expect(await stub.ytdlpInfo()).toBe(await real.ytdlpInfo(link))
  expect(await stub.ytdlpProbe()).toBe(await real.ytdlpProbe(link, 'video'))
})
