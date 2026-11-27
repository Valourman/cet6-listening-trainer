/**
 * 轻量纯 TypeScript QR Code 矩阵生成器（ISO/IEC 18004，Byte 模式，纠错等级 M，支持 Version 1–10）。
 * 零外部依赖，直接输出 boolean[][] 供渲染层生成 Crisp SVG。
 */

interface VersionSpec {
  version: number
  size: number
  dataCodewords: number
  ecPerBlock: number
  blocks: Array<{ count: number; dataCount: number }>
  alignment: number[]
}

// 纠错等级 M（约 15% 容错率）规格表（Version 1–10，最高支持 ~213 字节 URL）
const VERSION_SPECS: VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: [{ count: 1, dataCount: 16 }], alignment: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: [{ count: 1, dataCount: 28 }], alignment: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: [{ count: 1, dataCount: 44 }], alignment: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: [{ count: 2, dataCount: 32 }], alignment: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: [{ count: 2, dataCount: 43 }], alignment: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: [{ count: 4, dataCount: 27 }], alignment: [6, 34] },
  { version: 7, size: 45, dataCodewords: 124, ecPerBlock: 18, blocks: [{ count: 4, dataCount: 31 }], alignment: [6, 22, 38] },
  {
    version: 8,
    size: 49,
    dataCodewords: 154,
    ecPerBlock: 22,
    blocks: [
      { count: 2, dataCount: 38 },
      { count: 2, dataCount: 39 }
    ],
    alignment: [6, 24, 42]
  },
  {
    version: 9,
    size: 53,
    dataCodewords: 182,
    ecPerBlock: 22,
    blocks: [
      { count: 3, dataCount: 36 },
      { count: 2, dataCount: 37 }
    ],
    alignment: [6, 26, 46]
  },
  {
    version: 10,
    size: 57,
    dataCodewords: 216,
    ecPerBlock: 26,
    blocks: [
      { count: 4, dataCount: 43 },
      { count: 1, dataCount: 44 }
    ],
    alignment: [6, 28, 50]
  }
]

// GF(256) 指数/对数表（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11d）
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const root = GF_EXP[i]!
    for (let j = 0; j < poly.length; j++) {
      next[j] = next[j]! ^ poly[j]!
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, root)
    }
    poly = next
  }
  return poly
}

function computeRsEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount)
  const buf = new Uint8Array(data.length + ecCount)
  buf.set(data, 0)
  for (let i = 0; i < data.length; i++) {
    const factor = buf[i]!
    if (factor === 0) continue
    for (let j = 0; j < gen.length; j++) {
      buf[i + j] = buf[i + j]! ^ gfMul(gen[j]!, factor)
    }
  }
  return buf.slice(data.length)
}

function encodeByteData(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = []
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1)
    }
  }

  // Mode indicator: 0100 (Byte)
  pushBits(0b0100, 4)
  // Character count indicator (8 bits for V1-V9, 16 bits for V10+)
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16)

  for (const b of bytes) {
    pushBits(b, 8)
  }

  const maxBits = spec.dataCodewords * 8
  const terminatorLen = Math.min(4, maxBits - bits.length)
  for (let i = 0; i < terminatorLen; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)

  const codewords = new Uint8Array(spec.dataCodewords)
  const byteLen = bits.length / 8
  for (let i = 0; i < byteLen; i++) {
    let val = 0
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | bits[i * 8 + b]!
    }
    codewords[i] = val
  }

  const padBytes = [0xec, 0x11]
  for (let i = byteLen; i < spec.dataCodewords; i++) {
    codewords[i] = padBytes[(i - byteLen) % 2]!
  }

  return codewords
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): number[] {
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []

  let offset = 0
  for (const group of spec.blocks) {
    for (let i = 0; i < group.count; i++) {
      const slice = data.slice(offset, offset + group.dataCount)
      offset += group.dataCount
      dataBlocks.push(slice)
      ecBlocks.push(computeRsEcc(slice, spec.ecPerBlock))
    }
  }

  const out: number[] = []
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length))
  for (let i = 0; i < maxDataLen; i++) {
    for (const b of dataBlocks) {
      if (i < b.length) out.push(b[i]!)
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const b of ecBlocks) {
      out.push(b[i]!)
    }
  }
  return out
}

function computeFormatBits(maskPattern: number): number {
  // EC level M = 0b00
  const data = (0b00 << 3) | (maskPattern & 0b111)
  let rem = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10)
    }
  }
  return ((data << 10) | rem) ^ 0x5412
}

function computeVersionBits(version: number): number {
  let rem = version << 12
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12)
    }
  }
  return (version << 12) | rem
}

function placeFinder(
  modules: boolean[][],
  isFunc: boolean[][],
  row: number,
  col: number
): void {
  const size = modules.length
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr
      const c = col + dc
      if (r < 0 || r >= size || c < 0 || c >= size) continue
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
      modules[r]![c] = inOuter && (onBorder || inInner)
      isFunc[r]![c] = true
    }
  }
}

function placeAlignment(
  modules: boolean[][],
  isFunc: boolean[][],
  centerR: number,
  centerC: number
): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = centerR + dr
      const c = centerC + dc
      const onBorder = Math.abs(dr) === 2 || Math.abs(dc) === 2
      const isCenter = dr === 0 && dc === 0
      modules[r]![c] = onBorder || isCenter
      isFunc[r]![c] = true
    }
  }
}

function setupFunctionPatterns(spec: VersionSpec): {
  modules: boolean[][]
  isFunc: boolean[][]
} {
  const n = spec.size
  const modules = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
  const isFunc = Array.from({ length: n }, () => Array<boolean>(n).fill(false))

  placeFinder(modules, isFunc, 0, 0)
  placeFinder(modules, isFunc, 0, n - 7)
  placeFinder(modules, isFunc, n - 7, 0)

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    const dark = i % 2 === 0
    modules[6]![i] = dark
    isFunc[6]![i] = true
    modules[i]![6] = dark
    isFunc[i]![6] = true
  }

  // Alignment patterns
  for (const r of spec.alignment) {
    for (const c of spec.alignment) {
      if (isFunc[r]![c]) continue
      placeAlignment(modules, isFunc, r, c)
    }
  }

  // Dark module
  modules[4 * spec.version + 9]![8] = true
  isFunc[4 * spec.version + 9]![8] = true

  // Reserve format info
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8]![i] = true
      isFunc[i]![8] = true
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8]![n - 1 - i] = true
    isFunc[n - 1 - i]![8] = true
  }

  // Version info for V7+
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version)
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1
      const a = Math.floor(i / 3)
      const b = i % 3
      modules[a]![n - 11 + b] = bit
      isFunc[a]![n - 11 + b] = true
      modules[n - 11 + b]![a] = bit
      isFunc[n - 11 + b]![a] = true
    }
  }

  return { modules, isFunc }
}

function drawFormatInfo(modules: boolean[][], maskPattern: number): void {
  const n = modules.length
  const bits = computeFormatBits(maskPattern)

  for (let i = 0; i < 15; i++) {
    const bit = ((bits >>> i) & 1) === 1
    // Vertical copy (left)
    if (i < 6) modules[i]![8] = bit
    else if (i < 8) modules[i + 1]![8] = bit
    else modules[n - 15 + i]![8] = bit

    // Horizontal copy (top)
    if (i < 8) modules[8]![n - 1 - i] = bit
    else if (i < 9) modules[8]![7] = bit
    else modules[8]![14 - i] = bit
  }
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function placeDataBits(
  modules: boolean[][],
  isFunc: boolean[][],
  allCodewords: number[]
): void {
  const n = modules.length
  const totalBits = allCodewords.length * 8
  let bitIndex = 0
  let up = true

  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < n; vert++) {
      const r = up ? n - 1 - vert : vert
      for (let lr = 0; lr < 2; lr++) {
        const c = right - lr
        if (isFunc[r]![c]) continue
        let dark = false
        if (bitIndex < totalBits) {
          const cw = allCodewords[bitIndex >>> 3]!
          dark = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1
          bitIndex++
        }
        modules[r]![c] = dark
      }
    }
    up = !up
  }
}

function scorePenalty(modules: boolean[][]): number {
  const n = modules.length
  let penalty = 0

  // Rule 1: consecutive runs >= 5
  for (let r = 0; r < n; r++) {
    let runColor = modules[r]![0]
    let runLen = 1
    for (let c = 1; c < n; c++) {
      if (modules[r]![c] === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = modules[r]![c]
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  for (let c = 0; c < n; c++) {
    let runColor = modules[0]![c]
    let runLen = 1
    for (let r = 1; r < n; r++) {
      if (modules[r]![c] === runColor) {
        runLen++
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5)
        runColor = modules[r]![c]
        runLen = 1
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5)
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const color = modules[r]![c]
      if (
        modules[r]![c + 1] === color &&
        modules[r + 1]![c] === color &&
        modules[r + 1]![c + 1] === color
      ) {
        penalty += 3
      }
    }
  }

  // Rule 4: dark ratio balance
  let darkCount = 0
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (modules[r]![c]) darkCount++
    }
  }
  const pct = (darkCount * 100) / (n * n)
  const k = Math.floor(Math.abs(pct - 50) / 5)
  penalty += k * 10

  return penalty
}

export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const spec = VERSION_SPECS.find((v) => {
    const headerBits = 4 + (v.version <= 9 ? 8 : 16)
    return headerBits + bytes.length * 8 <= v.dataCodewords * 8
  })
  if (!spec) {
    throw new Error('二维码内容过长，超出 Version 10 容量限制')
  }

  const dataCw = encodeByteData(bytes, spec)
  const allCw = interleaveCodewords(dataCw, spec)
  const { modules: baseModules, isFunc } = setupFunctionPatterns(spec)
  placeDataBits(baseModules, isFunc, allCw)

  let bestPenalty = Number.POSITIVE_INFINITY
  let bestMatrix = baseModules

  for (let m = 0; m < 8; m++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunc[r]![c] ? val : val !== maskBit(m, r, c)))
    )
    drawFormatInfo(candidate, m)
    const p = scorePenalty(candidate)
    if (p < bestPenalty) {
      bestPenalty = p
      bestMatrix = candidate
    }
  }

  return bestMatrix
}
