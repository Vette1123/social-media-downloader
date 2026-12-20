import { describe, expect, it } from 'vitest'
import {
  analyzeOverlaySamples,
  createMarkTracker,
  detectCandidateBoxes,
  holeAt,
  inpaintMask,
  lumaOf,
  isCornerMark,
  planPatches,
  type Hole,
  type SampledFrame,
} from './watermarkEngine'

const W = 320
const H = 180

function backgroundAt(x: number, y: number, w = W, h = H): [number, number, number] {
  return [
    Math.round(46 + (x / w) * 96),
    Math.round(78 + (y / h) * 80),
    Math.round(104 - (x / w) * 48),
  ]
}

function makeBackground(w = W, h = H): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4
      const [r, g, b] = backgroundAt(x, y, w, h)
      rgba[o] = r
      rgba[o + 1] = g
      rgba[o + 2] = b
      rgba[o + 3] = 255
    }
  }
  return rgba
}

/** Paint a solid rectangle with a contrasting outline, like outlined overlay text. */
function paintOutlinedRect(
  rgba: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  bw: number,
  bh: number,
  stroke = 2,
): void {
  for (let py = y; py < y + bh; py++) {
    for (let px = x; px < x + bw; px++) {
      const edge =
        px < x + stroke || px >= x + bw - stroke || py < y + stroke || py >= y + bh - stroke
      const o = (py * w + px) * 4
      const v = edge ? 8 : 248
      rgba[o] = v
      rgba[o + 1] = v
      rgba[o + 2] = v
      rgba[o + 3] = 255
    }
  }
}

/** A row of glyph-like outlined boxes (a text/logo line). */
function paintOutlinedLine(
  rgba: Uint8ClampedArray,
  w: number,
  x: number,
  y: number,
  glyphs: number,
  glyphW = 10,
  glyphH = 16,
  gap = 4,
): void {
  for (let i = 0; i < glyphs; i++) {
    paintOutlinedRect(rgba, w, x + i * (glyphW + gap), y, glyphW, glyphH)
  }
}

/** A scene that changes every sample: hard-edged blocks in new places and tones. */
function makeScene(seed: number): Uint8ClampedArray {
  const rgba = makeBackground()
  let state = seed * 7919 + 13
  const next = (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * max)
  }
  for (let n = 0; n < 40; n++) {
    const bx = next(W)
    const by = next(H)
    const bw = 12 + next(60)
    const bh = 12 + next(50)
    const tone = 20 + next(190)
    for (let y = by; y < Math.min(H, by + bh); y++) {
      for (let x = bx; x < Math.min(W, bx + bw); x++) {
        rgba.fill(tone, (y * W + x) * 4, (y * W + x) * 4 + 3)
      }
    }
  }
  return rgba
}

const SAMPLES = 16

function sampleScenes(paint?: (rgba: Uint8ClampedArray, i: number) => void): SampledFrame[] {
  return Array.from({ length: SAMPLES }, (_, i) => {
    const rgba = makeScene(i)
    paint?.(rgba, i)
    return { time: i, rgba, width: W, height: H }
  })
}

/** Glyph strokes blended over the scene, like a half-transparent logo. */
function paintFaintLogo(rgba: Uint8ClampedArray): void {
  for (let g = 0; g < 5; g++) {
    for (let y = 140; y < 160; y++) {
      for (let x = 200 + g * 14; x < 204 + g * 14; x++) {
        const o = (y * W + x) * 4
        for (let c = 0; c < 3; c++) rgba[o + c] = rgba[o + c] * 0.5 + 255 * 0.5
      }
    }
  }
}

function meanAbsError(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  rect: { x: number; y: number; w: number; h: number },
): number {
  let sum = 0
  let n = 0
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const o = (y * w + x) * 4
      sum += Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2])
      n += 3
    }
  }
  return sum / n
}

/** Repair holes the way the encoder does: crop, inpaint, put back. */
function repair(rgba: Uint8ClampedArray, holes: Hole[]): Uint8Array {
  const changed = new Uint8Array(W * H)
  for (const { area, mask } of planPatches(holes, W, H)) {
    const crop = new Uint8ClampedArray(area.w * area.h * 4)
    for (let y = 0; y < area.h; y++) {
      const from = ((area.y + y) * W + area.x) * 4
      crop.set(rgba.subarray(from, from + area.w * 4), y * area.w * 4)
    }
    inpaintMask(crop, area.w, area.h, mask)
    for (let y = 0; y < area.h; y++) {
      rgba.set(crop.subarray(y * area.w * 4, (y + 1) * area.w * 4), ((area.y + y) * W + area.x) * 4)
      for (let x = 0; x < area.w; x++) changed[(area.y + y) * W + area.x + x] = mask[y * area.w + x]
    }
  }
  return changed
}

/** Read areas of a frame the way the canvas does. */
function reader(rgba: Uint8ClampedArray) {
  return ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => {
    const out = new Uint8ClampedArray(w * h * 4)
    for (let row = 0; row < h; row++) {
      const from = ((y + row) * W + x) * 4
      out.set(rgba.subarray(from, from + w * 4), row * w * 4)
    }
    return out
  }
}

const SPOTS = [
  { x: 30, y: 126 },
  { x: 180, y: 20 },
  { x: 220, y: 140 },
]

function paintJumpingMark(rgba: Uint8ClampedArray, i: number): void {
  const { x, y } = SPOTS[Math.floor(i / 3) % SPOTS.length]
  paintOutlinedLine(rgba, W, x, y, 5)
}

describe('analyzeOverlaySamples', () => {
  // The first version removed anything with contrast and smeared clean videos.
  it('finds nothing in a busy changing scene without a mark', () => {
    const frames = sampleScenes()
    expect(detectCandidateBoxes(lumaOf(frames[0].rgba, W, H), W, H).length).toBeGreaterThan(0)
    const analysis = analyzeOverlaySamples(frames)
    expect(analysis.pinned).toEqual([])
    expect(analysis.moving).toEqual([])
  })

  it('finds nothing in a still picture, where a mark looks like the scene', () => {
    const still = makeScene(1)
    paintOutlinedLine(still, W, 16, 12, 6)
    const frames = Array.from({ length: SAMPLES }, (_, i) => ({
      time: i,
      rgba: still,
      width: W,
      height: H,
    }))
    const analysis = analyzeOverlaySamples(frames)
    expect(analysis.pinned).toEqual([])
    expect(analysis.moving).toEqual([])
  })

  it('finds a half-transparent pinned logo and keeps the picture between its letters', () => {
    const { pinned } = analyzeOverlaySamples(sampleScenes(paintFaintLogo))
    expect(pinned).toHaveLength(1)
    const frame = makeScene(40)
    const clean = new Uint8ClampedArray(frame)
    paintFaintLogo(frame)
    const marked = new Uint8ClampedArray(frame)
    const changed = repair(frame, [holeAt(pinned[0].box, pinned[0].shape, W, H)])
    for (let g = 0; g < 5; g++) {
      for (let y = 140; y < 160; y++) {
        for (let x = 200 + g * 14; x < 204 + g * 14; x++) expect(changed[y * W + x]).toBe(1)
      }
    }
    // Letters plus a soft edge; the padded box is 66 x 26.
    expect(changed.reduce((sum, v) => sum + v, 0)).toBeLessThan(66 * 26 * 0.8)
    const logo = { x: 200, y: 140, w: 60, h: 20 }
    expect(meanAbsError(frame, clean, W, logo)).toBeLessThan(
      meanAbsError(marked, clean, W, logo) / 2,
    )
  })

  it('finds a mark that jumps between places and says where it was', () => {
    const { moving } = analyzeOverlaySamples(sampleScenes(paintJumpingMark))
    expect(moving).toHaveLength(1)
    moving[0].spots.forEach((spot, i) => {
      const { x, y } = SPOTS[Math.floor(i / 3) % SPOTS.length]
      expect(Math.abs((spot?.x ?? -99) - x)).toBeLessThanOrEqual(8)
      expect(Math.abs((spot?.y ?? -99) - y)).toBeLessThanOrEqual(8)
    })
  })

  // A bar's edge stays put beside a moving picture, exactly like a logo does. A
  // mark jumping across it made the bar look alive: a real clip was altered.
  it('does not take the edge of black bars for a mark', () => {
    const frames = sampleScenes((rgba, i) => {
      for (let y = 0; y < H; y++) {
        rgba.fill(0, y * W * 4, (y * W + 40) * 4)
        rgba.fill(0, (y * W + W - 40) * 4, (y + 1) * W * 4)
        // Brighter than the bar at every sample, so the edge never flips.
        const lit = y >= 20 && y < 36
        rgba.fill(lit ? 60 + ((i * 37) % 120) : i % 3, (y * W + 40) * 4, (y * W + 52) * 4)
      }
      if (i % 3 === 0) paintOutlinedLine(rgba, W, 10, 24, 5)
    })
    expect(analyzeOverlaySamples(frames).pinned).toEqual([])
  })

  it('does not guess from fewer than three samples', () => {
    const analysis = analyzeOverlaySamples(sampleScenes(paintFaintLogo).slice(0, 2))
    expect(analysis.pinned).toEqual([])
  })
})

describe('createMarkTracker', () => {
  const { moving } = analyzeOverlaySamples(sampleScenes(paintJumpingMark))

  it('follows the mark to a place no sample showed', () => {
    const rgba = makeBackground()
    paintOutlinedLine(rgba, W, 100, 70, 5)
    const [hole] = createMarkTracker(moving, W, H)(reader(rgba))
    expect(hole.box.x * W).toBeLessThanOrEqual(100)
    expect((hole.box.x + hole.box.w) * W).toBeGreaterThanOrEqual(166)
    repair(rgba, [hole])
    expect(meanAbsError(rgba, makeBackground(), W, { x: 100, y: 70, w: 66, h: 16 })).toBeLessThan(6)
  })

  it('reads only a small area while the mark stays, and finds it again after a jump', () => {
    const track = createMarkTracker(moving, W, H)
    const areas: number[] = []
    const step = (x: number, y: number) => {
      const rgba = makeBackground()
      paintOutlinedLine(rgba, W, x, y, 5)
      areas.length = 0
      const [hole] = track((area) => {
        areas.push(area.w * area.h)
        return reader(rgba)(area)
      })
      expect(Math.abs((hole.box.x + hole.box.w / 2) * W - (x + 33))).toBeLessThan(5)
      return Math.max(...areas)
    }
    step(30, 126)
    // A full read of every frame made a jumping mark three times slower to remove.
    expect(step(30, 126)).toBeLessThan((W * H) / 10)
    expect(step(180, 20)).toBe(W * H)
    expect(step(180, 20)).toBeLessThan((W * H) / 10)
  })

  it('returns nothing on a frame without the mark', () => {
    expect(createMarkTracker(moving, W, H)(reader(makeScene(99)))).toEqual([])
  })
})

describe('planPatches', () => {
  const at = (x: number, y: number) => ({ box: { x: x / W, y: y / H, w: 20 / W, h: 10 / H } })

  it('plans nothing when there is nothing to remove', () => {
    expect(planPatches([], W, H)).toEqual([])
  })

  it('reads back only a small crop around each mark and merges overlapping ones', () => {
    const apart = planPatches([at(10, 10), at(250, 150)], W, H)
    expect(apart).toHaveLength(2)
    for (const { area } of apart) expect(area.w * area.h).toBeLessThan(40 * 30)
    expect(planPatches([at(10, 10), at(34, 10)], W, H)).toHaveLength(1)
  })

  it('keeps clean pixels around a mark that touches the frame edge', () => {
    const [{ area, mask }] = planPatches([at(0, 0)], W, H)
    expect(area).toMatchObject({ x: 0, y: 0 })
    expect(mask.includes(0)).toBe(true)
  })
})

describe('isCornerMark', () => {
  it('measures from the picture, not from the black bars beside it', () => {
    const logo = { x: 719, y: 479, w: 68, h: 27 }
    expect(isCornerMark(logo, { x: 120, y: 0, w: 720, h: 540 })).toBe(true)
    expect(isCornerMark(logo, { x: 0, y: 0, w: 960, h: 540 })).toBe(false)
  })

  it('takes a corner logo but leaves captions and centred titles alone', () => {
    expect(isCornerMark({ x: 400, y: 900, w: 120, h: 30 }, { x: 0, y: 0, w: 540, h: 960 })).toBe(true)
    // The browser test's logo, 13% in from the side.
    expect(isCornerMark({ x: 440, y: 300, w: 116, h: 28 }, { x: 0, y: 0, w: 640, h: 360 })).toBe(true)
    expect(isCornerMark({ x: 60, y: 700, w: 420, h: 40 }, { x: 0, y: 0, w: 540, h: 960 })).toBe(false)
    expect(isCornerMark({ x: 200, y: 450, w: 120, h: 40 }, { x: 0, y: 0, w: 540, h: 960 })).toBe(false)
  })
})

describe('inpaintMask', () => {
  it('reconstructs masked pixels from neighbors and leaves clean pixels untouched', () => {
    const rgba = makeBackground(64, 48)
    const clean = new Uint8ClampedArray(rgba)
    const mask = new Uint8Array(64 * 48)
    for (let y = 14; y < 30; y++) {
      for (let x = 20; x < 38; x++) {
        mask[y * 64 + x] = 1
        const o = (y * 64 + x) * 4
        rgba[o] = 255
        rgba[o + 1] = 0
        rgba[o + 2] = 255
      }
    }
    const repaired = inpaintMask(rgba, 64, 48, mask)
    expect(repaired).toBe(16 * 18)
    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 64; x++) {
        const o = (y * 64 + x) * 4
        if (!mask[y * 64 + x]) {
          expect(rgba[o]).toBe(clean[o])
          expect(rgba[o + 1]).toBe(clean[o + 1])
          expect(rgba[o + 2]).toBe(clean[o + 2])
        }
      }
    }
    expect(meanAbsError(rgba, clean, 64, { x: 20, y: 14, w: 18, h: 16 })).toBeLessThan(6)
  })

  it('handles a cross whose whole row and column are masked', () => {
    const w = 40
    const h = 30
    const rgba = makeBackground(w, h)
    const clean = new Uint8ClampedArray(rgba)
    const mask = new Uint8Array(w * h)
    for (let x = 0; x < w; x++) {
      mask[12 * w + x] = 1
      const o = (12 * w + x) * 4
      rgba[o] = 255
      rgba[o + 1] = 0
      rgba[o + 2] = 255
    }
    for (let y = 0; y < h; y++) {
      mask[y * w + 17] = 1
      const o = (y * w + 17) * 4
      rgba[o] = 255
      rgba[o + 1] = 0
      rgba[o + 2] = 255
    }
    const repaired = inpaintMask(rgba, w, h, mask)
    expect(repaired).toBe(w + h - 1)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        if (mask[y * w + x]) {
          expect(rgba[o]).not.toBe(255)
        } else {
          expect(rgba[o]).toBe(clean[o])
        }
      }
    }
    expect(meanAbsError(rgba, clean, w, { x: 0, y: 0, w, h: 1 })).toBeLessThan(13)
    expect(meanAbsError(rgba, clean, w, { x: 17, y: 0, w: 1, h })).toBeLessThan(13)
  })

  it('refuses to paint a fully masked frame and reports zero', () => {
    const rgba = new Uint8ClampedArray(8 * 8 * 4).fill(120)
    const mask = new Uint8Array(8 * 8).fill(1)
    expect(inpaintMask(rgba, 8, 8, mask)).toBe(0)
    expect(rgba[0]).toBe(120)
  })
})
