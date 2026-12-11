import type { PluginToUiMessage } from '@/types'

export function postMessageToUI(message: PluginToUiMessage): void {
  figma.ui.postMessage(message)
}
