import { describe, expect, it } from 'vitest'
import type { FigmaVariablesSnapshot, ImportMappingConfig } from '@/types'
import { parseTokenFiles } from './parser'
import { annotateOverwriteStates, resolveTokenAliases } from './resolver'

const EXISTING_SNAPSHOT: FigmaVariablesSnapshot = {
  collections: [
    {
      id: 'col-1',
      name: 'primitives',
      defaultModeId: 'm-1',
      modes: [{ modeId: 'm-1', name: 'Mode 1' }],
      variableIds: ['var-1', 'var-2']
    }
  ],
  variables: [
    {
      id: 'var-1',
      name: 'color/brand/primary',
      collectionId: 'col-1',
      collectionName: 'primitives',
      resolvedType: 'COLOR',
      description: 'Existing color',
      scopes: ['ALL_FILLS'],
      valuesByMode: {
        'm-1': { kind: 'color', value: { r: 0, g: 0.4, b: 0.8, a: 1 } }
      }
    },
    {
      id: 'var-2',
      name: 'spacing/sm',
      collectionId: 'col-1',
      collectionName: 'primitives',
      resolvedType: 'STRING',
      description: 'Mismatched type variable',
      scopes: ['TEXT_CONTENT'],
      valuesByMode: {
        'm-1': { kind: 'string', value: '4px' }
      }
    }
  ]
}

describe('alias resolver and overwrite annotator', () => {
  it('resolves cross-file aliases, existing Figma variable fallbacks, and detects cycles/missing', () => {
    const { tokens } = parseTokenFiles([
      {
        id: 'f1',
        name: 'primitives.tokens.json',
        content: JSON.stringify({
          color: {
            $type: 'color',
            blue: { $value: { colorSpace: 'srgb', components: [0, 0.5, 1] } }
          }
        })
      },
      {
        id: 'f2',
        name: 'semantic.tokens.json',
        content: JSON.stringify({
          semantic: {
            $type: 'color',
            link: { $value: '{color.blue}' },
            fromFigma: { $value: '{color.brand.primary}' },
            missing: { $value: '{color.doesNotExist}' },
            loopA: { $value: '{semantic.loopB}' },
            loopB: { $value: '{semantic.loopA}' }
          }
        })
      }
    ])

    const resolved = resolveTokenAliases(tokens, EXISTING_SNAPSHOT)
    const link = resolved.find(t => t.path === 'semantic.link')
    const fromFigma = resolved.find(t => t.path === 'semantic.fromFigma')
    const missing = resolved.find(t => t.path === 'semantic.missing')
    const loopA = resolved.find(t => t.path === 'semantic.loopA')

    expect(link?.importStatus).toBe('valid')
    expect(link?.normalizedValue.kind === 'alias' && link.normalizedValue.resolvedTargetTokenId).toBe('f1::color.blue')

    expect(fromFigma?.importStatus).toBe('valid')
    expect(fromFigma?.normalizedValue.kind === 'alias' && fromFigma.normalizedValue.resolvedTargetVariableId).toBe('var-1')

    expect(missing?.importStatus).toBe('error')
    expect(missing?.diagnostics.some(d => d.code === 'unresolved-alias')).toBe(true)

    expect(loopA?.importStatus).toBe('error')
    expect(loopA?.diagnostics.some(d => d.code === 'circular-alias')).toBe(true)
  })

  it('annotates new, overwrite, and conflict states against existing variables', () => {
    const { tokens } = parseTokenFiles([
      {
        id: 'f1',
        name: 'primitives.tokens.json',
        content: JSON.stringify({
          color: {
            $type: 'color',
            brand: {
              primary: { $value: '#0066cc' },
              secondary: { $value: '#ff6600' }
            }
          },
          spacing: {
            $type: 'dimension',
            sm: { $value: { value: 4, unit: 'px' } }
          }
        })
      }
    ])

    const mapping: ImportMappingConfig = {
      mode: 'collection-per-file',
      targetCollectionName: 'Tokens',
      targetModeName: 'Mode 1',
      fileCollectionNames: { f1: 'primitives' },
      fileModeNames: { f1: 'Mode 1' },
      rootFontSize: 16
    }

    const annotated = annotateOverwriteStates(tokens, mapping, EXISTING_SNAPSHOT)
    const primary = annotated.find(t => t.path === 'color.brand.primary')
    const secondary = annotated.find(t => t.path === 'color.brand.secondary')
    const spacingSm = annotated.find(t => t.path === 'spacing.sm')

    expect(primary?.overwriteState).toBe('overwrite')
    expect(primary?.existingVariableId).toBe('var-1')
    expect(secondary?.overwriteState).toBe('new')
    expect(spacingSm?.overwriteState).toBe('conflict')
    expect(spacingSm?.importStatus).toBe('error')
  })
})
