import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
const result = await build({ entryPoints: ['browser.js'], outfile: 'browser.bundle.js', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, metafile: true });
await writeFile('browser.meta.json', JSON.stringify(result.metafile, null, 2));
const component = await build({ entryPoints: ['combobox.js'], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, write: false });
console.log(JSON.stringify({ componentBytes: component.outputFiles[0].contents.length, componentGzipBytes: gzipSync(component.outputFiles[0].contents).length }));
