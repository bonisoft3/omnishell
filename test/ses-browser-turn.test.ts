import assert from 'node:assert/strict'
import { ensureSes, evaluateCaged } from '../interpreter/jessie.js'

Deno.test('browser cage evaluation yields with sealed intrinsics and no application code running', async () => {
  await ensureSes()
  const windowBefore = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const schedulerBefore = Object.getOwnPropertyDescriptor(globalThis, 'scheduler')
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  let calls = 0
  Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis })
  Object.defineProperty(globalThis, 'scheduler', { configurable: true, value: {
    yield: () => { entered.resolve(); return resume.promise },
  } })
  try {
    const evaluation = evaluateCaged('mark(); 42', { mark: () => { calls++ } })
    await entered.promise
    assert.equal(Object.isFrozen(Object.prototype), true)
    assert.equal(calls, 0)
    resume.resolve()
    assert.equal(await evaluation, 42)
    assert.equal(calls, 1)
  } finally {
    resume.resolve()
    if (windowBefore) Object.defineProperty(globalThis, 'window', windowBefore)
    else Reflect.deleteProperty(globalThis, 'window')
    if (schedulerBefore) Object.defineProperty(globalThis, 'scheduler', schedulerBefore)
    else Reflect.deleteProperty(globalThis, 'scheduler')
  }
})
