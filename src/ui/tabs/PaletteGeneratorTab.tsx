import { useEffect, useMemo, useState } from 'react'
import type { FigmaVariablesSnapshot, PaletteColorItem, PaletteGroupItem, RgbaColor } from '@/types'
import { buildFigmaVariableTree, collectLeafIds } from '@/modules/token'
import { postToPlugin } from '../bridge'
import { TokenTree } from '../components/TokenTree'

type PaletteGeneratorTabProps = {
  snapshot: FigmaVariablesSnapshot
  onRefresh: () => void
}

function collectGroupIds(nodes: ReturnType<typeof buildFigmaVariableTree>): string[] {
  const ids: string[] = []
  const walk = (list: typeof nodes) => {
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

export function PaletteGeneratorTab({ snapshot, onRefresh }: PaletteGeneratorTabProps) {
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>(
    snapshot.collections[0]?.id || ''
  )
  const [selectedModeId, setSelectedModeId] = useState<string>(
    snapshot.collections[0]?.defaultModeId || ''
  )
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  const activeCollection = useMemo(
    () => snapshot.collections.find(c => c.id === selectedCollectionId) || snapshot.collections[0],
    [snapshot.collections, selectedCollectionId]
  )

  useEffect(() => {
    if (activeCollection && activeCollection.id !== selectedCollectionId) {
      setSelectedCollectionId(activeCollection.id)
      setSelectedModeId(activeCollection.defaultModeId)
    }
  }, [activeCollection, selectedCollectionId])

  const colorVariables = useMemo(() => {
    if (!activeCollection) return []
    return snapshot.variables.filter(
      v => v.collectionId === activeCollection.id && v.resolvedType === 'COLOR'
    )
  }, [snapshot.variables, activeCollection])

  const treeNodes = useMemo(
    () => buildFigmaVariableTree(colorVariables, { groupByCollection: false }),
    [colorVariables]
  )

  useEffect(() => {
    setSelectedIds(new Set(colorVariables.map(v => v.id)))
    setExpandedIds(new Set(collectGroupIds(treeNodes)))
  }, [colorVariables, treeNodes])

  const activeModeId = useMemo(() => {
    if (!activeCollection) return ''
    const hasMode = activeCollection.modes.some(m => m.modeId === selectedModeId)
    return hasMode ? selectedModeId : activeCollection.defaultModeId
  }, [activeCollection, selectedModeId])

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

  const handleGenerate = () => {
    const selectedVars = colorVariables.filter(v => selectedIds.has(v.id))
    if (selectedVars.length === 0) return

    const groupMap = new Map<string, PaletteColorItem[]>()
    for (const variable of selectedVars) {
      const rawVal = variable.valuesByMode[activeModeId] || Object.values(variable.valuesByMode)[0]
      let rgba: RgbaColor = { r: 1, g: 1, b: 1, a: 1 }
      if (rawVal?.kind === 'color') {
        rgba = rawVal.value
      } else if (rawVal?.kind === 'alias' && rawVal.resolvedValue?.kind === 'color') {
        rgba = rawVal.resolvedValue.value
      }

      const parts = variable.name.split('/')
      const leafName = parts[parts.length - 1] || variable.name
      const groupKey = parts.length > 1 ? parts.slice(0, -1).join('/') : 'Ungrouped'
      const list = groupMap.get(groupKey) || []
      list.push({ name: leafName, value: rgba })
      groupMap.set(groupKey, list)
    }

    const palettes: PaletteGroupItem[] = Array.from(groupMap.entries()).map(([groupName, items]) => ({
      parent: groupName,
      palettes: items
    }))

    postToPlugin({
      type: 'generate-palettes-on-figma',
      payload: { palettes }
    })
  }

  const allLeafIds = useMemo(() => treeNodes.flatMap(collectLeafIds), [treeNodes])

  return (
    <div className="tab-layout palette-tab">
      <div className="split-pane">
        <aside className="side-list">
          <div className="side-list-header">
            <span className="section-label">Collections</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={onRefresh}>
              Refresh
            </button>
          </div>
          {snapshot.collections.length === 0 ? (
            <div className="empty-hint">No local Variable Collections found.</div>
          ) : (
            <ul className="collection-list">
              {snapshot.collections.map((collection) => {
                const isSelected = activeCollection?.id === collection.id
                const colorCount = snapshot.variables.filter(
                  v => v.collectionId === collection.id && v.resolvedType === 'COLOR'
                ).length
                return (
                  <li key={collection.id}>
                    <button
                      type="button"
                      className={`collection-item ${isSelected ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedCollectionId(collection.id)
                        setSelectedModeId(collection.defaultModeId)
                      }}
                    >
                      <span className="collection-item-name">{collection.name}</span>
                      <span className="tree-count-pill">{colorCount}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </aside>

        <section className="main-pane">
          <div className="toolbar">
            <span className="toolbar-title">
              {activeCollection ? `${activeCollection.name} — Color Variables` : 'Color Variables'}
            </span>
            {activeCollection && activeCollection.modes.length > 1 && (
              <select
                className="input-select"
                value={activeModeId}
                onChange={e => setSelectedModeId(e.target.value)}
                aria-label="Select mode"
              >
                {activeCollection.modes.map(mode => (
                  <option key={mode.modeId} value={mode.modeId}>
                    {mode.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => handleToggleSelect(allLeafIds, selectedIds.size < allLeafIds.length)}
              disabled={allLeafIds.length === 0}
            >
              {selectedIds.size === allLeafIds.length && allLeafIds.length > 0 ? 'Unselect all' : 'Select all'}
            </button>
          </div>

          <div className="tree-scroll">
            <TokenTree
              nodes={treeNodes}
              selectedIds={selectedIds}
              expandedIds={expandedIds}
              onToggleExpand={handleToggleExpand}
              onToggleSelect={handleToggleSelect}
              activeModeByCollection={activeCollection ? { [activeCollection.id]: activeModeId } : undefined}
              emptyMessage="No COLOR variables in this collection."
            />
          </div>
        </section>
      </div>

      <footer className="tab-footer">
        <span className="footer-info">
          {selectedIds.size} color variable(s) selected
        </span>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleGenerate}
          disabled={selectedIds.size === 0}
        >
          Generate Palettes on Canvas
        </button>
      </footer>
    </div>
  )
}
