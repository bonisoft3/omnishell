import assert from 'node:assert/strict'
import { evaluateRole } from '../interpreter/jessie.js'
import { stepWave } from '../../../libraries/mecha/packages/client/src/acquisition-driver.ts'
const reduce = await evaluateRole((await Deno.readTextFile(new URL('../../../libraries/mecha/packages/client/src/acquisition-reducer.js', import.meta.url))).replace('export default ', ''), 'handler')
const frozen = (value: any) => (globalThis as any).harden(value)
const step = (row: any, event: any) => stepWave(row, event, reduce)
const initial = () => ({ phase: 'idle', record: { requests: [], effects: [] } })
const receipt = (request: number, count: number | null, generation = 0) => ({ type: 'receipt', request, count, generation })
const seal = { type: 'seal', epoch: 0, members: [{ id: 0, limit: 40 }, { id: 1, limit: 40 }] }
Deno.test('generated wave histories conserve settlement and replay deterministically inside the Jessie cage', () => {
  const inputs: Record<string, object[]> = {
    receipt: [receipt(1, 80), receipt(1, 0), receipt(2, 0), receipt(3, null), receipt(1, 0, 1), receipt(999, 0)],
    failure: [{ type: 'failure', request: 1 }, { type: 'failure', request: 2 }],
    cancel: [{ type: 'cancel', id: 0 }, { type: 'cancel', id: 1 }],
  }
  const declaredEvents = ['receipt', 'failure', 'cancel']
  assert.deepEqual(Object.keys(inputs).sort(), [...declaredEvents].sort(), 'every declared running event needs adversarial inputs')
  const alphabet = declaredEvents.flatMap(type => inputs[type])
  let histories = 0
  const execute = (events: object[]) => {
    let row: any = initial()
    const fetched = new Set<number>(), settled = new Set<number>(), effects: object[] = []
    for (const event of [seal, ...events]) {
      const previous = JSON.stringify(row)
      const next = step(frozen(row), frozen(event))
      assert.equal(JSON.stringify(row), previous)
      row = next
      for (const effect of row.record.effects) {
        if (effect.kind === 'fetch') {
          assert(!fetched.has(effect.request.id)); fetched.add(effect.request.id)
          assert(effect.request.members.length > 0 && effect.request.members.length <= 64)
          assert(effect.request.limit === null || effect.request.limit <= 4096)
        }
        if (['resolve', 'reject', 'cancel'].includes(effect.kind)) {
          assert(!settled.has(effect.id), `duplicate settlement: ${JSON.stringify(events)}`)
          settled.add(effect.id)
        }
        assert.notEqual(effect.kind, 'certify', 'coverage belongs to native receipts')
        effects.push(effect)
      }
      assert(row.record.requests.length <= 3)
      if (row.phase === 'settled') {
        assert(row.record.requests.every((r: any) => r.state !== 'pending'))
        assert.equal(settled.size, seal.members.length)
      }
    }
    return JSON.parse(JSON.stringify({ row, effects }))
  }
  for (let code = 0; code < alphabet.length ** 4; code++) {
    let value = code
    const events = Array.from({ length: 4 }, () => { const event = alphabet[value % alphabet.length]; value = Math.floor(value / alphabet.length); return event })
    assert.deepEqual(execute(events), execute(JSON.parse(JSON.stringify(events))))
    histories++
  }
  console.log({ generatedHistories: histories, transitionApplicationsIncludingReplay: histories * 10 })
})
Deno.test('generation, unknown receipts, immutable membership and invalid bounds are explicit', () => {
  const sealed = step(initial(), frozen(seal))
  const stale = step(sealed, receipt(1, 0, 1))
  assert.equal(stale.record.effects.filter((e: any) => e.kind === 'fetch').length, 2)
  assert(!stale.record.effects.some((e: any) => e.kind === 'certify'))
  assert.deepEqual(stale.record.requests[0].members, sealed.record.requests[0].members)
  const unknown = step(sealed, receipt(999, 0))
  assert.deepEqual(unknown.record.requests, sealed.record.requests)
  assert.deepEqual(unknown.record.effects, [])
  for (const members of [[{ id: 0, limit: 4097 }], [{ id: 0, limit: 0 }], [{ id: 0, limit: 1 }, { id: 0, limit: 1 }]])
    assert.throws(() => step(initial(), { ...seal, members }), /invalid wave membership/)
  let row = step(sealed, receipt(1, 80))
  row = step(row, receipt(2, 0))
  assert.deepEqual(step(row, { type: 'cancel', id: 0 }).record.effects, [])
  row = step(row, { type: 'failure', request: 3 })
  assert.equal(row.phase, 'settled')
})

Deno.test('malformed receipt counts and generations fail rather than proving exhaustion', () => {
  const sealed = step(initial(), frozen(seal))
  for (const count of [-1, 0.5, NaN, Infinity]) assert.throws(() => step(sealed, receipt(1, count)), /invalid applied receipt/)
  for (const generation of [-1, 0.5, NaN, Infinity]) assert.throws(() => step(sealed, receipt(1, 0, generation)), /invalid applied receipt/)
})
