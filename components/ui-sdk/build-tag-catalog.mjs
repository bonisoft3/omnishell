import {readFile, writeFile} from 'node:fs/promises';
import {buildSDKTagCatalog} from './src/tag-catalog.js';
import {controlAuthoredParts, packageAuthoredParts} from './src/authored-parts.js';

export async function emitSDKTagCatalog(destination) {
  const [manifest, packageJson] = await Promise.all(['custom-elements.json', 'package.json'].map(async file => JSON.parse(await readFile(new URL(`./node_modules/@ui-sdk/web/${file}`, import.meta.url), 'utf8'))));
  const catalog = {...buildSDKTagCatalog(manifest, packageJson), authoredParts: {controls: controlAuthoredParts, packages: packageAuthoredParts}};
  await writeFile(destination, JSON.stringify(catalog, null, 2) + '\n');
}
