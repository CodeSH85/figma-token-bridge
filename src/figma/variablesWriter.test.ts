import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConvertTokenPayload } from '@/types'
import { convertTokensToFigmaVariables } from './variablesWriter'

type MockCollection = {
  id: string
  name: string
  defaultModeId: string
  modes: Array<{ modeId: string, name: string }>
  variableIds: string[]
  addMode: (name: string) => string
  renameMode: (modeId: string, newName: string) => void
}

type MockVariable = {
  id: string
  name: string
  variableCollectionId: string
  resolvedType: VariableResolvedDataType
  description: string
  scopes: VariableScope[]
  valuesByMode: Record<string, VariableValue>
  setValueForMode: (modeId: string, val: VariableValue) => void
}

function setupMockFigma() {
  let idSeq = 1
  const collections: MockCollection[] = []
  const variables: MockVariable[] = []

  const createCollection = (name: string): MockCollection => {
    const defaultModeId = `mode-${idSeq++}`
    const col: MockCollection = {
      id: `col-${idSeq++}`,
      name,
      defaultModeId,
      modes: [{ modeId: defaultModeId, name: 'Mode 1' }],
      variableIds: [],
      addMode(modeName: string) {
        const modeId = `mode-${idSeq++}`
        col.modes.push({ modeId, name: modeName })
        return modeId
      },
      renameMode(modeId: string, newName: string) {
        const mode = col.modes.find(m => m.modeId === modeId)
        if (mode) mode.name = newName
      }
    }
    collections.push(col)
    return col
  }

  const createVariable = (
    name: string,
    collection: MockCollection,
    resolvedType: VariableResolvedDataType
  ): MockVariable => {
    const variable: MockVariable = {
      id: `var-${idSeq++}`,
      name,
      variableCollectionId: collection.id,
      resolvedType,
      description: '',
      scopes: [],
      valuesByMode: {},
      setValueForMode(modeId: string, val: VariableValue) {
        variable.valuesByMode[modeId] = val
      }
    }
    collection.variableIds.push(variable.id)
    variables.push(variable)
    return variable
  }

  const mockFigma = {
    variables: {
      getLocalVariableCollectionsAsync: async() => collections,
      getLocalVariablesAsync: async() => variables,
      createVariableCollection: createCollection,
      createVariable,
      createVariableAlias: (variable: MockVariable) => ({ type: 'VARIABLE_ALIAS', id: variable.id })
    }
  }

  ;(globalThis as unknown as { figma: unknown }).figma = mockFigma
  return { collections, variables, createCollection, createVariable }
}

describe('convertTokensToFigmaVariables', () => {
  let mock: ReturnType<typeof setupMockFigma>

  beforeEach(() => {
    mock = setupMockFigma()
  })

  afterEach(() => {
    delete (globalThis as unknown as { figma?: unknown }).figma
  })

  it('creates new variables, overwrites matching types in-place, rejects mismatched types, and binds aliases in Pass 2', async() => {
    const existingCol = mock.createCollection('Primitives')
    const existingColor = mock.createVariable('color/brand', existingCol, 'COLOR')
    existingColor.setValueForMode(existingCol.defaultModeId, { r: 0, g: 0, b: 0, a: 1 })
    const existingConflict = mock.createVariable('spacing/sm', existingCol, 'STRING')
    existingConflict.setValueForMode(existingCol.defaultModeId, '4px')

    const payloads: ConvertTokenPayload[] = [
      // Forward alias pointing to color/brand (created/updated in Pass 1)
      {
        tokenId: 't-alias',
        fileId: 'f1',
        path: 'semantic.primary',
        figmaName: 'semantic/primary',
        targetCollectionName: 'Semantic',
        targetModeName: 'Light',
        figmaType: 'COLOR',
        scopes: ['ALL_FILLS'],
        normalizedValue: {
          kind: 'alias',
          targetPath: 'color.brand',
          resolvedTargetTokenId: 't-brand'
        },
        aliasTarget: 'color.brand',
        importStatus: 'valid'
      },
      // Overwrite existing COLOR in-place (preserves ID)
      {
        tokenId: 't-brand',
        fileId: 'f1',
        path: 'color.brand',
        figmaName: 'color/brand',
        targetCollectionName: 'Primitives',
        targetModeName: 'Mode 1',
        figmaType: 'COLOR',
        scopes: ['ALL_FILLS'],
        description: 'Updated brand color',
        normalizedValue: {
          kind: 'color',
          rgba: { r: 0.1, g: 0.5, b: 0.9, a: 1 },
          hex: '#1a80e6'
        },
        importStatus: 'valid'
      },
      // Type mismatch conflict (FLOAT vs existing STRING) -> failed without deleting existing
      {
        tokenId: 't-conflict',
        fileId: 'f1',
        path: 'spacing.sm',
        figmaName: 'spacing/sm',
        targetCollectionName: 'Primitives',
        targetModeName: 'Mode 1',
        figmaType: 'FLOAT',
        scopes: ['GAP'],
        normalizedValue: { kind: 'float', value: 4, unit: 'px' },
        importStatus: 'valid'
      },
      // Unsupported token -> skipped
      {
        tokenId: 't-shadow',
        fileId: 'f1',
        path: 'elevation.card',
        figmaName: 'elevation/card',
        targetCollectionName: 'Primitives',
        targetModeName: 'Mode 1',
        figmaType: null,
        scopes: [],
        normalizedValue: { kind: 'unsupported', rawValue: {} },
        importStatus: 'warning'
      }
    ]

    const { results, summary } = await convertTokensToFigmaVariables(payloads)

    expect(summary).toEqual({
      totalAttempted: 4,
      createdCount: 1,
      updatedCount: 1,
      skippedCount: 1,
      failedCount: 1
    })

    const aliasRes = results.find(r => r.tokenId === 't-alias')
    const brandRes = results.find(r => r.tokenId === 't-brand')
    const conflictRes = results.find(r => r.tokenId === 't-conflict')
    const shadowRes = results.find(r => r.tokenId === 't-shadow')

    expect(aliasRes?.status).toBe('created')
    expect(brandRes?.status).toBe('updated')
    expect(brandRes?.variableId).toBe(existingColor.id)
    expect(existingColor.description).toBe('Updated brand color')
    expect(conflictRes?.status).toBe('failed')
    expect(conflictRes?.message).toContain('Type mismatch')
    expect(shadowRes?.status).toBe('skipped')

    // Verify alias bound to existingColor.id in Pass 2
    const semanticVar = mock.variables.find(v => v.name === 'semantic/primary')
    const semanticCol = mock.collections.find(c => c.name === 'Semantic')
    expect(semanticCol?.modes[0].name).toBe('Light')
    expect(semanticVar?.valuesByMode[semanticCol!.modes[0].modeId]).toEqual({
      type: 'VARIABLE_ALIAS',
      id: existingColor.id
    })
  })

  it('writes into existing collection default mode without adding extra modes when targetModeName is empty', async() => {
    const col = mock.createCollection('Primitives')
    col.renameMode(col.defaultModeId, 'Value')

    const { summary } = await convertTokensToFigmaVariables([
      {
        tokenId: 't-1',
        fileId: 'f1',
        path: 'spacing.base',
        figmaName: 'spacing/base',
        targetCollectionName: 'Primitives',
        targetModeName: '',
        figmaType: 'FLOAT',
        scopes: ['GAP'],
        normalizedValue: { kind: 'float', value: 8, unit: 'px' },
        importStatus: 'valid'
      }
    ])

    expect(summary.createdCount).toBe(1)
    expect(col.modes).toHaveLength(1)
    expect(col.modes[0].name).toBe('Value')
  })
})
