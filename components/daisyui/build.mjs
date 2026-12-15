import {readFile, writeFile} from 'node:fs/promises';

const vendor = new URL('./node_modules/daisyui/', import.meta.url);
const read = path => readFile(new URL(path, vendor), 'utf8');
const theme = await read('theme/light.css');
const selector = ':root,:root:has(input.theme-controller[value=light]:checked),[data-theme="light"]';
if (!theme.startsWith(selector + ' {')) throw Error('Unexpected daisyUI light theme selector');
const chunks = await read('chunks.css');
const paths = Array.from(chunks.matchAll(/^@import url\(([^)]+)\);$/gm), match => match[1]);
const scoped = paths.filter(path => path.startsWith('components/') || path.startsWith('utilities/') ||
  path === 'base/properties.css' || path === 'base/svg.css');
if (scoped.filter(path => path.startsWith('components/')).length !== 61) throw Error('Unexpected daisyUI component manifest');
const parts = await Promise.all(scoped.map(read));
// @scope confines selectors. Keyframe names and registered custom properties need private names.
const css = parts.join('\n').replaceAll(':root', ':scope')
  .replace(/--(radialprogress|aura-angle)\b/g, '--pronto-daisyui-$1');
const animations = new Set(Array.from(css.matchAll(/@keyframes ([\w-]+)/g), match => match[1]));
const named = css.replace(/@keyframes [\w-]+|animation(?:-name)?:[^;{}]+/g, declaration =>
  declaration.replace(/[\w-]+/g, word => animations.has(word) ? 'pronto-daisyui-' + word : word));
await writeFile(new URL('./screen.css', import.meta.url), theme.replace(selector, ':scope') + '\n' + named);
await writeFile(new URL('./LICENSE', import.meta.url), await read('LICENSE'));
