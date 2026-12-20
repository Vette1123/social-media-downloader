import { describe, expect, it } from 'vitest'
import {
  analyzeOverlaySamples,
  applyFramePlan,
  createMarkTracker,
  detectCandidateBoxes,
  dilateMask,
  inpaintMask,
  lumaOf,
  scaleStaticMask,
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

function diffCount(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let n = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++
  return n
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
    expect(analysis.staticMask.includes(1)).toBe(false)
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

  it('finds a half-transparent pinned logo and covers all of it', () => {
    const { pinned, staticMask } = analyzeOverlaySamples(sampleScenes(paintFaintLogo))
    expect(pinned).toHaveLength(1)
    for (let y = 140; y < 160; y++) {
      for (let x = 200; x < 260; x++) expect(staticMask[y * W + x]).toBe(1)
    }
    const covered = staticMask.reduce((sum, v) => sum + v, 0)
    expect(covered).toBeLessThan(80 * 36)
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
    const [box] = createMarkTracker(moving, W, H)(rgba)
    expect(box.x * W).toBeLessThanOrEqual(100)
    expect((box.x + box.w) * W).toBeGreaterThanOrEqual(166)
    applyFramePlan(rgba, W, H, { boxes: [box] })
    expect(meanAbsError(rgba, makeBackground(), W, { x: 100, y: 70, w: 66, h: 16 })).toBeLessThan(6)
  })

  it('returns nothing on a frame without the mark', () => {
    expect(createMarkTracker(moving, W, H)(makeScene(99))).toEqual([])
  })
})

describe('applyFramePlan', () => {
  it('changes nothing when there is nothing to remove', () => {
    const rgba = makeScene(3)
    const before = new Uint8ClampedArray(rgba)
    expect(applyFramePlan(rgba, W, H, {})).toBe(0)
    expect(diffCount(rgba, before)).toBe(0)
  })

  it('rejects a mask made for another frame size', () => {
    expect(() => applyFramePlan(makeScene(3), W, H, { staticMask: new Uint8Array(4) })).toThrow()
  })

  it('always clears user boxes even over a low-contrast mark', () => {
    const rgba = makeBackground()
    const clean = makeBackground()
    const block = { x: 190, y: 110, w: 48, h: 30 }
    for (let y = block.y; y < block.y + block.h; y++) {
      for (let x = block.x; x < block.x + block.w; x++) {
        const o = (y * W + x) * 4
        rgba[o] = rgba[o] * 0.72 + 190 * 0.28
        rgba[o + 1] = rgba[o + 1] * 0.72 + 190 * 0.28
        rgba[o + 2] = rgba[o + 2] * 0.72 + 190 * 0.28
      }
    }
    const before = new Uint8ClampedArray(rgba)
    const norm = {
      x: block.x / W,
      y: block.y / H,
      w: block.w / W,
      h: block.h / H,
    }
    const removed = applyFramePlan(rgba, W, H, { boxes: [norm] })
    expect(removed).toBeGreaterThan(1000)
    expect(meanAbsError(rgba, clean, W, block)).toBeLessThan(10)
    // Outside the padded box nothing changed.
    expect(rgba[(10 * W + 10) * 4]).toBe(before[(10 * W + 10) * 4])
    expect(rgba[(60 * W + 60) * 4]).toBe(before[(60 * W + 60) * 4])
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

describe('scaleStaticMask', () => {
  it('maps an analysis mask to a larger frame and pads it by one pixel', () => {
    const small = new Uint8Array(4 * 2)
    small[1] = 1
    const scaled = scaleStaticMask(small, 4, 2, 8, 4)
    let hits = 0
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 8; x++) {
        if (x >= 1 && x <= 4 && y <= 2) {
          expect(scaled[y * 8 + x]).toBe(1)
          hits++
        } else {
          expect(scaled[y * 8 + x]).toBe(0)
        }
      }
    }
    expect(hits).toBe(12)
  })

  it('returns an independent copy for identical dimensions', () => {
    const mask = new Uint8Array([0, 1, 0, 0])
    const copy = scaleStaticMask(mask, 2, 2, 2, 2)
    expect(Array.from(copy)).toEqual([0, 1, 0, 0])
    copy[0] = 1
    expect(mask[0]).toBe(0)
  })
})

describe('dilateMask', () => {
  it('grows a pixel into a square of the requested radius', () => {
    const mask = new Uint8Array(11 * 11)
    mask[5 * 11 + 5] = 1
    const one = dilateMask(mask, 11, 11, 1)
    expect(one.reduce((s, v) => s + v, 0)).toBe(9)
    const two = dilateMask(mask, 11, 11, 2)
    expect(two.reduce((s, v) => s + v, 0)).toBe(25)
  })
})
