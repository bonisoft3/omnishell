import http from 'node:http'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { chromium, expect } from '@playwright/test'
import { markup, css } from './screen.js'
import program from './program.json' with { type: 'json' }
import actions from './actions.json' with { type: 'json' }
const files = {
  'program.html': markup(program),
  'actions.html': markup(actions),
  'style.css': css,
  'browser.js': await readFile('multiselect/browser.bundle.js', 'utf8'),
  ...JSON.parse(await readFile('multiselect/handlers.json', 'utf8'))
}
files['vendor/ses.umd.min.js'] = files['omnishell/interpreter/vendor/ses.umd.min.js'] = await readFile(
  '../../interpreter/vendor/ses.umd.min.js',
  'utf8'
)
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.slice(1)
  if (!name) {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      '<!doctype html><html><head><title>Multi-select comparison</title></head><body><main></main><button id="outside">Outside</button><script type="module" src="/browser.js"></script></body></html>'
    )
    return
  }
  if (!Object.hasOwn(files, name)) {
    res.writeHead(404)
    res.end(name)
    return
  }
  res.setHeader(
    'Content-Type',
    name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript'
  )
  res.end(files[name])
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: true }),
  page = await browser.newPage(),
  errors = [],
  results = { errors, comparisons: [], generated: [], mutations: [] }
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(15000)
const snapshot = () =>
  page.getByRole('option').evaluateAll((nodes) =>
    nodes.map((node) => ({
      label: node.textContent,
      selected: node.getAttribute('aria-selected') === 'true',
      disabled: node.getAttribute('aria-disabled') === 'true'
    }))
  )
const writes = async (mode, field) =>
  (await page.evaluate((mode) => (mode === 'reference' ? reference.writes : probe.store.writes), mode)).map(
    (value) => ({ ...value, [field]: [...value[field]].sort() })
  )
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => ready)
  for (const [name, widget] of Object.entries({ program, actions })) {
    const enabled = [...widget.options].sort((a, b) => a.order - b.order).filter((item) => !item.disabled),
      runs = {}
    for (const mode of ['reference', 'candidate']) {
      await page.evaluate(({ mode, name }) => start(mode, name), { mode, name })
      const steps = []
      await page.getByRole('option', { name: enabled[0].label, exact: true }).click()
      await page.evaluate(() => probe.settle())
      steps.push(await snapshot())
      for (const key of ['ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowUp', 'Home', ' ', 'End', ' ']) {
        await page.keyboard.press(key)
        await page.evaluate(() => probe.settle())
        steps.push(await snapshot())
      }
      runs[mode] = {
        steps,
        writes: await writes(mode, widget.output.field),
        groups: await page.getByRole('group').count(),
        multiselectable: await page.getByRole('listbox').getAttribute('aria-multiselectable')
      }
      await page.evaluate(() => probe.stop())
    }
    assert.deepEqual(runs.candidate, runs.reference)
    results.comparisons.push({ name, ...runs.candidate })
    const mutationRuns = {}
    for (const mode of ['reference', 'candidate']) {
      await page.evaluate(({ mode, name }) => start(mode, name), { mode, name })
      await page.evaluate(({ mode, id }) => (mode === 'reference' ? reference.admit([id]) : probe.store.admit([id])), {
        mode,
        id: enabled[0].id
      })
      await page.evaluate(() => probe.settle())
      assert.equal((await writes(mode, widget.output.field)).length, 0)
      await page.getByRole('option', { name: enabled[1].label, exact: true }).click()
      await page.evaluate(() => probe.settle())
      await page.evaluate(
        ({ mode, id }) =>
          mode === 'reference' ? reference.change(id, { disabled: true }) : probe.store.change(id, { disabled: true }),
        { mode, id: enabled[1].id }
      )
      await page.evaluate(() => probe.settle())
      await page.evaluate(
        ({ mode, id }) =>
          mode === 'reference' ? reference.change(id, { order: -100 }) : probe.store.change(id, { order: -100 }),
        { mode, id: enabled.at(-1).id }
      )
      await page.evaluate(() => probe.settle())
      await page.evaluate(({ mode, id }) => (mode === 'reference' ? reference.remove(id) : probe.store.remove(id)), {
        mode,
        id: enabled[0].id
      })
      await page.evaluate(() => probe.settle())
      const prior = await writes(mode, widget.output.field)
      await page.getByRole('option', { name: enabled.at(-1).label, exact: true }).click()
      await page.evaluate(() => probe.settle())
      mutationRuns[mode] = { state: await snapshot(), prior, writes: await writes(mode, widget.output.field) }
      await page.evaluate(() => probe.stop())
    }
    assert.deepEqual(mutationRuns.candidate, mutationRuns.reference)
    results.mutations.push({ name, ...mutationRuns.candidate })
    for (const option of widget.options) {
      const pair = {}
      for (const mode of ['reference', 'candidate']) {
        await page.evaluate(({ mode, name }) => start(mode, name), { mode, name })
        const node = page.getByRole('option', { name: option.label, exact: true })
        if (option.disabled) await node.dispatchEvent('click')
        else await node.click()
        await page.evaluate(() => probe.settle())
        pair[mode] = { state: await snapshot(), writes: await writes(mode, widget.output.field) }
        await page.evaluate(() => probe.stop())
      }
      assert.deepEqual(pair.candidate, pair.reference)
      results.generated.push({ name, id: option.id, disabled: option.disabled, passed: true })
    }
  }
  results.missingEndpoints = []
  for (const removed of ['anchor', 'current']) {
    const pair = {}
    for (const mode of ['reference', 'candidate']) {
      await page.evaluate((mode) => start(mode), mode)
      await page.getByRole('option', { name: 'Draw', exact: true }).click()
      await page.evaluate(() => probe.settle())
      await page.keyboard.press('Shift+ArrowDown')
      await page.evaluate(() => probe.settle())
      await page.evaluate(({ mode, id }) => (mode === 'reference' ? reference.remove(id) : probe.store.remove(id)), {
        mode,
        id: removed === 'anchor' ? 'draw' : 'write'
      })
      await page.evaluate(() => probe.settle())
      if (removed === 'current') {
        await page.getByRole('option', { name: 'Draw', exact: true }).click()
        await page.evaluate(() => probe.settle())
      }
      await page.keyboard.press('Shift+ArrowDown')
      await page.evaluate(() => probe.settle())
      pair[mode] = { state: await snapshot(), writes: await writes(mode, 'tools') }
      await page.evaluate(() => probe.stop())
    }
    assert.deepEqual(pair.candidate, pair.reference)
    results.missingEndpoints.push({ removed, ...pair.candidate })
  }
  await page.evaluate(() => start('candidate'))
  await page.getByRole('option', { name: 'Draw', exact: true }).click()
  await page.evaluate(() => probe.settle())
  const modifierResults = await page.locator('#list').evaluate((node) =>
    ['ctrlKey', 'altKey', 'metaKey'].map((modifier) => {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        [modifier]: true,
        bubbles: true,
        cancelable: true
      })
      node.dispatchEvent(event)
      return { modifier, cancelled: event.defaultPrevented }
    })
  )
  await page.evaluate(() => probe.settle())
  assert.deepEqual(
    modifierResults.map((result) => result.cancelled),
    [false, false, false]
  )
  assert.equal(await page.evaluate(() => probe.store.writes.length), 1)
  results.modifiers = modifierResults
  await page.screenshot({ path: 'multiselect/gallery.png', fullPage: true })
  const count = await page.evaluate(() => probe.store.writes.length)
  await page.evaluate(() => {
    window.retiredStore = probe.store
    return probe.stop()
  })
  await page.locator('#list').dispatchEvent('keydown', { key: ' ' })
  assert.equal(await page.evaluate(() => retiredStore.writes.length), count)
  results.teardown = true
  assert.deepEqual(errors, [])
  results.passed = true
} finally {
  await writeFile('multiselect/results.json', JSON.stringify(results, null, 2) + '\n')
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
console.log(
  JSON.stringify({
    passed: results.passed,
    comparisons: results.comparisons.length,
    generated: results.generated.length
  })
)
