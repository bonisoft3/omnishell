import http from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map(await Promise.all(['fixture.html', 'browser.bundle.js'].map(async name => [name, await readFile(new URL(name, import.meta.url))])));

export async function startServer() {
  const server = http.createServer((request, response) => {
    const name = request.url === '/' ? 'fixture.html' : request.url?.slice(1);
    const body = files.get(name);
    if (!body) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : 'text/javascript');
    response.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return Object.freeze({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  });
}
