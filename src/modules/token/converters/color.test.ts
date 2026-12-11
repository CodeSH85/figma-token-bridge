import { describe, expect, it } from 'vitest'
import { parseDtcgColor, rgbaToDtcgColor, rgbaToHex } from './color'

describe('DTCG 2025.10 color converter', () => {
  it('parses srgb structured color objects', () => {
    const res = parseDtcgColor({
      colorSpace: 'srgb',
      components: [0, 0.4, 0.8],
      alpha: 0.5,
      hex: '#0066cc'
    })
    expect(res.error).toBeUndefined()
    expect(res.result?.gamutClamped).toBe(false)
    expect(res.result?.rgba.r).toBeCloseTo(0, 4)
    expect(res.result?.rgba.g).toBeCloseTo(0.4, 4)
    expect(res.result?.rgba.b).toBeCloseTo(0.8, 4)
    expect(res.result?.rgba.a).toBeCloseTo(0.5, 4)
  })

  it('converts display-p3 wide-gamut color and flags gamut clamp', () => {
    const res = parseDtcgColor({
      colorSpace: 'display-p3',
      components: [1, 0, 0]
    })
    expect(res.error).toBeUndefined()
    expect(res.result?.gamutClamped).toBe(true)
    expect(res.result?.rgba.r).toBe(1)
    expect(res.result?.rgba.g).toBe(0)
    expect(res.result?.rgba.b).toBe(0)
  })

  it('converts oklch and hsl accurately to srgb', () => {
    const oklchWhite = parseDtcgColor({
      colorSpace: 'oklch',
      components: [1, 0, 0]
    })
    expect(oklchWhite.error).toBeUndefined()
    expect(oklchWhite.result?.rgba.r).toBeCloseTo(1, 2)
    expect(oklchWhite.result?.rgba.g).toBeCloseTo(1, 2)
    expect(oklchWhite.result?.rgba.b).toBeCloseTo(1, 2)

    const hslBlue = parseDtcgColor({
      colorSpace: 'hsl',
      components: [240, 100, 50]
    })
    expect(hslBlue.error).toBeUndefined()
    expect(hslBlue.result?.hex).toBe('#0000ff')
  })

  it('accepts legacy hex strings including short and 8-digit hex', () => {
    const shortHex = parseDtcgColor('#0f8')
    expect(shortHex.error).toBeUndefined()
    expect(shortHex.result?.hex).toBe('#00ff88')
    expect(shortHex.result?.isLegacyHex).toBe(true)

    const alphaHex = parseDtcgColor('#ff000080')
    expect(alphaHex.error).toBeUndefined()
    expect(alphaHex.result?.rgba.a).toBeCloseTo(128 / 255, 3)
  })

  it('rejects unsupported color spaces and invalid hex', () => {
    expect(parseDtcgColor({ colorSpace: 'cmyk', components: [0, 0, 0] }).error).toBeTruthy()
    expect(parseDtcgColor('not-a-color').error).toBeTruthy()
  })

  it('serializes RGBA to DTCG 2025.10 color object', () => {
    const dtcg = rgbaToDtcgColor({ r: 0, g: 0.4, b: 0.8, a: 1 })
    expect(dtcg).toEqual({
      colorSpace: 'srgb',
      components: [0, 0.4, 0.8],
      hex: '#0066cc'
    })
    expect(rgbaToHex({ r: 0, g: 0.4, b: 0.8, a: 1 })).toBe('#0066cc')
  })
})
