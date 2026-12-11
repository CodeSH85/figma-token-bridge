import type {
  ConcreteFigmaValueSnapshot,
  ConcreteTokenValue,
  FigmaVariableSnapshot,
  FigmaVariablesSnapshot,
  ImportMappingConfig,
  ParsedToken,
  TokenDiagnostic
} from '@/types'
import { rgbaToHex } from './converters/color'
import { deriveDefaultCollectionName, mapDtcgTypeToScopes } from './parser'

function figmaConcreteToTokenValue(val: ConcreteFigmaValueSnapshot): ConcreteTokenValue {
  switch (val.kind) {
    case 'color':
      return { kind: 'color', rgba: val.value, hex: rgbaToHex(val.value), colorSpace: 'srgb' }
    case 'float':
      return { kind: 'float', value: val.value, unit: 'px' }
    case 'string':
      return { kind: 'string', value: val.value }
    case 'boolean':
      return { kind: 'boolean', value: val.value }
  }
}

function getPreviewFromFigmaVariable(variable: FigmaVariableSnapshot): ConcreteTokenValue | undefined {
  const modeValues = Object.values(variable.valuesByMode)
  if (modeValues.length === 0) return undefined
  const first = modeValues[0]
  if (first.kind === 'alias') {
    return first.resolvedValue ? figmaConcreteToTokenValue(first.resolvedValue) : undefined
  }
  return figmaConcreteToTokenValue(first)
}

export function resolveTokenAliases(
  tokens: ParsedToken[],
  existingSnapshot?: FigmaVariablesSnapshot
): ParsedToken[] {
  const tokenByPath = new Map<string, ParsedToken>()
  for (const token of tokens) {
    tokenByPath.set(token.path, token)
    if (token.path.endsWith('.$root')) {
      const groupAlias = token.path.slice(0, -'.$root'.length)
      if (!tokenByPath.has(groupAlias)) {
        tokenByPath.set(groupAlias, token)
      }
    }
  }

  const figmaVarByPath = new Map<string, FigmaVariableSnapshot>()
  if (existingSnapshot) {
    for (const variable of existingSnapshot.variables) {
      const dotPath = variable.name.replace(/\//g, '.')
      if (!figmaVarByPath.has(dotPath)) {
        figmaVarByPath.set(dotPath, variable)
      }
    }
  }

  const resolvedMap = new Map<string, ParsedToken>()

  const resolveChain = (
    token: ParsedToken,
    visited: Set<string>
  ): {
    preview?: ConcreteTokenValue
    figmaType: ParsedToken['figmaType']
    dtcgType: string
    error?: TokenDiagnostic
    warning?: TokenDiagnostic
    targetToken?: ParsedToken
    targetFigmaVar?: FigmaVariableSnapshot
  } => {
    if (token.normalizedValue.kind !== 'alias') {
      const preview = token.normalizedValue.kind === 'unsupported' ? undefined : token.normalizedValue
      return {
        preview,
        figmaType: token.figmaType,
        dtcgType: token.dtcgType
      }
    }

    const targetPath = token.normalizedValue.targetPath
    if (visited.has(targetPath)) {
      return {
        figmaType: token.figmaType,
        dtcgType: token.dtcgType,
        error: {
          level: 'error',
          code: 'circular-alias',
          message: `Circular alias reference detected involving "{${targetPath}}".`
        }
      }
    }

    const importedTarget = tokenByPath.get(targetPath)
    if (importedTarget) {
      const nextVisited = new Set(visited)
      nextVisited.add(token.path)
      nextVisited.add(targetPath)

      const nested = resolveChain(importedTarget, nextVisited)
      if (nested.error) {
        return {
          figmaType: token.figmaType || nested.figmaType,
          dtcgType: token.dtcgType !== 'unknown' ? token.dtcgType : nested.dtcgType,
          error: nested.error,
          targetToken: importedTarget
        }
      }

      if (importedTarget.importStatus === 'error' || !nested.figmaType) {
        return {
          figmaType: token.figmaType || nested.figmaType,
          dtcgType: token.dtcgType !== 'unknown' ? token.dtcgType : nested.dtcgType,
          error: {
            level: 'error',
            code: 'invalid-alias-target',
            message: `Alias "{${targetPath}}" points to a token that cannot be converted.`
          },
          targetToken: importedTarget
        }
      }

      if (token.figmaType && nested.figmaType && token.figmaType !== nested.figmaType) {
        return {
          figmaType: token.figmaType,
          dtcgType: token.dtcgType,
          error: {
            level: 'error',
            code: 'alias-type-mismatch',
            message: `Alias "{${targetPath}}" resolves to ${nested.figmaType}, which does not match ${token.figmaType}.`
          },
          targetToken: importedTarget
        }
      }

      return {
        preview: nested.preview,
        figmaType: token.figmaType || nested.figmaType,
        dtcgType: token.dtcgType !== 'unknown' ? token.dtcgType : nested.dtcgType,
        targetToken: importedTarget
      }
    }

    const figmaTarget = figmaVarByPath.get(targetPath)
    if (figmaTarget) {
      if (token.figmaType && token.figmaType !== figmaTarget.resolvedType) {
        return {
          figmaType: token.figmaType,
          dtcgType: token.dtcgType,
          error: {
            level: 'error',
            code: 'alias-type-mismatch',
            message: `Alias "{${targetPath}}" points to existing Figma Variable (${figmaTarget.resolvedType}), expected ${token.figmaType}.`
          },
          targetFigmaVar: figmaTarget
        }
      }

      const inferredDtcg = token.dtcgType !== 'unknown'
        ? token.dtcgType
        : figmaTarget.resolvedType === 'COLOR'
          ? 'color'
          : figmaTarget.resolvedType === 'FLOAT'
            ? 'number'
            : figmaTarget.resolvedType === 'BOOLEAN'
              ? 'boolean'
              : 'string'

      return {
        preview: getPreviewFromFigmaVariable(figmaTarget),
        figmaType: token.figmaType || figmaTarget.resolvedType,
        dtcgType: inferredDtcg,
        targetFigmaVar: figmaTarget
      }
    }

    return {
      figmaType: token.figmaType,
      dtcgType: token.dtcgType,
      error: {
        level: 'error',
        code: 'unresolved-alias',
        message: `Unresolved alias "{${targetPath}}" — not found in imported files or existing Figma Variables.`
      }
    }
  }

  for (const token of tokens) {
    if (token.normalizedValue.kind !== 'alias') {
      resolvedMap.set(token.id, token)
      continue
    }

    const res = resolveChain(token, new Set([token.path]))
    const diagnostics = [...token.diagnostics]
    let importStatus = token.importStatus

    if (res.error) {
      diagnostics.push(res.error)
      importStatus = 'error'
    } else if (res.warning) {
      diagnostics.push(res.warning)
      if (importStatus === 'valid') importStatus = 'warning'
    }

    const scopes = token.scopes.length > 0 ? token.scopes : mapDtcgTypeToScopes(res.dtcgType, token.path)

    resolvedMap.set(token.id, {
      ...token,
      dtcgType: res.dtcgType,
      figmaType: res.figmaType,
      scopes,
      importStatus,
      diagnostics,
      normalizedValue: {
        kind: 'alias',
        targetPath: token.normalizedValue.targetPath,
        resolvedTargetTokenId: res.targetToken?.id,
        resolvedTargetVariableId: res.targetFigmaVar?.id,
        resolvedTargetCollectionName: res.targetFigmaVar?.collectionName,
        resolvedTargetFigmaName: res.targetToken?.figmaName || res.targetFigmaVar?.name,
        resolvedPreview: res.preview
      }
    })
  }

  return tokens.map(t => resolvedMap.get(t.id) || t)
}

export function getTargetForToken(
  token: ParsedToken,
  mapping: ImportMappingConfig
): { collectionName: string, modeName: string } {
  const defaultName = deriveDefaultCollectionName(token.fileName)
  if (mapping.mode === 'modes-in-collection') {
    return {
      collectionName: mapping.targetCollectionName.trim() || 'Tokens',
      modeName: (mapping.fileModeNames[token.fileId] || defaultName).trim() || 'Mode 1'
    }
  }
  if (mapping.mode === 'merge-into-collection') {
    return {
      collectionName: mapping.targetCollectionName.trim() || 'Tokens',
      modeName: mapping.targetModeName.trim() || 'Mode 1'
    }
  }
  return {
    collectionName: (mapping.fileCollectionNames[token.fileId] || defaultName).trim() || 'Tokens',
    modeName: (mapping.fileModeNames[token.fileId] || 'Mode 1').trim() || 'Mode 1'
  }
}

export function annotateOverwriteStates(
  tokens: ParsedToken[],
  mapping: ImportMappingConfig,
  existingSnapshot?: FigmaVariablesSnapshot
): ParsedToken[] {
  const existingByKey = new Map<string, FigmaVariableSnapshot>()
  if (existingSnapshot) {
    for (const variable of existingSnapshot.variables) {
      existingByKey.set(`${variable.collectionName}::${variable.name}`, variable)
    }
  }

  return tokens.map((token) => {
    const cleanDiagnostics = token.diagnostics.filter(d => d.code !== 'type-mismatch-existing')
    const { collectionName } = getTargetForToken(token, mapping)
    const existing = existingByKey.get(`${collectionName}::${token.figmaName}`)

    if (!existing) {
      return {
        ...token,
        diagnostics: cleanDiagnostics,
        overwriteState: 'new',
        existingVariableId: undefined,
        existingResolvedType: undefined
      }
    }

    if (token.figmaType && existing.resolvedType !== token.figmaType) {
      return {
        ...token,
        diagnostics: [
          ...cleanDiagnostics,
          {
            level: 'error',
            code: 'type-mismatch-existing',
            message: `Existing variable "${existing.name}" in "${existing.collectionName}" has type ${existing.resolvedType}, but token resolves to ${token.figmaType}.`
          }
        ],
        importStatus: 'error',
        overwriteState: 'conflict',
        existingVariableId: existing.id,
        existingResolvedType: existing.resolvedType
      }
    }

    return {
      ...token,
      diagnostics: cleanDiagnostics,
      overwriteState: 'overwrite',
      existingVariableId: existing.id,
      existingResolvedType: existing.resolvedType
    }
  })
}
