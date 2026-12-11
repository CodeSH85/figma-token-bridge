import type { DtcgDimensionValue, FigmaVariableScope } from '@/types'

export type DimensionParseResult = {
  value: number
  unit: 'px' | 'rem'
  originalValue: number
  convertedFromRem: boolean
  isLegacyString: boolean
}

export function parseDtcgDimension(
  rawValue: unknown,
  rootFontSize = 16
): { result?: DimensionParseResult, error?: string } {
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim()
    const match = trimmed.match(/^(-?\d+(?:\.\d+)?)(px|rem)$/i)
    if (!match) {
      return { error: `Invalid dimension string "${rawValue}". Expected { value, unit } with "px" or "rem".` }
    }
    const numericValue = Number(match[1])
    const unit = match[2].toLowerCase() as 'px' | 'rem'
    const convertedValue = unit === 'rem' ? numericValue * rootFontSize : numericValue
    return {
      result: {
        value: convertedValue,
        unit,
        originalValue: numericValue,
        convertedFromRem: unit === 'rem',
        isLegacyString: true
      }
    }
  }

  if (typeof rawValue !== 'object' || rawValue === null || Array.isArray(rawValue)) {
    return { error: 'Dimension $value must be an object with numeric "value" and "unit" ("px" or "rem").' }
  }

  const record = rawValue as Record<string, unknown>
  const val = record.value
  const unit = record.unit

  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return { error: `Invalid dimension value "${String(val)}". Expected a finite number.` }
  }

  if (unit !== 'px' && unit !== 'rem') {
    return { error: `Unsupported dimension unit "${String(unit)}". Supported units are "px" and "rem".` }
  }

  const convertedValue = unit === 'rem' ? val * rootFontSize : val
  return {
    result: {
      value: convertedValue,
      unit,
      originalValue: val,
      convertedFromRem: unit === 'rem',
      isLegacyString: false
    }
  }
}

export function inferFloatScopes(dtcgType: string, path: string): FigmaVariableScope[] {
  const lower = path.toLowerCase()

  if (dtcgType === 'fontWeight' || lower.includes('fontweight') || lower.includes('font-weight') || lower.includes('font_weight')) {
    return ['FONT_WEIGHT']
  }

  if (lower.includes('fontsize') || lower.includes('font-size') || lower.includes('font_size')) {
    return ['FONT_SIZE']
  }

  if (lower.includes('lineheight') || lower.includes('line-height') || lower.includes('line_height')) {
    return ['LINE_HEIGHT']
  }

  if (lower.includes('letterspacing') || lower.includes('letter-spacing') || lower.includes('letter_spacing')) {
    return ['LETTER_SPACING']
  }

  if (lower.includes('radius') || lower.includes('corner')) {
    return ['CORNER_RADIUS']
  }

  if (dtcgType === 'spacing' || lower.includes('spacing') || lower.includes('space') || lower.includes('gap') || lower.includes('padding') || lower.includes('margin')) {
    return ['GAP']
  }

  if (lower.includes('width') || lower.includes('height') || lower.includes('size')) {
    return ['WIDTH_HEIGHT']
  }

  if (lower.includes('stroke') || lower.includes('border')) {
    return ['STROKE_FLOAT']
  }

  if (lower.includes('opacity')) {
    return ['OPACITY']
  }

  if (dtcgType === 'dimension') {
    return ['WIDTH_HEIGHT', 'GAP', 'CORNER_RADIUS']
  }

  return ['ALL_SCOPES']
}

const DIMENSION_SCOPES = new Set<FigmaVariableScope>([
  'CORNER_RADIUS',
  'WIDTH_HEIGHT',
  'GAP',
  'STROKE_FLOAT',
  'EFFECT_FLOAT',
  'FONT_SIZE',
  'LETTER_SPACING',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT'
])

export function inferDtcgTypeFromFigmaFloat(
  scopes: FigmaVariableScope[]
): 'dimension' | 'fontWeight' | 'number' {
  if (scopes.includes('FONT_WEIGHT')) {
    return 'fontWeight'
  }
  if (scopes.some(scope => DIMENSION_SCOPES.has(scope))) {
    return 'dimension'
  }
  return 'number'
}

export function floatToDtcgDimension(value: number): DtcgDimensionValue {
  return {
    value: Math.round(value * 10000) / 10000,
    unit: 'px'
  }
}
