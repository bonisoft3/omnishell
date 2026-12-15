import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await build({
  entryPoints: ['src/main.jsx'],
  bundle: true,
  minify: true,
  sourcemap: true,
  outdir: 'dist',
  entryNames: 'app',
  define: { 'process.env.NODE_ENV': '"production"' },
  jsx: 'automatic',
  loader: { '.woff2': 'dataurl' }
})
await copyFile('index.html', 'dist/index.html')

await copyFile("FONT-LICENSES.txt", "dist/FONT-LICENSES.txt");
