import type {
  ConversionSummary,
  FigmaResolvedType,
  FigmaVariablesSnapshot,
  FigmaVariableScope,
  ImportMappingConfig,
  NormalizedTokenValue,
  RgbaColor,
  TokenConversionResult
} from './token'

export type ConvertTokenPayload = {
  tokenId: string
  fileId: string
  path: string
  figmaName: string
  targetCollectionName: string
  targetModeName: string
  figmaType: FigmaResolvedType | null
  scopes: FigmaVariableScope[]
  description?: string
  normalizedValue: NormalizedTokenValue
  aliasTarget?: string
  importStatus: 'valid' | 'warning' | 'error'
  skipReason?: string
}

export type PaletteColorItem = {
  name: string
  value: RgbaColor
}

export type PaletteGroupItem = {
  parent?: string
  group?: Array<{ name: string, palettes: PaletteColorItem[] }>
  palettes?: PaletteColorItem[]
}

export type UiToPluginMessage =
  | { type: 'get-variables-snapshot' }
  | {
    type: 'convert-tokens'
    payload: {
      tokens: ConvertTokenPayload[]
      mapping: ImportMappingConfig
    }
  }
  | {
    type: 'generate-palettes-on-figma'
    payload: {
      palettes: PaletteGroupItem[]
    }
  }
  | {
    type: 'notify'
    payload: {
      message: string
      error?: boolean
    }
  }

export type PluginToUiMessage =
  | {
    type: 'variables-snapshot'
    payload: FigmaVariablesSnapshot
  }
  | {
    type: 'conversion-result'
    payload: {
      results: TokenConversionResult[]
      summary: ConversionSummary
      snapshot: FigmaVariablesSnapshot
    }
  }
  | {
    type: 'error'
    payload: {
      message: string
    }
  }
