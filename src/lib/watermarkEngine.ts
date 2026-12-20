/**
 * Generic watermark / text-overlay removal on raw RGBA frames.
 *
 * Everything here is pure image math: no DOM, WebCodecs or mediabunny
 * imports, so it runs identically in the browser pipeline and in Node tests.
 *
 * One frame cannot say whether a high-contrast shape is a watermark or part
 * of the scene, so nothing is removed on contrast alone. A mark has to repeat
 * across sampled frames while the picture around it changes:
 *   - pinned marks: edges that keep their place and direction (this includes
 *     semi-transparent logos);
 *   - jumping marks: the same patch found in different places;
 *   - user boxes, always removed in full.
 *
 * Removed pixels are reconstructed by directional interpolation from the
 * nearest clean pixels left/right/up/down, blended by inverse distance and
 * softened with a couple of diffusion passes.
 */

export type Box = { x: number; y: number; w: number; h: number }

/** A rectangle in 0..1 frame coordinates, independent of pixel resolution. */
export type NormBox = { x: number; y: number; w: number; h: number }

export type SampledFrame = {
  time: number
  rgba: Uint8ClampedArray
  width: number
  height: number
}

/** A mark that changes position, kept as the luma patch used to find it again. */
export type MovingMark = {
  patch: Uint8Array
  w: number
  h: number
  /** Where each sampled frame showed it, in analysis pixels; null when absent. */
  spots: Array<Box | null>
}

export type OverlayAnalysis = {
  width: number
  height: number
  /** Analysis-resolution mask of the pinned marks. */
  staticMask: Uint8Array
  pinned: NormBox[]
  moving: MovingMark[]
}

export type FramePlan = {
  /** Pinned-mark mask at this frame's resolution. */
  staticMask?: Uint8Array
  /** Rectangles to remove: user boxes and this frame's tracked marks. */
  boxes?: NormBox[]
}

type Component = {
  label: number
  x: number
  y: number
  w: number
  h: number
  area: number
}

type Cluster = {
  box: Box
  area: number
}

/** Rec.601 luma, 0..255. */
export function lumaOf(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const total = width * height
  const luma = new Uint8Array(total)
  for (let i = 0, j = 0; i < total; i++, j += 4) {
    luma[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8
  }
  return luma
}

/**
 * Pixels that look like text/logo overlay: either bright white pixels next to
 * a dark edge (fill of outlined text) or dark pixels next to a bright edge
 * (the outline itself). Flat scene areas and soft gradients stay untouched.
 */
export function detectOverlayPixels(
  luma: Uint8Array,
  width: number,
  height: number,
  contrast = 72,
): Uint8Array {
  const total = width * height
  const out = new Uint8Array(total)
  if (width < 3 || height < 3) return out
  const hMin = new Uint8Array(total)
  const hMax = new Uint8Array(total)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const a = luma[row + (x > 0 ? x - 1 : 0)]
      const b = luma[row + x]
      const c = luma[row + (x < width - 1 ? x + 1 : width - 1)]
      hMin[row + x] = a < b ? (a < c ? a : c) : b < c ? b : c
      hMax[row + x] = a > b ? (a > c ? a : c) : b > c ? b : c
    }
  }
  for (let y = 0; y < height; y++) {
    const row = y * width
    const up = (y > 0 ? y - 1 : 0) * width
    const down = (y < height - 1 ? y + 1 : height - 1) * width
    for (let x = 0; x < width; x++) {
      const a = hMin[up + x]
      const b = hMin[row + x]
      const c = hMin[down + x]
      const lo = a < b ? (a < c ? a : c) : b < c ? b : c
      const a2 = hMax[up + x]
      const b2 = hMax[row + x]
      const c2 = hMax[down + x]
      const hi = a2 > b2 ? (a2 > c2 ? a2 : c2) : b2 > c2 ? b2 : c2
      if (hi - lo < contrast) continue
      const v = luma[row + x]
      if ((v >= 165 && lo <= 120) || (v <= 95 && hi >= 160)) out[row + x] = 1
    }
  }
  return out
}

/** 8-connected component labeling. `labels[i]` is an index into `comps`, or -1. */
export function labelMask(
  mask: Uint8Array,
  width: number,
  height: number,
): { comps: Component[]; labels: Int32Array } {
  const total = width * height
  const labels = new Int32Array(total).fill(-1)
  const comps: Component[] = []
  const stack = new Int32Array(total)
  for (let i = 0; i < total; i++) {
    if (!mask[i] || labels[i] !== -1) continue
    const label = comps.length
    let sp = 0
    stack[sp++] = i
    labels[i] = label
    let x0 = i % width
    let x1 = x0
    let y0 = (i / width) | 0
    let y1 = y0
    let area = 0
    while (sp > 0) {
      const p = stack[--sp]
      const x = p % width
      const y = (p / width) | 0
      area++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        const row = ny * width
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const q = row + nx
          if (mask[q] && labels[q] === -1) {
            labels[q] = label
            stack[sp++] = q
          }
        }
      }
    }
    comps.push({ label, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area })
  }
  return { comps, labels }
}

/** Shape filter that keeps glyph/logo-sized blobs and drops huge slabs and thin rules. */
function isOverlayComponent(c: Component, width: number, height: number): boolean {
  if (c.area < 3) return false
  if (c.h < 3 || c.h > height * 0.3) return false
  if (c.w < 2 || c.w > width * 0.92) return false
  // Connected strokes can merge a whole word into one component, so allow wide lines.
  if (c.w > c.h * 18) return false
  const fill = c.area / (c.w * c.h)
  return fill >= 0.035 && fill <= 0.94
}

function boxesTouch(a: Component, b: Component): boolean {
  const hgap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0)
  const vgap = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0)
  const hOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const vOverlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  const minH = Math.min(a.h, b.h)
  const maxH = Math.max(a.h, b.h)
  const minW = Math.min(a.w, b.w)
  const maxW = Math.max(a.w, b.w)
  // Same text line: letters sit close together and share vertical space.
  if (hgap <= 1.15 * minH && vOverlap >= 0.25 * minH) return true
  // Stacked lines (e.g. a two-line logo): vertically close and horizontally aligned.
  if (vgap <= 0.8 * maxH && hgap <= 0.5 * maxW && hOverlap >= -0.5 * minW) return true
  return false
}

/** Groups nearby components into text/logo blocks. */
export function clusterComponents(
  comps: Component[],
  width: number,
  height: number,
): Cluster[] {
  const n = comps.length
  if (n === 0) return []
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => {
    let root = i
    while (parent[root] !== root) root = parent[root]
    let cur = i
    while (parent[cur] !== root) {
      const next = parent[cur]
      parent[cur] = root
      cur = next
    }
    return root
  }
  const maxW = width * 0.92
  const maxH = height * 0.4
  for (let i = 0; i < n; i++) {
    const a = comps[i]
    for (let j = i + 1; j < n; j++) {
      const b = comps[j]
      const ra = find(i)
      const rb = find(j)
      if (ra !== rb && boxesTouch(a, b)) parent[rb] = ra
    }
  }
  const groups = new Map<number, Component[]>()
  for (let i = 0; i < n; i++) {
    const root = find(i)
    const list = groups.get(root)
    if (list) list.push(comps[i])
    else groups.set(root, [comps[i]])
  }
  const clusters: Cluster[] = []
  for (const list of groups.values()) {
    let x0 = width
    let y0 = height
    let x1 = 0
    let y1 = 0
    let area = 0
    for (const c of list) {
      if (c.x < x0) x0 = c.x
      if (c.y < y0) y0 = c.y
      if (c.x + c.w > x1) x1 = c.x + c.w
      if (c.y + c.h > y1) y1 = c.y + c.h
      area += c.area
    }
    const w = x1 - x0
    const h = y1 - y0
    if (w > maxW || h > maxH) continue
    if (w * h > width * height * 0.4) continue
    if (h < 5 || w < 4) continue
    if (w > h * 20) continue
    if (list.length < 2 && area < 24) continue
    clusters.push({ box: { x: x0, y: y0, w, h }, area })
  }
  return clusters
}

/** Outlined text/logo blocks in one frame. Candidates only: scenes have them too. */
export function detectCandidateBoxes(luma: Uint8Array, width: number, height: number): Box[] {
  const { comps } = labelMask(detectOverlayPixels(luma, width, height), width, height)
  const overlay = comps.filter((c) => isOverlayComponent(c, width, height))
  return clusterComponents(overlay, width, height)
    .sort((a, b) => b.area - a.area)
    .slice(0, MAX_CANDIDATES)
    .map((c) => c.box)
}

function padBox(box: Box, pad: number, width: number, height: number): Box {
  const x0 = Math.max(0, box.x - pad)
  const y0 = Math.max(0, box.y - pad)
  const x1 = Math.min(width, box.x + box.w + pad)
  const y1 = Math.min(height, box.y + box.h + pad)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Square dilation, separable so cost stays O(width * height * radius). */
export function dilateMask(
  mask: Uint8Array,
  width: number,
  height: number,
  radius = 1,
): Uint8Array {
  const total = width * height
  if (radius <= 0) return new Uint8Array(mask)
  const tmp = new Uint8Array(total)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue
      const from = Math.max(0, x - radius)
      const to = Math.min(width - 1, x + radius)
      for (let nx = from; nx <= to; nx++) tmp[row + nx] = 1
    }
  }
  const out = new Uint8Array(total)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (!tmp[row + x]) continue
      const from = Math.max(0, y - radius)
      const to = Math.min(height - 1, y + radius)
      for (let ny = from; ny <= to; ny++) out[ny * width + x] = 1
    }
  }
  return out
}

/**
 * Fill every masked pixel from clean neighboring pixels.
 *
 * Pass 1 interpolates along each row from the nearest unmasked pixels on both
 * sides; pass 2 interpolates along each column and blends it with pass 1 by
 * inverse distance; two light diffusion passes smooth the seams. Pixels that
 * had no clean pixel in their row or column fall back to neighbor averaging.
 * Returns the number of masked pixels repaired.
 */
export function inpaintMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Uint8Array,
): number {
  const total = width * height
  if (rgba.length < total * 4) throw new Error('rgba buffer is smaller than width*height*4')
  if (mask.length < total) throw new Error('mask buffer is smaller than width*height')
  let masked = 0
  for (let i = 0; i < total; i++) if (mask[i]) masked++
  if (masked === 0 || masked === total) return 0

  // hDist stores the horizontal sample distance; 0 means "no estimate yet".
  // After the vertical pass it doubles as the filled marker.
  const dist = new Uint16Array(total)

  for (let y = 0; y < height; y++) {
    const row = y * width
    let x = 0
    while (x < width) {
      if (!mask[row + x]) {
        x++
        continue
      }
      const start = x
      while (x < width && mask[row + x]) x++
      const end = x - 1
      const hasLeft = start > 0
      const hasRight = end < width - 1
      if (!hasLeft && !hasRight) continue
      const left = (row + start - 1) * 4
      const right = (row + end + 1) * 4
      for (let px = start; px <= end; px++) {
        const idx = row + px
        const o = idx * 4
        if (hasLeft && hasRight) {
          const dl = px - (start - 1)
          const dr = end + 1 - px
          const sum = dl + dr
          const wl = dr / sum
          const wr = dl / sum
          rgba[o] = rgba[left] * wl + rgba[right] * wr
          rgba[o + 1] = rgba[left + 1] * wl + rgba[right + 1] * wr
          rgba[o + 2] = rgba[left + 2] * wl + rgba[right + 2] * wr
          rgba[o + 3] = rgba[left + 3] * wl + rgba[right + 3] * wr
          dist[idx] = sum
        } else {
          const edge = hasLeft ? left : right
          rgba[o] = rgba[edge]
          rgba[o + 1] = rgba[edge + 1]
          rgba[o + 2] = rgba[edge + 2]
          rgba[o + 3] = rgba[edge + 3]
          dist[idx] = hasLeft ? px - (start - 1) : end + 1 - px
        }
      }
    }
  }

  for (let x = 0; x < width; x++) {
    let y = 0
    while (y < height) {
      if (!mask[y * width + x]) {
        y++
        continue
      }
      const start = y
      while (y < height && mask[y * width + x]) y++
      const end = y - 1
      const hasUp = start > 0
      const hasDown = end < height - 1
      if (!hasUp && !hasDown) continue
      const up = ((start - 1) * width + x) * 4
      const down = ((end + 1) * width + x) * 4
      for (let py = start; py <= end; py++) {
        const idx = py * width + x
        const o = idx * 4
        let vr: number
        let vg: number
        let vb: number
        let va: number
        let vWeight: number
        if (hasUp && hasDown) {
          const du = py - (start - 1)
          const dd = end + 1 - py
          const sum = du + dd
          const wu = dd / sum
          const wd = du / sum
          vr = rgba[up] * wu + rgba[down] * wd
          vg = rgba[up + 1] * wu + rgba[down + 1] * wd
          vb = rgba[up + 2] * wu + rgba[down + 2] * wd
          va = rgba[up + 3] * wu + rgba[down + 3] * wd
          vWeight = 1 / sum
        } else {
          const edge = hasUp ? up : down
          vr = rgba[edge]
          vg = rgba[edge + 1]
          vb = rgba[edge + 2]
          va = rgba[edge + 3]
          vWeight = 1 / (hasUp ? py - (start - 1) : end + 1 - py)
        }
        const hd = dist[idx]
        if (hd > 0) {
          const hWeight = 1 / hd
          const sum = hWeight + vWeight
          rgba[o] = (rgba[o] * hWeight + vr * vWeight) / sum
          rgba[o + 1] = (rgba[o + 1] * hWeight + vg * vWeight) / sum
          rgba[o + 2] = (rgba[o + 2] * hWeight + vb * vWeight) / sum
          rgba[o + 3] = (rgba[o + 3] * hWeight + va * vWeight) / sum
        } else {
          rgba[o] = vr
          rgba[o + 1] = vg
          rgba[o + 2] = vb
          rgba[o + 3] = va
          dist[idx] = 1
        }
      }
    }
  }

  // Pixels whose whole row and column were masked have no directional sample.
  for (let pass = 0; pass < 8; pass++) {
    let filled = 0
    let open = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x
        if (!mask[idx] || dist[idx] !== 0) continue
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let n = 0
        const take = (q: number) => {
          if (mask[q] && dist[q] === 0) return
          const o = q * 4
          r += rgba[o]
          g += rgba[o + 1]
          b += rgba[o + 2]
          a += rgba[o + 3]
          n++
        }
        if (x > 0) take(idx - 1)
        if (x < width - 1) take(idx + 1)
        if (y > 0) take(idx - width)
        if (y < height - 1) take(idx + width)
        if (n === 0) {
          open++
          continue
        }
        const o = idx * 4
        rgba[o] = r / n
        rgba[o + 1] = g / n
        rgba[o + 2] = b / n
        rgba[o + 3] = a / n
        dist[idx] = 1
        filled++
      }
    }
    if (open === 0 || filled === 0) break
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x
        if (!mask[idx]) continue
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let n = 0
        if (x > 0) {
          const o = (idx - 1) * 4
          r += rgba[o]
          g += rgba[o + 1]
          b += rgba[o + 2]
          a += rgba[o + 3]
          n++
        }
        if (x < width - 1) {
          const o = (idx + 1) * 4
          r += rgba[o]
          g += rgba[o + 1]
          b += rgba[o + 2]
          a += rgba[o + 3]
          n++
        }
        if (y > 0) {
          const o = (idx - width) * 4
          r += rgba[o]
          g += rgba[o + 1]
          b += rgba[o + 2]
          a += rgba[o + 3]
          n++
        }
        if (y < height - 1) {
          const o = (idx + width) * 4
          r += rgba[o]
          g += rgba[o + 1]
          b += rgba[o + 2]
          a += rgba[o + 3]
          n++
        }
        if (n === 0) continue
        const o = idx * 4
        rgba[o] = r / n
        rgba[o + 1] = g / n
        rgba[o + 2] = b / n
        rgba[o + 3] = a / n
      }
    }
  }
  return masked
}

/** Convert a normalized rectangle to clamped integer pixels, optionally padded. */
export function boxFromNormalized(
  norm: NormBox,
  width: number,
  height: number,
  pad = 0,
): Box {
  const x0 = Math.max(0, Math.floor(norm.x * width) - pad)
  const y0 = Math.max(0, Math.floor(norm.y * height) - pad)
  const x1 = Math.min(width, Math.ceil((norm.x + norm.w) * width) + pad)
  const y1 = Math.min(height, Math.ceil((norm.y + norm.h) * height) + pad)
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
}

function fillBoxMask(mask: Uint8Array, width: number, height: number, box: Box): void {
  const x0 = Math.max(0, box.x)
  const y0 = Math.max(0, box.y)
  const x1 = Math.min(width, box.x + box.w)
  const y1 = Math.min(height, box.y + box.h)
  for (let y = y0; y < y1; y++) {
    const row = y * width
    for (let x = x0; x < x1; x++) mask[row + x] = 1
  }
}

function normalizedBox(box: Box, width: number, height: number): NormBox {
  return {
    x: Math.max(0, box.x / width),
    y: Math.max(0, box.y / height),
    w: Math.min(1, box.w / width),
    h: Math.min(1, box.h / height),
  }
}

/** Mean per-pixel edge strength a pinned mark must keep across the samples. */
const PINNED_EDGE = 8
/**
 * Share of samples that must show an edge pointing the same way. Letters over a
 * same-coloured background vanish for a while, so the loose share outlines the
 * mark and part of it must pass the strict one, which chance edges do not.
 */
const LOOSE_SHARE = 0.6
const STRICT_SHARE = 0.85
// Measured on real clips: marks 0.12 to 1.00, chance edges 0.00 to 0.07.
const STRICT_PART = 0.1
/** Luma deviation the picture beside a mark must show to prove the scene changed. */
const SCENE_CHANGE = 7
const PATCH_MATCH = 0.8
/** Light/dark changes per row a patch needs; a plain edge matches any other edge. */
const PATCH_DETAIL = 4
const MAX_MOVING = 3
/** Largest blocks searched per frame; a page full of text has hundreds. */
const MAX_CANDIDATES = 24

/** 1 where the luma gradient keeps its place and direction in most samples, 2 in nearly all. */
function persistentEdges(lumas: Uint8Array[], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height)
  const n = lumas.length
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      let sx = 0
      let sy = 0
      for (const luma of lumas) {
        sx += luma[i + 1] - luma[i - 1]
        sy += luma[i + width] - luma[i - width]
      }
      sx /= n
      sy /= n
      const mean = Math.sqrt(sx * sx + sy * sy)
      if (mean < PINNED_EDGE) continue
      let agree = 0
      for (const luma of lumas) {
        const gx = luma[i + 1] - luma[i - 1]
        const gy = luma[i + width] - luma[i - width]
        const along = (gx * sx + gy * sy) / mean
        // Within 45 degrees of the mean edge, and not faded to nothing.
        if (along >= 0.3 * mean && along * along * 2 >= gx * gx + gy * gy) agree++
      }
      if (agree >= STRICT_SHARE * n) out[i] = 2
      else if (agree >= LOOSE_SHARE * n) out[i] = 1
    }
  }
  return out
}

/** True when enough of the edges in a box pass the strict share. */
function hasStrictCore(edges: Uint8Array, width: number, box: Box): boolean {
  let strict = 0
  let all = 0
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const edge = edges[y * width + x]
      if (edge) all++
      if (edge === 2) strict++
    }
  }
  return strict >= STRICT_PART * all
}

function meanDeviation(lumas: Uint8Array[], width: number, box: Box): number {
  let sum = 0
  let count = 0
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = y * width + x
      let total = 0
      let squares = 0
      for (const luma of lumas) {
        total += luma[i]
        squares += luma[i] * luma[i]
      }
      const mean = total / lumas.length
      sum += Math.sqrt(Math.max(0, squares / lumas.length - mean * mean))
      count++
    }
  }
  return count > 0 ? sum / count : 0
}

/** Strips just outside a box, leaving out sides where the frame ends. */
function sidesOf(box: Box, width: number, height: number): Box[] {
  const inner = padBox(box, 3, width, height)
  const outer = padBox(box, 11, width, height)
  const right = inner.x + inner.w
  const bottom = inner.y + inner.h
  return [
    { x: outer.x, y: inner.y, w: inner.x - outer.x, h: inner.h },
    { x: right, y: inner.y, w: outer.x + outer.w - right, h: inner.h },
    { x: inner.x, y: outer.y, w: inner.w, h: inner.y - outer.y },
    { x: inner.x, y: bottom, w: inner.w, h: outer.y + outer.h - bottom },
  ].filter((side) => side.w >= 3 && side.h >= 3)
}

/**
 * True when the picture moves on every side of the box. A still background or
 * a letterbox edge fails this: nothing there tells a mark from the scene.
 */
function sceneChangesAround(
  lumas: Uint8Array[],
  width: number,
  height: number,
  box: Box,
): boolean {
  const sides = sidesOf(box, width, height)
  return (
    sides.length > 0 &&
    sides.every((side) => meanDeviation(lumas, width, side) >= SCENE_CHANGE)
  )
}

function cropLuma(luma: Uint8Array, width: number, box: Box): Uint8Array {
  const out = new Uint8Array(box.w * box.h)
  for (let y = 0; y < box.h; y++) {
    const from = (box.y + y) * width + box.x
    out.set(luma.subarray(from, from + box.w), y * box.w)
  }
  return out
}

/** Mean number of light/dark changes along the rows of a patch. */
function patchDetail(patch: Uint8Array, w: number, h: number): number {
  let mean = 0
  for (const v of patch) mean += v
  mean /= patch.length
  let changes = 0
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w; x++) {
      if (patch[y * w + x] > mean !== patch[y * w + x - 1] > mean) changes++
    }
  }
  return changes / h
}

/** Normalized cross-correlation of a patch against the frame at (x, y), -1..1. */
function patchScore(
  luma: Uint8Array,
  width: number,
  height: number,
  mark: Pick<MovingMark, 'patch' | 'w' | 'h'>,
  x: number,
  y: number,
): number {
  if (x < 0 || y < 0 || x + mark.w > width || y + mark.h > height) return -1
  let sa = 0
  let sb = 0
  let saa = 0
  let sbb = 0
  let sab = 0
  const n = mark.w * mark.h
  for (let py = 0; py < mark.h; py++) {
    const row = (y + py) * width + x
    for (let px = 0; px < mark.w; px++) {
      const a = mark.patch[py * mark.w + px]
      const b = luma[row + px]
      sa += a
      sb += b
      saa += a * a
      sbb += b * b
      sab += a * b
    }
  }
  const spread = (saa - (sa * sa) / n) * (sbb - (sb * sb) / n)
  return spread > 0 ? (sab - (sa * sb) / n) / Math.sqrt(spread) : -1
}

/** Best match within a few pixels of any given box, or null below the threshold. */
function matchNear(
  luma: Uint8Array,
  width: number,
  height: number,
  mark: Pick<MovingMark, 'patch' | 'w' | 'h'>,
  near: Box[],
): Box | null {
  let best = PATCH_MATCH
  let found: Box | null = null
  for (const box of near) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const score = patchScore(luma, width, height, mark, box.x + dx, box.y + dy)
        if (score < best) continue
        best = score
        found = { x: box.x + dx, y: box.y + dy, w: mark.w, h: mark.h }
      }
    }
  }
  return found
}

/** The distinct places among per-frame spots. */
function distinctPlaces(spots: Array<Box | null>): Box[] {
  const places: Box[] = []
  for (const spot of spots) {
    if (spot && !places.some((p) => p.x === spot.x && p.y === spot.y)) places.push(spot)
  }
  return places
}

function similarSize(a: { w: number; h: number }, b: { w: number; h: number }): boolean {
  return Math.abs(a.w - b.w) <= 3 + a.w * 0.15 && Math.abs(a.h - b.h) <= 3 + a.h * 0.15
}

function boxesOverlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Mean luma difference between the surroundings of one mark in two frames. */
function surroundingsDiffer(
  lumaA: Uint8Array,
  a: Box,
  lumaB: Uint8Array,
  b: Box,
  width: number,
  height: number,
): boolean {
  let sum = 0
  let n = 0
  for (let dy = -10; dy < a.h + 10; dy++) {
    for (let dx = -10; dx < a.w + 10; dx++) {
      if (dx >= -3 && dx < a.w + 3 && dy >= -3 && dy < a.h + 3) continue
      const ax = a.x + dx
      const ay = a.y + dy
      const bx = b.x + dx
      const by = b.y + dy
      if (Math.min(ax, ay, bx, by) < 0) continue
      if (Math.max(ax, bx) >= width || Math.max(ay, by) >= height) continue
      sum += Math.abs(lumaA[ay * width + ax] - lumaB[by * width + bx])
      n++
    }
  }
  return n > 0 && sum / n >= SCENE_CHANGE
}

/** Find patches that recur, in more than one place, over different scenery. */
function findMovingMarks(
  lumas: Uint8Array[],
  width: number,
  height: number,
  pinned: Box[],
): MovingMark[] {
  const candidates = lumas.map((luma) =>
    detectCandidateBoxes(luma, width, height).filter(
      (box) => !pinned.some((p) => boxesOverlap(p, box)),
    ),
  )
  const needed = Math.max(3, Math.ceil(lumas.length * 0.5))
  const marks: MovingMark[] = []
  // A mark seen in enough frames is seen in one of these, so later seeds add nothing.
  for (let i = 0; i <= lumas.length - needed; i++) {
    for (const seed of candidates[i]) {
      if (marks.length >= MAX_MOVING) return marks
      const taken = marks.some((m) => {
        const spot = m.spots[i]
        return spot !== null && boxesOverlap(spot, seed)
      })
      if (taken) continue
      const patch = { patch: cropLuma(lumas[i], width, seed), w: seed.w, h: seed.h }
      if (patchDetail(patch.patch, seed.w, seed.h) < PATCH_DETAIL) continue
      // Text that stays put in most frames is the scene or a pinned mark.
      const still = lumas.filter(
        (luma) => patchScore(luma, width, height, patch, seed.x, seed.y) >= PATCH_MATCH,
      ).length
      if (still > lumas.length * 0.6) continue
      // Table rows and tiled patterns repeat inside one frame; a mark does not.
      const repeatsIn = (j: number, spot: Box) =>
        matchNear(
          lumas[j],
          width,
          height,
          patch,
          candidates[j].filter((box) => similarSize(seed, box) && !boxesOverlap(box, spot)),
        ) !== null
      if (repeatsIn(i, seed)) continue
      const spots = lumas.map((luma, j) =>
        j === i
          ? seed
          : matchNear(
              luma,
              width,
              height,
              patch,
              candidates[j].filter((box) => similarSize(seed, box)),
            ),
      )
      const places = distinctPlaces(spots)
      // Two sightings justify a closer look in the frames the detector missed.
      if (places.length < 2) continue
      for (let j = 0; j < lumas.length; j++) {
        spots[j] ??= matchNear(lumas[j], width, height, patch, places)
      }
      if (spots.filter((spot) => spot !== null).length < needed) continue
      if (spots.some((spot, j) => spot !== null && repeatsIn(j, spot))) continue
      const elsewhere = spots.flatMap((spot, j) =>
        spot && !boxesOverlap(spot, seed) ? [{ spot, luma: lumas[j] }] : [],
      )
      const overNewScenery = elsewhere.filter(({ spot, luma }) =>
        surroundingsDiffer(lumas[i], seed, luma, spot, width, height),
      )
      if (elsewhere.length > 0 && overNewScenery.length * 2 > elsewhere.length) {
        marks.push({ ...patch, spots })
      }
    }
  }
  return marks
}

/** Find pinned and jumping marks in sampled frames of the same dimensions. */
export function analyzeOverlaySamples(frames: SampledFrame[]): OverlayAnalysis {
  if (frames.length === 0) throw new Error('analyzeOverlaySamples needs at least one frame')
  const { width, height } = frames[0]
  if (frames.some((f) => f.width !== width || f.height !== height)) {
    throw new Error('analyzeOverlaySamples needs frames of one size')
  }
  const lumas = frames.map((frame) => lumaOf(frame.rgba, width, height))
  const staticMask = new Uint8Array(width * height)
  // Fewer than three samples cannot separate a mark from the scene.
  if (lumas.length < 3) return { width, height, staticMask, pinned: [], moving: [] }

  const edges = persistentEdges(lumas, width, height)
  const { comps } = labelMask(edges, width, height)
  const pinned = clusterComponents(
    comps.filter((c) => isOverlayComponent(c, width, height)),
    width,
    height,
  )
    .map((cluster) => cluster.box)
    .filter((box) => hasStrictCore(edges, width, box))
    .filter((box) => sceneChangesAround(lumas, width, height, box))
  for (const box of pinned) {
    fillBoxMask(staticMask, width, height, padBox(box, 3, width, height))
  }
  return {
    width,
    height,
    staticMask,
    pinned: pinned.map((box) => normalizedBox(box, width, height)),
    moving: findMovingMarks(lumas, width, height, pinned),
  }
}

/**
 * Follows the jumping marks through consecutive analysis-size frames. Known
 * places are tried first; the detector runs only when a mark is in none.
 */
export function createMarkTracker(
  marks: MovingMark[],
  width: number,
  height: number,
): (rgba: Uint8ClampedArray) => NormBox[] {
  const last: Array<Box | null> = marks.map(() => null)
  const known = marks.map((mark) => distinctPlaces(mark.spots))
  return (rgba) => {
    const luma = lumaOf(rgba, width, height)
    let candidates: Box[] | null = null
    const found: NormBox[] = []
    marks.forEach((mark, i) => {
      const previous = last[i]
      let spot = previous ? matchNear(luma, width, height, mark, [previous]) : null
      spot ??= matchNear(luma, width, height, mark, known[i])
      if (!spot) {
        candidates ??= detectCandidateBoxes(luma, width, height)
        spot = matchNear(
          luma,
          width,
          height,
          mark,
          candidates.filter((box) => similarSize(mark, box)),
        )
      }
      last[i] = spot
      if (spot) found.push(normalizedBox(padBox(spot, 3, width, height), width, height))
    })
    return found
  }
}

/**
 * Map an analysis-resolution mask onto a full-size frame, nearest neighbor,
 * and grow it by a pixel so the marks' soft edge stays covered.
 */
export function scaleStaticMask(
  mask: Uint8Array,
  fromWidth: number,
  fromHeight: number,
  toWidth: number,
  toHeight: number,
): Uint8Array {
  if (fromWidth === toWidth && fromHeight === toHeight) return new Uint8Array(mask)
  const out = new Uint8Array(toWidth * toHeight)
  for (let y = 0; y < toHeight; y++) {
    const sy = Math.min(fromHeight - 1, Math.floor((y * fromHeight) / toHeight))
    const srcRow = sy * fromWidth
    const dstRow = y * toWidth
    for (let x = 0; x < toWidth; x++) {
      const sx = Math.min(fromWidth - 1, Math.floor((x * fromWidth) / toWidth))
      if (mask[srcRow + sx]) out[dstRow + x] = 1
    }
  }
  return dilateMask(out, toWidth, toHeight, 1)
}

/** Remove every planned mark in one RGBA frame in place. Returns pixels repaired. */
export function applyFramePlan(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  plan: FramePlan,
): number {
  const total = width * height
  if (plan.staticMask && plan.staticMask.length !== total) {
    throw new Error('staticMask does not match the frame size')
  }
  const mask = plan.staticMask ? new Uint8Array(plan.staticMask) : new Uint8Array(total)
  const pad = Math.max(2, Math.round(Math.min(width, height) * 0.004))
  for (const norm of plan.boxes ?? []) {
    if (norm.w <= 0 || norm.h <= 0) continue
    fillBoxMask(mask, width, height, boxFromNormalized(norm, width, height, pad))
  }
  return inpaintMask(rgba, width, height, mask)
}
