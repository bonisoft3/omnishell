import {pinnedWebVersion} from './parity-catalog.js';

export function buildSDKTagCatalog(manifest, packageJson) {
  if (packageJson.version !== pinnedWebVersion) throw Error(`SDK tag catalog requires @ui-sdk/web ${pinnedWebVersion}`);
  const exports = new Map(Object.entries(packageJson.exports).filter(([, value]) => value.default).map(([key, value]) => [value.default.replace(/^\.\//, ''), `@ui-sdk/web${key.slice(1)}`]));
  const entries = {};
  const seen = new Set();
  for (const module of manifest.modules) {
    const tags = (module.declarations ?? []).filter(declaration => declaration.customElement).map(declaration => declaration.tagName).sort();
    if (!tags.length) continue;
    const entry = exports.get(module.path);
    if (!entry || entries[entry]) throw Error(`SDK tag catalog has an invalid entry: ${module.path}`);
    for (const tag of tags) {
      if (typeof tag !== 'string' || !/^ui-[a-z0-9-]+$/.test(tag) || seen.has(tag)) throw Error(`SDK tag catalog has an invalid tag: ${tag}`);
      seen.add(tag);
    }
    entries[entry] = tags;
  }
  if (!seen.size) throw Error('SDK tag catalog is empty');
  return {version: 1, sdkVersion: pinnedWebVersion, tags: [...seen].sort(), entries: Object.fromEntries(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right)))};
}
