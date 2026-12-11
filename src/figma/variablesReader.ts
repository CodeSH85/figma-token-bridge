import type {
  ConcreteFigmaValueSnapshot,
  FigmaCollectionSnapshot,
  FigmaVariableScope,
  FigmaVariableSnapshot,
  FigmaVariablesSnapshot,
  FigmaVariableValueSnapshot,
  RgbaColor
} from '@/types'

function isVariableAlias(value: VariableValue): value is VariableAlias {
  return typeof value === 'object' && value !== null && 'type' in value && value.type === 'VARIABLE_ALIAS'
}

function isRgbOrRgba(value: VariableValue): value is RGB | RGBA {
  return (
    typeof value === 'object' &&
    value !== null &&
    'r' in value &&
    'g' in value &&
    'b' in value
  )
}

function toConcreteSnapshot(value: VariableValue): ConcreteFigmaValueSnapshot | undefined {
  if (typeof value === 'boolean') {
    return { kind: 'boolean', value }
  }
  if (typeof value === 'number') {
    return { kind: 'float', value }
  }
  if (typeof value === 'string') {
    return { kind: 'string', value }
  }
  if (isRgbOrRgba(value)) {
    const rgba: RgbaColor = {
      r: value.r,
      g: value.g,
      b: value.b,
      a: 'a' in value && typeof value.a === 'number' ? value.a : 1
    }
    return { kind: 'color', value: rgba }
  }
  return undefined
}

function resolveAliasConcreteValue(
  targetId: string,
  variableById: Map<string, Variable>,
  collectionById: Map<string, VariableCollection>,
  visited: Set<string>
): ConcreteFigmaValueSnapshot | undefined {
  if (visited.has(targetId)) return undefined
  const targetVar = variableById.get(targetId)
  if (!targetVar) return undefined

  const collection = collectionById.get(targetVar.variableCollectionId)
  const modeId = collection?.defaultModeId || Object.keys(targetVar.valuesByMode)[0]
  if (!modeId) return undefined

  const modeValue = targetVar.valuesByMode[modeId]
  if (modeValue === undefined) return undefined

  if (isVariableAlias(modeValue)) {
    const nextVisited = new Set(visited)
    nextVisited.add(targetId)
    return resolveAliasConcreteValue(modeValue.id, variableById, collectionById, nextVisited)
  }

  return toConcreteSnapshot(modeValue)
}

export async function readFigmaVariablesSnapshot(): Promise<FigmaVariablesSnapshot> {
  const [collections, variables] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync()
  ])

  const collectionById = new Map<string, VariableCollection>()
  for (const collection of collections) {
    collectionById.set(collection.id, collection)
  }

  const variableById = new Map<string, Variable>()
  for (const variable of variables) {
    variableById.set(variable.id, variable)
  }

  const collectionSnapshots: FigmaCollectionSnapshot[] = collections.map(collection => ({
    id: collection.id,
    name: collection.name,
    defaultModeId: collection.defaultModeId,
    modes: collection.modes.map(mode => ({
      modeId: mode.modeId,
      name: mode.name
    })),
    variableIds: [...collection.variableIds]
  }))

  const variableSnapshots: FigmaVariableSnapshot[] = variables.map((variable) => {
    const collection = collectionById.get(variable.variableCollectionId)
    const valuesByMode: Record<string, FigmaVariableValueSnapshot> = {}

    for (const [modeId, rawVal] of Object.entries(variable.valuesByMode)) {
      if (isVariableAlias(rawVal)) {
        const targetVar = variableById.get(rawVal.id)
        const targetCollection = targetVar ? collectionById.get(targetVar.variableCollectionId) : undefined
        const resolvedValue = resolveAliasConcreteValue(
          rawVal.id,
          variableById,
          collectionById,
          new Set([variable.id])
        )
        valuesByMode[modeId] = {
          kind: 'alias',
          targetVariableId: rawVal.id,
          targetCollectionId: targetCollection?.id,
          targetCollectionName: targetCollection?.name,
          targetVariableName: targetVar?.name,
          resolvedValue
        }
      } else {
        const concrete = toConcreteSnapshot(rawVal)
        if (concrete) {
          valuesByMode[modeId] = concrete
        }
      }
    }

    return {
      id: variable.id,
      name: variable.name,
      collectionId: variable.variableCollectionId,
      collectionName: collection?.name || 'Unknown Collection',
      resolvedType: variable.resolvedType,
      description: variable.description || '',
      scopes: [...variable.scopes] as FigmaVariableScope[],
      valuesByMode
    }
  })

  return {
    collections: collectionSnapshots,
    variables: variableSnapshots
  }
}
