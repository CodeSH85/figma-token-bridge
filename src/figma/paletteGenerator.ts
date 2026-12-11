import type { PaletteColorItem, PaletteGroupItem } from '@/types'

function createColorRect(params: {
  w?: number
  h?: number
  x?: number
  y?: number
  name?: string
  color: { r: number, g: number, b: number, a: number }
}): RectangleNode {
  const { w = 150, h = 150, x = 0, y = 0, name, color } = params
  const colorRect = figma.createRectangle()
  colorRect.x = x
  colorRect.y = y
  colorRect.resize(w, h)
  if (name) {
    colorRect.name = name
  }
  colorRect.fills = [
    {
      type: 'SOLID',
      color: { r: color.r, g: color.g, b: color.b },
      opacity: color.a
    }
  ]
  return colorRect
}

export function generatePalettesOnFigma(palettes: PaletteGroupItem[]): number {
  if (!palettes || palettes.length === 0) {
    return 0
  }

  let currentY = Math.round(figma.viewport.center.y)
  const startX = Math.round(figma.viewport.center.x)
  const createdRects: SceneNode[] = []

  const addPaletteRow = (items: PaletteColorItem[], prefix?: string): void => {
    if (items.length === 0) return
    items.forEach((palette, idx) => {
      const color = palette.value && typeof palette.value.r === 'number'
        ? palette.value
        : { r: 1, g: 1, b: 1, a: 1 }
      const rect = createColorRect({
        x: startX + 160 * idx,
        y: currentY,
        name: prefix ? `${prefix}/${palette.name}` : palette.name,
        color
      })
      createdRects.push(rect)
    })
    currentY += 180
  }

  for (const rootPalette of palettes) {
    if (rootPalette.group) {
      for (const paletteGroup of rootPalette.group) {
        addPaletteRow(
          paletteGroup.palettes,
          rootPalette.parent ? `${rootPalette.parent}/${paletteGroup.name}` : paletteGroup.name
        )
      }
    }
    if (rootPalette.palettes) {
      addPaletteRow(rootPalette.palettes, rootPalette.parent)
    }
  }

  if (createdRects.length > 0) {
    const group = figma.group(createdRects, figma.currentPage)
    group.name = 'Color Palettes'
    figma.currentPage.selection = [group]
    figma.viewport.scrollAndZoomIntoView([group])
  }

  return createdRects.length
}
