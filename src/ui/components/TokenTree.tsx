import { useEffect, useRef } from 'react'
import type {
  ConcreteTokenValue,
  FigmaVariableSnapshot,
  FigmaVariableValueSnapshot,
  ParsedToken,
  RgbaColor,
  TreeNode
} from '@/types'
import { collectLeafIds, getNodeCheckState, rgbaToHex } from '@/modules/token'

type TriStateCheckboxProps = {
  state: 'checked' | 'unchecked' | 'indeterminate'
  disabled?: boolean
  onChange: () => void
  ariaLabel: string
}

function TriStateCheckbox({ state, disabled, onChange, ariaLabel }: TriStateCheckboxProps) {
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = state === 'indeterminate'
    }
  }, [state])

  return (
    <input
      ref={ref}
      type="checkbox"
      className="tree-checkbox"
      checked={state === 'checked'}
      disabled={disabled}
      onChange={onChange}
      aria-label={ariaLabel}
    />
  )
}

function rgbaToCss(rgba: RgbaColor): string {
  const r = Math.round(rgba.r * 255)
  const g = Math.round(rgba.g * 255)
  const b = Math.round(rgba.b * 255)
  return `rgba(${r}, ${g}, ${b}, ${rgba.a})`
}

function renderConcreteValuePreview(val: ConcreteTokenValue) {
  switch (val.kind) {
    case 'color':
      return (
        <span className="value-preview">
          <span className="color-swatch">
            <span className="color-swatch-fill" style={{ backgroundColor: rgbaToCss(val.rgba) }} />
          </span>
          <span className="value-text">{val.hex}</span>
        </span>
      )
    case 'float': {
      const label = val.unit === 'rem' && val.originalValue !== undefined
        ? `${val.originalValue}rem -> ${val.value}px`
        : val.unit === 'px'
          ? `${val.value}px`
          : String(val.value)
      return <span className="value-text">{label}</span>
    }
    case 'string':
      return <span className="value-text">"{val.value}"</span>
    case 'boolean':
      return <span className="value-text">{val.value ? 'true' : 'false'}</span>
  }
}

function renderParsedTokenValue(token: ParsedToken) {
  const val = token.normalizedValue
  if (val.kind === 'alias') {
    return (
      <span className="value-preview">
        {val.resolvedPreview?.kind === 'color' && (
          <span className="color-swatch">
            <span
              className="color-swatch-fill"
              style={{ backgroundColor: rgbaToCss(val.resolvedPreview.rgba) }}
            />
          </span>
        )}
        <span className="alias-pill" title={`Alias to ${val.targetPath}`}>
          {`{${val.targetPath}}`}
        </span>
      </span>
    )
  }
  if (val.kind === 'unsupported') {
    return <span className="value-text value-muted">unsupported</span>
  }
  return renderConcreteValuePreview(val)
}

function renderFigmaVariableValue(variable: FigmaVariableSnapshot, modeId?: string) {
  const value: FigmaVariableValueSnapshot | undefined =
    (modeId ? variable.valuesByMode[modeId] : undefined) || Object.values(variable.valuesByMode)[0]

  if (!value) {
    return <span className="value-text value-muted">—</span>
  }

  if (value.kind === 'alias') {
    const targetLabel = value.targetVariableName
      ? value.targetVariableName.replace(/\//g, '.')
      : value.targetVariableId
    return (
      <span className="value-preview">
        {value.resolvedValue?.kind === 'color' && (
          <span className="color-swatch">
            <span
              className="color-swatch-fill"
              style={{ backgroundColor: rgbaToCss(value.resolvedValue.value) }}
            />
          </span>
        )}
        <span className="alias-pill" title={`Alias to ${targetLabel}`}>
          {`{${targetLabel}}`}
        </span>
      </span>
    )
  }

  switch (value.kind) {
    case 'color':
      return (
        <span className="value-preview">
          <span className="color-swatch">
            <span className="color-swatch-fill" style={{ backgroundColor: rgbaToCss(value.value) }} />
          </span>
          <span className="value-text">{rgbaToHex(value.value)}</span>
        </span>
      )
    case 'float':
      return <span className="value-text">{Math.round(value.value * 1000) / 1000}</span>
    case 'string':
      return <span className="value-text">"{value.value}"</span>
    case 'boolean':
      return <span className="value-text">{value.value ? 'true' : 'false'}</span>
  }
}

export type TokenTreeProps = {
  nodes: TreeNode[]
  selectedIds: Set<string>
  expandedIds: Set<string>
  onToggleExpand: (nodeId: string) => void
  onToggleSelect: (leafIds: string[], shouldSelect: boolean) => void
  activeModeByCollection?: Record<string, string>
  showConversionStatus?: boolean
  selectable?: boolean
  emptyMessage?: string
}

export function TokenTree({
  nodes,
  selectedIds,
  expandedIds,
  onToggleExpand,
  onToggleSelect,
  activeModeByCollection,
  showConversionStatus = false,
  selectable = true,
  emptyMessage = 'No tokens to display.'
}: TokenTreeProps) {
  if (nodes.length === 0) {
    return <div className="tree-empty">{emptyMessage}</div>
  }

  const renderNode = (node: TreeNode, depth: number) => {
    const paddingLeft = depth * 16 + 8

    if (node.kind === 'group') {
      const isExpanded = expandedIds.has(node.id)
      const checkState = getNodeCheckState(node, selectedIds)
      const leafIds = collectLeafIds(node)

      return (
        <div key={node.id} className="tree-branch">
          <div className="tree-row tree-group-row" style={{ paddingLeft }}>
            <button
              type="button"
              className="tree-chevron"
              onClick={() => onToggleExpand(node.id)}
              aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            >
              {isExpanded ? '▾' : '▸'}
            </button>
            {selectable && (
              <TriStateCheckbox
                state={checkState}
                onChange={() => onToggleSelect(leafIds, checkState !== 'checked')}
                ariaLabel={`Select group ${node.name}`}
              />
            )}
            <span
              className="tree-group-name"
              onClick={() => onToggleExpand(node.id)}
            >
              {node.name}
            </span>
            <span className="tree-count-pill">{node.tokenCount}</span>
            {node.warningCount > 0 && (
              <span className="status-dot status-dot-warning" title={`${node.warningCount} warning(s)`}>
                {node.warningCount}
              </span>
            )}
            {node.errorCount > 0 && (
              <span className="status-dot status-dot-error" title={`${node.errorCount} error(s)`}>
                {node.errorCount}
              </span>
            )}
          </div>
          {isExpanded && (
            <div className="tree-children">
              {node.children.map(child => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      )
    }

    const token = node.token
    const figmaVar = node.figmaVariable
    const isChecked = selectedIds.has(node.id)

    const diagnosticMessages = token
      ? [
        ...token.diagnostics.map(d => `[${d.level}] ${d.message}`),
        ...(token.conversionMessage ? [token.conversionMessage] : [])
      ]
      : []

    const tooltip = diagnosticMessages.length > 0
      ? diagnosticMessages.join('\n')
      : token?.description || figmaVar?.description || node.path

    const badgeType = token ? token.dtcgType : figmaVar?.resolvedType.toLowerCase() || ''

    return (
      <div key={node.id} className="tree-leaf-wrapper">
        <div className="tree-row tree-token-row" style={{ paddingLeft: paddingLeft + 18 }} title={tooltip}>
          {selectable && (
            <TriStateCheckbox
              state={isChecked ? 'checked' : 'unchecked'}
              onChange={() => onToggleSelect([node.id], !isChecked)}
              ariaLabel={`Select token ${node.path}`}
            />
          )}
          <span className="tree-token-name">{node.name}</span>
          {badgeType && <span className={`type-badge type-badge-${badgeType.toLowerCase()}`}>{badgeType}</span>}
          <span className="tree-token-value">
            {token && renderParsedTokenValue(token)}
            {figmaVar && renderFigmaVariableValue(
              figmaVar,
              activeModeByCollection?.[figmaVar.collectionId]
            )}
          </span>
          <span className="tree-row-statuses">
            {token && !showConversionStatus && token.overwriteState && (
              <span className={`badge badge-overwrite-${token.overwriteState}`}>
                {token.overwriteState}
              </span>
            )}
            {token && !showConversionStatus && (
              <span className={`badge badge-status-${token.importStatus}`}>
                {token.importStatus}
              </span>
            )}
            {token && showConversionStatus && token.conversionStatus && (
              <span className={`badge badge-conv-${token.conversionStatus}`}>
                {token.conversionStatus}
              </span>
            )}
            {token && showConversionStatus && !token.conversionStatus && (
              <span className="badge badge-conv-skipped">not selected</span>
            )}
          </span>
        </div>
        {token && diagnosticMessages.length > 0 && (
          <div
            className={`tree-diagnostic tree-diagnostic-${token.conversionStatus === 'failed' || token.importStatus === 'error' ? 'error' : 'warning'}`}
            style={{ paddingLeft: paddingLeft + 40 }}
          >
            {token.conversionMessage || token.diagnostics[0]?.message}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="token-tree" role="tree">
      {nodes.map(node => renderNode(node, 0))}
    </div>
  )
}
