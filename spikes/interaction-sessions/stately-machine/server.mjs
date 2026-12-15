import http from 'node:http';
import {readFile} from 'node:fs/promises';

const files = new Map(await Promise.all(['index.html', 'browser.bundle.js'].map(async name => [name, await readFile(new URL(name, import.meta.url))])));
const ses = await readFile(new URL('../../../interpreter/vendor/ses.umd.min.js', import.meta.url));

export async function startServer() {
  const sockets = new Set();
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const body = pathname === '/ses.js' ? ses : files.get(pathname.slice(1));
    if (!body) { response.writeHead(404); response.end('Not found'); return; }
    response.setHeader('Content-Type', pathname.endsWith('.html') || pathname === '/' ? 'text/html' : 'text/javascript');
    response.end(body);
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/index.html`,
    close: () => new Promise((resolve, reject) => {
      for (const socket of sockets) socket.destroy();
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}
