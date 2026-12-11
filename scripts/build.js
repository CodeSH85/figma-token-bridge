import * as esbuild from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileSass } from './compileSass.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const outDir = path.resolve(__dirname, '../dist')
const scssFilePath = path.resolve(__dirname, '../src/styles/style.scss')
const uiEntryPoint = fs.existsSync(path.resolve(__dirname, '../src/ui.tsx'))
  ? './src/ui.tsx'
  : './src/ui.ts'

const isWatchMode = process.argv.includes('--watch')

function injectCodeAssets(html, css, js) {
  const safeCss = css.replace(/<\/style/gi, '<\\/style')
  const safeJs = js.replace(/<\/script/gi, '<\\/script')
  return html
    .replace('</head>', () => `<style>${safeCss}</style></head>`)
    .replace('</body>', () => `<script>${safeJs}</script></body>`)
}

const figmaBundlePlugin = {
  name: 'figma-bundle-output',
  setup(build) {
    build.onEnd(async(result) => {
      if (result.errors.length > 0 || !result.outputFiles) {
        return
      }
      const code = result.outputFiles.find(f => f.path.endsWith('main.js'))?.text || ''
      const ui = result.outputFiles.find(f => f.path.endsWith('ui.js'))?.text || ''
      const html = result.outputFiles.find(f => f.path.endsWith('.html'))?.text || ''
      const css = await compileSass(scssFilePath)
      const finalHtml = injectCodeAssets(html, css, ui)

      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(path.join(outDir, 'ui.html'), finalHtml)
      fs.writeFileSync(path.join(outDir, 'code.js'), code)
      console.log('✅ Build complete!')
    })
  }
}

const buildOptions = {
  entryPoints: [
    './src/main.ts',
    uiEntryPoint,
    './src/index.html'
  ],
  outdir: './dist',
  alias: {
    '@': path.resolve(__dirname, '../src')
  },
  jsx: 'automatic',
  minify: !isWatchMode,
  bundle: true,
  treeShaking: true,
  assetNames: 'assets/[name]',
  loader: {
    '.html': 'file'
  },
  target: 'es2018',
  write: false,
  external: [],
  plugins: [figmaBundlePlugin]
}

async function run() {
  try {
    if (isWatchMode) {
      const ctx = await esbuild.context(buildOptions)
      await ctx.watch()
      console.log('👀 Watching for changes...')
    } else {
      await esbuild.build(buildOptions)
    }
  } catch(err) {
    console.error('❌ Build failed:', err)
    process.exit(1)
  }
}

run()
