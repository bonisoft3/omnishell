import {build} from 'esbuild';
import {readFile, writeFile, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {scopedStylesheet} from './src/stylesheet.js';
import {controlProfiles} from './src/control-profiles.js';
import {controlAuthoredParts} from './src/authored-parts.js';
import {emitSDKTagCatalog} from './build-tag-catalog.mjs';

if (JSON.stringify(Object.keys(controlAuthoredParts).sort()) !== JSON.stringify(Object.keys(controlProfiles).sort())) throw Error('Every control profile requires reviewed authored parts');

const license = await readFile('THIRD_PARTY_LICENSES.txt', 'utf8');
const upstreamStylesheet = await readFile('node_modules/@ui-sdk/web/browser/web.css', 'utf8');

await rm('ui-sdk', {recursive: true, force: true});

const result = await build({
  entryPoints: {runtime: 'src/runtime.js', 'control-runtime': 'src/control-package.js', ...Object.fromEntries(Object.entries(controlProfiles).map(([family, profile]) => [`ui-sdk/controls/${family}`, (profile.notifications || profile.codecEntry || profile.additionalEntries?.length) ? `sdk-control:${family}` : fileURLToPath(import.meta.resolve(profile.entry))]))},
  plugins: [{name:'selected-control-entries',setup(builder) {
    builder.onResolve({filter:/^sdk-control:/},args=>({path:args.path.slice('sdk-control:'.length),namespace:'selected-control'}));
    builder.onLoad({filter:/.*/,namespace:'selected-control'},args=>{
      const profile=controlProfiles[args.path];
      const sources=[...(profile.codecEntry?[fileURLToPath(new URL(profile.codecEntry,new URL('./src/',import.meta.url)))]:[]),...[profile.entry,...(profile.additionalEntries??[])].map(entry=>fileURLToPath(import.meta.resolve(entry)))];
      const exports = profile.notifications ? 'export {mountNotifications} from "./src/notifications.js";\n' : '';
      return {contents:exports + sources.map(source=>`import ${JSON.stringify(source)};`).join(''),loader:'js',resolveDir:fileURLToPath(new URL('.',import.meta.url))};
    });
  }}],
  outdir: '.',
  chunkNames: 'ui-sdk/chunks/[name]-[hash]',
  splitting: true,
  bundle: true,
  format: 'esm',
  legalComments: 'none',
  metafile: true,
  minify: true,
  platform: 'browser',
  target: 'es2022',
});

for (const source of ['src/authored-parts.js', 'src/tag-catalog.js']) {
  if (result.metafile.inputs[source]) throw Error(`Compiler-only SDK metadata entered the browser bundle: ${source}`);
}

for (const file of ['runtime.js', 'control-runtime.js']) await writeFile(file, `/*\n${license}\n*/\n${await readFile(file, 'utf8')}`);

const packages = new Set(
  Object.keys(result.metafile.inputs).flatMap(path =>
    [...path.matchAll(/node_modules\/(@[^/]+\/[^/]+|[^/]+)\//g)].map(match => match[1]).filter(name => name !== '.pnpm'),
  ),
);
const licensed = new Set(['@ui-sdk/core', '@ui-sdk/web']);
if (JSON.stringify([...packages].sort()) !== JSON.stringify([...licensed].sort())) {
  throw Error(`Third-party license inventory changed: ${[...packages].sort().join(', ')}`);
}

await writeFile('runtime.css', `/*\n${license}\n*/\n${await scopedStylesheet(upstreamStylesheet)}`);

const outputs = result.metafile.outputs;
function closure(entry) {
  const files = new Set();
  function visit(path) {
    if (files.has(path)) return;
    if (!outputs[path]) throw Error(`Missing SDK build output: ${path}`);
    files.add(path);
    for (const dependency of outputs[path].imports) {
      if (dependency.external) throw Error(`External SDK build import: ${dependency.path}`);
      visit(dependency.path);
    }
  }
  visit(entry);
  return [...files].sort();
}
const codecEntries = Object.fromEntries([...new Set(Object.values(controlProfiles).flatMap(profile=>profile.codecEntry?[profile.codecEntry]:[]))].map(entry=>[entry,`ui-sdk/validators/${entry.slice(2)}`]));
for (const [source, destination] of Object.entries(codecEntries)) {
  const result = await new Deno.Command(Deno.execPath(), {
    args: ['bundle', '--frozen', '--platform', 'browser', '--minify', '--external=./control-codecs.js',
      '--output', destination, `src/${source.slice(2)}`],
  }).spawn().status;
  if (!result.success) throw Error(`Failed to bundle SDK validator: ${source}`);
  await writeFile(destination, `/*\n${license}\n*/\n${await readFile(destination, 'utf8')}`);
}
await writeFile('ui-sdk/validators/control-codecs.js', "export {registerControlCodec} from '../../src/control-codecs.js';\n");
const runtimeFiles = closure('runtime.js');
const controlFiles = closure('control-runtime.js');
const manifest = {runtime: runtimeFiles, codecEntries, controls: Object.fromEntries(Object.keys(controlProfiles).map(family => [family, {entry: `ui-sdk/controls/${family}.js`, files: [...new Set([...controlFiles, ...closure(`ui-sdk/controls/${family}.js`)])].sort()}]))};
const selectedCodecs = new Set(Object.values(controlProfiles).flatMap(profile=>profile.codecEntry?[`src/${profile.codecEntry.slice(2)}`]:[]));
for (const [family,assets] of Object.entries(manifest.controls)) {
  const included = new Set(assets.files.flatMap(file=>Object.entries(outputs[file].inputs).filter(([,input])=>input.bytesInOutput>0).map(([name])=>name)));
  for (const codec of selectedCodecs) {
    if (included.has(codec) !== (controlProfiles[family].codecEntry === `./${codec.slice(4)}`)) throw Error(`Control ${family} acquired an incorrect codec closure: ${codec}`);
  }
}
await writeFile('asset-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
await emitSDKTagCatalog(new URL('./sdk-tags.json', import.meta.url));
