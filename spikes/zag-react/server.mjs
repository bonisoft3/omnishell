import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { renderDocument } from '../../interpreter/document.js';
import { controlProperties } from '../../server/linkedom-controls.ts';
import '../../interpreter/vendor/ses.umd.min.js';
import { fixtureStore, route } from '../zag-interaction/fixture.js';
const files = new Map(await Promise.all(['screen.html', 'screen.css', 'commit-choice.js', 'browser.bundle.js'].map(async name => [name, await readFile(new URL(name === 'commit-choice.js' ? '../zag-interaction/commit-choice.js' : name, import.meta.url), 'utf8')])));
for (const name of ['deferred-boot.js', 'early-gestures.js', 'script-url.js']) files.set(`omnishell/interpreter/${name}`, await readFile(new URL(`../../interpreter/${name}`, import.meta.url), 'utf8'));
const vendor = await readFile(new URL('../../interpreter/vendor/ses.umd.min.js', import.meta.url), 'utf8');
globalThis.fetch = async input => {
  const name = new URL(String(input)).pathname.slice(1);
  if (!files.has(name)) throw new Error(`Unexpected SSR fetch ${name}`);
  return new Response(files.get(name));
};
const lifecycle = new EventTarget();
globalThis.addEventListener = lifecycle.addEventListener.bind(lifecycle);
globalThis.removeEventListener = lifecycle.removeEventListener.bind(lifecycle);
controlProperties(parseHTML('').document);
const rendered = await renderDocument({
  entry: '<!doctype html><html><head><meta charset="utf-8"><title>Zag interaction</title></head><body><main id="app"></main><script src="/ses.js"></script><script type="module" src="/browser.bundle.js"></script></body></html>',
  parse: text => parseHTML(text).document,
  cfg: { app: 'jobs', routes: [route], tables: ['job'] },
  appBase: new URL('http://localhost/'), route, store: fixtureStore(), messages: {}, rows: true, origin: 'http://localhost', here: '/',
  rowPresentation: { owns: node => node.getAttribute?.('data-presentation-leaf') === 'zag-combobox', create: () => undefined },
});
rendered.handle.stop();
export const ssrHtml = rendered.html;
export async function startServer() {
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const body = pathname === '/' ? ssrHtml : pathname === '/ses.js' ? vendor : files.get(pathname.slice(1));
    if (body === undefined) { response.writeHead(404); response.end('Not found'); return; }
    response.setHeader('Content-Type', pathname === '/' ? 'text/html' : pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}
