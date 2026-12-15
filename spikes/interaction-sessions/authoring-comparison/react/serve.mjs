import './build.mjs'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const routes = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
  '/app.js.map': ['app.js.map', 'application/json'],
  '/app.css.map': ['app.css.map', 'application/json']
}
const files = Object.fromEntries(
  await Promise.all(
    Object.entries(routes).map(async ([url, [file, type]]) => [
      url,
      { body: await readFile(new URL(`./dist/${file}`, import.meta.url)), type }
    ])
  )
)
createServer((req, res) => {
  const file = files[new URL(req.url, 'http://localhost').pathname]
  if (!file) {
    res.writeHead(404)
    res.end('Not found')
    return
  }
  res.writeHead(200, { 'Content-Type': file.type })
  res.end(file.body)
}).listen(4313, '127.0.0.1', () => console.log('AFTERHOURS is running at http://127.0.0.1:4313'))
