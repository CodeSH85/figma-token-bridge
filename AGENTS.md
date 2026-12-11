# AGENTS.md

This file provides repository-specific guidance for coding agents working on this Figma plugin.

## Project Overview

This repository (`figma-token-bridge`, plugin display name **Token Bridge**) is a Figma Design Token Import and Export plugin that also preserves the legacy Palette Generator as a secondary tab.
The plugin has three top-level tabs: **Import**, **Export**, and **Palette Generator**.
The Import workflow parses W3C Design Tokens Community Group (DTCG) 2025.10 JSON files, displays tokens in an interactive hierarchical tree with validation status and overwrite indicators, and converts valid selected tokens into Figma Variables with partial-success support.
The Export workflow displays local Figma Variable Collections, Modes, and Variables in a selectable tree and exports selected variables back to DTCG 2025.10 JSON files (single `.tokens.json` or `.zip` bundle).

## Tech Stack and Structure

- Runtime: Figma Plugin API (`@figma/plugin-typings`, `documentAccess: "dynamic-page"`, `networkAccess.allowedDomains: ["none"]`).
- Language: TypeScript (`strict: true`, `jsx: "react-jsx"`, path alias `@/*` -> `src/*`).
- UI Framework: React (`react`, `react-dom`) rendered inside the Figma plugin UI iframe (`src/ui.tsx`), styled with SCSS (`src/styles/style.scss`) using Figma theme CSS variables (`--figma-color-*`).
- Package manager: `pnpm` (see `packageManager` in `package.json`).
- Bundler: Custom `esbuild` script (`scripts/build.js`) with `sass` (`scripts/compileSass.js`).
- Linter: ESLint 9 flat config (`eslint.config.js`) with `@stylistic/eslint-plugin` and `typescript-eslint`.
- Test runner: Vitest (`pnpm test`) for unit testing pure token engine modules.

### Key Paths

- `manifest.json`: Figma plugin manifest targeting `dist/code.js` and `dist/ui.html`.
- `src/main.ts`: Figma plugin sandbox entry point with access to the `figma` global API.
- `src/ui.tsx`: React UI iframe entry point mounted into `src/index.html`.
- `src/index.html`: Base HTML template injected with compiled CSS and `ui.js` during build.
- `src/styles/style.scss`: Plugin styles using Figma theme CSS variables (`--figma-color-*`).
- `src/modules/token/`: Pure DTCG 2025.10 parsing, validation, color/unit conversion, cross-file alias resolution, tree construction, and DTCG serialization logic (zero Figma or DOM globals).
- `src/modules/color-palette/`: Preserved legacy color palette generator logic for the **Palette Generator** tab.
- `src/figma/`: Figma Variables reading, matching, in-place overwrite, alias binding, and legacy palette canvas rendering adapters.
- `src/ui/`: React components including tab navigation, the shared hierarchical `TokenTree`, `ImportTab` (Import -> Preview -> Convert), `ExportTab`, and `PaletteGeneratorTab`.
- `src/types/`: Shared TypeScript types for DTCG 2025.10 AST, normalized token IR, import/conversion states, and discriminated-union `postMessage` contracts.
- `src/utils/`: Pure utilities (`helper.ts`, `message.ts`, lightweight ZIP packaging helper for multi-file exports).

## Build, Lint, and Test Commands

- Install dependencies: `pnpm install`
- Typecheck: `pnpm run tsc:build`
- Build plugin bundle (`dist/code.js` and `dist/ui.html`): `pnpm run esbuild:build`
- Watch mode: `pnpm run esbuild:watch`
- Lint: `pnpm exec eslint .`
- Unit tests: `pnpm test`

Always run typecheck, lint, unit tests, and build after making code changes.

## Architecture Rules

- Keep strict separation between the Figma sandbox (`src/main.ts`, `src/figma/`) and the React UI iframe (`src/ui.tsx`, `src/ui/`).
- Never construct or mutate DOM elements from `src/main.ts`; communicate exclusively through typed discriminated-union message payloads defined in `src/types/`.
- Keep `src/modules/token/` pure TypeScript with zero `figma`, `window`, `document`, or React dependencies so all parsing, validation, conversion, and export logic is directly unit-testable.
- Use async Figma Variable APIs (`getLocalVariableCollectionsAsync`, `getLocalVariablesAsync`, `getVariableByIdAsync`) because `manifest.json` sets `"documentAccess": "dynamic-page"`.
- Do not add external network requests; `manifest.json` restricts `networkAccess.allowedDomains` to `["none"]`.

## DTCG 2025.10 Specification Requirements

- Parse and emit DTCG 2025.10 JSON using `$`-prefixed metadata properties (`$value`, `$type`, `$description`, `$deprecated`, `$extensions`).
- Support group-level `$type` inheritance down the token tree, with token-level `$type` overriding inherited types.
- Support `$root` tokens inside groups, curly-brace aliases (`{group.token}`), `$extends`, and JSON Pointer `$ref` where applicable.
- Support multiple token types and mappings to Figma Variables:
  - `color`: Parse DTCG 2025.10 Color Module objects (`{ colorSpace, components, alpha?, hex? }`) across CSS Color 4 spaces (`srgb`, `display-p3`, `oklch`, `hsl`, `lab`, `lch`, etc.) and accurately convert them to Figma sRGB `RGBA` (`0..1`), gamut-clamping out-of-gamut colors with a non-blocking `warning`; also accept legacy hex strings as a fallback.
  - `dimension` (and spacing/sizing/radius tokens): Parse `{ value, unit }` objects (`px` and `rem`, converting `rem` via a configurable root font size defaulting to `16px` with a non-blocking `warning`) into Figma `FLOAT` variables with inferred `VariableScope`.
  - `typography` (composite): Expand into scoped Figma child variables (`fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`) with matching `VariableScope`.
  - Unsupported composite types (`shadow`, `border`, `gradient`, `transition`, `strokeStyle`): Skip with a clear `warning` without failing other tokens.
  - `fontFamily`, `fontWeight`, `number`, and auxiliary `string`/`boolean` tokens: Map to `STRING`, `FLOAT`, or `BOOLEAN` Figma variables.

## Functional Workflow Requirements

### Shared Hierarchical Tree Display

- Render imported tokens and local Figma Variables in a reusable collapsible React tree matching dot/slash path segments.
- Display each token's name, resolved `$type` badge, value/swatch preview, overwrite indicator (`new` vs `overwrite` in Preview), and import or conversion status badge with tooltip details.
- Provide tri-state checkboxes on group nodes and leaf nodes for selection.

### Import Workflow (Import -> Preview -> Convert)

- **Import**: Accept multiple `.json` / `.tokens.json` files via file picker or drag-and-drop; malformed files report file-level errors without blocking valid files.
- **Collection and Mode Mapping**: Default to one Figma Variable Collection per imported file (named after the filename), and allow configuring mapping in Preview to either map files as Modes of a single target Collection or merge files into an existing Collection.
- **Alias Resolution**: Resolve `{group.token}` aliases across all imported files first, then fall back to matching existing Figma Variables by path; mark unresolved or circular aliases as `error` without blocking other valid tokens.
- **Preview**:
  - Show summary counts (files, total, valid, warning, error).
  - Provide status filters (`all`, `valid`, `warning`, `error`), search, tri-state selection checkboxes (pre-selecting `valid` and `warning` tokens), and `new` vs `overwrite` badges computed against existing local Figma Variables.
- **Convert**:
  - Use a two-pass strategy: Pass 1 creates or updates concrete variables in-place; Pass 2 resolves and binds `VariableAlias` references.
  - Match existing variables by target collection and slash-delimited variable name: overwrite in-place when `resolvedType` matches (preserving Variable ID and existing bindings), and mark as `failed` with a clear type-mismatch reason when `resolvedType` differs.
  - Allow partial success so invalid or failed tokens never block valid tokens from converting.
  - Update the same tree after conversion to display per-token conversion state (`created`, `updated`, `skipped`, `failed`) alongside aggregate conversion counts.

### Export Workflow

- Load local Figma Variable Collections, Modes, and Variables into the selectable tree view with tri-state checkboxes.
- Infer DTCG `$type` for `FLOAT` variables from Figma `VariableScope` (`dimension` with `{ value, unit: "px" }` for spacing/gap/radius/width/height/fontSize/letterSpacing/etc., `fontWeight` for `FONT_WEIGHT`, `number` otherwise).
- Export `COLOR` variables as DTCG 2025.10 structured color objects (`{ colorSpace: "srgb", components: [r, g, b], alpha, hex }`), preserving `$description`.
- Preserve `{alias}` references for `VariableAlias` values even when the target variable is outside the current selection, and provide an optional UI toggle to resolve external aliases into concrete values.
- Generate one DTCG 2025.10 JSON file per Collection/Mode (`<collection>.<mode>.tokens.json`, or `<collection>.tokens.json` for single-mode collections).
- Download a single `.tokens.json` file when one file is generated, or a `.zip` archive when multiple files are generated.

### Palette Generator Tab

- Preserve the existing color palette canvas generator (`generatePalettesOnFigma`) as a third tab (`Palette Generator`) communicating via typed `postMessage` contracts rather than legacy `create-element` messages.

## Coding Conventions

- Follow `eslint.config.js` strictly: single quotes, no semicolons, no trailing commas, no space before function parentheses, strict object key spacing, and a trailing newline at EOF.
- Avoid `any` in new and modified code; prefer `unknown` with explicit type guards.
- Do not modify `manifest.json` plugin `id` or unrelated configuration files without explicit approval.
- Keep edits minimal, modular, and focused on the current task.
