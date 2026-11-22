// Bundles the renderer into dist/: app.js, app.css, fonts, index.html, mermaid.min.js
import { build } from 'esbuild'
import { cpSync, rmSync } from 'node:fs'
rmSync('dist', { recursive: true, force: true })
await build({
  entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, format: 'iife', outdir: 'dist',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' }, assetNames: 'fonts/[name]-[hash]', logLevel: 'warning',
})
cpSync('src/index.html', 'dist/index.html')
cpSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/mermaid.min.js')
