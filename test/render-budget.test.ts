import assert from 'node:assert/strict'
import { renderBudget } from '../interpreter/render.js'

Deno.test('concurrent regions share one browser turn and short work stays synchronous', async () => {
  let time = 0
  let yields = 0
  const turn = Promise.withResolvers<void>()
  const budget = renderBudget(() => time, () => { yields++; return turn.promise })
  assert.equal(budget(), undefined)
  time = 9
  const first = budget()
  assert.equal(budget(), first)
  assert.equal(yields, 1)
  turn.resolve()
  await first
  assert.equal(budget(), undefined)
  time = 20
  budget.reset()
  assert.equal(budget(), undefined)
  assert.equal(yields, 1)
  time = 25
  const second = budget()
  assert.equal(yields, 2)
  turn.resolve()
  await second
})

Deno.test('default renderBudget fallback yields without scheduler.yield and leaks no ports', async () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'scheduler')
  Object.defineProperty(globalThis, 'scheduler', { configurable: true, value: undefined })
  let time = 0
  try {
    const budget = renderBudget(() => time)
    assert.equal(budget(), undefined)
    time = 10
    await budget()
  } finally {
    if (prev) Object.defineProperty(globalThis, 'scheduler', prev)
    else Reflect.deleteProperty(globalThis, 'scheduler')
  }
})
