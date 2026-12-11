export type DtcgColorSpace =
  | 'srgb'
  | 'srgb-linear'
  | 'display-p3'
  | 'a98-rgb'
  | 'prophoto-rgb'
  | 'rec2020'
  | 'xyz-d50'
  | 'xyz-d65'
  | 'lab'
  | 'lch'
  | 'oklab'
  | 'oklch'
  | 'hsl'
  | 'hwb'

export type DtcgColorComponent = number | 'none'

export type DtcgColorValue = {
  colorSpace: DtcgColorSpace
  components: [DtcgColorComponent, DtcgColorComponent, DtcgColorComponent]
  alpha?: number
  hex?: string
}

export type DtcgDimensionUnit = 'px' | 'rem'

export type DtcgDimensionValue = {
  value: number
  unit: DtcgDimensionUnit
}

export type DtcgFontFamilyValue = string | string[]

export type DtcgFontWeightValue = number | string

export type DtcgTypographyValue = {
  fontFamily?: DtcgFontFamilyValue
  fontSize?: DtcgDimensionValue | string
  fontWeight?: DtcgFontWeightValue
  letterSpacing?: DtcgDimensionValue | string
  lineHeight?: number | string
}

export type DtcgPrimitiveType =
  | 'color'
  | 'dimension'
  | 'fontFamily'
  | 'fontWeight'
  | 'duration'
  | 'cubicBezier'
  | 'number'
  | 'spacing'
  | 'string'
  | 'boolean'

export type DtcgCompositeType =
  | 'typography'
  | 'shadow'
  | 'border'
  | 'gradient'
  | 'transition'
  | 'strokeStyle'

export type DtcgTokenType = DtcgPrimitiveType | DtcgCompositeType

export type DtcgTokenNode = {
  $value: unknown
  $type?: string
  $description?: string
  $deprecated?: boolean | string
  $extensions?: Record<string, unknown>
}

export type DtcgGroupNode = {
  $type?: string
  $description?: string
  $deprecated?: boolean | string
  $extends?: string
  $extensions?: Record<string, unknown>
  [key: string]: unknown
}

export type DtcgDocument = Record<string, unknown>
