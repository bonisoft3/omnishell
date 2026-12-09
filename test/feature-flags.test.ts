import assert from 'node:assert/strict'
import { clientFlagProvider, evaluateFlagRows } from '../interpreter/feature-flags.js'

Deno.test('a stale provider keeps its last snapshot and resolves the new variant when sync returns', () => {
  let owner: string | null = null
  const provider = clientFlagProvider(['banner'], () => owner)
  const row = (defaultVariant: string) => ({ id: 'banner', evaluators: {}, definition: {
    state: 'ENABLED', variants: { red: 1, blue: 2 }, defaultVariant,
    targeting: { if: [{ '==': [{ var: 'targetingKey' }, 'subscriber'] }, 'blue', null] },
  } })
  try {
    assert.equal(provider.status, 'NOT_READY')
    assert.throws(() => provider.snapshot(), /not synced/)
    provider.update([row('red')])
    assert.equal(provider.status, 'READY')
    assert.deepEqual(provider.snapshot(), { values: { banner: 1 }, variants: { banner: 'red' } })
    provider.connected(false)
    assert.equal(provider.status, 'STALE')
    assert.equal(provider.snapshot().values.banner, 1)
    owner = 'subscriber'
    assert.equal(provider.snapshot().variants.banner, 'blue')
    owner = null
    provider.connected(true)
    provider.update([row('blue')])
    assert.equal(provider.status, 'READY')
    assert.equal(provider.snapshot().values.banner, 2)
    assert.throws(() => provider.update([]), /FLAG_NOT_FOUND: banner/)
  } finally { provider.close() }
})

Deno.test('nested targeting references survive database key reordering', () => {
  const inner = { '==': [{ var: 'targetingKey' }, 'member'] }
  const outer = { $ref: 'inner' }
  const definition = {
    state: 'ENABLED', variants: { blue: 1, red: 2 }, defaultVariant: 'red',
    targeting: { if: [{ $ref: 'outer' }, 'blue', 'red'] },
  }
  for (const evaluators of [{ inner, outer }, { outer, inner }]) {
    const rows = [{ id: 'banner', definition, evaluators }]
    assert.equal(evaluateFlagRows(rows, ['banner'], 'member').variants.banner, 'blue')
    assert.equal(evaluateFlagRows(rows, ['banner'], null).variants.banner, 'red')
  }
})

Deno.test('a live flag read waits for a newly deployed key after the first Electric snapshot', async () => {
  const { createStore } = await import('../interpreter/data-sync.js')
  const { createMechaClient } = await import('../interpreter/vendor/mecha-client.js')
  let changed!: () => void
  const row = (id: string) => ({ id, evaluators: {}, definition: {
    state: 'ENABLED', variants: { on: true }, defaultVariant: 'on',
  } })
  const collection = {
    toArray: [row('existing')],
    isReady: () => true,
    subscribeChanges(notify: () => void) { changed = notify; return () => {} },
    cleanup() {},
  }
  const store = createStore('', { flags: ['existing', 'new'], tables: ['pronto_client_flags'] }, {
    createClient: config => ({ ...createMechaClient({ ...config, tables: [] }), collections: { pronto_client_flags: collection } }),
  })
  try {
    let finished = false
    const read = store.query('flags').then(rows => { finished = true; return rows })
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.equal(finished, false)
    assert.equal(store.flagSnapshot(), undefined)
    collection.toArray.push(row('new'))
    changed()
    assert.deepEqual(await read, [{ existing: true, new: true }])
    assert.deepEqual(store.flagSnapshot(true).variants, { existing: 'on', new: 'on' })
  } finally { await store.close() }
})

Deno.test('a local button runs before sync and a button reading flags resumes when its variant arrives', async () => {
  const { mountScreen } = await import('./screen-harness.ts')
  const { ClientFlagsPending } = await import('../interpreter/fragment.js')
  const files = {
    'home.html': '<section class="screen" data-screen="home"><div data-live="cell"><template data-item><div><button class="plain" data-on-click="plain">Local</button><button class="flag" data-on-click="flag">Variant</button></div></template></div></section>',
    'home.css': '',
    'plain.js': '({event}) => ({updates: [{op:"patch", entity:"cell", id:event.id, row:{result:"local"}}]})',
    'flag.js': '({context,event}) => ({updates: [{op:"patch", entity:"cell", id:event.id, row:{result:context.flags.banner}}]})',
  }
  const m = await mountScreen({
    route: { screen: 'home', files: { html: 'home.html', css: 'home.css', handlers: ['plain.js', 'flag.js'] }, states: ['loading', 'empty', 'populated'] },
    files, tables: { cell: [{ id: 'one', result: '' }] }, seed: 1,
  })
  const pending = Promise.withResolvers<void>()
  const waiting = Promise.withResolvers<void>()
  let seeded = false
  try {
    Object.assign(m.store, {
      waitForFlags() { waiting.resolve(); return pending.promise },
      flagSnapshot() {
        if (!seeded) throw new ClientFlagsPending('client flags have not synced')
        return { values: { banner: 'blue' } }
      },
    })
    m.fire('.plain')
    await m.settle()
    assert.equal(m.rows('cell')[0].result, 'local')
    m.fire('.flag')
    await waiting.promise
    assert.equal(m.rows('cell')[0].result, 'local')
    seeded = true
    pending.resolve()
    await m.settle()
    assert.equal(m.rows('cell')[0].result, 'blue')
  } finally { pending.resolve(); await m.stop() }
})
