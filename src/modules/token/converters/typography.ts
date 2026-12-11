import type { FigmaVariableScope, ParsedToken, TokenDiagnostic } from '@/types'
import { parseDtcgDimension } from './dimension'

const FONT_WEIGHT_ALIASES: Record<string, number> = {
  thin: 100,
  hairline: 100,
  'extra-light': 200,
  extralight: 200,
  'ultra-light': 200,
  ultralight: 200,
  light: 300,
  normal: 400,
  regular: 400,
  book: 400,
  medium: 500,
  'semi-bold': 600,
  semibold: 600,
  'demi-bold': 600,
  demibold: 600,
  bold: 700,
  'extra-bold': 800,
  extrabold: 800,
  'ultra-bold': 800,
  ultrabold: 800,
  black: 900,
  heavy: 900,
  'extra-black': 950,
  extrablack: 950,
  'ultra-black': 950,
  ultrablack: 950
}

export function parseFontWeight(rawValue: unknown): { value?: number, error?: string } {
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    if (rawValue < 1 || rawValue > 1000) {
      return { error: `Font weight ${rawValue} is out of valid range (1-1000).` }
    }
    return { value: rawValue }
  }
  if (typeof rawValue === 'string') {
    const normalized = rawValue.trim().toLowerCase()
    if (normalized in FONT_WEIGHT_ALIASES) {
      return { value: FONT_WEIGHT_ALIASES[normalized] }
    }
    const parsed = Number(normalized)
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 1000) {
      return { value: parsed }
    }
    return { error: `Unknown fontWeight value "${rawValue}".` }
  }
  return { error: 'fontWeight $value must be a number (1-1000) or standard CSS weight name.' }
}

export function parseFontFamily(rawValue: unknown): { value?: string, warning?: string, error?: string } {
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim()
    if (!trimmed) {
      return { error: 'fontFamily string cannot be empty.' }
    }
    return { value: trimmed }
  }
  if (Array.isArray(rawValue)) {
    const entries = rawValue.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    if (entries.length === 0) {
      return { error: 'fontFamily array must contain at least one non-empty string.' }
    }
    return {
      value: entries[0].trim(),
      warning: entries.length > 1
        ? `Figma fontFamily variables accept a single family name; using primary font "${entries[0].trim()}" from fallback stack.`
        : undefined
    }
  }
  return { error: 'fontFamily $value must be a string or an array of font family strings.' }
}

export function extractCurlyAlias(rawValue: unknown): string | null {
  if (typeof rawValue !== 'string') return null
  const match = rawValue.trim().match(/^\{([^{}]+)\}$/)
  return match ? match[1].trim() : null
}

type TypographySubProp = {
  key: 'fontFamily' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing'
  dtcgType: string
  figmaType: 'STRING' | 'FLOAT'
  scopes: FigmaVariableScope[]
}

const TYPOGRAPHY_PROPS: TypographySubProp[] = [
  { key: 'fontFamily', dtcgType: 'fontFamily', figmaType: 'STRING', scopes: ['FONT_FAMILY'] },
  { key: 'fontSize', dtcgType: 'dimension', figmaType: 'FLOAT', scopes: ['FONT_SIZE'] },
  { key: 'fontWeight', dtcgType: 'fontWeight', figmaType: 'FLOAT', scopes: ['FONT_WEIGHT'] },
  { key: 'lineHeight', dtcgType: 'number', figmaType: 'FLOAT', scopes: ['LINE_HEIGHT'] },
  { key: 'letterSpacing', dtcgType: 'dimension', figmaType: 'FLOAT', scopes: ['LETTER_SPACING'] }
]

export function expandTypographyToken(params: {
  fileId: string
  fileName: string
  path: string
  groupPath: string[]
  rawValue: unknown
  description?: string
  deprecated?: boolean | string
  extensions?: Record<string, unknown>
  rootFontSize: number
}): { tokens: ParsedToken[], error?: string } {
  const { fileId, fileName, path, groupPath, rawValue, description, deprecated, extensions, rootFontSize } = params

  if (typeof rawValue !== 'object' || rawValue === null || Array.isArray(rawValue)) {
    return {
      tokens: [],
      error: 'Typography $value must be a composite object with typography properties.'
    }
  }

  const record = rawValue as Record<string, unknown>
  const tokens: ParsedToken[] = []

  for (const prop of TYPOGRAPHY_PROPS) {
    if (record[prop.key] === undefined) continue

    const subRaw = record[prop.key]
    const subPath = `${path}.${prop.key}`
    const subFigmaName = subPath.replace(/\./g, '/')
    const subGroupPath = [...groupPath, path.split('.').pop() || path]
    const diagnostics: TokenDiagnostic[] = []
    const aliasTarget = extractCurlyAlias(subRaw)

    if (aliasTarget) {
      tokens.push({
        id: `${fileId}::${subPath}`,
        fileId,
        fileName,
        path: subPath,
        figmaName: subFigmaName,
        name: prop.key,
        groupPath: subGroupPath,
        dtcgType: prop.dtcgType,
        figmaType: prop.figmaType,
        scopes: prop.scopes,
        rawValue: subRaw,
        normalizedValue: { kind: 'alias', targetPath: aliasTarget },
        description,
        deprecated,
        extensions,
        aliasTarget,
        isCompositeChild: true,
        compositeParentPath: path,
        importStatus: 'valid',
        diagnostics
      })
      continue
    }

    if (prop.key === 'fontFamily') {
      const parsed = parseFontFamily(subRaw)
      if (parsed.error || parsed.value === undefined) {
        diagnostics.push({ level: 'error', code: 'invalid-font-family', message: parsed.error || 'Invalid fontFamily.' })
        tokens.push({
          id: `${fileId}::${subPath}`,
          fileId,
          fileName,
          path: subPath,
          figmaName: subFigmaName,
          name: prop.key,
          groupPath: subGroupPath,
          dtcgType: prop.dtcgType,
          figmaType: prop.figmaType,
          scopes: prop.scopes,
          rawValue: subRaw,
          normalizedValue: { kind: 'unsupported', rawValue: subRaw },
          description,
          deprecated,
          extensions,
          isCompositeChild: true,
          compositeParentPath: path,
          importStatus: 'error',
          diagnostics
        })
      } else {
        if (parsed.warning) {
          diagnostics.push({ level: 'warning', code: 'font-family-fallback', message: parsed.warning })
        }
        tokens.push({
          id: `${fileId}::${subPath}`,
          fileId,
          fileName,
          path: subPath,
          figmaName: subFigmaName,
          name: prop.key,
          groupPath: subGroupPath,
          dtcgType: prop.dtcgType,
          figmaType: 'STRING',
          scopes: prop.scopes,
          rawValue: subRaw,
          normalizedValue: { kind: 'string', value: parsed.value },
          description,
          deprecated,
          extensions,
          isCompositeChild: true,
          compositeParentPath: path,
          importStatus: diagnostics.length > 0 ? 'warning' : 'valid',
          diagnostics
        })
      }
      continue
    }

    if (prop.key === 'fontWeight') {
      const parsed = parseFontWeight(subRaw)
      if (parsed.error || parsed.value === undefined) {
        diagnostics.push({ level: 'error', code: 'invalid-font-weight', message: parsed.error || 'Invalid fontWeight.' })
        tokens.push({
          id: `${fileId}::${subPath}`,
          fileId,
          fileName,
          path: subPath,
          figmaName: subFigmaName,
          name: prop.key,
          groupPath: subGroupPath,
          dtcgType: prop.dtcgType,
          figmaType: 'FLOAT',
          scopes: prop.scopes,
          rawValue: subRaw,
          normalizedValue: { kind: 'unsupported', rawValue: subRaw },
          description,
          deprecated,
          extensions,
          isCompositeChild: true,
          compositeParentPath: path,
          importStatus: 'error',
          diagnostics
        })
      } else {
        tokens.push({
          id: `${fileId}::${subPath}`,
          fileId,
          fileName,
          path: subPath,
          figmaName: subFigmaName,
          name: prop.key,
          groupPath: subGroupPath,
          dtcgType: prop.dtcgType,
          figmaType: 'FLOAT',
          scopes: prop.scopes,
          rawValue: subRaw,
          normalizedValue: { kind: 'float', value: parsed.value, unit: 'none' },
          description,
          deprecated,
          extensions,
          isCompositeChild: true,
          compositeParentPath: path,
          importStatus: 'valid',
          diagnostics
        })
      }
      continue
    }

    if (prop.key === 'lineHeight') {
      if (typeof subRaw === 'number' && Number.isFinite(subRaw)) {
        tokens.push({
          id: `${fileId}::${subPath}`,
          fileId,
          fileName,
          path: subPath,
          figmaName: subFigmaName,
          name: prop.key,
          groupPath: subGroupPath,
          dtcgType: prop.dtcgType,
          figmaType: 'FLOAT',
          scopes: prop.scopes,
          rawValue: subRaw,
          normalizedValue: { kind: 'float', value: subRaw, unit: 'none' },
          description,
          deprecated,
          extensions,
          isCompositeChild: true,
          compositeParentPath: path,
          importStatus: 'valid',
          diagnostics
        })
      } else {
        const dim = parseDtcgDimension(subRaw, rootFontSize)
        if (dim.result) {
          if (dim.result.convertedFromRem) {
            diagnostics.push({
              level: 'warning',
              code: 'rem-converted',
              message: `Converted ${dim.result.originalValue}rem to ${dim.result.value}px using rootFontSize=${rootFontSize}px.`
            })
          }
          tokens.push({
            id: `${fileId}::${subPath}`,
            fileId,
            fileName,
            path: subPath,
            figmaName: subFigmaName,
            name: prop.key,
            groupPath: subGroupPath,
            dtcgType: 'dimension',
            figmaType: 'FLOAT',
            scopes: prop.scopes,
            rawValue: subRaw,
            normalizedValue: {
              kind: 'float',
              value: dim.result.value,
              unit: dim.result.unit,
              originalValue: dim.result.originalValue
            },
            description,
            deprecated,
            extensions,
            isCompositeChild: true,
            compositeParentPath: path,
            importStatus: diagnostics.length > 0 ? 'warning' : 'valid',
            diagnostics
          })
        } else {
          diagnostics.push({
            level: 'error',
            code: 'invalid-line-height',
            message: 'lineHeight must be a number multiplier or dimension object.'
          })
          tokens.push({
            id: `${fileId}::${subPath}`,
            fileId,
            fileName,
            path: subPath,
            figmaName: subFigmaName,
            name: prop.key,
            groupPath: subGroupPath,
            dtcgType: prop.dtcgType,
            figmaType: 'FLOAT',
            scopes: prop.scopes,
            rawValue: subRaw,
            normalizedValue: { kind: 'unsupported', rawValue: subRaw },
            description,
            deprecated,
            extensions,
            isCompositeChild: true,
            compositeParentPath: path,
            importStatus: 'error',
            diagnostics
          })
        }
      }
      continue
    }

    // fontSize and letterSpacing are dimension values
    const dim = parseDtcgDimension(subRaw, rootFontSize)
    if (dim.error || !dim.result) {
      diagnostics.push({ level: 'error', code: 'invalid-dimension', message: dim.error || 'Invalid dimension.' })
      tokens.push({
        id: `${fileId}::${subPath}`,
        fileId,
        fileName,
        path: subPath,
        figmaName: subFigmaName,
        name: prop.key,
        groupPath: subGroupPath,
        dtcgType: prop.dtcgType,
        figmaType: 'FLOAT',
        scopes: prop.scopes,
        rawValue: subRaw,
        normalizedValue: { kind: 'unsupported', rawValue: subRaw },
        description,
        deprecated,
        extensions,
        isCompositeChild: true,
        compositeParentPath: path,
        importStatus: 'error',
        diagnostics
      })
    } else {
      if (dim.result.convertedFromRem) {
        diagnostics.push({
          level: 'warning',
          code: 'rem-converted',
          message: `Converted ${dim.result.originalValue}rem to ${dim.result.value}px using rootFontSize=${rootFontSize}px.`
        })
      }
      tokens.push({
        id: `${fileId}::${subPath}`,
        fileId,
        fileName,
        path: subPath,
        figmaName: subFigmaName,
        name: prop.key,
        groupPath: subGroupPath,
        dtcgType: prop.dtcgType,
        figmaType: 'FLOAT',
        scopes: prop.scopes,
        rawValue: subRaw,
        normalizedValue: {
          kind: 'float',
          value: dim.result.value,
          unit: dim.result.unit,
          originalValue: dim.result.originalValue
        },
        description,
        deprecated,
        extensions,
        isCompositeChild: true,
        compositeParentPath: path,
        importStatus: diagnostics.length > 0 ? 'warning' : 'valid',
        diagnostics
      })
    }
  }

  if (tokens.length === 0) {
    return {
      tokens: [],
      error: 'Typography token does not define any supported properties (fontFamily, fontSize, fontWeight, lineHeight, letterSpacing).'
    }
  }

  return { tokens }
}
