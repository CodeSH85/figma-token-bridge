# Token Bridge (`figma-token-bridge`)

A Figma plugin for importing and exporting design tokens using the W3C Design Tokens Community Group (DTCG) 2025.10 specification, with full support for Figma Variables and a built-in Palette Generator.

## Features

- **DTCG 2025.10 Support**: Parses and exports `$value`, group-inherited `$type`, `$description`, `$deprecated`, `$extensions`, `$root`, `$extends`, `$ref`, and `{group.token}` aliases.
- **Multiple Token Types**:
  - `color` (sRGB, Display P3, OKLCH, HSL, Lab, LCH, and other CSS Color 4 spaces converted to Figma sRGB `RGBA` with gamut-clamp warnings, plus legacy hex fallback).
  - `dimension` and `spacing` (`px` and `rem` with configurable root font size).
  - `typography` (expanded into scoped child Figma Variables: `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`).
  - `fontFamily`, `fontWeight`, `number`, `string`, and `boolean`.
- **Import -> Preview -> Convert**:
  - Multi-file JSON drag-and-drop and file picker with isolated error handling.
  - Interactive hierarchical token tree showing name, type, value preview, `new` / `overwrite` / `conflict` badges, and validation status.
  - Configurable Collection and Mode mapping (one Collection per file, files as Modes in one Collection, or merge into one Collection).
  - Two-pass conversion with in-place variable overwrite, strict type-mismatch protection, cross-file alias binding, and partial-success reporting.
- **Export**:
  - Select local Variable Collections, groups, or individual variables in a tri-state tree.
  - Automatically infers DTCG `$type` from Figma `VariableScope` and preserves `{alias}` references (with an option to resolve external aliases to concrete values).
  - Downloads a single `.tokens.json` file or a `.zip` archive when exporting multiple Collections/Modes.
- **Palette Generator**:
  - Generates color swatch rectangles on the Figma canvas from selected `COLOR` variables.

## Development

```bash
pnpm install
pnpm run tsc:build
pnpm run lint
pnpm test
pnpm run esbuild:build
```

For development with automatic rebuilds:

```bash
pnpm run esbuild:watch
```

## Loading in Figma Desktop

1. Run `pnpm run esbuild:build` to generate `dist/code.js` and `dist/ui.html`.
2. In Figma Desktop, open **Plugins -> Development -> Import plugin from manifest...**.
3. Select `manifest.json` from this repository.
