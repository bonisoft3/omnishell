import {readFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('asset-manifest.json', root)));
const names = new Set(['runtime.css', ...manifest.runtime, ...Object.values(manifest.controls).flatMap(control => control.files)]);
const assets = new Map(await Promise.all([...names].map(async file => [`/${file}`, await readFile(new URL(file, root))])));

export function serveSDKAsset(request, response) {
  const asset = assets.get(request.url);
  if (!asset) return false;
  response.writeHead(200, {'content-type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript'});
  response.end(asset);
  return true;
}
