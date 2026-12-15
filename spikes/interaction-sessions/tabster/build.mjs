import {build} from 'esbuild';
await build({entryPoints:['browser.js'],bundle:true,format:'esm',platform:'browser',outfile:'browser.bundle.js',define:{'process.env.NODE_ENV':'"production"'}});
