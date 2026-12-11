import type { DtcgColorSpace, DtcgColorValue, RgbaColor } from '@/types'

export type ColorParseResult = {
  rgba: RgbaColor
  hex: string
  colorSpace: string
  gamutClamped: boolean
  isLegacyHex: boolean
}

const VALID_COLOR_SPACES = new Set<DtcgColorSpace>([
  'srgb',
  'srgb-linear',
  'display-p3',
  'a98-rgb',
  'prophoto-rgb',
  'rec2020',
  'xyz-d50',
  'xyz-d65',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'hsl',
  'hwb'
])

function clamp01(value: number): number {
  if (value < 0) return 0
  if (value > 1) return 1
  return value
}

function roundChannel(value: number, precision = 4): number {
  const factor = Math.pow(10, precision)
  return Math.round(value * factor) / factor
}

export function rgbaToHex(rgba: RgbaColor): string {
  const toHex = (channel: number): string => {
    const byte = Math.round(clamp01(channel) * 255)
    return byte.toString(16).padStart(2, '0')
  }
  const base = `#${toHex(rgba.r)}${toHex(rgba.g)}${toHex(rgba.b)}`
  if (rgba.a < 1) {
    return `${base}${toHex(rgba.a)}`
  }
  return base
}

export function rgbaToDtcgColor(rgba: RgbaColor): DtcgColorValue {
  const r = roundChannel(clamp01(rgba.r))
  const g = roundChannel(clamp01(rgba.g))
  const b = roundChannel(clamp01(rgba.b))
  const a = roundChannel(clamp01(rgba.a))
  const hex = rgbaToHex({ r, g, b, a: 1 })
  const result: DtcgColorValue = {
    colorSpace: 'srgb',
    components: [r, g, b],
    hex
  }
  if (a < 1) {
    result.alpha = a
  }
  return result
}

export function parseHexColor(hex: string): RgbaColor | null {
  const trimmed = hex.trim()
  const shortMatch = trimmed.match(/^#([0-9a-f]{3})([0-9a-f])?$/i)
  if (shortMatch) {
    const r = parseInt(shortMatch[1][0] + shortMatch[1][0], 16) / 255
    const g = parseInt(shortMatch[1][1] + shortMatch[1][1], 16) / 255
    const b = parseInt(shortMatch[1][2] + shortMatch[1][2], 16) / 255
    const a = shortMatch[2] ? parseInt(shortMatch[2] + shortMatch[2], 16) / 255 : 1
    return { r, g, b, a }
  }

  const fullMatch = trimmed.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i)
  if (!fullMatch) return null

  const r = parseInt(fullMatch[1].slice(0, 2), 16) / 255
  const g = parseInt(fullMatch[1].slice(2, 4), 16) / 255
  const b = parseInt(fullMatch[1].slice(4, 6), 16) / 255
  const a = fullMatch[2] ? parseInt(fullMatch[2], 16) / 255 : 1
  return { r, g, b, a }
}

function linearToSrgbChannel(c: number): number {
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  if (abs <= 0.0031308) {
    return sign * 12.92 * abs
  }
  return sign * (1.055 * Math.pow(abs, 1 / 2.4) - 0.055)
}

function srgbToLinearChannel(c: number): number {
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  if (abs <= 0.04045) {
    return c / 12.92
  }
  return sign * Math.pow((abs + 0.055) / 1.055, 2.4)
}

function a98ToLinearChannel(c: number): number {
  const sign = c < 0 ? -1 : 1
  return sign * Math.pow(Math.abs(c), 563 / 256)
}

function prophotoToLinearChannel(c: number): number {
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  if (abs <= 16 / 512) {
    return c / 16
  }
  return sign * Math.pow(abs, 1.8)
}

function rec2020ToLinearChannel(c: number): number {
  const alpha = 1.09929682680944
  const beta = 0.018053968510807
  const sign = c < 0 ? -1 : 1
  const abs = Math.abs(c)
  if (abs < beta * 4.5) {
    return c / 4.5
  }
  return sign * Math.pow((abs + alpha - 1) / alpha, 1 / 0.45)
}

type Vec3 = [number, number, number]
type Mat3 = [Vec3, Vec3, Vec3]

function mulMat3(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]
  ]
}

const XYZ_D65_TO_LIN_SRGB: Mat3 = [
  [3.2409699419045213, -1.5373831775700935, -0.4986107602930033],
  [-0.9692436362808798, 1.8759675015077206, 0.04155505740717561],
  [0.05563007969699361, -0.20397695888897657, 1.0569715142428786]
]

const LIN_P3_TO_XYZ_D65: Mat3 = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0.0, 0.04511338185890264, 1.043944368900976]
]

const LIN_A98_TO_XYZ_D65: Mat3 = [
  [0.5766690429101305, 0.1855582379065463, 0.1882286462349947],
  [0.29734497525053605, 0.6273635662554661, 0.07529145849399788],
  [0.02703136138641234, 0.07068885253582723, 0.9913375368376388]
]

const LIN_PROPHOTO_TO_XYZ_D50: Mat3 = [
  [0.7977604896723027, 0.13518583717574031, 0.0313493495815248],
  [0.2880711282292934, 0.7118432178101014, 0.00008565396060525902],
  [0.0, 0.0, 0.8251046025104601]
]

const LIN_REC2020_TO_XYZ_D65: Mat3 = [
  [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
  [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
  [0.0, 0.028072693049087428, 1.060985057710791]
]

const XYZ_D50_TO_XYZ_D65: Mat3 = [
  [0.9554734527042182, -0.023098536874261423, 0.0632593086610217],
  [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008],
  [0.012314001688319899, -0.020507696433477912, 1.3303659366080753]
]

function xyzD65ToSrgb(xyz: Vec3): Vec3 {
  const lin = mulMat3(XYZ_D65_TO_LIN_SRGB, xyz)
  return [
    linearToSrgbChannel(lin[0]),
    linearToSrgbChannel(lin[1]),
    linearToSrgbChannel(lin[2])
  ]
}

function labToXyzD50(lab: Vec3): Vec3 {
  const [L, a, b] = lab
  const kappa = 24389 / 27
  const epsilon = 216 / 24389
  const fy = (L + 16) / 116
  const fx = a / 500 + fy
  const fz = fy - b / 200

  const xr = Math.pow(fx, 3) > epsilon ? Math.pow(fx, 3) : (116 * fx - 16) / kappa
  const yr = L > kappa * epsilon ? Math.pow((L + 16) / 116, 3) : L / kappa
  const zr = Math.pow(fz, 3) > epsilon ? Math.pow(fz, 3) : (116 * fz - 16) / kappa

  const D50: Vec3 = [0.3457 / 0.3585, 1.0, (1.0 - 0.3457 - 0.3585) / 0.3585]
  return [xr * D50[0], yr * D50[1], zr * D50[2]]
}

function oklabToSrgb(oklab: Vec3): Vec3 {
  const [L, a, b] = oklab
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b

  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s

  return [
    linearToSrgbChannel(rLin),
    linearToSrgbChannel(gLin),
    linearToSrgbChannel(bLin)
  ]
}

function hslToSrgb(hsl: Vec3): Vec3 {
  const h = ((hsl[0] % 360) + 360) % 360
  const s = hsl[1] > 1 ? hsl[1] / 100 : hsl[1]
  const l = hsl[2] > 1 ? hsl[2] / 100 : hsl[2]
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2

  let rgb: Vec3 = [0, 0, 0]
  if (h < 60) rgb = [c, x, 0]
  else if (h < 120) rgb = [x, c, 0]
  else if (h < 180) rgb = [0, c, x]
  else if (h < 240) rgb = [0, x, c]
  else if (h < 300) rgb = [x, 0, c]
  else rgb = [c, 0, x]

  return [rgb[0] + m, rgb[1] + m, rgb[2] + m]
}

function hwbToSrgb(hwb: Vec3): Vec3 {
  const h = hwb[0]
  const w = hwb[1] > 1 ? hwb[1] / 100 : hwb[1]
  const b = hwb[2] > 1 ? hwb[2] / 100 : hwb[2]
  if (w + b >= 1) {
    const gray = w / (w + b)
    return [gray, gray, gray]
  }
  const rgb = hslToSrgb([h, 1, 0.5])
  const factor = 1 - w - b
  return [
    rgb[0] * factor + w,
    rgb[1] * factor + w,
    rgb[2] * factor + w
  ]
}

function convertSpaceToSrgb(colorSpace: DtcgColorSpace, components: Vec3): Vec3 {
  switch (colorSpace) {
    case 'srgb':
      return components
    case 'srgb-linear':
      return [
        linearToSrgbChannel(components[0]),
        linearToSrgbChannel(components[1]),
        linearToSrgbChannel(components[2])
      ]
    case 'display-p3': {
      const lin: Vec3 = [
        srgbToLinearChannel(components[0]),
        srgbToLinearChannel(components[1]),
        srgbToLinearChannel(components[2])
      ]
      return xyzD65ToSrgb(mulMat3(LIN_P3_TO_XYZ_D65, lin))
    }
    case 'a98-rgb': {
      const lin: Vec3 = [
        a98ToLinearChannel(components[0]),
        a98ToLinearChannel(components[1]),
        a98ToLinearChannel(components[2])
      ]
      return xyzD65ToSrgb(mulMat3(LIN_A98_TO_XYZ_D65, lin))
    }
    case 'prophoto-rgb': {
      const lin: Vec3 = [
        prophotoToLinearChannel(components[0]),
        prophotoToLinearChannel(components[1]),
        prophotoToLinearChannel(components[2])
      ]
      const xyzD50 = mulMat3(LIN_PROPHOTO_TO_XYZ_D50, lin)
      return xyzD65ToSrgb(mulMat3(XYZ_D50_TO_XYZ_D65, xyzD50))
    }
    case 'rec2020': {
      const lin: Vec3 = [
        rec2020ToLinearChannel(components[0]),
        rec2020ToLinearChannel(components[1]),
        rec2020ToLinearChannel(components[2])
      ]
      return xyzD65ToSrgb(mulMat3(LIN_REC2020_TO_XYZ_D65, lin))
    }
    case 'xyz-d65':
      return xyzD65ToSrgb(components)
    case 'xyz-d50':
      return xyzD65ToSrgb(mulMat3(XYZ_D50_TO_XYZ_D65, components))
    case 'lab': {
      const xyzD50 = labToXyzD50(components)
      return xyzD65ToSrgb(mulMat3(XYZ_D50_TO_XYZ_D65, xyzD50))
    }
    case 'lch': {
      const [L, C, H] = components
      const rad = (H * Math.PI) / 180
      const lab: Vec3 = [L, C * Math.cos(rad), C * Math.sin(rad)]
      const xyzD50 = labToXyzD50(lab)
      return xyzD65ToSrgb(mulMat3(XYZ_D50_TO_XYZ_D65, xyzD50))
    }
    case 'oklab':
      return oklabToSrgb(components)
    case 'oklch': {
      const [L, C, H] = components
      const rad = (H * Math.PI) / 180
      return oklabToSrgb([L, C * Math.cos(rad), C * Math.sin(rad)])
    }
    case 'hsl':
      return hslToSrgb(components)
    case 'hwb':
      return hwbToSrgb(components)
  }
}

export function parseDtcgColor(rawValue: unknown): { result?: ColorParseResult, error?: string } {
  if (typeof rawValue === 'string') {
    const rgba = parseHexColor(rawValue)
    if (!rgba) {
      return { error: `Invalid color string "${rawValue}". Expected a DTCG 2025.10 color object or valid hex color.` }
    }
    return {
      result: {
        rgba,
        hex: rgbaToHex(rgba),
        colorSpace: 'srgb',
        gamutClamped: false,
        isLegacyHex: true
      }
    }
  }

  if (typeof rawValue !== 'object' || rawValue === null || Array.isArray(rawValue)) {
    return { error: 'Color $value must be a DTCG 2025.10 color object or hex string.' }
  }

  const record = rawValue as Record<string, unknown>
  const colorSpace = record.colorSpace
  if (typeof colorSpace !== 'string' || !VALID_COLOR_SPACES.has(colorSpace as DtcgColorSpace)) {
    return { error: `Unsupported or missing colorSpace "${String(colorSpace)}".` }
  }

  const rawComponents = record.components
  if (!Array.isArray(rawComponents) || rawComponents.length !== 3) {
    return { error: 'Color components must be a 3-element array.' }
  }

  const components: Vec3 = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const c = rawComponents[i]
    if (c === 'none') {
      components[i] = 0
    } else if (typeof c === 'number' && Number.isFinite(c)) {
      components[i] = c
    } else {
      return { error: `Invalid color component at index ${i}: ${String(c)}.` }
    }
  }

  let alpha = 1
  if (record.alpha !== undefined) {
    if (typeof record.alpha !== 'number' || !Number.isFinite(record.alpha) || record.alpha < 0 || record.alpha > 1) {
      return { error: `Invalid alpha value "${String(record.alpha)}". Expected a number between 0 and 1.` }
    }
    alpha = record.alpha
  }

  const srgb = convertSpaceToSrgb(colorSpace as DtcgColorSpace, components)
  const tolerance = 0.001
  const gamutClamped =
    srgb[0] < -tolerance || srgb[0] > 1 + tolerance ||
    srgb[1] < -tolerance || srgb[1] > 1 + tolerance ||
    srgb[2] < -tolerance || srgb[2] > 1 + tolerance

  const rgba: RgbaColor = {
    r: clamp01(srgb[0]),
    g: clamp01(srgb[1]),
    b: clamp01(srgb[2]),
    a: alpha
  }

  return {
    result: {
      rgba,
      hex: rgbaToHex(rgba),
      colorSpace,
      gamutClamped,
      isLegacyHex: false
    }
  }
}
