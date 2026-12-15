import { build } from 'esbuild';

await build({
  bundle: true,
  entryPoints: ['browser.js'],
  format: 'esm',
  outfile: 'browser.bundle.js',
  platform: 'browser',
  target: 'es2022',
});
