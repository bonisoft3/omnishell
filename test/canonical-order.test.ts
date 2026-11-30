import assert from 'node:assert/strict'
import { fakeElectric } from '../../../libraries/mecha/packages/client/src/fake-electric.ts'
import { FIXTURE_CARRIERS } from '../interpreter/fixture-types.js'
import { tick, until, withBrowser } from '../interpreter/smoke-browser.js'

const diagnostics = globalThis as typeof globalThis & {
  __prontoViews: Map<string, { view: { toArray: { id: string }[] } }>;
  __mechaClient: { collections: { item: { size: number } } };
};

Deno.test({ name: 'canonical date and UUID top-k stays bounded across live refill and ties', sanitizeOps: false, sanitizeResources: false, async fn() {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const row = (n: number, day: string, txid = 1) => ({ id: id(n), owner: id(999), day, txid: String(txid) })
  const rows = Array.from({ length: 100 }, (_, n) => row(n + 1, `2026-${String(1 + Math.floor(n / 28)).padStart(2, '0')}-${String(n % 28 + 1).padStart(2, '0')}`))
  rows.push(row(101, '2026-11-25'), row(102, '2026-11-25'))
  const fake = fakeElectric({ schema: { item: { id: { type: 'uuid' }, owner: { type: 'uuid' }, day: { type: 'date' }, txid: { type: 'int8' } } }, rows: { item: rows } })
  const carriers = {
    ...FIXTURE_CARRIERS,
    types: { ...FIXTURE_CARRIERS.types,
      date: { ...FIXTURE_CARRIERS.types.date, pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      uuid: { ...FIXTURE_CARRIERS.types.uuid, pattern: '^[0-9a-f-]{36}$' },
    },
    aliases: { ...FIXTURE_CARRIERS.aliases, calendar_day: 'date' },
  }
  const online = Object.getOwnPropertyDescriptor(navigator, 'onLine')
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  try {
    await withBrowser({ fetch: fake.fetcher }, async (createStore: Function) => {
      const store = createStore('http://fake', {
        carriers, tables: ['item'], read: { item: 'lazy' },
        schema: { item: { durability: 'live', fields: [{ name: 'id', type: 'uuid' }, { name: 'owner', type: 'uuid' }, { name: 'day', type: 'calendar_day' }] } },
      })
      const opts = { filter: `owner=eq.${id(999)}&limit=1`, order: 'day.desc,id.asc' }
      const stop = store.subscribe('item', () => {}, opts)
      const current = async (expected: number) => {
        await until(() => [...diagnostics.__prontoViews.values()][0]?.view.toArray[0]?.id === id(expected), `top row ${expected}`)
        assert.deepEqual((await store.query('item', opts.order, { ...opts, current: true })).map((r: { id: string }) => r.id), [id(expected)])
      }
      try {
        assert.equal((await store.query('item', opts.order, opts))[0].id, id(101))
        await tick(30)
        assert.ok(diagnostics.__mechaClient.collections.item.size < 10, 'initial top-k must not retain the entire owner history')
        fake.push('item', { operation: 'insert', value: row(103, '2026-11-26', 20), txid: 20 })
        await current(103)
        fake.push('item', { operation: 'delete', value: row(103, '2026-11-26', 21), txid: 21 })
        await current(101)
        fake.push('item', { operation: 'delete', value: row(101, '2026-11-25', 22), txid: 22 })
        await current(102)
        fake.push('item', { operation: 'update', value: row(1, '2026-11-27', 23), txid: 23 })
        await current(1)
        fake.push('item', { operation: 'update', value: row(1, '2026-01-01', 24), txid: 24 })
        await current(102)
        fake.push('item', { operation: 'delete', value: row(102, '2026-11-25', 25), txid: 25 })
        await current(100)
        assert.ok(fake.subsets.every(s => s.url.searchParams.has('subset__limit') || s.where.includes('"day"')), 'unlimited acquisition must be confined to an ordered boundary, never the whole owner history')
        fake.push('item', { operation: 'insert', value: { ...row(104, '2026-01-01', 26), day: null }, txid: 26 })
        await current(104)
        const asc = { ...opts, order: 'day.asc,id.asc' }
        const stopAsc = store.subscribe('item', () => {}, asc)
        try {
          assert.equal((await store.query('item', asc.order, { ...asc, current: true }))[0].id, id(104), 'existing nulls-first behavior is unchanged in either direction')
          fake.push('item', { operation: 'delete', value: { ...row(104, '2026-01-01', 27), day: null }, txid: 27 })
          await current(100)
          await until(() => [...diagnostics.__prontoViews].find(([key]) => key.includes('day.asc'))?.[1].view.toArray[0]?.id === id(1), 'ascending refill after deleting null')
        } finally { stopAsc() }
      } finally { stop() }
    })
  } finally {
    if (online) Object.defineProperty(navigator, 'onLine', online)
    else Reflect.deleteProperty(navigator, 'onLine')
  }
} })
