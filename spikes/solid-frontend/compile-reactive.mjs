import { transformSync } from '@babel/core';
import solid from '@solidjs/babel-plugin';
import { readFile, writeFile } from 'node:fs/promises';
for (const name of ['reactive', 'leaf']) {
  const source = await readFile(new URL(`./${name}.jsx`, import.meta.url), 'utf8');
  const { code } = transformSync(source, {
    plugins: [[solid, { generate: 'universal', moduleName: './reactive-host.mjs' }]],
    babelrc: false, configFile: false,
  });
  await writeFile(new URL(`./${name}.compiled.mjs`, import.meta.url), code + '\n');
}
const { build } = await import('esbuild');
await build({
  entryPoints: [new URL('./reactive-entry.mjs', import.meta.url).pathname],
  outfile: new URL('./reactive.bundle.js', import.meta.url).pathname,
  bundle: true, platform: 'browser', format: 'iife', globalName: 'SolidSpike',
  define: { 'process.env.NODE_ENV': '"production"' },
});
