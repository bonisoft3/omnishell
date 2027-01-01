/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import assert from 'node:assert/strict'
import * as path from 'node:path'
import { parseHTML } from 'npm:linkedom@0.18.15'
import { addressRelease, parseIceServers, retainReleases } from './release-addresses.ts'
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

/** The addresses `name` reaches through static imports alone, itself left out. */
async function staticImports(out: string, release: { imports: Record<string, string> }, name: string) {
  const acorn = await import('npm:acorn@8.19.0')
  const seen = new Set<string>()
  const visit = async (logical: string) => {
    const ast = acorn.parse(await Deno.readTextFile(path.join(out, release.imports[logical])), { ecmaVersion: 'latest', sourceType: 'module' })
    for (const node of ast.body) {
      if (!('source' in node) || !node.source) continue
      const target = path.posix.join(path.posix.dirname(logical), String(node.source.value))
      if (seen.has(target)) continue
      seen.add(target)
      await visit(target)
    }
  }
  await visit(name)
  return [...seen].map(logical => release.imports[logical])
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
    const shellChunks = Object.entries(release.imports)
      .filter(([logical]) => logical.startsWith('/omnishell/interpreter/chunk-'))
      .map(([, addressed]) => addressed)
    assert.deepEqual(
      JSON.parse(loader.getAttribute('data-pronto-preloads')!).map((link: { href: string }) => link.href),
      [release.imports['/omnishell/interpreter/shell.js'], ...shellChunks, release.imports['/shell/screens/regras.html']],
    )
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

async function terminalModules() {
  const cue = await Deno.readTextFile(new URL('../terminal.cue', import.meta.url))
  const listBlock = cue.match(/modules:\s*\[\s*\.\.\.#Path\]\s*\n\s*modules:\s*\[([^\]]*)\]/)
  if (!listBlock) throw new Error('terminal.cue declares no module list')
  const skipBlock = cue.match(/_preloadSkip:\s*\{([^}]*)\}/)
  if (!skipBlock) throw new Error('terminal.cue declares no _preloadSkip map')
  const skip = new Set([...skipBlock[1].matchAll(/"([^"]+)":\s*true/g)].map(m => m[1]))
  const modules = [...listBlock[1].matchAll(/"([^"]+)"/g)].map(m => m[1])
  return { modules, preloads: modules.filter(m => !skip.has(m)) }
}

async function copyInterpreter(dst: string, modules: string[]) {
  const src = path.resolve(new URL('../interpreter', import.meta.url).pathname)
  for (const rel of modules) {
    const target = path.join(dst, rel)
    await Deno.mkdir(path.dirname(target), { recursive: true })
    await Deno.copyFile(path.join(src, rel), target)
  }
}

Deno.test('full interpreter bundles, minifies, keeps presenter standalone, omits messages.js from boot, and precompresses', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-bundle-' })
  const retained = await Deno.makeTempDir({ prefix: 'release-retain-' })
  const tampered = await Deno.makeTempDir({ prefix: 'release-tampered-' })
  try {
    const { modules, preloads } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/handlers'), { recursive: true })
    await Deno.mkdir(path.join(out, 'regras'), { recursive: true })
    const preloadLinks = preloads.map(m => `<link rel="modulepreload" href="/omnishell/interpreter/${m}">`).join('\n')
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"><link rel="stylesheet" href="./design.css">${preloadLinks}</head><body><script type="module" src="./boot.js"></script></body></html>`,
    )
    const deferredPreloads = JSON.stringify([
      ...preloads.map(m => ({ rel: 'modulepreload', href: `/omnishell/interpreter/${m}` })),
      { rel: 'preload', as: 'fetch', href: '/shell/screens/regras.html' },
      // Same resource requested as fetch and modulepreload must keep both entries.
      { rel: 'preload', as: 'fetch', href: '/omnishell/interpreter/shell.js' },
    ])
    await Deno.writeTextFile(
      path.join(out, 'regras/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="/omnishell/interpreter/deferred-boot.js" data-pronto-boot="./boot.js" data-pronto-preloads='${deferredPreloads}'></script></body></html>`,
    )
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'import { createShell } from "/omnishell/interpreter/shell.js";\ncreateShell({ config: "./shell.json", mount: document.body });\n')
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), '/* comment */\nbody {\n  margin: 0px;\n  color: red;\n}\n')
    await Deno.writeTextFile(path.join(out, 'shell/design.css'), '/* design */\n:where(html) { --space-1: 4px; --space-2: 8px; }\n' + Array.from({ length: 40 }, (_, i) => `.pad-${i} { padding: ${i + 1}px; margin: ${i * 2}px; border-radius: ${i + 2}px; }`).join('\n'))
    await Deno.writeTextFile(path.join(out, 'shell/shell.json'), JSON.stringify({ ...cfg, tables: [] }))
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<section><h1>Regras</h1></section>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { font-size: 2rem; }')
    const handlerSource = '() => ({ ok: true })'
    await Deno.writeTextFile(path.join(out, 'shell/handlers/foo.js'), handlerSource)
    // Standalone compressed asset (not a sidecar of a sibling base file) must survive retention.
    const gzPayload = new TextEncoder().encode('standalone-gz-payload-bytes')
    await Deno.mkdir(path.join(out, 'assets'), { recursive: true })
    await Deno.writeFile(path.join(out, 'assets', 'archive.gz'), gzPayload)

    const release = await addressRelease(out, { precompress: true })

    for (const absorbed of ['/omnishell/interpreter/render.js', '/omnishell/interpreter/fragment.js', '/omnishell/interpreter/vendor/mecha-client.js', '/omnishell/interpreter/vendor/xstate.js']) {
      assert.equal(release.imports[absorbed], undefined, `${absorbed} should be bundled`)
    }
    for (const kept of ['/omnishell/interpreter/markup.js', '/omnishell/interpreter/host-dom.js', '/omnishell/interpreter/screen.js', '/omnishell/interpreter/chrome.js']) {
      assert.ok(release.imports[kept], `${kept} should remain addressable`)
    }
    // Jessie handler source is evaluated in a compartment and must remain unminified.
    assert.equal(await Deno.readTextFile(path.join(out, release.imports['/shell/handlers/foo.js'])), handlerSource)

    // Module workers do not inherit the document's import map.
    const acorn = await import('npm:acorn@8.19.0')
    const acornWalk = await import('npm:acorn-walk@8.3.5')
    const presenterSource = await Deno.readTextFile(path.join(out, 'omnishell/interpreter/presenter.js'))
    const presenterImports: string[] = []
    acornWalk.simple(acorn.parse(presenterSource, { ecmaVersion: 'latest', sourceType: 'module' }), {
      ImportDeclaration: node => presenterImports.push(String(node.source.value)),
      ExportNamedDeclaration: node => { if (node.source) presenterImports.push(String(node.source.value)) },
      ExportAllDeclaration: node => presenterImports.push(String(node.source.value)),
    })
    assert.deepEqual(presenterImports, [], 'presenter.js must remain self-contained for its module worker')
    assert.equal(presenterSource, await Deno.readTextFile(path.join(out, release.imports['/omnishell/interpreter/presenter.js'])))

    const entryDoc = parseHTML(await Deno.readTextFile(path.join(out, 'shell/index.html'))).document
    const bootPreloads = [...entryDoc.querySelectorAll('link[rel="modulepreload"]')].map(n => n.getAttribute('href')!)
    assert.ok(bootPreloads.length > 0 && bootPreloads.length <= 25, `expected <= 25 boot chunks, got ${bootPreloads.length}`)
    assert.ok(!bootPreloads.includes(release.imports['/omnishell/interpreter/vendor/messages.js']), 'vendor/messages.js must not be in boot closure')

    for (const [logical, addressed] of Object.entries(release.imports)) {
      if (!logical.startsWith('/omnishell/interpreter/') || !logical.endsWith('.js')) continue
      const text = await Deno.readTextFile(path.join(out, addressed))
      const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' })
      const check = (spec: unknown) => {
        if (typeof spec !== 'string' || !spec.startsWith('.')) return
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(logical), spec))
        assert.ok(release.imports[resolved], `${logical} imports missing ${spec} (${resolved})`)
      }
      acornWalk.simple(ast, {
        ImportDeclaration: node => check(node.source.value),
        ExportNamedDeclaration: node => check(node.source?.value),
        ExportAllDeclaration: node => check(node.source.value),
        ImportExpression: node => {
          if (node.source.type === 'Literal') check(node.source.value)
        },
      })
    }

    const defDoc = parseHTML(await Deno.readTextFile(path.join(out, 'regras/index.html'))).document
    const loader = defDoc.querySelector('script[data-pronto-boot]')!
    const defPreloads = JSON.parse(loader.getAttribute('data-pronto-preloads')!) as { rel: string; as?: string; href: string; integrity?: string }[]
    assert.ok(defPreloads.every(p => !p.href.startsWith('/omnishell/interpreter/') || p.href.includes('/_immutable-')), 'unaddressed preload leaked')
    const defModules = defPreloads.filter(p => p.rel === 'modulepreload')
    assert.ok(defModules.length > 0 && defModules.length <= 25, `expected <= 25 deferred boot chunks, got ${defModules.length}`)
    assert.ok(defModules.every(p => p.integrity?.startsWith('sha256-')), 'deferred modulepreload missing SRI')
    const shellAddr = release.imports['/omnishell/interpreter/shell.js']
    assert.ok(defPreloads.some(p => p.rel === 'modulepreload' && p.href === shellAddr))
    assert.ok(defPreloads.some(p => p.rel === 'preload' && p.as === 'fetch' && p.href === shellAddr))

    // The browser learned of the loader's imports only by parsing it, a round
    // trip before anything a gated document waits for.
    const loaderImports = (await staticImports(out, release, '/omnishell/interpreter/deferred-boot.js')).sort()
    assert.ok(loaderImports.length > 0, 'the loader shares no module, so this proves nothing')
    const announced = [...defDoc.querySelectorAll('link[rel="modulepreload"]')]
    assert.deepEqual(announced.map(n => n.getAttribute('href')).sort(), loaderImports)
    assert.ok(announced.every(n => n.getAttribute('integrity')?.startsWith('sha256-')))
    const order = [...defDoc.querySelectorAll('#pronto-assets, link[rel="modulepreload"]')]
    assert.equal(order[0].getAttribute('id'), 'pronto-assets', 'a module asked for before the import map discards it')
    assert.ok(!defModules.some(p => loaderImports.includes(p.href)), 'a loader module asked for twice')
    // The entry a renderer draws documents from says which they are.
    assert.deepEqual([...entryDoc.querySelectorAll('link[data-pronto-loader]')].map(n => n.getAttribute('href')).sort(), loaderImports)

    let totalBr = 0
    for (const href of bootPreloads) {
      const disk = path.join(out, href)
      const raw = await Deno.readFile(disk)
      if (raw.length >= 512) {
        const br = await Deno.readFile(disk + '.br')
        const zst = await Deno.readFile(disk + '.zst')
        assert.ok(br.length < raw.length, `${href}.br not smaller`)
        assert.ok(zst.length < raw.length, `${href}.zst not smaller`)
        totalBr += br.length
      } else {
        totalBr += raw.length
      }
    }
    assert.ok(totalBr < 300 * 1024, `expected total boot JS brotli < 300 KiB, got ${totalBr}`)
    const cssDisk = path.join(out, release.imports['/shell/design.css'])
    assert.ok((await Deno.readFile(cssDisk + '.br')).length < (await Deno.readFile(cssDisk)).length)
    assert.ok((await Deno.readFile(cssDisk + '.zst')).length < (await Deno.readFile(cssDisk)).length)

    // Existing fresh sidecars must not be overwritten during retention.
    const sampleHref = bootPreloads.find(h => h.includes('data-sync')) ?? bootPreloads[0]
    const freshMarker = new Uint8Array([1, 2, 3, 4])
    await Deno.mkdir(path.dirname(path.join(retained, sampleHref)), { recursive: true })
    await Deno.writeFile(path.join(retained, sampleHref + '.br'), freshMarker)
    const dirs = await retainReleases(retained, out)
    assert.ok(dirs.has('/omnishell/interpreter'))
    assert.deepEqual(await Deno.readFile(path.join(retained, sampleHref + '.br')), freshMarker)
    assert.deepEqual(await Deno.readFile(path.join(retained, sampleHref + '.zst')), await Deno.readFile(path.join(out, sampleHref + '.zst')))
    assert.deepEqual(await Deno.readFile(path.join(retained, release.imports['/assets/archive.gz'])), gzPayload)

    const zlib = await import('node:zlib')
    const badBr = zlib.brotliCompressSync(new TextEncoder().encode('tampered-bytes'))
    await Deno.writeFile(path.join(out, sampleHref + '.br'), badBr)
    await assert.rejects(() => retainReleases(tampered, out), /retained compressed asset identity mismatch/)
  } finally {
    await Deno.remove(out, { recursive: true })
    await Deno.remove(retained, { recursive: true })
    await Deno.remove(tampered, { recursive: true })
  }
})

Deno.test('addressRelease writes no .br or .zst sidecars unless precompress is true', async () => {
  const out = await tree()
  try {
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), '.a { color: red; }\n'.repeat(80))
    const release = await addressRelease(out)
    const cssDisk = path.join(out, release.imports['/shell/shell.css'])
    await assert.rejects(() => Deno.stat(cssDisk + '.br'), Deno.errors.NotFound)
    await assert.rejects(() => Deno.stat(cssDisk + '.zst'), Deno.errors.NotFound)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('full-graph bundling resolves app and hostDom imports across shared interpreter chunks', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-full-graph-' })
  const badDeferred = await Deno.makeTempDir({ prefix: 'release-bad-deferred-' })
  const badAbsorbed = await Deno.makeTempDir({ prefix: 'release-bad-absorbed-' })
  const buildFixture = async (root: string, deferredPreloads: unknown[]) => {
    const { modules, preloads } = await terminalModules()
    await copyInterpreter(path.join(root, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(root, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(root, 'shell/handlers'), { recursive: true })
    await Deno.mkdir(path.join(root, 'shell/engine'), { recursive: true })
    await Deno.mkdir(path.join(root, 'shell/hatches'), { recursive: true })
    await Deno.mkdir(path.join(root, 'shell/companion'), { recursive: true })
    await Deno.mkdir(path.join(root, 'regras'), { recursive: true })
    const preloadLinks = preloads.map(m => `<link rel="modulepreload" href="/omnishell/interpreter/${m}">`).join('\n')
    await Deno.writeTextFile(
      path.join(root, 'shell/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css">${preloadLinks}</head><body><script type="module" src="./boot.js"></script></body></html>`,
    )
    await Deno.writeTextFile(
      path.join(root, 'regras/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="/omnishell/interpreter/deferred-boot.js" data-pronto-boot="./boot.js" data-pronto-preloads='${JSON.stringify(deferredPreloads)}'></script></body></html>`,
    )
    await Deno.writeTextFile(
      path.join(root, 'shell/boot.js'),
      [
        'import { createShell } from "/omnishell/interpreter/shell.js";',
        'import { scriptURL } from "/omnishell/interpreter/script-url.js";',
        'import { assetURL } from "/omnishell/interpreter/preloads.js";',
        'import { startBridge } from "./engine/bridge.js";',
        'export const loadRole = () => import("/omnishell/interpreter/jessie.js");',
        'console.log(scriptURL, assetURL, startBridge());',
        'createShell({ config: "./shell.json", mount: document.body });',
      ].join('\n'),
    )
    await Deno.writeTextFile(
      path.join(root, 'shell/engine/bridge.js'),
      [
        'import { createKineticHost } from "/omnishell/interpreter/kinetic.js";',
        'import { stepSim } from "./simulation.js";',
        'export const startBridge = () => [createKineticHost, stepSim(1)];',
      ].join('\n'),
    )
    await Deno.writeTextFile(
      path.join(root, 'shell/engine/simulation.js'),
      [
        'import { prngStep } from "/omnishell/interpreter/prng.js";',
        'export const stepSim = (seed) => prngStep(seed);',
      ].join('\n'),
    )
    await Deno.writeTextFile(
      path.join(root, 'shell/hatches/dashboard.js'),
      [
        'import { mountCampaign } from "../companion/campaign.js";',
        'import { assetURL } from "/omnishell/interpreter/preloads.js";',
        'export default (el) => mountCampaign(el, assetURL);',
      ].join('\n'),
    )
    await Deno.writeTextFile(
      path.join(root, 'shell/companion/campaign.js'),
      'export const mountCampaign = (el, resolve) => [el, resolve];\n',
    )
    await Deno.writeTextFile(path.join(root, 'shell/handlers/foo.js'), '() => ({ ok: true })')
    await Deno.writeTextFile(path.join(root, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(root, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(root, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(
      path.join(root, 'shell/shell.json'),
      JSON.stringify({
        ...cfg,
        tables: [],
        hostDom: { dashboard: { src: 'shell/hatches/dashboard.js', note: 'dashboard hatch' } },
      }),
    )
  }
  try {
    await buildFixture(out, [
      { rel: 'modulepreload', href: '/omnishell/interpreter/shell.js' },
      { rel: 'modulepreload', href: '/omnishell/interpreter/script-url.js' },
    ])
    const release = await addressRelease(out)

    const acorn = await import('npm:acorn@8.19.0')
    const acornWalk = await import('npm:acorn-walk@8.3.5')
    const importsOf = async (logical: string) => {
      const text = await Deno.readTextFile(path.join(out, release.imports[logical]))
      const specs: string[] = []
      const check = (spec: unknown) => {
        if (typeof spec !== 'string') return
        if (!spec.startsWith('.') && !spec.startsWith('/')) return
        const resolved = spec.startsWith('/') ? path.posix.normalize(spec) : path.posix.normalize(path.posix.join(path.posix.dirname(logical), spec))
        specs.push(resolved)
      }
      acornWalk.simple(acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' }), {
        ImportDeclaration: node => check(node.source.value),
        ExportNamedDeclaration: node => check(node.source?.value),
        ExportAllDeclaration: node => check(node.source.value),
        ImportExpression: node => {
          if (node.source.type === 'Literal') check(node.source.value)
        },
      })
      return specs
    }

    // Every emitted JS module's static and literal dynamic imports resolve in release.imports.
    for (const logical of Object.keys(release.imports)) {
      if (!logical.endsWith('.js') || logical.startsWith('/shell/handlers/')) continue
      for (const target of await importsOf(logical)) {
        assert.ok(release.imports[target], `${logical} imports missing ${target}`)
      }
    }

    // Absorbed helpers are folded into shared chunks rather than duplicated as standalone modules.
    for (const absorbed of [
      '/omnishell/interpreter/script-url.js',
      '/omnishell/interpreter/preloads.js',
      '/omnishell/interpreter/kinetic.js',
      '/omnishell/interpreter/prng.js',
      '/shell/companion/campaign.js',
    ]) {
      assert.equal(release.imports[absorbed], undefined, `${absorbed} should be absorbed into shared chunks`)
    }

    const shellChunks = (await importsOf('/omnishell/interpreter/shell.js')).filter(p => p.startsWith('/omnishell/interpreter/chunk-'))
    const bootChunks = (await importsOf('/shell/boot.js')).filter(p => p.startsWith('/omnishell/interpreter/chunk-'))
    const dashboardChunks = (await importsOf('/shell/hatches/dashboard.js')).filter(p => p.startsWith('/omnishell/interpreter/chunk-'))
    assert.ok(bootChunks.some(c => shellChunks.includes(c)), `boot.js should share chunks with shell.js: boot=${bootChunks} shell=${shellChunks}`)
    assert.ok(dashboardChunks.some(c => shellChunks.includes(c)), `dashboard.js should share chunks with shell.js: dashboard=${dashboardChunks} shell=${shellChunks}`)

    // Plain entry files on disk match their addressed versions so nothing keeps stale raw imports.
    assert.equal(
      await Deno.readTextFile(path.join(out, 'omnishell/interpreter/shell.js')),
      await Deno.readTextFile(path.join(out, release.imports['/omnishell/interpreter/shell.js'])),
    )
    assert.equal(
      await Deno.readTextFile(path.join(out, 'shell/boot.js')),
      await Deno.readTextFile(path.join(out, release.imports['/shell/boot.js'])),
    )
    assert.equal(
      await Deno.readTextFile(path.join(out, release.imports['/shell/handlers/foo.js'])),
      '() => ({ ok: true })',
    )

    // Unknown deferred modulepreload fails loudly.
    await buildFixture(badDeferred, [{ rel: 'modulepreload', href: '/omnishell/interpreter/does-not-exist.js' }])
    await assert.rejects(() => addressRelease(badDeferred), /undeclared modulepreload/)

    // Non-module preload targeting an absorbed module fails loudly.
    await buildFixture(badAbsorbed, [{ rel: 'preload', as: 'fetch', href: '/omnishell/interpreter/script-url.js' }])
    await assert.rejects(() => addressRelease(badAbsorbed), /non-module preload references absorbed module/)
  } finally {
    await Deno.remove(out, { recursive: true })
    await Deno.remove(badDeferred, { recursive: true })
    await Deno.remove(badAbsorbed, { recursive: true })
  }
})

Deno.test('addressRelease rejects a partial interpreter tree missing shell.js', async () => {
  const out = await tree()
  try {
    await Deno.remove(path.join(out, 'omnishell/interpreter/shell.js'))
    await Deno.writeTextFile(path.join(out, 'omnishell/interpreter/data-sync.js'), 'export const sync = true;')
    await assert.rejects(() => addressRelease(out), /partial interpreter tree/)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('app presenter units are bundled standalone with zero imports while page graph splits', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-presenter-unit-' })
  try {
    const { modules } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/engine'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      '<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="./boot.js"></script></body></html>',
    )
    await Deno.writeTextFile(
      path.join(out, 'shell/boot.js'),
      'import { createShell } from "/omnishell/interpreter/shell.js";\nimport { lerp } from "/omnishell/interpreter/kinetic.js";\nconsole.log(createShell, lerp(0, 1, 0.5));\n',
    )
    await Deno.writeTextFile(
      path.join(out, 'shell/engine/present.js'),
      'import { render } from "./renderer.js";\nexport const artUrl = new URL("./art.bin", import.meta.url);\nexport default () => ({ frame: render, artUrl });\n',
    )
    await Deno.writeTextFile(
      path.join(out, 'shell/engine/renderer.js'),
      'import { lerp } from "/omnishell/interpreter/kinetic.js";\nexport const render = (t) => lerp(0, 10, t);\n',
    )
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(
      path.join(out, 'shell/shell.json'),
      JSON.stringify({
        ...cfg,
        tables: [],
        units: {
          renderer: {
            isolation: 'agent',
            role: 'presenter',
            src: 'shell/engine/present.js',
          },
        },
      }),
    )

    const release = await addressRelease(out)
    const acorn = await import('npm:acorn@8.19.0')
    const acornWalk = await import('npm:acorn-walk@8.3.5')
    for (const logical of ['/omnishell/interpreter/presenter.js', '/shell/engine/present.js']) {
      const source = await Deno.readTextFile(path.join(out, logical.slice(1)))
      assert.equal(source, await Deno.readTextFile(path.join(out, release.imports[logical])))
      const specs: string[] = []
      acornWalk.simple(acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module' }), {
        ImportDeclaration: node => specs.push(String(node.source.value)),
        ExportNamedDeclaration: node => { if (node.source) specs.push(String(node.source.value)) },
        ExportAllDeclaration: node => specs.push(String(node.source.value)),
        ImportExpression: node => {
          if (node.source.type === 'Literal' || logical !== '/omnishell/interpreter/presenter.js') specs.push('dynamic')
        },
      })
      assert.deepEqual(specs, [], `${logical} must remain standalone for module workers`)
    }
    const bootSource = await Deno.readTextFile(path.join(out, release.imports['/shell/boot.js']))
    assert.ok(bootSource.includes('chunk-'), 'page boot script should still share split chunks')
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('built-in wallclock Jessie adapter is preserved verbatim and returns format/parse', async () => {
  const out = await tree()
  try {
    const src = await Deno.readTextFile(new URL('../components/wallclock.js', import.meta.url))
    await Deno.mkdir(path.join(out, 'omnishell/components'), { recursive: true })
    await Deno.writeTextFile(path.join(out, 'omnishell/components/wallclock.js'), src)
    const release = await addressRelease(out)
    const addressed = await Deno.readTextFile(path.join(out, release.imports['/omnishell/components/wallclock.js']))
    assert.equal(addressed, src)
    const adapter = (0, eval)(addressed) as { format?: unknown; parse?: unknown }
    assert.equal(typeof adapter?.format, 'function')
    assert.equal(typeof adapter?.parse, 'function')
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('addressRelease rejects relocating a shared app module that uses import.meta', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-import-meta-' })
  try {
    const { modules } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/hatches'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/shared'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      '<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="./boot.js"></script></body></html>',
    )
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'import { createShell } from "/omnishell/interpreter/shell.js"; console.log(createShell);')
    await Deno.writeTextFile(path.join(out, 'shell/shared/asset.js'), 'export const icon = new URL("./icon.svg", import.meta.url);\n')
    await Deno.writeTextFile(path.join(out, 'shell/hatches/a.js'), 'import { icon } from "../shared/asset.js"; export default () => icon;\n')
    await Deno.writeTextFile(path.join(out, 'shell/hatches/b.js'), 'import { icon } from "../shared/asset.js"; export default () => icon;\n')
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(
      path.join(out, 'shell/shell.json'),
      JSON.stringify({
        ...cfg,
        tables: [],
        hostDom: {
          a: { src: 'shell/hatches/a.js', note: 'hatch a' },
          b: { src: 'shell/hatches/b.js', note: 'hatch b' },
        },
      }),
    )
    await assert.rejects(() => addressRelease(out), /cannot relocate \/shell\/shared\/asset\.js into .*import\.meta/)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('legacy vendor/messages.js modulepreloads are stripped from entries and deferred boots', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-legacy-messages-' })
  try {
    const { modules, preloads } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'regras'), { recursive: true })
    const links = [...preloads, 'vendor/messages.js'].map(m => `<link rel="modulepreload" href="/omnishell/interpreter/${m}">`).join('\n')
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css">${links}</head><body><script type="module" src="./boot.js"></script></body></html>`,
    )
    const deferred = JSON.stringify([
      { rel: 'modulepreload', href: '/omnishell/interpreter/shell.js' },
      { rel: 'modulepreload', href: '/omnishell/interpreter/vendor/messages.js' },
    ])
    await Deno.writeTextFile(
      path.join(out, 'regras/index.html'),
      `<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="/omnishell/interpreter/deferred-boot.js" data-pronto-boot="./boot.js" data-pronto-preloads='${deferred}'></script></body></html>`,
    )
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'import { createShell } from "/omnishell/interpreter/shell.js"; console.log(createShell);')
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/shell.json'), JSON.stringify({ ...cfg, tables: [] }))

    const release = await addressRelease(out)
    const messagesAddr = release.imports['/omnishell/interpreter/vendor/messages.js']
    assert.ok(messagesAddr)
    const entryDoc = parseHTML(await Deno.readTextFile(path.join(out, 'shell/index.html'))).document
    const entryHrefs = [...entryDoc.querySelectorAll('link[rel="modulepreload"]')].map(n => n.getAttribute('href'))
    assert.ok(!entryHrefs.includes(messagesAddr))
    const defDoc = parseHTML(await Deno.readTextFile(path.join(out, 'regras/index.html'))).document
    const defPreloads = JSON.parse(defDoc.querySelector('script[data-pronto-boot]')!.getAttribute('data-pronto-preloads')!) as { href: string }[]
    assert.ok(!defPreloads.some(p => p.href === messagesAddr))
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('missing literal dynamic import fails loudly during addressRelease', async () => {
  const out = await tree()
  try {
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'export const f = () => import("./missing.js");\n')
    await assert.rejects(() => addressRelease(out), /undeclared (?:dynamic )?module/)
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('.mjs hostDom hatch is bundled, keeps its .mjs name, and shares chunks with shell.js', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-mjs-hatch-' })
  try {
    const { modules } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/hatches'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/companion'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      '<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="./boot.js"></script></body></html>',
    )
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'import { createShell } from "/omnishell/interpreter/shell.js"; import { assetURL } from "/omnishell/interpreter/preloads.js"; export const loadWidget = () => import("./hatches/widget.mjs"); console.log(createShell, assetURL);')
    await Deno.writeTextFile(path.join(out, 'shell/hatches/widget.mjs'), 'import { helper } from "../companion/helper.js"; import { assetURL } from "/omnishell/interpreter/preloads.js"; export default (el) => helper(el, assetURL);')
    await Deno.writeTextFile(path.join(out, 'shell/companion/helper.js'), 'export const helper = (el, fn) => [el, fn];\n')
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(
      path.join(out, 'shell/shell.json'),
      JSON.stringify({
        ...cfg,
        tables: [],
        hostDom: { widget: { src: 'shell/hatches/widget.mjs', note: 'mjs hatch' } },
      }),
    )

    const release = await addressRelease(out)
    assert.ok(release.imports['/shell/hatches/widget.mjs']?.endsWith('-widget.mjs'))
    assert.equal(release.imports['/shell/companion/helper.js'], undefined)
    assert.equal(release.imports['/omnishell/interpreter/preloads.js'], undefined)

    const acorn = await import('npm:acorn@8.19.0')
    const acornWalk = await import('npm:acorn-walk@8.3.5')
    const importsOf = async (logical: string) => {
      const text = await Deno.readTextFile(path.join(out, release.imports[logical]))
      const specs: string[] = []
      const take = (spec: unknown) => {
        if (typeof spec !== 'string' || (!spec.startsWith('.') && !spec.startsWith('/'))) return
        specs.push(spec.startsWith('/') ? path.posix.normalize(spec) : path.posix.normalize(path.posix.join(path.posix.dirname(logical), spec)))
      }
      acornWalk.simple(acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' }), {
        ImportDeclaration: node => take(node.source.value),
        ExportNamedDeclaration: node => take(node.source?.value),
        ExportAllDeclaration: node => take(node.source.value),
        ImportExpression: node => {
          if (node.source.type === 'Literal') take(node.source.value)
        },
      })
      return specs
    }
    const bootImports = await importsOf('/shell/boot.js')
    assert.ok(bootImports.includes('/shell/hatches/widget.mjs'), `boot.js should import /shell/hatches/widget.mjs, got ${bootImports}`)
    for (const target of bootImports) assert.ok(release.imports[target], `boot.js imports missing ${target}`)
    const widgetImports = await importsOf('/shell/hatches/widget.mjs')
    const shellImports = await importsOf('/omnishell/interpreter/shell.js')
    for (const target of widgetImports) assert.ok(release.imports[target], `widget.mjs imports missing ${target}`)
    assert.ok(widgetImports.some(t => t.startsWith('/omnishell/interpreter/chunk-') && shellImports.includes(t)))
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('retainReleases rejects an oversized decompressed sidecar', async () => {
  const prev = await Deno.makeTempDir({ prefix: 'release-prev-bomb-' })
  const out = await Deno.makeTempDir({ prefix: 'release-out-bomb-' })
  try {
    const base = new TextEncoder().encode('small-payload')
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', base))].map(n => n.toString(16).padStart(2, '0')).join('')
    const name = `_immutable-${digest}-small.js`
    const zlib = await import('node:zlib')
    const expanded = zlib.brotliCompressSync(new TextEncoder().encode('small-payload'.repeat(50)))
    await Deno.writeFile(path.join(prev, name), base)
    await Deno.writeFile(path.join(prev, `${name}.br`), expanded)
    await assert.rejects(() => retainReleases(out, prev), /retained compressed asset identity mismatch/)
  } finally {
    await Deno.remove(prev, { recursive: true })
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('standalone presenter preserves template-literal dynamic imports without esbuild glob errors', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-template-dyn-' })
  try {
    const { modules } = await terminalModules()
    await copyInterpreter(path.join(out, 'omnishell/interpreter'), modules)
    await Deno.mkdir(path.join(out, 'shell/screens'), { recursive: true })
    await Deno.mkdir(path.join(out, 'shell/engine/levels'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'shell/index.html'),
      '<!doctype html><html><head><base href="/shell/"><link rel="stylesheet" href="./shell.css"></head><body><script type="module" src="./boot.js"></script></body></html>',
    )
    await Deno.writeTextFile(path.join(out, 'shell/boot.js'), 'import { createShell } from "/omnishell/interpreter/shell.js"; console.log(createShell);')
    await Deno.writeTextFile(
      path.join(out, 'shell/engine/present.js'),
      'export async function loadLevel(name) { return await import(`./levels/${name}.js`); }\nexport default () => ({ frame: loadLevel });\n',
    )
    await Deno.writeTextFile(path.join(out, 'shell/engine/levels/e1m1.js'), 'export const level = 1;\n')
    await Deno.writeTextFile(path.join(out, 'shell/shell.css'), 'body { margin: 0; }')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.html'), '<h1>Regras</h1>')
    await Deno.writeTextFile(path.join(out, 'shell/screens/regras.css'), 'h1 { margin: 0; }')
    await Deno.writeTextFile(
      path.join(out, 'shell/shell.json'),
      JSON.stringify({
        ...cfg,
        tables: [],
        units: { renderer: { isolation: 'agent', role: 'presenter', src: 'shell/engine/present.js' } },
      }),
    )

    const release = await addressRelease(out)
    const present = await Deno.readTextFile(path.join(out, release.imports['/shell/engine/present.js']))
    assert.ok(present.includes('import('), 'template-literal dynamic import should be preserved for runtime')
    assert.ok(present.includes('./levels/'), 'template-literal prefix should be preserved for runtime')
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('vendored optional dynamic imports are allowed while first-party missing dynamic imports fail', async () => {
  const out = await tree()
  try {
    await Deno.mkdir(path.join(out, 'shell/vendor/converse'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'shell/vendor/converse/converse.min.js'),
      'export const loadOptional = () => import("./libomemo.esm.min.js");\n',
    )
    const release = await addressRelease(out)
    assert.ok(release.imports['/shell/vendor/converse/converse.min.js'])
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('static modules outside /shell/ and /omnishell/interpreter/ are excluded from shared bundling', async () => {
  const out = await tree()
  try {
    await Deno.mkdir(path.join(out, 'static/household'), { recursive: true })
    await Deno.mkdir(path.join(out, 'static/browser'), { recursive: true })
    await Deno.writeTextFile(
      path.join(out, 'static/household/index.html'),
      '<!doctype html><html><body><script type="module" src="./household.js"></script></body></html>',
    )
    await Deno.writeTextFile(
      path.join(out, 'static/household/household.js'),
      'import { message } from "../browser/verification.js";\nconsole.log(message);\n',
    )
    await Deno.writeTextFile(
      path.join(out, 'static/browser/verification.js'),
      'export const message = "ok";\n',
    )
    await Deno.writeTextFile(
      path.join(out, 'static/browser/viewer.js'),
      'import { message } from "./verification.js";\nconsole.log(message);\n',
    )

    const release = await addressRelease(out)
    assert.ok(release.imports['/static/household/household.js'])
    assert.ok(release.imports['/static/browser/verification.js'])
    assert.ok(release.imports['/static/browser/viewer.js'])
  } finally {
    await Deno.remove(out, { recursive: true })
  }
})

Deno.test('sourceMaps leads every script it bundles or minifies back to its source, and is off by default', async () => {
  const out = await Deno.makeTempDir({ prefix: 'release-maps-' })
  const plain = await Deno.makeTempDir({ prefix: 'release-no-maps-' })
  const write = async (dir: string) => {
    const { modules } = await terminalModules()
    await copyInterpreter(path.join(dir, 'omnishell/interpreter'), modules)
    await copyInterpreter(path.join(dir, 'omnishell/interpreter'), ['early-gestures.js'])
    for (const sub of ['screens', 'hatches', 'engine']) await Deno.mkdir(path.join(dir, 'shell', sub), { recursive: true })
    const text = (name: string, body: string) => Deno.writeTextFile(path.join(dir, name), body)
    await text('shell/index.html', '<!doctype html><html><head><base href="/shell/"></head><body><script type="module" src="./boot.js"></script></body></html>')
    await text('shell/boot.js', 'import { createShell } from "/omnishell/interpreter/shell.js";\nconsole.log(createShell);\n')
    await text('shell/hatches/first.mjs', 'export const first = () => "first";\nexport default first;\n')
    // Its import is renamed from .js to .mjs after bundling, ahead of the marker on the same line.
    await text('shell/hatches/second.mjs', '\nexport default async () => {\n  await import("./first.mjs");\n  throw new Error("second-marker");\n};\n')
    await text('shell/engine/present.js', 'export default () => {\n  throw new Error("present-marker");\n};\n')
    await text('shell/screens/regras.html', '<h1>Regras</h1>')
    await text('shell/screens/regras.css', 'h1 { margin: 0; }')
    await text('shell/shell.css', 'body { margin: 0; }')
    await text('shell/shell.json', JSON.stringify({
      ...cfg,
      tables: [],
      hostDom: { first: { src: 'shell/hatches/first.mjs', note: 'first' }, second: { src: 'shell/hatches/second.mjs', note: 'second' } },
      units: { renderer: { isolation: 'agent', role: 'presenter', src: 'shell/engine/present.js' } },
    }))
  }
  const names = async (dir: string) => {
    const found: string[] = []
    for (const sub of ['omnishell/interpreter', 'shell', 'shell/hatches', 'shell/engine']) {
      for await (const entry of Deno.readDir(path.join(dir, sub))) found.push(`/${sub}/${entry.name}`)
    }
    return found
  }
  try {
    await write(out)
    await write(plain)
    const release = await addressRelease(out, { sourceMaps: true, precompress: true })
    const bare = await addressRelease(plain)
    assert.deepEqual((await names(plain)).filter(name => name.includes('.map')), [])
    for (const address of Object.values(bare.imports).filter(name => name.endsWith('.js') && !name.includes('/vendor/'))) {
      assert.ok(!(await Deno.readTextFile(path.join(plain, address))).includes('sourceMappingURL'), address)
    }
    assert.deepEqual(Object.keys(release.imports).filter(name => name.endsWith('.map')), [], 'a page would prefetch a map it was given')

    const { TraceMap, traceSegment } = await import('npm:@jridgewell/trace-mapping@0.3.31')
    const trace = async (logical: string, marker: string) => {
      const address = release.imports[logical]
      const code = await Deno.readTextFile(path.join(out, address))
      const url = /\n\/\/# sourceMappingURL=(_immutable-([a-f0-9]{64})-\S+\.map)\n$/.exec(code)
      assert.ok(url, `${logical} names no map`)
      const bytes = await Deno.readFile(path.join(out, path.posix.dirname(address), url[1]))
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('')
      assert.equal(hash, url[2])
      const before = code.slice(0, code.indexOf(marker)).split('\n')
      assert.ok(code.includes(marker), `${logical} holds no ${marker}`)
      const map = new TraceMap(new TextDecoder().decode(bytes))
      const at = traceSegment(map, before.length - 1, before.at(-1)!.length)
      assert.ok(at && at.length > 1, `${logical}: ${marker} has no source`)
      // A lookup settles for the nearest segment before it, which hides a map shifted by a character.
      assert.equal(at[0], before.at(-1)!.length)
      return `${map.sources[at[1]!]}:${at[2]! + 1}:${at[3]}`
    }
    assert.equal(await trace('/shell/hatches/second.mjs', '"second-marker"'), '/shell/hatches/second.mjs:4:18')
    assert.equal(await trace('/shell/engine/present.js', '"present-marker"'), '/shell/engine/present.js:2:18')
    assert.match(await trace('/omnishell/interpreter/early-gestures.js', 'addEventListener'), /^\/omnishell\/interpreter\/early-gestures\.js:/)
    const map = (await names(out)).find(name => /-present\.js\.map$/.test(name) || /-presenter\.js\.map$/.test(name))!
    assert.ok((await Deno.readFile(path.join(out, map + '.br'))).length > 0)
  } finally {
    await Deno.remove(out, { recursive: true })
    await Deno.remove(plain, { recursive: true })
  }
})
