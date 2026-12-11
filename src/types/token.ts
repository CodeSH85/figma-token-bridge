export type RgbaColor = {
  r: number
  g: number
  b: number
  a: number
}

export type FigmaResolvedType = 'COLOR' | 'FLOAT' | 'STRING' | 'BOOLEAN'

export type FigmaVariableScope =
  | 'ALL_SCOPES'
  | 'TEXT_CONTENT'
  | 'CORNER_RADIUS'
  | 'WIDTH_HEIGHT'
  | 'GAP'
  | 'ALL_FILLS'
  | 'FRAME_FILL'
  | 'SHAPE_FILL'
  | 'TEXT_FILL'
  | 'STROKE_COLOR'
  | 'STROKE_FLOAT'
  | 'EFFECT_FLOAT'
  | 'EFFECT_COLOR'
  | 'OPACITY'
  | 'FONT_FAMILY'
  | 'FONT_STYLE'
  | 'FONT_WEIGHT'
  | 'FONT_SIZE'
  | 'LINE_HEIGHT'
  | 'LETTER_SPACING'
  | 'PARAGRAPH_SPACING'
  | 'PARAGRAPH_INDENT'

export type ImportStatus = 'valid' | 'warning' | 'error'

export type ConversionStatus = 'created' | 'updated' | 'skipped' | 'failed'

export type OverwriteState = 'new' | 'overwrite' | 'conflict'

export type TokenDiagnostic = {
  level: 'warning' | 'error'
  code: string
  message: string
}

export type ConcreteTokenValue =
  | { kind: 'color', rgba: RgbaColor, hex: string, colorSpace?: string }
  | { kind: 'float', value: number, unit?: 'px' | 'rem' | 'none', originalValue?: number }
  | { kind: 'string', value: string }
  | { kind: 'boolean', value: boolean }

export type NormalizedTokenValue =
  | ConcreteTokenValue
  | {
    kind: 'alias'
    targetPath: string
    resolvedTargetTokenId?: string
    resolvedTargetVariableId?: string
    resolvedTargetCollectionName?: string
    resolvedTargetFigmaName?: string
    resolvedPreview?: ConcreteTokenValue
  }
  | { kind: 'unsupported', rawValue: unknown }

export type ParsedToken = {
  id: string
  fileId: string
  fileName: string
  path: string
  figmaName: string
  name: string
  groupPath: string[]
  dtcgType: string
  figmaType: FigmaResolvedType | null
  scopes: FigmaVariableScope[]
  rawValue: unknown
  normalizedValue: NormalizedTokenValue
  description?: string
  deprecated?: boolean | string
  extensions?: Record<string, unknown>
  aliasTarget?: string
  isCompositeChild?: boolean
  compositeParentPath?: string
  importStatus: ImportStatus
  diagnostics: TokenDiagnostic[]
  overwriteState?: OverwriteState
  existingVariableId?: string
  existingResolvedType?: FigmaResolvedType
  conversionStatus?: ConversionStatus
  conversionMessage?: string
}

export type ImportedFileInput = {
  id: string
  name: string
  content: string
}

export type ImportedFileResult = {
  id: string
  name: string
  defaultCollectionName: string
  defaultModeName: string
  status: ImportStatus
  error?: string
  tokenCount: number
  validCount: number
  warningCount: number
  errorCount: number
}

export type CollectionMappingMode =
  | 'collection-per-file'
  | 'modes-in-collection'
  | 'merge-into-collection'

export type ImportMappingConfig = {
  mode: CollectionMappingMode
  targetCollectionName: string
  targetModeName: string
  fileCollectionNames: Record<string, string>
  fileModeNames: Record<string, string>
  rootFontSize: number
}

export type ImportSummary = {
  fileCount: number
  totalTokens: number
  validCount: number
  warningCount: number
  errorCount: number
}

export type ConversionSummary = {
  totalAttempted: number
  createdCount: number
  updatedCount: number
  skippedCount: number
  failedCount: number
}

export type TokenConversionResult = {
  tokenId: string
  status: ConversionStatus
  variableId?: string
  message?: string
}

export type FigmaModeSnapshot = {
  modeId: string
  name: string
}

export type ConcreteFigmaValueSnapshot =
  | { kind: 'color', value: RgbaColor }
  | { kind: 'float', value: number }
  | { kind: 'string', value: string }
  | { kind: 'boolean', value: boolean }

export type FigmaVariableValueSnapshot =
  | ConcreteFigmaValueSnapshot
  | {
    kind: 'alias'
    targetVariableId: string
    targetCollectionId?: string
    targetCollectionName?: string
    targetVariableName?: string
    resolvedValue?: ConcreteFigmaValueSnapshot
  }

export type FigmaVariableSnapshot = {
  id: string
  name: string
  collectionId: string
  collectionName: string
  resolvedType: FigmaResolvedType
  description: string
  scopes: FigmaVariableScope[]
  valuesByMode: Record<string, FigmaVariableValueSnapshot>
}

export type FigmaCollectionSnapshot = {
  id: string
  name: string
  defaultModeId: string
  modes: FigmaModeSnapshot[]
  variableIds: string[]
}

export type FigmaVariablesSnapshot = {
  collections: FigmaCollectionSnapshot[]
  variables: FigmaVariableSnapshot[]
}

export type TreeNode = {
  id: string
  name: string
  path: string
  kind: 'group' | 'token'
  children: TreeNode[]
  tokenCount: number
  validCount: number
  warningCount: number
  errorCount: number
  token?: ParsedToken
  figmaVariable?: FigmaVariableSnapshot
}

export type ExportFile = {
  fileName: string
  collectionId: string
  collectionName: string
  modeId: string
  modeName: string
  tokenCount: number
  content: string
}
