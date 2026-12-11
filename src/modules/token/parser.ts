import type {
  FigmaResolvedType,
  FigmaVariableScope,
  ImportedFileInput,
  ImportedFileResult,
  ImportStatus,
  NormalizedTokenValue,
  ParsedToken,
  TokenDiagnostic
} from '@/types'
import { parseDtcgColor } from './converters/color'
import { inferFloatScopes, parseDtcgDimension } from './converters/dimension'
import {
  expandTypographyToken,
  extractCurlyAlias,
  parseFontFamily,
  parseFontWeight
} from './converters/typography'

const UNSUPPORTED_COMPOSITES = new Set([
  'shadow',
  'border',
  'gradient',
  'transition',
  'strokeStyle',
  'duration',
  'cubicBezier'
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function deriveDefaultCollectionName(fileName: string): string {
  const cleaned = fileName
    .replace(/\.tokens\.json$/i, '')
    .replace(/\.json$/i, '')
    .trim()
  return cleaned || 'Tokens'
}

function jsonPointerToDotPath(pointer: string): string | null {
  if (!pointer.startsWith('#/')) return null
  const segments = pointer
    .slice(2)
    .split('/')
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
    .filter(Boolean)
  return segments.length > 0 ? segments.join('.') : null
}

function lookupPathInDoc(doc: Record<string, unknown>, dotPath: string): unknown {
  const parts = dotPath.split('.')
  let current: unknown = doc
  for (const part of parts) {
    if (!isPlainObject(current) || !(part in current)) {
      return undefined
    }
    current = current[part]
  }
  return current
}

function deepMergeGroup(
  base: Record<string, unknown>,
  override: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base }
  for (const [key, val] of Object.entries(override)) {
    if (key === '$extends') continue
    const existing = merged[key]
    if (isPlainObject(existing) && isPlainObject(val) && !('$value' in existing) && !('$value' in val)) {
      merged[key] = deepMergeGroup(existing, val)
    } else {
      merged[key] = val
    }
  }
  return merged
}

function resolveGroupExtends(
  node: Record<string, unknown>,
  rootDoc: Record<string, unknown>,
  visited = new Set<string>()
): Record<string, unknown> {
  const extendsRef = node.$extends
  if (typeof extendsRef !== 'string') return node

  const aliasPath = extractCurlyAlias(extendsRef) || jsonPointerToDotPath(extendsRef)
  if (!aliasPath || visited.has(aliasPath)) return node

  const target = lookupPathInDoc(rootDoc, aliasPath)
  if (!isPlainObject(target)) return node

  const nextVisited = new Set(visited)
  nextVisited.add(aliasPath)
  const resolvedBase = resolveGroupExtends(target, rootDoc, nextVisited)
  return deepMergeGroup(resolvedBase, node)
}

function inferTypeFromValue(rawValue: unknown): string | null {
  if (typeof rawValue === 'boolean') return 'boolean'
  if (typeof rawValue === 'number') return 'number'
  if (isPlainObject(rawValue)) {
    if (typeof rawValue.colorSpace === 'string' && Array.isArray(rawValue.components)) {
      return 'color'
    }
    if (typeof rawValue.value === 'number' && (rawValue.unit === 'px' || rawValue.unit === 'rem')) {
      return 'dimension'
    }
  }
  return null
}

function parseSingleToken(params: {
  fileId: string
  fileName: string
  pathSegments: string[]
  node: Record<string, unknown>
  inheritedType?: string
  rootFontSize: number
}): ParsedToken[] {
  const { fileId, fileName, pathSegments, node, inheritedType, rootFontSize } = params
  const path = pathSegments.join('.')
  const name = pathSegments[pathSegments.length - 1]
  const groupPath = pathSegments.slice(0, -1)
  const figmaName = pathSegments.join('/')
  const description = typeof node.$description === 'string' ? node.$description : undefined
  const deprecated = typeof node.$deprecated === 'boolean' || typeof node.$deprecated === 'string'
    ? node.$deprecated
    : undefined
  const extensions = isPlainObject(node.$extensions) ? node.$extensions : undefined

  const refPointer = typeof node.$ref === 'string' ? jsonPointerToDotPath(node.$ref) : null
  const rawValue = refPointer ? `{${refPointer}}` : node.$value
  const explicitType = typeof node.$type === 'string' ? node.$type : undefined
  const aliasTarget = extractCurlyAlias(rawValue)
  const dtcgType = explicitType || inheritedType || (aliasTarget ? 'unknown' : inferTypeFromValue(rawValue) || 'unknown')

  if (aliasTarget) {
    const figmaType = mapDtcgTypeToFigmaType(dtcgType)
    const scopes = mapDtcgTypeToScopes(dtcgType, path)
    return [{
      id: `${fileId}::${path}`,
      fileId,
      fileName,
      path,
      figmaName,
      name,
      groupPath,
      dtcgType,
      figmaType,
      scopes,
      rawValue,
      normalizedValue: { kind: 'alias', targetPath: aliasTarget },
      description,
      deprecated,
      extensions,
      aliasTarget,
      importStatus: 'valid',
      diagnostics: []
    }]
  }

  if (dtcgType === 'typography') {
    const expanded = expandTypographyToken({
      fileId,
      fileName,
      path,
      groupPath,
      rawValue,
      description,
      deprecated,
      extensions,
      rootFontSize
    })
    if (expanded.error) {
      return [{
        id: `${fileId}::${path}`,
        fileId,
        fileName,
        path,
        figmaName,
        name,
        groupPath,
        dtcgType,
        figmaType: null,
        scopes: [],
        rawValue,
        normalizedValue: { kind: 'unsupported', rawValue },
        description,
        deprecated,
        extensions,
        importStatus: 'error',
        diagnostics: [{ level: 'error', code: 'invalid-typography', message: expanded.error }]
      }]
    }
    return expanded.tokens
  }

  if (UNSUPPORTED_COMPOSITES.has(dtcgType)) {
    return [{
      id: `${fileId}::${path}`,
      fileId,
      fileName,
      path,
      figmaName,
      name,
      groupPath,
      dtcgType,
      figmaType: null,
      scopes: [],
      rawValue,
      normalizedValue: { kind: 'unsupported', rawValue },
      description,
      deprecated,
      extensions,
      importStatus: 'warning',
      diagnostics: [{
        level: 'warning',
        code: 'unsupported-token-type',
        message: `Token type "${dtcgType}" cannot be mapped directly to a Figma Variable and will be skipped.`
      }]
    }]
  }

  const diagnostics: TokenDiagnostic[] = []
  let figmaType: FigmaResolvedType | null = null
  let scopes: FigmaVariableScope[] = []
  let normalizedValue: NormalizedTokenValue = { kind: 'unsupported', rawValue }
  let importStatus: ImportStatus = 'valid'

  switch (dtcgType) {
    case 'color': {
      figmaType = 'COLOR'
      scopes = ['ALL_FILLS', 'STROKE_COLOR']
      const parsed = parseDtcgColor(rawValue)
      if (parsed.error || !parsed.result) {
        importStatus = 'error'
        diagnostics.push({ level: 'error', code: 'invalid-color', message: parsed.error || 'Invalid color value.' })
      } else {
        normalizedValue = {
          kind: 'color',
          rgba: parsed.result.rgba,
          hex: parsed.result.hex,
          colorSpace: parsed.result.colorSpace
        }
        if (parsed.result.gamutClamped) {
          importStatus = 'warning'
          diagnostics.push({
            level: 'warning',
            code: 'color-gamut-clamped',
            message: `Color in "${parsed.result.colorSpace}" was out of sRGB gamut and clamped to ${parsed.result.hex}.`
          })
        }
      }
      break
    }

    case 'dimension':
    case 'spacing': {
      figmaType = 'FLOAT'
      scopes = inferFloatScopes(dtcgType, path)
      const parsed = parseDtcgDimension(rawValue, rootFontSize)
      if (parsed.error || !parsed.result) {
        importStatus = 'error'
        diagnostics.push({ level: 'error', code: 'invalid-dimension', message: parsed.error || 'Invalid dimension value.' })
      } else {
        normalizedValue = {
          kind: 'float',
          value: parsed.result.value,
          unit: parsed.result.unit,
          originalValue: parsed.result.originalValue
        }
        if (parsed.result.convertedFromRem) {
          importStatus = 'warning'
          diagnostics.push({
            level: 'warning',
            code: 'rem-converted',
            message: `Converted ${parsed.result.originalValue}rem to ${parsed.result.value}px using rootFontSize=${rootFontSize}px.`
          })
        }
      }
      break
    }

    case 'fontFamily': {
      figmaType = 'STRING'
      scopes = ['FONT_FAMILY']
      const parsed = parseFontFamily(rawValue)
      if (parsed.error || parsed.value === undefined) {
        importStatus = 'error'
        diagnostics.push({ level: 'error', code: 'invalid-font-family', message: parsed.error || 'Invalid fontFamily.' })
      } else {
        normalizedValue = { kind: 'string', value: parsed.value }
        if (parsed.warning) {
          importStatus = 'warning'
          diagnostics.push({ level: 'warning', code: 'font-family-fallback', message: parsed.warning })
        }
      }
      break
    }

    case 'fontWeight': {
      figmaType = 'FLOAT'
      scopes = ['FONT_WEIGHT']
      const parsed = parseFontWeight(rawValue)
      if (parsed.error || parsed.value === undefined) {
        importStatus = 'error'
        diagnostics.push({ level: 'error', code: 'invalid-font-weight', message: parsed.error || 'Invalid fontWeight.' })
      } else {
        normalizedValue = { kind: 'float', value: parsed.value, unit: 'none' }
      }
      break
    }

    case 'number': {
      figmaType = 'FLOAT'
      scopes = inferFloatScopes('number', path)
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
        normalizedValue = { kind: 'float', value: rawValue, unit: 'none' }
      } else {
        importStatus = 'error'
        diagnostics.push({
          level: 'error',
          code: 'invalid-number',
          message: `Expected a finite number for $type "number", received ${typeof rawValue}.`
        })
      }
      break
    }

    case 'string': {
      figmaType = 'STRING'
      scopes = ['TEXT_CONTENT']
      if (typeof rawValue === 'string') {
        normalizedValue = { kind: 'string', value: rawValue }
      } else {
        importStatus = 'error'
        diagnostics.push({
          level: 'error',
          code: 'invalid-string',
          message: `Expected a string for $type "string", received ${typeof rawValue}.`
        })
      }
      break
    }

    case 'boolean': {
      figmaType = 'BOOLEAN'
      scopes = ['ALL_SCOPES']
      if (typeof rawValue === 'boolean') {
        normalizedValue = { kind: 'boolean', value: rawValue }
      } else {
        importStatus = 'error'
        diagnostics.push({
          level: 'error',
          code: 'invalid-boolean',
          message: `Expected a boolean for $type "boolean", received ${typeof rawValue}.`
        })
      }
      break
    }

    default: {
      importStatus = 'error'
      diagnostics.push({
        level: 'error',
        code: 'unknown-token-type',
        message: dtcgType === 'unknown'
          ? 'Missing $type (and could not be inferred from $value).'
          : `Unsupported token $type "${dtcgType}".`
      })
      break
    }
  }

  return [{
    id: `${fileId}::${path}`,
    fileId,
    fileName,
    path,
    figmaName,
    name,
    groupPath,
    dtcgType,
    figmaType,
    scopes,
    rawValue,
    normalizedValue,
    description,
    deprecated,
    extensions,
    importStatus,
    diagnostics
  }]
}

export function mapDtcgTypeToFigmaType(dtcgType: string): FigmaResolvedType | null {
  switch (dtcgType) {
    case 'color':
      return 'COLOR'
    case 'dimension':
    case 'spacing':
    case 'fontWeight':
    case 'number':
      return 'FLOAT'
    case 'fontFamily':
    case 'string':
      return 'STRING'
    case 'boolean':
      return 'BOOLEAN'
    default:
      return null
  }
}

export function mapDtcgTypeToScopes(dtcgType: string, path: string): FigmaVariableScope[] {
  switch (dtcgType) {
    case 'color':
      return ['ALL_FILLS', 'STROKE_COLOR']
    case 'dimension':
    case 'spacing':
    case 'fontWeight':
    case 'number':
      return inferFloatScopes(dtcgType, path)
    case 'fontFamily':
      return ['FONT_FAMILY']
    case 'string':
      return ['TEXT_CONTENT']
    case 'boolean':
      return ['ALL_SCOPES']
    default:
      return []
  }
}

function traverseDocument(params: {
  fileId: string
  fileName: string
  node: Record<string, unknown>
  rootDoc: Record<string, unknown>
  pathSegments: string[]
  inheritedType?: string
  rootFontSize: number
  out: ParsedToken[]
}): void {
  const { fileId, fileName, rootDoc, pathSegments, rootFontSize, out } = params
  const resolvedNode = resolveGroupExtends(params.node, rootDoc)
  const groupType = typeof resolvedNode.$type === 'string' ? resolvedNode.$type : params.inheritedType

  for (const [key, value] of Object.entries(resolvedNode)) {
    if (key.startsWith('$') && key !== '$root') {
      continue
    }

    if (!isPlainObject(value)) {
      continue
    }

    const nextPath = [...pathSegments, key]
    if ('$value' in value || '$ref' in value) {
      const parsed = parseSingleToken({
        fileId,
        fileName,
        pathSegments: nextPath,
        node: value,
        inheritedType: groupType,
        rootFontSize
      })
      out.push(...parsed)
    } else {
      traverseDocument({
        fileId,
        fileName,
        node: value,
        rootDoc,
        pathSegments: nextPath,
        inheritedType: groupType,
        rootFontSize,
        out
      })
    }
  }
}

export function parseTokenFiles(
  files: ImportedFileInput[],
  options: { rootFontSize?: number } = {}
): { fileResults: ImportedFileResult[], tokens: ParsedToken[] } {
  const rootFontSize = options.rootFontSize ?? 16
  const fileResults: ImportedFileResult[] = []
  const allTokens: ParsedToken[] = []

  for (const file of files) {
    const defaultCollectionName = deriveDefaultCollectionName(file.name)
    const defaultModeName = defaultCollectionName

    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(file.content)
    } catch(err) {
      const message = err instanceof Error ? err.message : 'Invalid JSON syntax.'
      fileResults.push({
        id: file.id,
        name: file.name,
        defaultCollectionName,
        defaultModeName,
        status: 'error',
        error: `Failed to parse JSON: ${message}`,
        tokenCount: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 1
      })
      continue
    }

    if (!isPlainObject(parsedJson)) {
      fileResults.push({
        id: file.id,
        name: file.name,
        defaultCollectionName,
        defaultModeName,
        status: 'error',
        error: 'Root of DTCG JSON file must be a JSON object.',
        tokenCount: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 1
      })
      continue
    }

    const fileTokens: ParsedToken[] = []
    traverseDocument({
      fileId: file.id,
      fileName: file.name,
      node: parsedJson,
      rootDoc: parsedJson,
      pathSegments: [],
      inheritedType: typeof parsedJson.$type === 'string' ? parsedJson.$type : undefined,
      rootFontSize,
      out: fileTokens
    })

    const validCount = fileTokens.filter(t => t.importStatus === 'valid').length
    const warningCount = fileTokens.filter(t => t.importStatus === 'warning').length
    const errorCount = fileTokens.filter(t => t.importStatus === 'error').length
    const status: ImportStatus = errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'valid'

    fileResults.push({
      id: file.id,
      name: file.name,
      defaultCollectionName,
      defaultModeName,
      status,
      tokenCount: fileTokens.length,
      validCount,
      warningCount,
      errorCount
    })
    allTokens.push(...fileTokens)
  }

  return { fileResults, tokens: allTokens }
}
