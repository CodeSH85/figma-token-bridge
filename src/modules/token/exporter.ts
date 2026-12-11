import type {
  ConcreteFigmaValueSnapshot,
  DtcgTokenNode,
  ExportFile,
  FigmaVariableSnapshot,
  FigmaVariablesSnapshot
} from '@/types'
import { rgbaToDtcgColor } from './converters/color'
import { floatToDtcgDimension, inferDtcgTypeFromFigmaFloat } from './converters/dimension'

export type ExportOptions = {
  resolveExternalAliases?: boolean
}

function sanitizeFileSegment(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'tokens'
}

function serializeConcreteValue(
  variable: FigmaVariableSnapshot,
  val: ConcreteFigmaValueSnapshot
): { $type: string, $value: unknown } {
  switch (val.kind) {
    case 'color':
      return {
        $type: 'color',
        $value: rgbaToDtcgColor(val.value)
      }
    case 'float': {
      const inferred = inferDtcgTypeFromFigmaFloat(variable.scopes)
      if (inferred === 'dimension') {
        return {
          $type: 'dimension',
          $value: floatToDtcgDimension(val.value)
        }
      }
      if (inferred === 'fontWeight') {
        return {
          $type: 'fontWeight',
          $value: Math.round(val.value)
        }
      }
      return {
        $type: 'number',
        $value: Math.round(val.value * 10000) / 10000
      }
    }
    case 'string': {
      const isFontFamily = variable.scopes.includes('FONT_FAMILY')
      return {
        $type: isFontFamily ? 'fontFamily' : 'string',
        $value: val.value
      }
    }
    case 'boolean':
      return {
        $type: 'boolean',
        $value: val.value
      }
  }
}

function inferDtcgTypeForVariable(variable: FigmaVariableSnapshot): string {
  switch (variable.resolvedType) {
    case 'COLOR':
      return 'color'
    case 'FLOAT':
      return inferDtcgTypeFromFigmaFloat(variable.scopes)
    case 'STRING':
      return variable.scopes.includes('FONT_FAMILY') ? 'fontFamily' : 'string'
    case 'BOOLEAN':
      return 'boolean'
  }
}

function setNestedToken(
  root: Record<string, unknown>,
  pathSegments: string[],
  tokenNode: DtcgTokenNode
): void {
  let current: Record<string, unknown> = root
  for (let i = 0; i < pathSegments.length - 1; i++) {
    const segment = pathSegments[i]
    const existing = current[segment]
    if (typeof existing === 'object' && existing !== null && !Array.isArray(existing)) {
      if ('$value' in existing) {
        // Collision between a leaf token and a nested group: promote the leaf to $root
        const promoted: Record<string, unknown> = { $root: existing }
        current[segment] = promoted
        current = promoted
      } else {
        current = existing as Record<string, unknown>
      }
    } else {
      const nextGroup: Record<string, unknown> = {}
      current[segment] = nextGroup
      current = nextGroup
    }
  }

  const leafKey = pathSegments[pathSegments.length - 1]
  const existingLeaf = current[leafKey]
  if (
    typeof existingLeaf === 'object' &&
    existingLeaf !== null &&
    !Array.isArray(existingLeaf) &&
    !('$value' in existingLeaf)
  ) {
    (existingLeaf as Record<string, unknown>).$root = tokenNode
  } else {
    current[leafKey] = tokenNode
  }
}

export function buildExportFiles(
  snapshot: FigmaVariablesSnapshot,
  selectedVariableIds: Set<string>,
  options: ExportOptions = {}
): ExportFile[] {
  const resolveExternalAliases = options.resolveExternalAliases ?? false
  const variableById = new Map<string, FigmaVariableSnapshot>()
  for (const variable of snapshot.variables) {
    variableById.set(variable.id, variable)
  }

  const selectedByCollection = new Map<string, FigmaVariableSnapshot[]>()
  for (const variable of snapshot.variables) {
    if (!selectedVariableIds.has(variable.id)) continue
    const list = selectedByCollection.get(variable.collectionId) || []
    list.push(variable)
    selectedByCollection.set(variable.collectionId, list)
  }

  const exportFiles: ExportFile[] = []

  for (const collection of snapshot.collections) {
    const collectionVars = selectedByCollection.get(collection.id)
    if (!collectionVars || collectionVars.length === 0) continue

    const isMultiMode = collection.modes.length > 1
    const colSlug = sanitizeFileSegment(collection.name)

    for (const mode of collection.modes) {
      const doc: Record<string, unknown> = {}
      let count = 0

      for (const variable of collectionVars) {
        const modeValue = variable.valuesByMode[mode.modeId]
        if (!modeValue) continue

        let tokenNode: DtcgTokenNode
        if (modeValue.kind === 'alias') {
          const isExternal = !selectedVariableIds.has(modeValue.targetVariableId)
          if (isExternal && resolveExternalAliases && modeValue.resolvedValue) {
            const concrete = serializeConcreteValue(variable, modeValue.resolvedValue)
            tokenNode = {
              $type: concrete.$type,
              $value: concrete.$value
            }
          } else {
            const targetVar = variableById.get(modeValue.targetVariableId)
            const targetName = modeValue.targetVariableName || targetVar?.name || modeValue.targetVariableId
            const aliasPath = targetName.replace(/\//g, '.')
            tokenNode = {
              $type: inferDtcgTypeForVariable(variable),
              $value: `{${aliasPath}}`
            }
          }
        } else {
          const concrete = serializeConcreteValue(variable, modeValue)
          tokenNode = {
            $type: concrete.$type,
            $value: concrete.$value
          }
        }

        if (variable.description && variable.description.trim().length > 0) {
          tokenNode.$description = variable.description.trim()
        }

        const segments = variable.name.split('/').map(s => s.trim()).filter(Boolean)
        if (segments.length === 0) continue

        setNestedToken(doc, segments, tokenNode)
        count++
      }

      if (count === 0) continue

      const modeSlug = sanitizeFileSegment(mode.name)
      const fileName = isMultiMode
        ? `${colSlug}.${modeSlug}.tokens.json`
        : `${colSlug}.tokens.json`

      exportFiles.push({
        fileName,
        collectionId: collection.id,
        collectionName: collection.name,
        modeId: mode.modeId,
        modeName: mode.name,
        tokenCount: count,
        content: `${JSON.stringify(doc, null, 2)}\n`
      })
    }
  }

  return exportFiles
}
