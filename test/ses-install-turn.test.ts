import assert from 'node:assert/strict'
import { ensureSes, evaluateCaged } from '../interpreter/jessie.js'

Deno.test('browser installation yields before atomic lockdown while every application evaluation waits', async () => {
  const windowBefore = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const schedulerBefore = Object.getOwnPropertyDescriptor(globalThis, 'scheduler')
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let turns = 0, calls = 0
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis })
  Object.defineProperty(globalThis, 'scheduler', { configurable: true, value: {
    yield: () => {
      if (++turns === 1) { entered.resolve(); return resume.promise }
      assert.equal(Object.isFrozen(Object.prototype), true)
      return Promise.resolve()
    },
  } })
  try {
    const ready = ensureSes()
    assert.equal(ensureSes(), ready)
    const evaluation = evaluateCaged('mark(); 42', { mark: () => { calls++ } })
    await entered.promise
    assert.equal(calls, 0)
    assert.equal(Object.isFrozen(Object.prototype), false)
    resume.resolve()
    await ready
    assert.equal(Object.isFrozen(Object.prototype), true)
    assert.equal(await evaluation, 42)
    assert.equal(calls, 1)
    assert.equal(turns, 2)
  } finally {
    resume.resolve()
    if (windowBefore) Object.defineProperty(globalThis, 'window', windowBefore)
    else Reflect.deleteProperty(globalThis, 'window')
    if (schedulerBefore) Object.defineProperty(globalThis, 'scheduler', schedulerBefore)
    else Reflect.deleteProperty(globalThis, 'scheduler')
  }
})
