import { useCallback, useEffect, useState } from 'react'
import type {
  ConversionSummary,
  FigmaVariablesSnapshot,
  PluginToUiMessage,
  TokenConversionResult
} from '@/types'
import { postToPlugin } from './bridge'
import { ExportTab } from './tabs/ExportTab'
import { ImportTab } from './tabs/ImportTab'
import { PaletteGeneratorTab } from './tabs/PaletteGeneratorTab'

type ActiveTab = 'import' | 'export' | 'palette'

const EMPTY_SNAPSHOT: FigmaVariablesSnapshot = {
  collections: [],
  variables: []
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('import')
  const [snapshot, setSnapshot] = useState<FigmaVariablesSnapshot>(EMPTY_SNAPSHOT)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isConverting, setIsConverting] = useState(false)
  const [conversionResult, setConversionResult] = useState<{
    results: TokenConversionResult[]
    summary: ConversionSummary
  } | null>(null)

  const refreshSnapshot = useCallback(() => {
    setErrorMessage(null)
    postToPlugin({ type: 'get-variables-snapshot' })
  }, [])

  useEffect(() => {
    const handleMessage = (event: MessageEvent<{ pluginMessage?: PluginToUiMessage }>) => {
      const msg = event.data?.pluginMessage
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return

      switch (msg.type) {
        case 'variables-snapshot':
          setSnapshot(msg.payload)
          break
        case 'conversion-result':
          setIsConverting(false)
          setSnapshot(msg.payload.snapshot)
          setConversionResult({
            results: msg.payload.results,
            summary: msg.payload.summary
          })
          break
        case 'error':
          setIsConverting(false)
          setErrorMessage(msg.payload.message)
          break
      }
    }

    window.addEventListener('message', handleMessage)
    postToPlugin({ type: 'get-variables-snapshot' })
    return () => window.removeEventListener('message', handleMessage)
  }, [])

  return (
    <div className="plugin-shell">
      <header className="top-nav">
        <div className="nav-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            className={`nav-tab ${activeTab === 'import' ? 'active' : ''}`}
            onClick={() => setActiveTab('import')}
          >
            Import
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            className={`nav-tab ${activeTab === 'export' ? 'active' : ''}`}
            onClick={() => setActiveTab('export')}
          >
            Export
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'palette'}
            className={`nav-tab ${activeTab === 'palette' ? 'active' : ''}`}
            onClick={() => setActiveTab('palette')}
          >
            Palette Generator
          </button>
        </div>
        <div className="nav-meta">
          <span className="dtcg-pill" title="W3C Design Tokens Community Group 2025.10">
            DTCG 2025.10
          </span>
        </div>
      </header>

      {errorMessage && (
        <div className="global-error">
          <span>{errorMessage}</span>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setErrorMessage(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="tab-body">
        {activeTab === 'import' && (
          <ImportTab
            snapshot={snapshot}
            isConverting={isConverting}
            conversionResult={conversionResult}
            onStartConvert={() => {
              setErrorMessage(null)
              setIsConverting(true)
            }}
            onClearConversionResult={() => setConversionResult(null)}
          />
        )}
        {activeTab === 'export' && (
          <ExportTab snapshot={snapshot} onRefresh={refreshSnapshot} />
        )}
        {activeTab === 'palette' && (
          <PaletteGeneratorTab snapshot={snapshot} onRefresh={refreshSnapshot} />
        )}
      </main>
    </div>
  )
}
