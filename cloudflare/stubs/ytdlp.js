// What src/lib/ytdlp.ts answers on Cloudflare anyway: there is no binary to run. The
// Worker gets this instead (wrangler.jsonc `alias`), because every isolate compiles the
// whole bundle. src/lib/ytdlpStub.test.ts holds the two together.
export const ytdlpInfo = async () => null
export const ytdlpProbe = async () => null
