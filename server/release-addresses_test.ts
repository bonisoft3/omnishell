/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import assert from 'node:assert/strict'
import * as path from 'node:path'
import { parseHTML } from 'npm:linkedom@0.18.15'
import { addressRelease, parseIceServers } from './release-addresses.ts'
import { loadShell } from '../load-shell.ts'
import { compileCatalog } from '../interpreter/vendor/messages.js'

const cfg = { routes: [{ path: '/regras', nav: { label: 'Regras' }, files: { html: 'shell/screens/regras.html', css: 'shell/screens/regras.css' } }] }
const files: Record<string, string> = {
  'shell/index.html': '<html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="./boot.js"></script></body></html>',
  // A document prerendered at generate: it boots after first paint.
  'regras/index.html': `<!-- generated -->\n{{- $o := placeholder "http.vars.origin" -}}\n<!doctype html>\n<html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="/omnishell/interpreter/deferred-boot.js" data-pronto-boot="./boot.js" data-pronto-preloads='[{"rel":"modulepreload","href":"/omnishell/interpreter/shell.js"},{"rel":"preload","as":"fetch","href":"/shell/screens/regras.html"}]'></script></body></html>`,
  'docs/journal.html': '<html><body><h1>Journal</h1></body></html>',
  'shell/boot.js': 'import "/omnishell/interpreter/shell.js";',
  'shell/shell.css': 'body {}',
  'shell/shell.json': JSON.stringify(cfg),
  'shell/screens/regras.html': '<h1>Regras</h1>',
  'shell/screens/regras.css': 'h1 {}',
  'omnishell/interpreter/shell.js': 'export const shell = true;',
  'omnishell/interpreter/deferred-boot.js': 'export {};',
  'shell/units/pay/index.html': '<!doctype html><html><body><script type="module" src="./unit.js"></script></body></html>',
  'offline-first-sw.js': 'self.addEventListener("fetch", () => {});',
}

async function tree() {
  const out = await Deno.makeTempDir({ prefix: 'release-addresses-' })
  for (const [name, body] of Object.entries(files)) {
    await Deno.mkdir(path.dirname(path.join(out, name)), { recursive: true })
    await Deno.writeTextFile(path.join(out, name), body)
  }
  return out
}

Deno.test('release catalogues preserve ICU literals and arguments without runtime parsing', async () => {
  const out = await tree()
  try {
    await Deno.writeTextFile(path.join(out, 'shell/shell.json'), JSON.stringify({ ...cfg, i18n: { locales: { en: {} } } }))
    await Deno.mkdir(path.join(out, 'messages'))
    await Deno.writeTextFile(path.join(out, 'messages/en.json'), JSON.stringify({
      quote: "Don''''t", binding: 'Hello {name}', plural: '{n, plural, one {# item} other {# items}}',
      literal: 'a<b',
    }))
    const release = await addressRelease(out)
    const prepared = JSON.parse(await Deno.readTextFile(path.join(out, 'messages/en.json')))
    assert.deepEqual(prepared.quote, [{ type: 0, value: "Don''t" }])
    assert.deepEqual(prepared.literal, [{ type: 0, value: 'a<b' }])
    assert.equal(prepared.binding[1].type, 1)
    assert.equal(prepared.plural[0].type, 6)
    assert.deepEqual(compileCatalog(prepared), { ...prepared, quote: "Don''t", literal: 'a<b' })
    assert.deepEqual(JSON.parse(await Deno.readTextFile(path.join(out, release.imports['/messages/en.json']))), prepared)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('every document that boots the runtime carries the release, a deferred boot included', async () => {
  const out = await tree()
  try {
    const release = await addressRelease(out)
    assert.deepEqual(release.entries, ['regras/index.html', 'shell/index.html'])
    const written = await Deno.readTextFile(path.join(out, 'regras/index.html'))
    // A door's template directive sits before the document, where no parser
    // keeps it, and the door fails the page without it.
    assert.ok(written.startsWith('<!-- generated -->\n{{- $o := placeholder "http.vars.origin" -}}\n<!doctype html>'))
    const { document } = parseHTML(written)
    assert.deepEqual(JSON.parse(document.getElementById('pronto-assets')!.textContent!).imports, release.imports)
    const loader = document.querySelector('script[data-pronto-boot]')!
    assert.equal(loader.getAttribute('src'), release.imports['/omnishell/interpreter/deferred-boot.js'])
    assert.equal(loader.getAttribute('data-pronto-boot'), release.imports['/shell/boot.js'])
    assert.deepEqual(JSON.parse(loader.getAttribute('data-pronto-preloads')!).map((link: { href: string }) => link.href),
      [release.imports['/omnishell/interpreter/shell.js'], release.imports['/shell/screens/regras.html']])
    // Deferred, so nothing is preloaded ahead of first paint.
    assert.equal(document.querySelectorAll('link[rel="modulepreload"]').length, 0)
    // The door's policy names the map it must let run.
    const map = document.getElementById('pronto-assets')!.textContent!
    const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(map)))))
    assert.ok(release.scripts.includes(`'sha256-${hash}'`))
    // A page that boots nothing is a file like any other; templates keep their suffix.
    assert.ok(release.imports['/docs/journal.html'])
    assert.ok(release.imports['/shell/screens/regras.html'].endsWith('-regras.html'))
    assert.ok(release.imports['/shell/units/pay/index.html'])
    assert.equal(release.imports['/offline-first-sw.js'], undefined)
  } finally { await Deno.remove(out, { recursive: true }) }
})

// Regression: the inline style kept its authored imports, so the browser fetched
// them by their plain names and again by address when the shell replaced it.
Deno.test("a prerendered document's screen style is its addressed sheet, so its imports load once", async () => {
  const out = await tree()
  try {
    const css = '@import url("shared/icons.css");\n@import "shared/type.css";\n.a > b::before { content: "<&"; background: url(shared/dot.svg#d) }\n'
    await Deno.mkdir(path.join(out, 'shell/shared'))
    for (const [name, body] of [['icons.css', 'i {}'], ['type.css', 'p {}'], ['dot.svg', '<svg/>']]) {
      await Deno.writeTextFile(path.join(out, 'shell/shared', name), body)
    }
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), css)
    const file = path.join(out, 'regras/index.html')
    await Deno.writeTextFile(file, files['regras/index.html'].replace('</head>', `<style id="screen-css-regras">${css}</style></head>`))
    const release = await addressRelease(out)
    const written = await Deno.readTextFile(file)
    const sheet = await Deno.readTextFile(path.join(out, release.imports['/shell/screens/regras.css']))
    assert.ok(sheet.includes(release.imports['/shell/shared/icons.css']))
    assert.ok(written.includes(`<style id="screen-css-regras">${sheet}</style>`), written)
  } finally { await Deno.remove(out, { recursive: true }) }
})

Deno.test('a release target writes its ICE servers into the terminal config it addresses', async () => {
  const out = await tree()
  try {
    const iceServers = [{ urls: 'stun:stun.example:3478' }]
    const release = await addressRelease(out, { iceServers })
    const addressed = JSON.parse(await Deno.readTextFile(path.join(out, release.imports['/shell/shell.json'])))
    assert.deepEqual(addressed, { ...cfg, iceServers })
  } finally { await Deno.remove(out, { recursive: true }) }
})

// Regression: a tree carried a deployment's realm host in its policy, so one
// tree served only that deployment; each door now adds its own.
Deno.test("a door's realm frame sources join every entry's frame-src, and a policy without one is refused", async () => {
  const out = await tree()
  const meta = (policy: string) => `<meta http-equiv="Content-Security-Policy" content="${policy}">`
  const policy = "script-src 'self'; frame-src 'self'"
  const frames = ['https://payments.localhost:*', 'https://payments.caddy:*']
  try {
    for (const name of ['shell/index.html', 'regras/index.html', 'shell/units/pay/index.html']) {
      const file = path.join(out, name)
      await Deno.writeTextFile(file, (await Deno.readTextFile(file)).replace(/<head>|<body>/, (m) => m === '<head>' ? m + meta(policy) : `<head>${meta(policy)}</head>${m}`))
    }
    await addressRelease(out, { frames })
    for (const name of ['shell/index.html', 'regras/index.html']) {
      const { document } = parseHTML(await Deno.readTextFile(path.join(out, name)))
      const content = document.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!
      assert.ok(content.endsWith("; frame-src 'self' https://payments.localhost:* https://payments.caddy:*"), content)
    }
    // A realm's own document states its own policy.
    assert.ok((await Deno.readTextFile(path.join(out, 'shell/units/pay/index.html'))).includes(meta(policy)))
  } finally { await Deno.remove(out, { recursive: true }) }
  const bare = await tree()
  try {
    await Deno.writeTextFile(path.join(bare, 'shell/index.html'), files['shell/index.html'].replace('<head>', `<head>${meta("script-src 'self'")}`))
    await assert.rejects(addressRelease(bare, { frames }), /shell\/index.html: its Content-Security-Policy has no frame-src to admit https:\/\/payments.localhost:\* https:\/\/payments.caddy:\*/)
  } finally { await Deno.remove(bare, { recursive: true }) }
})

Deno.test('a tree addressed without ICE servers keeps the config it was given', async () => {
  const out = await tree()
  try {
    const release = await addressRelease(out)
    assert.deepEqual(JSON.parse(await Deno.readTextFile(path.join(out, release.imports['/shell/shell.json']))), cfg)
  } finally { await Deno.remove(out, { recursive: true }) }
})

// A guest the app offers no sign-in to has no strip (chrome.js hasStrip), so
// the release preloads none of its screens; one whose app declares auth has one.
Deno.test('a screen preloads the strip only where a reader can meet one', async () => {
  for (const [auth, preloaded] of [[undefined, []], [{ service: '/auth' }, ['regras']]] as const) {
    const out = await tree()
    try {
      const guests = { tables: ['notes'], ...(auth ? { auth } : {}), routes: [
        cfg.routes[0],
        { path: '/note/:id', screen: 'note', nav: { label: 'Note' }, files: { html: 'shell/screens/note.html', css: 'shell/screens/regras.css' } },
      ] }
      await Deno.writeTextFile(path.join(out, 'shell/shell.json'), JSON.stringify(guests))
      await Deno.writeTextFile(path.join(out, 'shell/screens/note.html'), '<h1>Note</h1>')
      assert.deepEqual((await addressRelease(out)).screens.note, preloaded)
    } finally { await Deno.remove(out, { recursive: true }) }
  }
})

Deno.test('ICE servers are RTCIceServer entries or refused', () => {
  assert.deepEqual(parseIceServers('[{"urls":"stun:a:3478"},{"urls":["turn:b"],"username":"u","credential":"c"}]'), [{ urls: 'stun:a:3478' }, { urls: ['turn:b'], username: 'u', credential: 'c' }])
  assert.deepEqual(parseIceServers('[]'), [])
  for (const text of ['{"urls":"stun:a"}', '["stun:a"]', '[{"url":"stun:a"}]', '[{"urls":[]}]', '[{"urls":"turn:b","credential":1}]']) {
    assert.throws(() => parseIceServers(text), /not a list of RTCIceServer/, text)
  }
})

Deno.test('split .pronto/shell is assembled with seedFiles and addressed /shell/seed/*.jsonl', async () => {
  const out = await tree()
  try {
    await Deno.remove(path.join(out, 'shell/shell.json'))
    await Deno.mkdir(path.join(out, '.pronto/shell/routes'), { recursive: true })
    await Deno.mkdir(path.join(out, '.pronto/shell/schema'), { recursive: true })
    await Deno.mkdir(path.join(out, '.pronto/shell/seed'), { recursive: true })
    await Deno.writeTextFile(path.join(out, '.pronto/shell/index.json'), JSON.stringify({
      tables: ['notes'],
      routeOrder: ['regras'],
      seedTables: ['notes'],
    }))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/routes/regras.json'), JSON.stringify(cfg.routes[0]))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/schema/notes.json'), JSON.stringify({ durability: 'device', fields: [{ name: 'id', type: 'text', pk: true }] }))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/seed/notes.jsonl'), `${JSON.stringify({ id: '1' })}\n${JSON.stringify({ id: '2' })}\n`)

    await Deno.mkdir(path.join(out, 'shell/seed'), { recursive: true })
    await Deno.writeTextFile(path.join(out, 'shell/seed/notes.jsonl'), '{"id":"stale"}\n')
    const release = await addressRelease(out)
    const addressedShell = JSON.parse(await Deno.readTextFile(path.join(out, release.imports['/shell/shell.json'])))
    assert.equal(addressedShell.seed, undefined)
    assert.deepEqual(addressedShell.seedFiles, { notes: '/shell/seed/notes.jsonl' })
    assert.equal(addressedShell.routeOrder, undefined)
    assert.equal(addressedShell.seedTables, undefined)
    assert.deepEqual(addressedShell.routes, cfg.routes)
    assert.equal(await Deno.readTextFile(path.join(out, release.imports['/shell/seed/notes.jsonl'])), '{"id":"1"}\n{"id":"2"}\n')
    assert.equal(await Deno.stat(path.join(out, '.pronto')).catch(() => null), null)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('materializeShellTree rejects missing declared seed assets without creating shell/seed or removing .pronto/shell', async () => {
  const out = await tree()
  try {
    await Deno.remove(path.join(out, 'shell/shell.json'))
    await Deno.mkdir(path.join(out, '.pronto/shell/routes'), { recursive: true })
    await Deno.mkdir(path.join(out, '.pronto/shell/schema'), { recursive: true })
    await Deno.mkdir(path.join(out, '.pronto/shell/seed'), { recursive: true })
    await Deno.writeTextFile(path.join(out, '.pronto/shell/index.json'), JSON.stringify({
      tables: ['notes', 'other'],
      routeOrder: ['regras'],
      seedTables: ['notes', 'other'],
    }))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/routes/regras.json'), JSON.stringify(cfg.routes[0]))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/schema/notes.json'), JSON.stringify({ durability: 'device', fields: [] }))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/schema/other.json'), JSON.stringify({ durability: 'tab', fields: [] }))
    await Deno.writeTextFile(path.join(out, '.pronto/shell/seed/other.jsonl'), '{"id":"1"}\n')
    await assert.rejects(() => addressRelease(out), /missing declared seed asset for notes: \/shell\/seed\/notes\.jsonl/)
    assert.ok((await Deno.stat(path.join(out, '.pronto/shell/index.json'))).isFile)
    assert.equal(await Deno.stat(path.join(out, 'shell/seed')).catch(() => null), null)
    await Deno.mkdir(path.join(out, 'shell/seed'))
    await Deno.writeTextFile(path.join(out, 'shell/seed/notes.jsonl'), '{"id":"stale"}\n')
    await assert.rejects(() => addressRelease(out), /missing declared seed asset for notes/)
    assert.ok((await Deno.stat(path.join(out, '.pronto/shell/index.json'))).isFile)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('assembleShellFromDir rejects missing schema directory, missing table schema, and stray schema fragments', async () => {
  const dir = await Deno.makeTempDir()
  try {
    await Deno.mkdir(path.join(dir, '.pronto/shell/routes'), { recursive: true })
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/routes/regras.json'), JSON.stringify(cfg.routes[0]))
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/index.json'), JSON.stringify({
      tables: ['notes'],
      routeOrder: ['regras'],
    }))
    await assert.rejects(() => loadShell(dir), /missing schema\/ directory for tables: notes/)

    await Deno.mkdir(path.join(dir, '.pronto/shell/schema'), { recursive: true })
    await assert.rejects(() => loadShell(dir), /missing schema fragment\(s\): notes/)

    await Deno.writeTextFile(path.join(dir, '.pronto/shell/schema/notes.json'), JSON.stringify({ durability: 'device', fields: [] }))
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/schema/stray.json'), JSON.stringify({ durability: 'tab', fields: [] }))
    await assert.rejects(() => loadShell(dir), /unexpected schema fragment\(s\) not declared in index\.json: stray/)
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})

Deno.test('loadShell propagates missing split fragment errors instead of falling back to shell/shell.json', async () => {
  const dir = await Deno.makeTempDir()
  try {
    await Deno.mkdir(path.join(dir, 'shell'), { recursive: true })
    await Deno.writeTextFile(path.join(dir, 'shell/shell.json'), JSON.stringify({ app: 'stale', routes: [] }))
    await Deno.mkdir(path.join(dir, '.pronto/shell/routes'), { recursive: true })
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/index.json'), JSON.stringify({
      tables: [],
      routeOrder: ['missing'],
    }))
    await assert.rejects(() => loadShell(dir), Deno.errors.NotFound)

    await Deno.mkdir(path.join(dir, '.pronto/shell/schema'), { recursive: true })
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/schema/notes.json'), JSON.stringify({ durability: 'device', fields: [] }))
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/routes/missing.json'), JSON.stringify({ path: '/', screen: 'missing', files: {} }))
    await Deno.writeTextFile(path.join(dir, '.pronto/shell/index.json'), JSON.stringify({
      tables: ['notes'],
      routeOrder: ['missing'],
      seedTables: ['notes'],
    }))
    await assert.rejects(() => loadShell(dir, { inlineSeed: true }), Deno.errors.NotFound)
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})
