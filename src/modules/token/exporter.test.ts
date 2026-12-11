import { describe, expect, it } from 'vitest'
import type { FigmaVariablesSnapshot } from '@/types'
import { createZipBytes } from '@/utils/zip'
import { buildExportFiles } from './exporter'
import { parseTokenFiles } from './parser'

const SNAPSHOT: FigmaVariablesSnapshot = {
  collections: [
    {
      id: 'col-primitives',
      name: 'Primitives',
      defaultModeId: 'm-default',
      modes: [{ modeId: 'm-default', name: 'Value' }],
      variableIds: ['v-blue', 'v-space', 'v-weight', 'v-font']
    },
    {
      id: 'col-semantic',
      name: 'Semantic',
      defaultModeId: 'm-light',
      modes: [
        { modeId: 'm-light', name: 'Light' },
        { modeId: 'm-dark', name: 'Dark' }
      ],
      variableIds: ['v-text']
    }
  ],
  variables: [
    {
      id: 'v-blue',
      name: 'color/blue/500',
      collectionId: 'col-primitives',
      collectionName: 'Primitives',
      resolvedType: 'COLOR',
      description: 'Primary blue',
      scopes: ['ALL_FILLS'],
      valuesByMode: {
        'm-default': { kind: 'color', value: { r: 0, g: 0.4, b: 0.8, a: 1 } }
      }
    },
    {
      id: 'v-space',
      name: 'spacing/md',
      collectionId: 'col-primitives',
      collectionName: 'Primitives',
      resolvedType: 'FLOAT',
      description: '',
      scopes: ['GAP'],
      valuesByMode: {
        'm-default': { kind: 'float', value: 16 }
      }
    },
    {
      id: 'v-weight',
      name: 'font/weight/bold',
      collectionId: 'col-primitives',
      collectionName: 'Primitives',
      resolvedType: 'FLOAT',
      description: '',
      scopes: ['FONT_WEIGHT'],
      valuesByMode: {
        'm-default': { kind: 'float', value: 700 }
      }
    },
    {
      id: 'v-font',
      name: 'font/family/sans',
      collectionId: 'col-primitives',
      collectionName: 'Primitives',
      resolvedType: 'STRING',
      description: '',
      scopes: ['FONT_FAMILY'],
      valuesByMode: {
        'm-default': { kind: 'string', value: 'Inter' }
      }
    },
    {
      id: 'v-text',
      name: 'color/text/accent',
      collectionId: 'col-semantic',
      collectionName: 'Semantic',
      resolvedType: 'COLOR',
      description: 'Accent text',
      scopes: ['TEXT_FILL'],
      valuesByMode: {
        'm-light': {
          kind: 'alias',
          targetVariableId: 'v-blue',
          targetVariableName: 'color/blue/500',
          resolvedValue: { kind: 'color', value: { r: 0, g: 0.4, b: 0.8, a: 1 } }
        },
        'm-dark': {
          kind: 'color',
          value: { r: 0.4, g: 0.7, b: 1, a: 1 }
        }
      }
    }
  ]
}

describe('DTCG 2025.10 exporter and ZIP builder', () => {
  it('exports single-mode and multi-mode collections with inferred $type and preserved aliases', () => {
    const files = buildExportFiles(SNAPSHOT, new Set(['v-blue', 'v-space', 'v-weight', 'v-font', 'v-text']))
    expect(files.map(f => f.fileName)).toEqual([
      'primitives.tokens.json',
      'semantic.light.tokens.json',
      'semantic.dark.tokens.json'
    ])

    const primitives = JSON.parse(files[0].content)
    expect(primitives.color.blue['500']).toEqual({
      $type: 'color',
      $value: { colorSpace: 'srgb', components: [0, 0.4, 0.8], hex: '#0066cc' },
      $description: 'Primary blue'
    })
    expect(primitives.spacing.md).toEqual({
      $type: 'dimension',
      $value: { value: 16, unit: 'px' }
    })
    expect(primitives.font.weight.bold).toEqual({
      $type: 'fontWeight',
      $value: 700
    })
    expect(primitives.font.family.sans).toEqual({
      $type: 'fontFamily',
      $value: 'Inter'
    })

    const semanticLight = JSON.parse(files[1].content)
    expect(semanticLight.color.text.accent.$value).toBe('{color.blue.500}')
  })

  it('resolves external aliases when resolveExternalAliases is enabled', () => {
    const preserved = buildExportFiles(SNAPSHOT, new Set(['v-text']), { resolveExternalAliases: false })
    expect(JSON.parse(preserved[0].content).color.text.accent.$value).toBe('{color.blue.500}')

    const resolved = buildExportFiles(SNAPSHOT, new Set(['v-text']), { resolveExternalAliases: true })
    expect(JSON.parse(resolved[0].content).color.text.accent.$value).toEqual({
      colorSpace: 'srgb',
      components: [0, 0.4, 0.8],
      hex: '#0066cc'
    })
  })

  it('round-trips exported DTCG JSON cleanly back through the parser', () => {
    const files = buildExportFiles(SNAPSHOT, new Set(['v-blue', 'v-space', 'v-weight', 'v-font']))
    const parsed = parseTokenFiles(
      files.map((f, idx) => ({ id: `exp-${idx}`, name: f.fileName, content: f.content }))
    )
    expect(parsed.fileResults[0].status).toBe('valid')
    expect(parsed.tokens).toHaveLength(4)
    expect(parsed.tokens.every(t => t.importStatus === 'valid')).toBe(true)
  })

  it('packages multiple export files into a valid ZIP archive', () => {
    const files = buildExportFiles(SNAPSHOT, new Set(['v-blue', 'v-text']))
    const bytes = createZipBytes(files.map(f => ({ name: f.fileName, content: f.content })))
    // Local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50)
    expect(bytes[1]).toBe(0x4b)
    expect(bytes[2]).toBe(0x03)
    expect(bytes[3]).toBe(0x04)
    // End of central directory signature PK\x05\x06 at end - 22
    const eocdOffset = bytes.length - 22
    expect(bytes[eocdOffset]).toBe(0x50)
    expect(bytes[eocdOffset + 1]).toBe(0x4b)
    expect(bytes[eocdOffset + 2]).toBe(0x05)
    expect(bytes[eocdOffset + 3]).toBe(0x06)
  })
})
