import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
const options = { bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, define: { 'process.env.NODE_ENV': '"production"' } };
await build({ ...options, entryPoints: ['browser.js'], outfile: 'browser.bundle.js' });
const component = await build({ ...options, entryPoints: ['react-island.jsx'], write: false });
console.log(JSON.stringify({ componentBytes: component.outputFiles[0].contents.length, componentGzipBytes: gzipSync(component.outputFiles[0].contents).length }));
