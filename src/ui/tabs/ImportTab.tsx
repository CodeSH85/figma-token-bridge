import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import type {
  CollectionMappingMode,
  ConversionStatus,
  ConversionSummary,
  ConvertTokenPayload,
  FigmaVariablesSnapshot,
  ImportedFileInput,
  ImportMappingConfig,
  ImportStatus,
  ParsedToken,
  TokenConversionResult,
  TreeNode
} from '@/types'
import {
  annotateOverwriteStates,
  buildImportTree,
  collectLeafIds,
  computeImportSummary,
  deriveDefaultCollectionName,
  filterImportTree,
  filterTree,
  getTargetForToken,
  parseTokenFiles,
  resolveTokenAliases
} from '@/modules/token'
import { postToPlugin } from '../bridge'
import { TokenTree } from '../components/TokenTree'

type ImportStep = 'import' | 'preview' | 'result'

type ImportTabProps = {
  snapshot: FigmaVariablesSnapshot
  isConverting: boolean
  conversionResult: {
    results: TokenConversionResult[]
    summary: ConversionSummary
  } | null
  onStartConvert: () => void
  onClearConversionResult: () => void
}

function collectGroupIds(nodes: TreeNode[]): string[] {
  const ids: string[] = []
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.kind === 'group') {
        ids.push(node.id)
        walk(node.children)
      }
    }
  }
  walk(nodes)
  return ids
}

export function ImportTab({
  snapshot,
  isConverting,
  conversionResult,
  onStartConvert,
  onClearConversionResult
}: ImportTabProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<ImportStep>('import')
  const [files, setFiles] = useState<ImportedFileInput[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [mapping, setMapping] = useState<ImportMappingConfig>({
    mode: 'collection-per-file',
    targetCollectionName: 'Design Tokens',
    targetModeName: 'Mode 1',
    fileCollectionNames: {},
    fileModeNames: {},
    rootFontSize: 16
  })
  const [showMappingConfig, setShowMappingConfig] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | ImportStatus>('all')
  const [conversionFilter, setConversionFilter] = useState<'all' | ConversionStatus>('all')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [lastSubmittedTokens, setLastSubmittedTokens] = useState<ParsedToken[]>([])

  const parsedData = useMemo(() => {
    const parsed = parseTokenFiles(files, { rootFontSize: mapping.rootFontSize })
    const resolved = resolveTokenAliases(parsed.tokens, snapshot)
    const annotated = annotateOverwriteStates(resolved, mapping, snapshot)
    return {
      fileResults: parsed.fileResults,
      tokens: annotated
    }
  }, [files, mapping, snapshot])

  const summary = useMemo(
    () => computeImportSummary(parsedData.fileResults, parsedData.tokens),
    [parsedData.fileResults, parsedData.tokens]
  )

  const tokensWithConversion = useMemo(() => {
    if (step !== 'result' || !conversionResult) return parsedData.tokens
    const resultMap = new Map<string, TokenConversionResult>()
    for (const res of conversionResult.results) {
      resultMap.set(res.tokenId, res)
    }
    const baseTokens = lastSubmittedTokens.length > 0 ? lastSubmittedTokens : parsedData.tokens
    return baseTokens.map((token) => {
      const res = resultMap.get(token.id)
      if (!res) return token
      return {
        ...token,
        conversionStatus: res.status,
        conversionMessage: res.message
      }
    })
  }, [step, conversionResult, lastSubmittedTokens, parsedData.tokens])

  const rawTree = useMemo(
    () => buildImportTree(tokensWithConversion, { groupByFile: files.length > 1 }),
    [tokensWithConversion, files.length]
  )

  const filteredTree = useMemo(() => {
    if (step === 'result') {
      const query = searchQuery.trim().toLowerCase()
      return filterTree(rawTree, (node) => {
        const token = node.token
        if (!token) return false
        if (conversionFilter !== 'all' && token.conversionStatus !== conversionFilter) {
          return false
        }
        if (!query) return true
        return (
          token.path.toLowerCase().includes(query) ||
          token.dtcgType.toLowerCase().includes(query) ||
          token.fileName.toLowerCase().includes(query)
        )
      })
    }
    return filterImportTree(rawTree, searchQuery, statusFilter)
  }, [rawTree, step, searchQuery, statusFilter, conversionFilter])

  useEffect(() => {
    if (conversionResult && step === 'preview') {
      setStep('result')
    }
  }, [conversionResult, step])

  const syncSelectionForTokens = (tokens: ParsedToken[]) => {
    const nextSelected = new Set<string>()
    for (const token of tokens) {
      if (token.importStatus === 'valid' || (token.importStatus === 'warning' && token.figmaType !== null)) {
        nextSelected.add(token.id)
      }
    }
    setSelectedIds(nextSelected)
  }

  const ingestFileList = async(fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return

    const loaded: ImportedFileInput[] = []
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i]
      const content = await file.text()
      loaded.push({
        id: `${file.name}-${Date.now()}-${i}`,
        name: file.name,
        content
      })
    }

    onClearConversionResult()
    setFiles((prev) => {
      const nextFiles = [...prev, ...loaded]
      const nextCollectionNames = { ...mapping.fileCollectionNames }
      const nextModeNames = { ...mapping.fileModeNames }
      for (const f of loaded) {
        const defaultName = deriveDefaultCollectionName(f.name)
        nextCollectionNames[f.id] = defaultName
        nextModeNames[f.id] = defaultName
      }
      const nextMapping: ImportMappingConfig = {
        ...mapping,
        fileCollectionNames: nextCollectionNames,
        fileModeNames: nextModeNames
      }
      setMapping(nextMapping)

      const parsed = parseTokenFiles(nextFiles, { rootFontSize: nextMapping.rootFontSize })
      const resolved = resolveTokenAliases(parsed.tokens, snapshot)
      const annotated = annotateOverwriteStates(resolved, nextMapping, snapshot)
      syncSelectionForTokens(annotated)
      const nextTree = buildImportTree(annotated, { groupByFile: nextFiles.length > 1 })
      setExpandedIds(new Set(collectGroupIds(nextTree)))

      return nextFiles
    })
    setStep('preview')
  }

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void ingestFileList(event.target.files)
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    void ingestFileList(event.dataTransfer.files)
  }

  const handleRemoveFile = (fileId: string) => {
    onClearConversionResult()
    setFiles((prev) => {
      const next = prev.filter(f => f.id !== fileId)
      if (next.length === 0) {
        setStep('import')
      }
      return next
    })
  }

  const handleReset = () => {
    onClearConversionResult()
    setFiles([])
    setSelectedIds(new Set())
    setExpandedIds(new Set())
    setSearchQuery('')
    setStatusFilter('all')
    setConversionFilter('all')
    setLastSubmittedTokens([])
    setStep('import')
  }

  const handleToggleExpand = (nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }

  const handleToggleSelect = (leafIds: string[], shouldSelect: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      for (const id of leafIds) {
        if (shouldSelect) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  const handleSelectValid = () => {
    syncSelectionForTokens(parsedData.tokens)
  }

  const handleConvert = () => {
    const selectedTokens = parsedData.tokens.filter(t => selectedIds.has(t.id))
    if (selectedTokens.length === 0) return

    const payloads: ConvertTokenPayload[] = selectedTokens.map((token) => {
      const target = getTargetForToken(token, mapping)
      return {
        tokenId: token.id,
        fileId: token.fileId,
        path: token.path,
        figmaName: token.figmaName,
        targetCollectionName: target.collectionName,
        targetModeName: target.modeName,
        figmaType: token.figmaType,
        scopes: token.scopes,
        description: token.description,
        normalizedValue: token.normalizedValue,
        aliasTarget: token.aliasTarget,
        importStatus: token.importStatus,
        skipReason: token.diagnostics[0]?.message
      }
    })

    setLastSubmittedTokens(parsedData.tokens)
    onStartConvert()
    postToPlugin({
      type: 'convert-tokens',
      payload: {
        tokens: payloads,
        mapping
      }
    })
  }

  const allGroupIds = useMemo(() => collectGroupIds(rawTree), [rawTree])
  const allFilteredLeafIds = useMemo(() => filteredTree.flatMap(collectLeafIds), [filteredTree])
  const selectedConvertibleCount = useMemo(
    () => parsedData.tokens.filter(t => selectedIds.has(t.id)).length,
    [parsedData.tokens, selectedIds]
  )

  return (
    <div className="tab-layout import-tab">
      <div className="stepper">
        <button
          type="button"
          className={`step-item ${step === 'import' ? 'active' : files.length > 0 ? 'completed' : ''}`}
          onClick={() => setStep('import')}
        >
          <span className="step-num">1</span>
          <span>Import</span>
        </button>
        <span className="step-sep">/</span>
        <button
          type="button"
          className={`step-item ${step === 'preview' ? 'active' : step === 'result' ? 'completed' : ''}`}
          disabled={files.length === 0}
          onClick={() => {
            onClearConversionResult()
            setStep('preview')
          }}
        >
          <span className="step-num">2</span>
          <span>Preview</span>
        </button>
        <span className="step-sep">/</span>
        <span className={`step-item ${step === 'result' ? 'active' : ''}`}>
          <span className="step-num">3</span>
          <span>Convert</span>
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.tokens.json,application/json"
        multiple
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />

      {step === 'import' && (
        <div className="import-stage">
          <div
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
          >
            <div className="dropzone-title">Drop DTCG 2025.10 JSON files here</div>
            <div className="dropzone-subtitle">
              or click to select multiple <code>.json</code> / <code>.tokens.json</code> files
            </div>
            <div className="dropzone-hint">
              Supports color (sRGB, Display P3, OKLCH, HSL, Lab, Hex), dimension, spacing, typography, fontFamily, fontWeight, number, and cross-file aliases.
            </div>
          </div>

          {parsedData.fileResults.length > 0 && (
            <div className="file-list-section">
              <div className="section-header">
                <span className="section-label">Loaded Files ({parsedData.fileResults.length})</span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={handleReset}>
                  Clear all
                </button>
              </div>
              <ul className="file-result-list">
                {parsedData.fileResults.map(file => (
                  <li key={file.id} className="file-result-row">
                    <div className="file-result-info">
                      <span className="file-result-name">{file.name}</span>
                      <span className={`badge badge-status-${file.status}`}>{file.status}</span>
                      <span className="file-result-meta">
                        {file.error ? file.error : `${file.tokenCount} tokens (${file.validCount} valid, ${file.warningCount} warn, ${file.errorCount} err)`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => handleRemoveFile(file.id)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <footer className="tab-footer">
            <span className="footer-info">
              {files.length > 0
                ? `${summary.fileCount} file(s), ${summary.totalTokens} token(s) parsed`
                : 'Select one or more JSON files to begin'}
            </span>
            <button
              type="button"
              className="btn btn-primary"
              disabled={files.length === 0}
              onClick={() => setStep('preview')}
            >
              Preview Tokens
            </button>
          </footer>
        </div>
      )}

      {(step === 'preview' || step === 'result') && (
        <div className="preview-stage">
          {step === 'result' && conversionResult && (
            <div className="conversion-banner">
              <span className="banner-title">Conversion Complete</span>
              <div className="summary-chips">
                <button
                  type="button"
                  className={`chip ${conversionFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setConversionFilter('all')}
                >
                  All ({conversionResult.summary.totalAttempted})
                </button>
                <button
                  type="button"
                  className={`chip chip-created ${conversionFilter === 'created' ? 'active' : ''}`}
                  onClick={() => setConversionFilter('created')}
                >
                  Created ({conversionResult.summary.createdCount})
                </button>
                <button
                  type="button"
                  className={`chip chip-updated ${conversionFilter === 'updated' ? 'active' : ''}`}
                  onClick={() => setConversionFilter('updated')}
                >
                  Updated ({conversionResult.summary.updatedCount})
                </button>
                <button
                  type="button"
                  className={`chip chip-skipped ${conversionFilter === 'skipped' ? 'active' : ''}`}
                  onClick={() => setConversionFilter('skipped')}
                >
                  Skipped ({conversionResult.summary.skippedCount})
                </button>
                <button
                  type="button"
                  className={`chip chip-failed ${conversionFilter === 'failed' ? 'active' : ''}`}
                  onClick={() => setConversionFilter('failed')}
                >
                  Failed ({conversionResult.summary.failedCount})
                </button>
              </div>
            </div>
          )}

          {step === 'preview' && (
            <>
              <div className="summary-bar">
                <div className="summary-chips">
                  <span className="summary-file-count">{summary.fileCount} file(s)</span>
                  <button
                    type="button"
                    className={`chip ${statusFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('all')}
                  >
                    Total ({summary.totalTokens})
                  </button>
                  <button
                    type="button"
                    className={`chip chip-valid ${statusFilter === 'valid' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('valid')}
                  >
                    Valid ({summary.validCount})
                  </button>
                  <button
                    type="button"
                    className={`chip chip-warning ${statusFilter === 'warning' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('warning')}
                  >
                    Warning ({summary.warningCount})
                  </button>
                  <button
                    type="button"
                    className={`chip chip-error ${statusFilter === 'error' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('error')}
                  >
                    Error ({summary.errorCount})
                  </button>
                </div>
                <div className="summary-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    + Add files
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs ${showMappingConfig ? 'btn-active' : ''}`}
                    onClick={() => setShowMappingConfig(v => !v)}
                  >
                    Mapping Options {showMappingConfig ? '▴' : '▾'}
                  </button>
                </div>
              </div>

              {parsedData.fileResults.some(f => Boolean(f.error)) && (
                <div className="file-errors-banner">
                  {parsedData.fileResults.filter(f => Boolean(f.error)).map(file => (
                    <div key={file.id} className="file-error-item">
                      <strong>{file.name}:</strong> {file.error}
                    </div>
                  ))}
                </div>
              )}

              {showMappingConfig && (
                <div className="mapping-panel">
                  <div className="mapping-row">
                    <label className="field-label">
                      <span>Mapping strategy</span>
                      <select
                        className="input-select"
                        value={mapping.mode}
                        onChange={e => setMapping(prev => ({
                          ...prev,
                          mode: e.target.value as CollectionMappingMode
                        }))}
                      >
                        <option value="collection-per-file">One Collection per file (default)</option>
                        <option value="modes-in-collection">Files as Modes in one Collection</option>
                        <option value="merge-into-collection">Merge all files into one Collection</option>
                      </select>
                    </label>

                    <label className="field-label field-label-sm">
                      <span>rem base (px)</span>
                      <input
                        type="number"
                        className="input-text"
                        min={1}
                        max={64}
                        value={mapping.rootFontSize}
                        onChange={e => setMapping(prev => ({
                          ...prev,
                          rootFontSize: Math.max(1, Number(e.target.value) || 16)
                        }))}
                      />
                    </label>
                  </div>

                  {mapping.mode !== 'collection-per-file' && (
                    <div className="mapping-row">
                      <label className="field-label">
                        <span>Target Collection</span>
                        <input
                          type="text"
                          className="input-text"
                          list="existing-collections-list"
                          value={mapping.targetCollectionName}
                          onChange={e => setMapping(prev => ({
                            ...prev,
                            targetCollectionName: e.target.value
                          }))}
                        />
                        <datalist id="existing-collections-list">
                          {snapshot.collections.map(c => (
                            <option key={c.id} value={c.name} />
                          ))}
                        </datalist>
                      </label>

                      {mapping.mode === 'merge-into-collection' && (
                        <label className="field-label">
                          <span>Target Mode (blank = default)</span>
                          <input
                            type="text"
                            className="input-text"
                            placeholder="Default mode"
                            value={mapping.targetModeName}
                            onChange={e => setMapping(prev => ({
                              ...prev,
                              targetModeName: e.target.value
                            }))}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {mapping.mode === 'collection-per-file' && (
                    <div className="file-mapping-grid">
                      {files.map(file => (
                        <div key={file.id} className="file-mapping-row">
                          <span className="file-mapping-name" title={file.name}>{file.name}</span>
                          <input
                            type="text"
                            className="input-text"
                            aria-label={`Collection name for ${file.name}`}
                            value={mapping.fileCollectionNames[file.id] || deriveDefaultCollectionName(file.name)}
                            onChange={e => setMapping(prev => ({
                              ...prev,
                              fileCollectionNames: {
                                ...prev.fileCollectionNames,
                                [file.id]: e.target.value
                              }
                            }))}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {mapping.mode === 'modes-in-collection' && (
                    <div className="file-mapping-grid">
                      {files.map(file => (
                        <div key={file.id} className="file-mapping-row">
                          <span className="file-mapping-name" title={file.name}>{file.name}</span>
                          <input
                            type="text"
                            className="input-text"
                            aria-label={`Mode name for ${file.name}`}
                            value={mapping.fileModeNames[file.id] || deriveDefaultCollectionName(file.name)}
                            onChange={e => setMapping(prev => ({
                              ...prev,
                              fileModeNames: {
                                ...prev.fileModeNames,
                                [file.id]: e.target.value
                              }
                            }))}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          <div className="toolbar">
            <input
              type="search"
              className="input-search"
              placeholder="Search tokens by name, path, or type..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setExpandedIds(new Set(allGroupIds))}
            >
              Expand all
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setExpandedIds(new Set())}
            >
              Collapse all
            </button>
            {step === 'preview' && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={handleSelectValid}
                >
                  Select valid
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => handleToggleSelect(allFilteredLeafIds, false)}
                >
                  Clear
                </button>
              </>
            )}
          </div>

          <div className="tree-scroll">
            <TokenTree
              nodes={filteredTree}
              selectedIds={selectedIds}
              expandedIds={expandedIds}
              onToggleExpand={handleToggleExpand}
              onToggleSelect={handleToggleSelect}
              showConversionStatus={step === 'result'}
              selectable={step === 'preview'}
              emptyMessage={
                summary.totalTokens === 0
                  ? 'No tokens found in imported files.'
                  : 'No tokens match the current filter.'
              }
            />
          </div>

          <footer className="tab-footer">
            {step === 'preview' ? (
              <>
                <div className="footer-left">
                  <button type="button" className="btn btn-ghost" onClick={handleReset}>
                    Reset
                  </button>
                  <span className="footer-info">
                    {selectedConvertibleCount} of {summary.totalTokens} token(s) selected
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={selectedConvertibleCount === 0 || isConverting}
                  onClick={handleConvert}
                >
                  {isConverting ? 'Converting...' : `Convert ${selectedConvertibleCount} Token(s)`}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onClearConversionResult()
                    setStep('preview')
                  }}
                >
                  Back to Preview
                </button>
                <button type="button" className="btn btn-primary" onClick={handleReset}>
                  Import More Files
                </button>
              </>
            )}
          </footer>
        </div>
      )}
    </div>
  )
}
