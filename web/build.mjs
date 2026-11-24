// Bundles the renderer into dist/: app.js, app.css, fonts, index.html, mermaid.min.js
import { build } from 'esbuild'
import { cpSync, rmSync, readFileSync, readdirSync } from 'node:fs'
rmSync('dist', { recursive: true, force: true })
await build({
  entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, format: 'iife', outdir: 'dist',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' }, assetNames: 'fonts/[name]-[hash]', logLevel: 'warning',
})
cpSync('src/index.html', 'dist/index.html')
cpSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/mermaid.min.js')

// Every t('…') key needs an English entry, or the English interface would show Italian there.
const { EN } = await import('data:text/javascript,' + encodeURIComponent(readFileSync('src/i18n.js', 'utf8')))
for (const f of readdirSync('src').filter(f => f.endsWith('.js')))
  for (const [, , k] of readFileSync('src/' + f, 'utf8').matchAll(/\bt\((['"])((?:\\.|(?!\1).)*)\1/g))
    if (!(k.replace(/\\(.)/g, '$1') in EN)) console.warn(`i18n: no English for '${k}' in ${f}`)
