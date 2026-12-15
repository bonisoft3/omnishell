import {readFile, writeFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const source = await readFile(new URL('./country.jsx', import.meta.url), 'utf8');
const compiled = await transform(source, {loader: 'jsx', jsxFactory: 'describe', format: 'iife', globalName: 'Authored', target: 'es2022'});
await writeFile(new URL('./compiled.js', import.meta.url), `export default ${JSON.stringify(compiled.code)};\n`);
