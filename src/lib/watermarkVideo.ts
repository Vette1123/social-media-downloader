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
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSampleSink,
  WebMOutputFormat,
  getFirstEncodableVideoCodec,
  type VideoCodec,
} from 'mediabunny'
import {
  analyzeOverlaySamples,
  applyFramePlan,
  createMarkTracker,
  scaleStaticMask,
  type NormBox,
  type OverlayAnalysis,
  type SampledFrame,
} from './watermarkEngine'

export type WatermarkAnalysis = OverlayAnalysis & {
  /** Sampled frames for the editor; index i matches `moving[].spots[i]`. */
  previews: ImageData[]
}

export type WatermarkRemovalOptions = {
  /** Remove the pinned and jumping marks found by the analysis. */
  auto: boolean
  /** User-marked rectangles in normalized 0..1 frame coordinates. */
  boxes: NormBox[]
}

export type ProgressCallback = (fraction: number) => void

/** Longest analysis frame edge; bounds memory and keeps detection fast on 4K. */
const MAX_ANALYSIS_EDGE = 960
/** Enough for scene edges to average out, at about 2 MB a frame. */
const SAMPLE_COUNT = 16

/** Quick capability probe; actual codec availability is checked when encoding starts. */
export function watermarkRemovalSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof document !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined'
  )
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}

function make2dContext(width: number, height: number): {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
} {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('2D canvas is not available in this browser.')
  return { canvas, ctx }
}

/**
 * Decode a handful of frames spread across the video, find persistent overlay
 * marks, and keep those frames for the editor.
 */
export async function analyzeVideoWatermarks(
  blob: Blob,
  onProgress?: ProgressCallback,
  signal?: AbortSignal,
): Promise<WatermarkAnalysis> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const videoTrack = await input.getPrimaryVideoTrack()
    if (!videoTrack) throw new Error('No video track in this file.')
    if (!(await videoTrack.canDecode())) {
      throw new Error('This browser cannot decode this video codec.')
    }
    const width = await videoTrack.getDisplayWidth()
    const height = await videoTrack.getDisplayHeight()
    if (!width || !height) throw new Error('The video track has no display size.')
    const duration = await input.computeDuration()
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('The video duration could not be read.')
    }

    // Analyze at a bounded resolution: sixteen full 4K frames would be half a
    // gigabyte, and the mask only needs to locate marks, not preserve grain.
    const scale = Math.min(1, MAX_ANALYSIS_EDGE / Math.max(width, height))
    const aw = Math.max(1, Math.round(width * scale))
    const ah = Math.max(1, Math.round(height * scale))
    const times = Array.from(
      { length: SAMPLE_COUNT },
      (_, i) => (duration * (i + 0.5)) / SAMPLE_COUNT,
    )
    const { ctx } = make2dContext(aw, ah)

    const sink = new VideoSampleSink(videoTrack)
    const previews: ImageData[] = []
    const frames: SampledFrame[] = []
    let seen = 0
    for await (const sample of sink.samplesAtTimestamps(times)) {
      if (sample) {
        try {
          throwIfAborted(signal)
          sample.draw(ctx, 0, 0, aw, ah)
          const image = ctx.getImageData(0, 0, aw, ah)
          previews.push(image)
          frames.push({ time: sample.timestamp, rgba: image.data, width: aw, height: ah })
        } finally {
          sample.close()
        }
      }
      onProgress?.(++seen / SAMPLE_COUNT)
    }
    throwIfAborted(signal)
    if (frames.length === 0) throw new Error('No decodable video frames were found.')
    return { ...analyzeOverlaySamples(frames), previews }
  } finally {
    input.dispose()
  }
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
 * Decode every frame, repair the marked pixels and encode a new file. Audio
 * packets are copied untouched whenever the container allows it.
 */
export async function removeVideoWatermarks(
  blob: Blob,
  analysis: WatermarkAnalysis,
  options: WatermarkRemovalOptions,
  onProgress?: ProgressCallback,
  signal?: AbortSignal,
): Promise<Blob> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const videoTrack = await input.getPrimaryVideoTrack()
    if (!videoTrack) throw new Error('No video track in this file.')
    // H.264 encoders only take even dimensions.
    const width = Math.max(2, (await videoTrack.getDisplayWidth()) & ~1)
    const height = Math.max(2, (await videoTrack.getDisplayHeight()) & ~1)
    const { format, videoCodec } = await pickOutputFormat(width, height)

    const { canvas, ctx } = make2dContext(width, height)
    const staticMask = options.auto
      ? scaleStaticMask(analysis.staticMask, analysis.width, analysis.height, width, height)
      : undefined
    const marks = options.auto ? analysis.moving : []
    const track = createMarkTracker(marks, analysis.width, analysis.height)
    const small = make2dContext(analysis.width, analysis.height)
    const trackedBoxes = (): NormBox[] => {
      if (marks.length === 0) return []
      small.ctx.drawImage(canvas, 0, 0, analysis.width, analysis.height)
      return track(small.ctx.getImageData(0, 0, analysis.width, analysis.height).data)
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
          const boxes = [...options.boxes, ...trackedBoxes()]
          const image = ctx.getImageData(0, 0, width, height)
          if (applyFramePlan(image.data, width, height, { staticMask, boxes }) > 0) {
            ctx.putImageData(image, 0, 0)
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
