import { useEffect, useMemo, useState } from 'react'
import type { FigmaResolvedType, FigmaVariablesSnapshot, TreeNode } from '@/types'
import {
  buildExportFiles,
  buildFigmaVariableTree,
  collectLeafIds,
  filterTree
} from '@/modules/token'
import { downloadExportFiles, postToPlugin } from '../bridge'
import { TokenTree } from '../components/TokenTree'

type ExportTabProps = {
  snapshot: FigmaVariablesSnapshot
  onRefresh: () => void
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

export function ExportTab({ snapshot, onRefresh }: ExportTabProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<'ALL' | FigmaResolvedType>('ALL')
  const [resolveExternalAliases, setResolveExternalAliases] = useState(false)
  const [activeModeByCollection, setActiveModeByCollection] = useState<Record<string, string>>({})
  const [showJsonPreview, setShowJsonPreview] = useState(false)
  const [previewFileIndex, setPreviewFileIndex] = useState(0)
  const [copied, setCopied] = useState(false)

  const rawTree = useMemo(
    () => buildFigmaVariableTree(snapshot.variables, { groupByCollection: true }),
    [snapshot.variables]
  )

  useEffect(() => {
    setExpandedIds(new Set(collectGroupIds(rawTree)))
    setSelectedIds((prev) => {
      const validIds = new Set(snapshot.variables.map(v => v.id))
      if (prev.size === 0) {
        return validIds
      }
      const next = new Set<string>()
      for (const id of prev) {
        if (validIds.has(id)) next.add(id)
      }
      return next
    })
    setActiveModeByCollection((prev) => {
      const next: Record<string, string> = {}
      for (const col of snapshot.collections) {
        const existingMode = prev[col.id]
        const valid = existingMode && col.modes.some(m => m.modeId === existingMode)
        next[col.id] = valid ? existingMode : col.defaultModeId
      }
      return next
    })
  }, [snapshot, rawTree])

  const filteredTree = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return filterTree(rawTree, (node) => {
      const variable = node.figmaVariable
      if (!variable) return false
      if (typeFilter !== 'ALL' && variable.resolvedType !== typeFilter) {
        return false
      }
      if (!query) return true
      return (
        variable.name.toLowerCase().includes(query) ||
        variable.collectionName.toLowerCase().includes(query) ||
        variable.resolvedType.toLowerCase().includes(query)
      )
    })
  }, [rawTree, searchQuery, typeFilter])

  const exportFiles = useMemo(
    () => buildExportFiles(snapshot, selectedIds, { resolveExternalAliases }),
    [snapshot, selectedIds, resolveExternalAliases]
  )

  useEffect(() => {
    if (previewFileIndex >= exportFiles.length) {
      setPreviewFileIndex(0)
    }
  }, [exportFiles.length, previewFileIndex])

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

  const handleExport = () => {
    if (exportFiles.length === 0) return
    downloadExportFiles(exportFiles)
    const msg = exportFiles.length === 1
      ? `Exported ${exportFiles[0].fileName} (${exportFiles[0].tokenCount} tokens).`
      : `Exported ${exportFiles.length} token files in design-tokens.zip.`
    postToPlugin({ type: 'notify', payload: { message: msg } })
  }

  const handleCopyPreview = async() => {
    const file = exportFiles[previewFileIndex]
    if (!file) return
    try {
      await navigator.clipboard.writeText(file.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard API may be unavailable in restricted iframe contexts
    }
  }

  const allGroupIds = useMemo(() => collectGroupIds(rawTree), [rawTree])
  const allFilteredLeafIds = useMemo(() => filteredTree.flatMap(collectLeafIds), [filteredTree])
  const multiModeCollections = useMemo(
    () => snapshot.collections.filter(c => c.modes.length > 1),
    [snapshot.collections]
  )

  return (
    <div className="tab-layout export-tab">
      <div className="toolbar">
        <input
          type="search"
          className="input-search"
          placeholder="Search variables or collections..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
        <select
          className="input-select"
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value as 'ALL' | FigmaResolvedType)}
          aria-label="Filter by variable type"
        >
          <option value="ALL">All types</option>
          <option value="COLOR">Color</option>
          <option value="FLOAT">Float</option>
          <option value="STRING">String</option>
          <option value="BOOLEAN">Boolean</option>
        </select>
        <button type="button" className="btn btn-ghost btn-xs" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <div className="export-options-bar">
        <label className="checkbox-inline" title="When unchecked, VariableAliases targeting unselected variables remain as {alias} references. When checked, they are flattened to concrete DTCG values.">
          <input
            type="checkbox"
            checked={resolveExternalAliases}
            onChange={e => setResolveExternalAliases(e.target.checked)}
          />
          <span>Resolve external aliases to concrete values</span>
        </label>

        <div className="toolbar-actions">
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
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => handleToggleSelect(allFilteredLeafIds, true)}
          >
            Select all
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => handleToggleSelect(allFilteredLeafIds, false)}
          >
            Clear
          </button>
        </div>
      </div>

      {multiModeCollections.length > 0 && (
        <div className="mode-preview-bar">
          <span className="section-label">Preview Mode:</span>
          {multiModeCollections.map(col => (
            <label key={col.id} className="mode-picker">
              <span>{col.name}</span>
              <select
                className="input-select input-select-xs"
                value={activeModeByCollection[col.id] || col.defaultModeId}
                onChange={e => setActiveModeByCollection(prev => ({
                  ...prev,
                  [col.id]: e.target.value
                }))}
              >
                {col.modes.map(mode => (
                  <option key={mode.modeId} value={mode.modeId}>
                    {mode.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <div className="tree-scroll">
        <TokenTree
          nodes={filteredTree}
          selectedIds={selectedIds}
          expandedIds={expandedIds}
          onToggleExpand={handleToggleExpand}
          onToggleSelect={handleToggleSelect}
          activeModeByCollection={activeModeByCollection}
          emptyMessage={
            snapshot.variables.length === 0
              ? 'No local Figma Variables found in this document.'
              : 'No variables match the current filter.'
          }
        />
      </div>

      {showJsonPreview && exportFiles.length > 0 && (
        <div className="modal-backdrop" onClick={() => setShowJsonPreview(false)}>
          <div className="modal-panel" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-title">DTCG 2025.10 JSON Preview</span>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost btn-xs" onClick={handleCopyPreview}>
                  {copied ? 'Copied!' : 'Copy'}
                </button>
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowJsonPreview(false)}>
                  Close
                </button>
              </div>
            </div>
            <div className="preview-file-tabs">
              {exportFiles.map((file, idx) => (
                <button
                  key={file.fileName}
                  type="button"
                  className={`preview-file-tab ${idx === previewFileIndex ? 'active' : ''}`}
                  onClick={() => setPreviewFileIndex(idx)}
                >
                  {file.fileName} ({file.tokenCount})
                </button>
              ))}
            </div>
            <pre className="json-preview-code">
              {exportFiles[previewFileIndex]?.content || ''}
            </pre>
          </div>
        </div>
      )}

      <footer className="tab-footer">
        <span className="footer-info">
          {selectedIds.size} variable(s) selected ·{' '}
          {exportFiles.length === 0
            ? '0 files'
            : exportFiles.length === 1
              ? exportFiles[0].fileName
              : `${exportFiles.length} files (design-tokens.zip)`}
        </span>
        <div className="footer-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={exportFiles.length === 0}
            onClick={() => setShowJsonPreview(true)}
          >
            Preview JSON
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={exportFiles.length === 0}
            onClick={handleExport}
          >
            {exportFiles.length > 1 ? 'Export ZIP' : 'Export JSON'}
          </button>
        </div>
      </footer>
    </div>
  )
}
