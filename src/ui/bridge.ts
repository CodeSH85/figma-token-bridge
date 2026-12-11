import type { ExportFile, UiToPluginMessage } from '@/types'
import { createZipBytes } from '@/utils/zip'

export function postToPlugin(message: UiToPluginMessage): void {
  parent.postMessage({ pluginMessage: message }, '*')
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadExportFiles(files: ExportFile[]): void {
  if (files.length === 0) return

  if (files.length === 1) {
    const file = files[0]
    const blob = new Blob([file.content], { type: 'application/json;charset=utf-8' })
    triggerBlobDownload(blob, file.fileName)
    return
  }

  const zipBytes = createZipBytes(files.map(f => ({ name: f.fileName, content: f.content })))
  const buffer = zipBytes.buffer.slice(
    zipBytes.byteOffset,
    zipBytes.byteOffset + zipBytes.byteLength
  ) as ArrayBuffer
  const blob = new Blob([buffer], { type: 'application/zip' })
  triggerBlobDownload(blob, 'design-tokens.zip')
}
