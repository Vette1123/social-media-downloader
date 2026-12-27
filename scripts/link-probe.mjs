// Resolve real links through the real Downloader, from this machine.
//
//   pnpm link:probe [--audio] [--live [--save <file>]] <url> [url…]
//
// Prints, per link, what the chain returned (title, media count, file host) or
// the exact error a visitor would see. It runs from a home connection, not a
// Cloudflare colo, so a link that resolves here and fails in production points
// at an origin block, not at the parser. Exits 1 when any link fails, so a
// before/after run of the same list is a red/green check.
//
// --live asks the deployed site instead (the Worker's address, not this one),
// past its resolve cache. The same list without and with --live tells an origin
// block from a dead link. One request every 2 s: a handful of links, never a sweep.
//
// --save <file> also writes the first link's media, only ever through our own proxy, so
// `pnpm watermark:flow --clip <file>` can time a save a visitor reported. A <file> ending in
// .mp3 or .m4a gets the audio button's file as the browser's download manager receives it;
// `ffprobe` on it must list one track.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createViteServer } from "vitest/node";

const root = fileURLToPath(new URL("..", import.meta.url));
// --audio runs the MP3 flow (Downloader mode "audio") instead of the video one.
const args = process.argv.slice(2);
const mode = args.includes("--audio") ? "audio" : "auto";
const live = args.includes("--live");
const saveAt = args.indexOf("--save");
const saveTo = saveAt === -1 ? null : args[saveAt + 1];
const urls = args.filter((a, i) => !a.startsWith("--") && (saveAt === -1 || i !== saveAt + 1));
if (urls.length === 0 || (saveAt !== -1 && !(live && saveTo))) {
  console.error("usage: pnpm link:probe [--audio] [--live [--save <file>]] <url> [url…]");
  process.exit(2);
}

const LIVE = "https://www.socialdownloader.space/api/download";

/** The deployed resolver's answer, in the shape Downloader returns or throws. */
async function askLive(url) {
  // The resolve cache is keyed on the pasted link, so a fresh query skips it.
  const fresh = new URL(url);
  fresh.searchParams.set("r", String(Date.now()));
  const response = await fetch(LIVE, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: fresh.href, ...(mode === "audio" && { format: "audio" }) }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await response.json().catch(() => null);
  if (!body?.success) throw new Error(`${response.status}: ${body?.error ?? "no JSON body"}`);
  const { title, images } = body.metadata ?? {};
  return { title, images, downloadUrl: body.downloadUrl, musicUrl: body.audioUrl };
}

/** Write what a visitor's browser receives for this answer, from our site only. */
async function save(media, file) {
  if (!media?.startsWith("/")) throw new Error("--save needs a file served by our own proxy");
  const response = await fetch(new URL(media, LIVE), { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`the file answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  writeFileSync(file, bytes);
  console.log(`     saved ${(bytes.length / 1e6).toFixed(1)} MB (${response.headers.get("content-type")})`);
}

const vite = await createViteServer({
  root,
  configFile: false,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": join(root, "src") } },
});

let failed = 0;
try {
  const { Downloader } = await vite.ssrLoadModule("/src/lib/downloader.ts");
  const { detectPlatform, extractLink } = await vite.ssrLoadModule(
    "/src/lib/validator.ts",
  );
  for (const raw of urls) {
    const url = extractLink(raw) ?? raw;
    const started = Date.now();
    try {
      if (live && raw !== urls[0]) await new Promise((r) => setTimeout(r, 2000));
      const data = live ? await askLive(url) : await new Downloader({ mode }).downloadVideo(url);
      const items = data.images?.length ?? 0;
      const media = data.downloadUrl || data.musicUrl;
      // A proxied result is a same-origin path (/api/video?url=…), not a URL.
      let file = "gallery";
      if (media) file = media.startsWith("/") ? media.split("?")[0] : new URL(media).host;
      console.log(
        `ok   ${detectPlatform(url)}  ${url}\n     ${items ? `${items} items` : file}  "${String(data.title).slice(0, 60)}"  ${Date.now() - started}ms`,
      );
      if (saveTo && raw === urls[0]) {
        const isSound = /\.(mp3|m4a)$/i.test(saveTo);
        await save(isSound ? `${data.musicUrl}&dl=probe.mp3` : media, saveTo);
      }
    } catch (e) {
      failed++;
      console.log(
        `FAIL ${detectPlatform(url)}  ${url}\n     ${e instanceof Error ? e.message : e}  ${Date.now() - started}ms`,
      );
    }
  }
} finally {
  await vite.close();
}
console.log(`${urls.length - failed}/${urls.length} resolved`);
process.exit(failed ? 1 : 0);
