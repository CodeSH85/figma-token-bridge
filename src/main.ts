import type { UiToPluginMessage } from '@/types'
import { generatePalettesOnFigma } from './figma/paletteGenerator'
import { readFigmaVariablesSnapshot } from './figma/variablesReader'
import { convertTokensToFigmaVariables } from './figma/variablesWriter'
import { postMessageToUI } from './utils/message'

figma.showUI(__html__, {
  width: 720,
  height: 600,
  themeColors: true
})

async function sendVariablesSnapshot(): Promise<void> {
  try {
    const snapshot = await readFigmaVariablesSnapshot()
    postMessageToUI({
      type: 'variables-snapshot',
      payload: snapshot
    })
  } catch(err) {
    const message = err instanceof Error ? err.message : 'Failed to load Figma Variables.'
    postMessageToUI({
      type: 'error',
      payload: { message }
    })
  }
}

void sendVariablesSnapshot()

figma.ui.onmessage = async(msg: UiToPluginMessage) => {
  switch (msg.type) {
    case 'get-variables-snapshot':
      await sendVariablesSnapshot()
      break

    case 'convert-tokens': {
      try {
        const result = await convertTokensToFigmaVariables(msg.payload.tokens)
        postMessageToUI({
          type: 'conversion-result',
          payload: result
        })
        const { createdCount, updatedCount, failedCount, skippedCount } = result.summary
        const parts: string[] = []
        if (createdCount > 0) parts.push(`${createdCount} created`)
        if (updatedCount > 0) parts.push(`${updatedCount} updated`)
        if (skippedCount > 0) parts.push(`${skippedCount} skipped`)
        if (failedCount > 0) parts.push(`${failedCount} failed`)
        figma.notify(
          parts.length > 0 ? `Tokens converted: ${parts.join(', ')}` : 'No tokens converted.',
          { error: failedCount > 0 && createdCount === 0 && updatedCount === 0 }
        )
      } catch(err) {
        const message = err instanceof Error ? err.message : 'Conversion failed unexpectedly.'
        postMessageToUI({
          type: 'error',
          payload: { message }
        })
        figma.notify(message, { error: true })
      }
      break
    }

    case 'generate-palettes-on-figma': {
      try {
        const count = generatePalettesOnFigma(msg.payload.palettes)
        figma.notify(
          count > 0 ? `Generated ${count} color swatches on canvas.` : 'No color swatches selected.'
        )
      } catch(err) {
        const message = err instanceof Error ? err.message : 'Failed to generate palettes.'
        figma.notify(message, { error: true })
      }
      break
    }

    case 'notify': {
      figma.notify(msg.payload.message, { error: Boolean(msg.payload.error) })
      break
    }
  }
}
