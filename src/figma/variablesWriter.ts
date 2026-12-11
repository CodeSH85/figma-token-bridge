import type {
  ConversionSummary,
  ConvertTokenPayload,
  FigmaVariablesSnapshot,
  TokenConversionResult
} from '@/types'
import { readFigmaVariablesSnapshot } from './variablesReader'

type PendingAliasTask = {
  payload: ConvertTokenPayload
  variable: Variable
  modeId: string
  wasExisting: boolean
}

function toFigmaConcreteValue(payload: ConvertTokenPayload): VariableValue | null {
  const val = payload.normalizedValue
  switch (val.kind) {
    case 'color':
      return {
        r: val.rgba.r,
        g: val.rgba.g,
        b: val.rgba.b,
        a: val.rgba.a
      }
    case 'float':
      return val.value
    case 'string':
      return val.value
    case 'boolean':
      return val.value
    default:
      return null
  }
}

export async function convertTokensToFigmaVariables(
  tokens: ConvertTokenPayload[]
): Promise<{
  results: TokenConversionResult[]
  summary: ConversionSummary
  snapshot: FigmaVariablesSnapshot
}> {
  const [existingCollections, existingVariables] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync()
  ])

  const collectionByName = new Map<string, VariableCollection>()
  const newlyCreatedCollections = new Set<string>()
  for (const col of existingCollections) {
    collectionByName.set(col.name, col)
  }

  const variableByKey = new Map<string, Variable>()
  const variableById = new Map<string, Variable>()
  const variableByDotPath = new Map<string, Variable>()
  const variableByTokenId = new Map<string, Variable>()

  for (const variable of existingVariables) {
    variableByKey.set(`${variable.variableCollectionId}::${variable.name}`, variable)
    variableById.set(variable.id, variable)
    const dotPath = variable.name.replace(/\//g, '.')
    if (!variableByDotPath.has(dotPath)) {
      variableByDotPath.set(dotPath, variable)
    }
  }

  const getOrCreateCollectionAndMode = (
    collectionName: string,
    modeName: string
  ): { collection?: VariableCollection, modeId?: string, error?: string } => {
    const cleanCollectionName = collectionName.trim() || 'Tokens'
    const cleanModeName = modeName.trim()

    let collection = collectionByName.get(cleanCollectionName)
    if (!collection) {
      try {
        collection = figma.variables.createVariableCollection(cleanCollectionName)
        collectionByName.set(cleanCollectionName, collection)
        newlyCreatedCollections.add(collection.id)
      } catch(err) {
        const message = err instanceof Error ? err.message : 'Failed to create Variable Collection.'
        return { error: message }
      }
    }

    if (!cleanModeName) {
      return { collection, modeId: collection.defaultModeId }
    }

    const existingMode = collection.modes.find(m => m.name === cleanModeName)
    if (existingMode) {
      return { collection, modeId: existingMode.modeId }
    }

    if (newlyCreatedCollections.has(collection.id) && collection.modes.length === 1 && collection.modes[0].name === 'Mode 1') {
      try {
        collection.renameMode(collection.defaultModeId, cleanModeName)
        newlyCreatedCollections.delete(collection.id)
        return { collection, modeId: collection.defaultModeId }
      } catch(err) {
        const message = err instanceof Error ? err.message : 'Failed to rename default mode.'
        return { error: message }
      }
    }

    try {
      const modeId = collection.addMode(cleanModeName)
      newlyCreatedCollections.delete(collection.id)
      return { collection, modeId }
    } catch(err) {
      const message = err instanceof Error ? err.message : `Failed to add mode "${cleanModeName}".`
      return { error: `Mode "${cleanModeName}" could not be created in "${cleanCollectionName}": ${message}` }
    }
  }

  const resultsByTokenId = new Map<string, TokenConversionResult>()
  const pendingAliases: PendingAliasTask[] = []

  // Pass 1: Create or update concrete variables and materialize shells for alias tokens
  for (const payload of tokens) {
    if (payload.importStatus === 'error') {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'skipped',
        message: payload.skipReason || 'Skipped due to validation error.'
      })
      continue
    }

    if (!payload.figmaType || payload.normalizedValue.kind === 'unsupported') {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'skipped',
        message: payload.skipReason || 'Token type cannot be mapped to a Figma Variable.'
      })
      continue
    }

    const target = getOrCreateCollectionAndMode(payload.targetCollectionName, payload.targetModeName)
    if (target.error || !target.collection || !target.modeId) {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        message: target.error || 'Failed to resolve target collection or mode.'
      })
      continue
    }

    const { collection, modeId } = target
    const varKey = `${collection.id}::${payload.figmaName}`
    const existing = variableByKey.get(varKey)

    if (existing && existing.resolvedType !== payload.figmaType) {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: existing.id,
        message: `Type mismatch: existing variable "${existing.name}" is ${existing.resolvedType}, cannot overwrite with ${payload.figmaType}.`
      })
      continue
    }

    let variable = existing
    const wasExisting = Boolean(existing)

    try {
      if (!variable) {
        variable = figma.variables.createVariable(payload.figmaName, collection, payload.figmaType)
        variableByKey.set(varKey, variable)
        variableById.set(variable.id, variable)
      }

      variableByTokenId.set(payload.tokenId, variable)
      variableByDotPath.set(payload.path, variable)
      if (payload.path.endsWith('.$root')) {
        const groupAlias = payload.path.slice(0, -'.$root'.length)
        variableByDotPath.set(groupAlias, variable)
      }

      if (payload.description !== undefined) {
        variable.description = payload.description
      }
      if (payload.scopes.length > 0) {
        variable.scopes = payload.scopes as VariableScope[]
      }

      if (payload.normalizedValue.kind === 'alias') {
        pendingAliases.push({
          payload,
          variable,
          modeId,
          wasExisting
        })
      } else {
        const figmaValue = toFigmaConcreteValue(payload)
        if (figmaValue === null) {
          resultsByTokenId.set(payload.tokenId, {
            tokenId: payload.tokenId,
            status: 'failed',
            variableId: variable.id,
            message: 'Unable to convert token value for Figma Variable.'
          })
          continue
        }
        variable.setValueForMode(modeId, figmaValue)
        resultsByTokenId.set(payload.tokenId, {
          tokenId: payload.tokenId,
          status: wasExisting ? 'updated' : 'created',
          variableId: variable.id
        })
      }
    } catch(err) {
      const message = err instanceof Error ? err.message : 'Unexpected Figma API error while writing variable.'
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: variable?.id,
        message
      })
    }
  }

  // Pass 2: Bind VariableAlias references now that concrete and alias variables exist
  for (const task of pendingAliases) {
    const { payload, variable, modeId, wasExisting } = task
    if (payload.normalizedValue.kind !== 'alias') continue

    const aliasVal = payload.normalizedValue
    const targetVariable =
      (aliasVal.resolvedTargetTokenId ? variableByTokenId.get(aliasVal.resolvedTargetTokenId) : undefined) ||
      (aliasVal.resolvedTargetVariableId ? variableById.get(aliasVal.resolvedTargetVariableId) : undefined) ||
      variableByDotPath.get(aliasVal.targetPath)

    if (!targetVariable) {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: variable.id,
        message: `Alias target "{${aliasVal.targetPath}}" was not created or found in Figma.`
      })
      continue
    }

    if (targetVariable.resolvedType !== variable.resolvedType) {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: variable.id,
        message: `Alias target "${targetVariable.name}" has type ${targetVariable.resolvedType}, expected ${variable.resolvedType}.`
      })
      continue
    }

    if (targetVariable.id === variable.id) {
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: variable.id,
        message: `Self-referential alias on "${variable.name}" is not allowed.`
      })
      continue
    }

    try {
      const alias = figma.variables.createVariableAlias(targetVariable)
      variable.setValueForMode(modeId, alias)
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: wasExisting ? 'updated' : 'created',
        variableId: variable.id
      })
    } catch(err) {
      const message = err instanceof Error ? err.message : 'Failed to bind VariableAlias.'
      resultsByTokenId.set(payload.tokenId, {
        tokenId: payload.tokenId,
        status: 'failed',
        variableId: variable.id,
        message
      })
    }
  }

  const results = tokens.map(token => resultsByTokenId.get(token.tokenId) || {
    tokenId: token.tokenId,
    status: 'skipped' as const,
    message: 'Token was not processed.'
  })

  const summary: ConversionSummary = {
    totalAttempted: results.length,
    createdCount: results.filter(r => r.status === 'created').length,
    updatedCount: results.filter(r => r.status === 'updated').length,
    skippedCount: results.filter(r => r.status === 'skipped').length,
    failedCount: results.filter(r => r.status === 'failed').length
  }

  const snapshot = await readFigmaVariablesSnapshot()
  return { results, summary, snapshot }
}
