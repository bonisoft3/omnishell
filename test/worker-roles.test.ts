import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { FIXTURE_CARRIERS } from '../interpreter/fixture-types.js'
import { prepareWorker, roleFactory } from '../server/prepare-worker.ts'
import { appRenderer } from '../server/worker-document.ts'
import { evaluateRole } from '../interpreter/jessie.js'

Deno.test('startup role factories isolate request closures and reject global retention', async () => {
  const factory = await evaluateRole(roleFactory('let value; (input) => { const previous = value; value = input; return previous; }', 'handler'))
  const first = factory()
  assert.equal(first('secret'), undefined)
  assert.equal(first('next'), 'secret')
  assert.equal(factory()('other request'), undefined)
  const global = await evaluateRole(roleFactory('(value) => { globalThis.retained = value; }', 'handler'))
  assert.throws(() => global()('secret'), TypeError)
  const renderer = await evaluateRole(roleFactory('export default (ctx) => ctx.label', 'renderer'))
  assert.equal(renderer()({ label: 'rendered' }), 'rendered')
})

Deno.test('worker startup resolves Statechart and preserves role grants', async () => {
  const root = await Deno.makeTempDir()
  try {
    await Deno.mkdir(`${root}/public/shell/handlers`, { recursive: true })
    await Deno.writeTextFile(`${root}/public/shell/shell.json`, JSON.stringify({ routes: [{files: {handlers: ['shell/handlers/step.js']}}], endowments: {'shell/handlers/step.js': ['Statechart']} }))
    await Deno.writeTextFile(`${root}/public/shell/handlers/step.js`, '({ context }) => context')
    await prepareWorker(`${root}/public`, `${root}/generated`)
    const startup = await import(`file://${root}/generated/jessie-startup.js`)
    assert.equal(typeof startup.SAFE_ENDOWMENTS.Statechart, 'function')
    await evaluateRole('(value) => value')
    const handler = startup.evaluateRole('(value) => value')
    assert.equal(typeof handler, 'function')
    assert.equal(handler('synchronous startup'), 'synchronous startup')
    const roles = JSON.parse(await Deno.readTextFile(`${root}/generated/roles.json`))
    assert.deepEqual(roles[0].endowments, ['Statechart'])
  } finally {
    await Deno.remove(root, { recursive: true })
  }
})

Deno.test('prepareWorker bundles .jsonl seed files so SSR renders seeded local tables', async () => {
  const keys = ['fetch', 'location', 'localStorage', 'CSS', 'requestAnimationFrame', '__mechaClient', '__prontoViews']
  const saved = keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const root = await Deno.makeTempDir()
  try {
    await Deno.mkdir(`${root}/public/shell/screens`, { recursive: true })
    await Deno.mkdir(`${root}/public/shell/seed`, { recursive: true })
    const cfg = {
      app: 'Seeded SSR app',
      tables: [],
      carriers: FIXTURE_CARRIERS,
      local: { notes: 'tab' },
      seedFiles: { notes: '/shell/seed/notes.jsonl' },
      schema: { notes: { durability: 'tab', fields: [{ name: 'id', type: 'text', pk: true }, { name: 'title', type: 'text' }] } },
      routes: [{ path: '/', screen: 'home', ssr: 'ssr', nav: { strip: false }, files: { html: 'shell/screens/home.html', css: 'shell/screens/home.css', handlers: [] } }],
    }
    await Deno.writeTextFile(`${root}/public/shell/shell.json`, JSON.stringify(cfg))
    await Deno.writeTextFile(`${root}/public/shell/index.html`, '<html lang="en"><head></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>')
    await Deno.writeTextFile(`${root}/public/shell/screens/home.html`, '<section class="screen" data-screen="home"><ul data-live="notes"><li data-text="{title}"></li></ul></section>')
    await Deno.writeTextFile(`${root}/public/shell/screens/home.css`, 'li { color: black }')
    await Deno.writeTextFile(`${root}/public/shell/seed/notes.jsonl`, '{"id":"n1","title":"Seeded note"}\n')

    await prepareWorker(`${root}/public`, `${root}/generated`)
    const assets = JSON.parse(await Deno.readTextFile(`${root}/generated/assets.json`)) as Record<string, string>
    assert.equal(assets['/shell/seed/notes.jsonl'], '{"id":"n1","title":"Seeded note"}\n')

    const render = appRenderer(assets, 'https://app.example')
    const result = await render(new Request('https://app.example/'), {
      read() { throw new Error('a seeded local table must not read the server') },
    })
    assert.equal(result.status, 200)
    const { document } = parseHTML(result.html)
    assert.equal(document.querySelector('[data-served] li')?.textContent, 'Seeded note')
  } finally {
    await Deno.remove(root, { recursive: true })
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
