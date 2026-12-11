import type {
  FigmaVariableSnapshot,
  ImportedFileResult,
  ImportStatus,
  ImportSummary,
  ParsedToken,
  TreeNode
} from '@/types'

function createGroupNode(id: string, name: string, path: string): TreeNode {
  return {
    id,
    name,
    path,
    kind: 'group',
    children: [],
    tokenCount: 0,
    validCount: 0,
    warningCount: 0,
    errorCount: 0
  }
}

function rollupCounts(node: TreeNode): void {
  if (node.kind === 'token') {
    node.tokenCount = 1
    if (node.token) {
      node.validCount = node.token.importStatus === 'valid' ? 1 : 0
      node.warningCount = node.token.importStatus === 'warning' ? 1 : 0
      node.errorCount = node.token.importStatus === 'error' ? 1 : 0
    } else {
      node.validCount = 1
      node.warningCount = 0
      node.errorCount = 0
    }
    return
  }

  let tokenCount = 0
  let validCount = 0
  let warningCount = 0
  let errorCount = 0

  for (const child of node.children) {
    rollupCounts(child)
    tokenCount += child.tokenCount
    validCount += child.validCount
    warningCount += child.warningCount
    errorCount += child.errorCount
  }

  node.tokenCount = tokenCount
  node.validCount = validCount
  node.warningCount = warningCount
  node.errorCount = errorCount
}

export function buildImportTree(
  tokens: ParsedToken[],
  options: { groupByFile?: boolean } = {}
): TreeNode[] {
  const groupByFile = options.groupByFile ?? false
  const rootChildren: TreeNode[] = []
  const groupMap = new Map<string, TreeNode>()

  const getOrCreateGroup = (
    parentList: TreeNode[],
    id: string,
    name: string,
    path: string
  ): TreeNode => {
    const existing = groupMap.get(id)
    if (existing) return existing
    const created = createGroupNode(id, name, path)
    groupMap.set(id, created)
    parentList.push(created)
    return created
  }

  for (const token of tokens) {
    let currentList = rootChildren
    let currentPrefix = ''

    if (groupByFile) {
      const fileGroupId = `file::${token.fileId}`
      const fileGroup = getOrCreateGroup(currentList, fileGroupId, token.fileName, token.fileName)
      currentList = fileGroup.children
      currentPrefix = `${fileGroupId}/`
    }

    const segments = token.path.split('.')
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]
      const segPath = segments.slice(0, i + 1).join('.')
      const groupId = `${currentPrefix}group::${segPath}`
      const groupNode = getOrCreateGroup(currentList, groupId, seg, segPath)
      currentList = groupNode.children
    }

    currentList.push({
      id: token.id,
      name: token.name,
      path: token.path,
      kind: 'token',
      children: [],
      tokenCount: 1,
      validCount: token.importStatus === 'valid' ? 1 : 0,
      warningCount: token.importStatus === 'warning' ? 1 : 0,
      errorCount: token.importStatus === 'error' ? 1 : 0,
      token
    })
  }

  for (const root of rootChildren) {
    rollupCounts(root)
  }

  return rootChildren
}

export function buildFigmaVariableTree(
  variables: FigmaVariableSnapshot[],
  options: { groupByCollection?: boolean } = {}
): TreeNode[] {
  const groupByCollection = options.groupByCollection ?? true
  const rootChildren: TreeNode[] = []
  const groupMap = new Map<string, TreeNode>()

  const getOrCreateGroup = (
    parentList: TreeNode[],
    id: string,
    name: string,
    path: string
  ): TreeNode => {
    const existing = groupMap.get(id)
    if (existing) return existing
    const created = createGroupNode(id, name, path)
    groupMap.set(id, created)
    parentList.push(created)
    return created
  }

  for (const variable of variables) {
    let currentList = rootChildren
    let currentPrefix = ''

    if (groupByCollection) {
      const colGroupId = `col::${variable.collectionId}`
      const colGroup = getOrCreateGroup(currentList, colGroupId, variable.collectionName, variable.collectionName)
      currentList = colGroup.children
      currentPrefix = `${colGroupId}/`
    }

    const segments = variable.name.split('/')
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]
      const segPath = segments.slice(0, i + 1).join('/')
      const groupId = `${currentPrefix}group::${segPath}`
      const groupNode = getOrCreateGroup(currentList, groupId, seg, segPath)
      currentList = groupNode.children
    }

    const leafName = segments[segments.length - 1] || variable.name
    currentList.push({
      id: variable.id,
      name: leafName,
      path: variable.name,
      kind: 'token',
      children: [],
      tokenCount: 1,
      validCount: 1,
      warningCount: 0,
      errorCount: 0,
      figmaVariable: variable
    })
  }

  for (const root of rootChildren) {
    rollupCounts(root)
  }

  return rootChildren
}

export function filterTree(
  nodes: TreeNode[],
  predicate: (node: TreeNode) => boolean
): TreeNode[] {
  const result: TreeNode[] = []

  for (const node of nodes) {
    if (node.kind === 'token') {
      if (predicate(node)) {
        result.push(node)
      }
      continue
    }

    const filteredChildren = filterTree(node.children, predicate)
    if (filteredChildren.length > 0) {
      const clone: TreeNode = {
        ...node,
        children: filteredChildren
      }
      rollupCounts(clone)
      result.push(clone)
    }
  }

  return result
}

export function filterImportTree(
  nodes: TreeNode[],
  searchQuery: string,
  statusFilter: 'all' | ImportStatus
): TreeNode[] {
  const query = searchQuery.trim().toLowerCase()
  return filterTree(nodes, (node) => {
    const token = node.token
    if (!token) return false
    if (statusFilter !== 'all' && token.importStatus !== statusFilter) {
      return false
    }
    if (!query) return true
    return (
      token.path.toLowerCase().includes(query) ||
      token.name.toLowerCase().includes(query) ||
      token.dtcgType.toLowerCase().includes(query) ||
      token.fileName.toLowerCase().includes(query)
    )
  })
}

export function collectLeafIds(node: TreeNode): string[] {
  if (node.kind === 'token') return [node.id]
  const ids: string[] = []
  for (const child of node.children) {
    ids.push(...collectLeafIds(child))
  }
  return ids
}

export function getNodeCheckState(
  node: TreeNode,
  selectedIds: Set<string>
): 'checked' | 'unchecked' | 'indeterminate' {
  if (node.kind === 'token') {
    return selectedIds.has(node.id) ? 'checked' : 'unchecked'
  }
  const leaves = collectLeafIds(node)
  if (leaves.length === 0) return 'unchecked'
  let checkedCount = 0
  for (const id of leaves) {
    if (selectedIds.has(id)) checkedCount++
  }
  if (checkedCount === 0) return 'unchecked'
  if (checkedCount === leaves.length) return 'checked'
  return 'indeterminate'
}

export function computeImportSummary(
  files: ImportedFileResult[],
  tokens: ParsedToken[]
): ImportSummary {
  let validCount = 0
  let warningCount = 0
  let errorCount = 0

  for (const token of tokens) {
    if (token.importStatus === 'valid') validCount++
    else if (token.importStatus === 'warning') warningCount++
    else errorCount++
  }

  return {
    fileCount: files.length,
    totalTokens: tokens.length,
    validCount,
    warningCount,
    errorCount
  }
}
