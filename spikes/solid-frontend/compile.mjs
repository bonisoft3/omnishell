import { transformSync } from '@babel/core';
import solid from '@solidjs/babel-plugin';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { serialize } from './host.mjs';

// Generation is trusted code. This rejects accidental runtime ownership, not hostile JS.
function authoringBoundary() {
  return { visitor: {
    ImportDeclaration(path) { throw path.buildCodeFrameError('Imports are outside this bounded specimen.'); },
    JSXAttribute(path) {
      const name = path.node.name.name;
      if (typeof name === 'string' && (name.startsWith('on') || name === 'ref')) {
        throw path.buildCodeFrameError('Use declared Omnishell events and statecharts.');
      }
    },
  } };
}
export function compile(source) {
  transformSync(source, { plugins: [authoringBoundary], parserOpts: { plugins: ['jsx'] },
    configFile: false, babelrc: false });
  return transformSync(source, {
    plugins: [[solid, { generate: 'universal', moduleName: './host.mjs' }]],
    configFile: false, babelrc: false,
  }).code;
}
export async function generate() {
  const output = new URL('./players.compiled.mjs', import.meta.url);
  await writeFile(output, compile(await readFile(new URL('./players.jsx', import.meta.url), 'utf8')) + '\n');
  const { default: view } = await import(output.href + `?generation=${Date.now()}`);
  const html = serialize(view);
  await writeFile(new URL('./players.html', import.meta.url), html + '\n');
  return html;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await generate();
