import { describe, expect, it } from 'vitest'
import { parseTokenFiles } from './parser'

describe('DTCG 2025.10 multi-file parser', () => {
  it('supports partial success across malformed and valid JSON files', () => {
    const { fileResults, tokens } = parseTokenFiles([
      { id: 'bad', name: 'broken.tokens.json', content: '{ invalid json' },
      {
        id: 'good',
        name: 'primitives.tokens.json',
        content: JSON.stringify({
          color: {
            $type: 'color',
            primary: {
              $value: { colorSpace: 'srgb', components: [0, 0.4, 0.8], hex: '#0066cc' },
              $description: 'Brand primary color'
            }
          }
        })
      }
    ])

    expect(fileResults).toHaveLength(2)
    expect(fileResults[0].status).toBe('error')
    expect(fileResults[0].error).toContain('Failed to parse JSON')
    expect(fileResults[1].status).toBe('valid')
    expect(tokens).toHaveLength(1)
    expect(tokens[0].path).toBe('color.primary')
    expect(tokens[0].figmaName).toBe('color/primary')
    expect(tokens[0].description).toBe('Brand primary color')
  })

  it('handles $type inheritance, $root, $extends, $ref, rem warnings, and unsupported composites', () => {
    const doc = {
      base: {
        $type: 'dimension',
        sm: { $value: { value: 4, unit: 'px' } }
      },
      spacing: {
        $extends: '{base}',
        md: { $value: { value: 1, unit: 'rem' } }
      },
      color: {
        $type: 'color',
        accent: {
          $root: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } },
          alias: { $ref: '#/color/accent/$root' }
        }
      },
      elevation: {
        card: {
          $type: 'shadow',
          $value: { color: '#000000', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 2, unit: 'px' }, blur: { value: 4, unit: 'px' } }
        }
      }
    }

    const { tokens } = parseTokenFiles([
      { id: 'f1', name: 'tokens.json', content: JSON.stringify(doc) }
    ], { rootFontSize: 16 })

    const spacingSm = tokens.find(t => t.path === 'spacing.sm')
    const spacingMd = tokens.find(t => t.path === 'spacing.md')
    const accentRoot = tokens.find(t => t.path === 'color.accent.$root')
    const accentAlias = tokens.find(t => t.path === 'color.accent.alias')
    const shadow = tokens.find(t => t.path === 'elevation.card')

    expect(spacingSm?.normalizedValue).toMatchObject({ kind: 'float', value: 4 })
    expect(spacingMd?.normalizedValue).toMatchObject({ kind: 'float', value: 16 })
    expect(spacingMd?.importStatus).toBe('warning')
    expect(accentRoot?.figmaName).toBe('color/accent/$root')
    expect(accentAlias?.aliasTarget).toBe('color.accent.$root')
    expect(shadow?.importStatus).toBe('warning')
    expect(shadow?.figmaType).toBeNull()
  })

  it('expands composite typography into scoped child variables', () => {
    const doc = {
      typography: {
        heading: {
          $type: 'typography',
          $value: {
            fontFamily: ['Inter', 'sans-serif'],
            fontSize: { value: 24, unit: 'px' },
            fontWeight: 'bold',
            lineHeight: 1.25,
            letterSpacing: '{letter.tight}'
          }
        }
      }
    }

    const { tokens } = parseTokenFiles([
      { id: 'f1', name: 'typo.tokens.json', content: JSON.stringify(doc) }
    ])

    expect(tokens).toHaveLength(5)
    const family = tokens.find(t => t.path === 'typography.heading.fontFamily')
    const weight = tokens.find(t => t.path === 'typography.heading.fontWeight')
    const letter = tokens.find(t => t.path === 'typography.heading.letterSpacing')

    expect(family?.figmaType).toBe('STRING')
    expect(family?.scopes).toEqual(['FONT_FAMILY'])
    expect(family?.importStatus).toBe('warning')
    expect(weight?.normalizedValue).toMatchObject({ kind: 'float', value: 700 })
    expect(weight?.scopes).toEqual(['FONT_WEIGHT'])
    expect(letter?.aliasTarget).toBe('letter.tight')
    expect(letter?.scopes).toEqual(['LETTER_SPACING'])
  })
})
