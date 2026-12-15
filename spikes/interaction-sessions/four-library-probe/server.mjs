import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

export async function serve(site) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const file = resolve(site, '.' + (path === '/' ? '/index.html' : path));
    if (!file.startsWith(site + sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const bytes = await readFile(file);
      response.writeHead(200, {
        'content-type': {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.jpg': 'image/jpeg',
          '.webp': 'image/webp',
        }[extname(file)] ?? 'application/octet-stream',
      }).end(bytes);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
