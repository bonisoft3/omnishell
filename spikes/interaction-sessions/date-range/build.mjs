import {build} from 'esbuild';

await build({
  bundle: true,
  entryPoints: ['client.js'],
  format: 'esm',
  outfile: 'site/app.js',
  platform: 'browser',
  sourcemap: false,
});
