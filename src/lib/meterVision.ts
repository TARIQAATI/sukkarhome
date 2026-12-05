// Reads the large seven-segment glucose number from a meter photo, entirely in the browser.
// Locates the digits automatically (no fixed crop), so it works for close-ups and hand-held shots.
type Box = { x0: number; x1: number; y0: number; y1: number }
export type MeterRead = { value: number | null; confidence: number; digits: string }

// segment order: top, top-left, top-right, middle, bottom-left, bottom-right, bottom
const PATTERNS: Record<number, string> = {
  0: '1110111', 1: '0010010', 2: '1011101', 3: '1011011', 4: '0111010',
  5: '1101011', 6: '1101111', 7: '1010010', 8: '1111111', 9: '1111011',
}
const ZONES: [number, number][] = [[0.5, 0.07], [0.14, 0.27], [0.86, 0.27], [0.5, 0.5], [0.14, 0.73], [0.86, 0.73], [0.5, 0.93]]

const otsu = (values: Uint8ClampedArray | number[]) => {
  const hist = new Array(256).fill(0)
  for (const v of values) hist[v] += 1
  const total = values.length
  let sum = 0
  for (let i = 0; i < 256; i += 1) sum += i * hist[i]
  let wB = 0, sB = 0, best = -1, threshold = 128
  for (let i = 0; i < 256; i += 1) {
    wB += hist[i]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sB += i * hist[i]
    const between = wB * wF * (sB / wB - (sum - sB) / wF) ** 2
    if (between > best) { best = between; threshold = i }
  }
  return threshold
}

const loadGray = async (file: File, targetWidth = 1000) => {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, targetWidth / bitmap.width)
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('canvas-unavailable')
  context.drawImage(bitmap, 0, 0, width, height)
  const rgba = context.getImageData(0, 0, width, height).data
  const gray = new Uint8ClampedArray(width * height)
  for (let i = 0; i < gray.length; i += 1) gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  return { gray, width, height }
}

const findSegments = (gray: Uint8ClampedArray, width: number, height: number): Box[] => {
  const sorted = Uint8ClampedArray.from(gray).sort()
  const threshold = sorted[Math.floor(sorted.length * 0.99)] * 0.62
  const labels = new Int32Array(width * height)
  const stack = new Int32Array(width * height)
  const boxes: Box[] = []
  let id = 0
  for (let start = 0; start < gray.length; start += 1) {
    if (labels[start] || gray[start] <= threshold) continue
    id += 1
    let sp = 0
    stack[sp++] = start
    labels[start] = id
    let x0 = width, x1 = 0, y0 = height, y1 = 0, area = 0
    while (sp) {
      const p = stack[--sp]
      const x = p % width
      const y = (p / width) | 0
      area += 1
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      if (x > 0 && !labels[p - 1] && gray[p - 1] > threshold) { labels[p - 1] = id; stack[sp++] = p - 1 }
      if (x < width - 1 && !labels[p + 1] && gray[p + 1] > threshold) { labels[p + 1] = id; stack[sp++] = p + 1 }
      if (y > 0 && !labels[p - width] && gray[p - width] > threshold) { labels[p - width] = id; stack[sp++] = p - width }
      if (y < height - 1 && !labels[p + width] && gray[p + width] > threshold) { labels[p + width] = id; stack[sp++] = p + width }
    }
    const w = x1 - x0 + 1
    const h = y1 - y0 + 1
    if (w * h > 0.05 * width * height || w * h < 30) continue
    if (Math.min(w, h) < 0.12 * Math.max(w, h) || area / (w * h) < 0.3) continue
    // a real display segment sits on a dark background; body, walls and glare do not
    const pad = Math.max(3, Math.floor(0.3 * Math.min(w, h)))
    let ring = 0, dark = 0
    for (let y = Math.max(0, y0 - pad); y < Math.min(height, y1 + pad + 1); y += 1) {
      for (let x = Math.max(0, x0 - pad); x < Math.min(width, x1 + pad + 1); x += 1) {
        const index = y * width + x
        if (labels[index] === id) continue
        ring += 1
        if (gray[index] < 75) dark += 1
      }
    }
    if (ring && dark / ring >= 0.55) boxes.push({ x0, x1: x1 + 1, y0, y1: y1 + 1 })
  }
  return boxes
}

const decodeDigit = (mask: Uint8Array, width: number, box: Box) => {
  const w = box.x1 - box.x0
  const h = box.y1 - box.y0
  if (w < 0.38 * h) return { digit: 1, errors: 0 }
  let active = ''
  for (const [fx, fy] of ZONES) {
    const cx = box.x0 + fx * w
    const cy = box.y0 + fy * h
    const r = Math.max(2, Math.floor(0.07 * h))
    let on = 0, total = 0
    for (let y = Math.floor(cy - r); y <= Math.floor(cy + r); y += 1) {
      for (let x = Math.floor(cx - r); x <= Math.floor(cx + r); x += 1) { total += 1; on += mask[y * width + x] }
    }
    active += total && on / total > 0.5 ? '1' : '0'
  }
  let best = -1, bestErrors = 8
  for (const [digit, pattern] of Object.entries(PATTERNS)) {
    const errors = [...pattern].reduce((sum, bit, i) => sum + (bit === active[i] ? 0 : 1), 0)
    if (errors < bestErrors) { bestErrors = errors; best = Number(digit) }
  }
  return bestErrors <= 1 ? { digit: best, errors: bestErrors } : null
}

export async function readMeterDigits(file: File): Promise<MeterRead> {
  const none: MeterRead = { value: null, confidence: 0, digits: '' }
  const { gray, width, height } = await loadGray(file)
  const segments = findSegments(gray, width, height)
  if (segments.length < 4) return none
  const longest = Math.max(...segments.map((s) => Math.max(s.x1 - s.x0, s.y1 - s.y0)))
  let big = segments.filter((s) => Math.max(s.x1 - s.x0, s.y1 - s.y0) >= 0.6 * longest)
  const centers = big.map((s) => (s.y0 + s.y1) / 2).sort((a, b) => a - b)
  const middle = centers[Math.floor(centers.length / 2)]
  big = big.filter((s) => Math.abs((s.y0 + s.y1) / 2 - middle) < 1.3 * longest)
  const top = Math.min(...big.map((s) => s.y0))
  const bottom = Math.max(...big.map((s) => s.y1))
  const left = Math.min(...big.map((s) => s.x0))
  const right = Math.max(...big.map((s) => s.x1))
  // segments of one digit overlap horizontally; neighbouring digits do not
  const groups: [number, number][] = []
  for (const [a, b] of big.map((s) => [s.x0, s.x1] as [number, number]).sort((p, q) => p[0] - q[0])) {
    const last = groups[groups.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else groups.push([a, b])
  }
  if (groups.length < 2 || groups.length > 3) return none
  const region: number[] = []
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) region.push(gray[y * width + x])
  const limit = otsu(region)
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i += 1) mask[i] = gray[i] > limit ? 1 : 0
  let digits = ''
  let errors = 0
  for (const [x0, x1] of groups) {
    const decoded = decodeDigit(mask, width, { x0, x1, y0: top, y1: bottom })
    if (!decoded) return { ...none, digits: digits + '?' }
    digits += decoded.digit
    errors += decoded.errors
  }
  const value = Number(digits)
  if (value < 20 || value > 600) return { ...none, digits }
  return { value, confidence: errors === 0 ? 0.95 : 0.7, digits }
}
