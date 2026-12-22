/**
 * Client-side watermark removal for downloaded videos.
 *
 * Decoding, frame repair and re-encoding all run in the browser through
 * WebCodecs + mediabunny, so it works on the static Cloudflare deploy with no
 * server compute and no ffmpeg. The pure detection/inpainting math lives in
 * watermarkEngine.ts; this module only wires it to canvas and mediabunny.
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSampleSink,
  WebMOutputFormat,
  getFirstEncodableVideoCodec,
  type InputVideoTrack,
  type VideoCodec,
} from 'mediabunny'
import { runInTurns } from './cleanGuard'
import {
  createMarkTracker,
  holeAt,
  inpaintMask,
  isCornerMark,
  planPatches,
  scanOverlaySamples,
  type Hole,
  type Patch,
  type OverlayAnalysis,
  type SampledFrame,
} from './watermarkEngine'

export type ProgressCallback = (fraction: number) => void

/**
 * ponytail: the cleaned file is held in memory and encoded while the visitor
 * waits, so a longer video is saved as it came. Raise it once output streams.
 */
const MAX_SECONDS = 600

/** Longest analysis frame edge; bounds memory and keeps detection fast on 4K. */
const MAX_ANALYSIS_EDGE = 960
/** Enough for scene edges to average out, at about 2 MB a frame. */
const SAMPLE_COUNT = 16

export function canCleanVideos(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined'
  )
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}

function make2dContext(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  // `false` keeps frames on the GPU. Left unset, Chrome moves the canvas to the
  // CPU after a few reads, which made 60 s of 1080p take 20 s instead of 5 s.
  const ctx = canvas.getContext('2d', { willReadFrequently: false })
  if (!ctx) throw new Error('2D canvas is not available in this browser.')
  return { canvas, ctx }
}

/** Fewer keyframes than this say too little about the whole video. */
const MIN_KEYFRAMES = 12

/**
 * When to sample. A keyframe decodes on its own, while a frame between two of
 * them costs every frame since the last one: 2 s of waiting on a 60 s 1080p clip.
 */
async function sampleTimes(track: InputVideoTrack, duration: number): Promise<number[]> {
  const even = Array.from({ length: SAMPLE_COUNT }, (_, i) => (duration * (i + 0.5)) / SAMPLE_COUNT)
  const sink = new EncodedPacketSink(track)
  const keys = new Set<number>()
  for (const time of even) {
    const packet = await sink.getKeyPacket(time, { metadataOnly: true })
    if (packet) keys.add(packet.timestamp)
  }
  return keys.size >= MIN_KEYFRAMES ? [...keys] : even
}

/** Decode a few frames spread across the video and look for persistent marks. */
async function analyze(
  input: Input,
  videoTrack: InputVideoTrack,
  signal?: AbortSignal,
  onActivity?: () => void,
): Promise<OverlayAnalysis | null> {
  onActivity?.()
  if (!(await videoTrack.canDecode())) return null
  const width = await videoTrack.getDisplayWidth()
  const height = await videoTrack.getDisplayHeight()
  const duration = await input.computeDuration()
  if (!width || !height || !(duration > 0) || duration > MAX_SECONDS) return null

  // Bounded size: sixteen full 4K frames would be half a gigabyte, and the
  // analysis only needs to locate marks, not preserve grain.
  const scale = Math.min(1, MAX_ANALYSIS_EDGE / Math.max(width, height))
  const aw = Math.max(1, Math.round(width * scale))
  const ah = Math.max(1, Math.round(height * scale))
  const times = await sampleTimes(videoTrack, duration)
  const { ctx } = make2dContext(aw, ah)
  const frames: SampledFrame[] = []
  for await (const sample of new VideoSampleSink(videoTrack).samplesAtTimestamps(times)) {
    onActivity?.()
    if (!sample) continue
    try {
      throwIfAborted(signal)
      sample.draw(ctx, 0, 0, aw, ah)
      const { data } = ctx.getImageData(0, 0, aw, ah)
      frames.push({ time: sample.timestamp, rgba: data, width: aw, height: ah })
    } finally {
      sample.close()
    }
  }
  throwIfAborted(signal)
  return runInTurns(scanOverlaySamples(frames), signal, onActivity)
}

async function pickOutputFormat(
  width: number,
  height: number,
): Promise<{
  format: Mp4OutputFormat | WebMOutputFormat
  videoCodec: VideoCodec
}> {
  const mp4 = new Mp4OutputFormat()
  const webm = new WebMOutputFormat()
  const attempts: Array<{
    format: Mp4OutputFormat | WebMOutputFormat
    codecs: VideoCodec[]
  }> = [
    { format: mp4, codecs: ['avc', 'av1', 'vp9'] },
    { format: webm, codecs: ['vp9', 'vp8', 'av1'] },
  ]
  for (const attempt of attempts) {
    const supported = attempt.format.getSupportedVideoCodecs()
    const allowed = attempt.codecs.filter((codec) => supported.includes(codec))
    if (allowed.length === 0) continue
    try {
      const codec = await getFirstEncodableVideoCodec(allowed, { width, height })
      if (codec) return { format: attempt.format, videoCodec: codec }
    } catch {
      // Try the next container/codec set.
    }
  }
  throw new Error('No browser video encoder is available for this video.')
}

/**
 * Remove the marks of a downloaded video, or resolve to null when there is
 * nothing to remove, so the caller saves the original bytes. Audio packets are
 * copied untouched whenever the container allows it.
 */
export async function cleanVideo(
  blob: Blob,
  onProgress?: ProgressCallback,
  signal?: AbortSignal,
  onActivity?: () => void,
): Promise<Blob | null> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const videoTrack = await input.getPrimaryVideoTrack()
    if (!videoTrack) return null
    const found = await analyze(input, videoTrack, signal, onActivity)
    if (!found) return null
    onActivity?.()
    const pinned = found.pinned
      .filter((mark) => isCornerMark(mark.box, found.picture))
      .map((mark) => holeAt(mark.box, mark.shape, found.width, found.height))
    if (pinned.length === 0 && found.moving.length === 0) return null

    // H.264 encoders only take even dimensions.
    const width = Math.max(2, (await videoTrack.getDisplayWidth()) & ~1)
    const height = Math.max(2, (await videoTrack.getDisplayHeight()) & ~1)
    const { format, videoCodec } = await pickOutputFormat(width, height)
    onActivity?.()

    const { canvas, ctx } = make2dContext(width, height)
    const pinnedPatches = planPatches(pinned, width, height)
    const track = createMarkTracker(found.moving, found.width, found.height)
    const small = make2dContext(found.width, found.height)
    // Shrunk on the GPU from the drawn frame: drawing the decoded frame into a
    // readable canvas instead took 60 s of 1080p from 5 s to 12 s.
    const movingHoles = (): Hole[] => {
      small.ctx.drawImage(canvas, 0, 0, found.width, found.height)
      return track(({ x, y, w, h }) => small.ctx.getImageData(x, y, w, h).data)
    }
    const patchesFor = (): Patch[] => {
      if (found.moving.length === 0) return pinnedPatches
      const moving = movingHoles()
      return moving.length === 0 ? pinnedPatches : planPatches([...pinned, ...moving], width, height)
    }

    const target = new BufferTarget()
    const conversion = await Conversion.init({
      input,
      output: new Output({ format, target }),
      tracks: 'primary',
      video: {
        codec: videoCodec,
        quality: new Quality('high'),
        width,
        height,
        fit: 'fill',
        keyFrameInterval: 2,
        forceTranscode: true,
        // Bake rotation in first, so frames match what the editor showed.
        allowTransformationMetadata: false,
        process: (sample) => {
          sample.draw(ctx, 0, 0, width, height)
          for (const { area, mask } of patchesFor()) {
            const image = ctx.getImageData(area.x, area.y, area.w, area.h)
            inpaintMask(image.data, area.w, area.h, mask)
            ctx.putImageData(image, area.x, area.y)
          }
          return canvas
        },
      },
    })
    // A cleaned video that silently lost its sound is worse than an error.
    const audioTrack = await input.getPrimaryAudioTrack()
    const lostAudio =
      audioTrack !== null && !conversion.utilizedTracks.some((t) => t.id === audioTrack.id)
    if (!conversion.isValid || lostAudio) {
      const reasons = conversion.discardedTracks.map((t) => `${t.track.type}: ${t.reason}`)
      throw new Error(`This file cannot be converted here (${reasons.join(', ')}).`)
    }
    onActivity?.()
    conversion.onProgress = (fraction) => onProgress?.(fraction)
    const cancel = () => void conversion.cancel()
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      throwIfAborted(signal)
      await conversion.execute()
    } catch (error) {
      throwIfAborted(signal)
      throw error
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
    throwIfAborted(signal)
    if (!target.buffer) throw new Error('The encoder produced no output.')
    return new Blob([target.buffer], { type: format.mimeType })
  } finally {
    input.dispose()
  }
}
