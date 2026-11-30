import assert from 'node:assert/strict'
import { parseHTML } from 'linkedom'
import { renderInto } from '../interpreter/render.js'

Deno.test('a text renderer adopts matching SSR text without replacing the reader’s selection', () => {
  const { document } = parseHTML('<div>2</div>')
  const target = document.querySelector('div')!
  const text = target.firstChild
  const render = (value: string) => [value]
  renderInto(render, '2', target, new Map())
  assert.equal(target.firstChild, text)
  renderInto(render, '3', target, new Map())
  assert.equal(target.textContent, '3')
})

Deno.test('matching text cannot stand in for a renderer’s different node structure', () => {
  const { document } = parseHTML('<div><strong>2</strong></div>')
  const target = document.querySelector('div')!
  renderInto((value: string) => [value], '2', target, new Map())
  assert.equal(target.firstChild!.nodeType, 3)
  assert.equal(target.children.length, 0)
  renderInto((value: string) => [{tag: 'strong', children: [value]}], '2', target, new Map())
  assert.equal(target.firstElementChild!.localName, 'strong')
})

Deno.test('adopting text does not preserve stale sibling nodes', () => {
  const { document } = parseHTML('<div>2<!--stale--></div>')
  const target = document.querySelector('div')!
  renderInto((value: string) => [value], '2', target, new Map())
  assert.equal(target.childNodes.length, 1)
  assert.equal(target.firstChild!.nodeType, 3)
})

Deno.test('pure projections share descriptions within a pass, never DOM nodes or later passes', () => {
  const { document } = parseHTML('<html><body><div></div><div></div><div></div></body></html>')
  const targets = [...document.querySelectorAll('div')]
  let calls = 0
  const render = (source: string) => {
    calls++
    return [{ tag: 'svg', children: [
      { tag: 'defs', children: [{ tag: 'linearGradient', attrs: { id: 'paint' } }] },
      { tag: 'path', attrs: { d: source, stroke: 'url(#paint)' } },
    ] }]
  }
  const pass = new Map()
  renderInto(render, 'M0 0', targets[0], pass)
  renderInto(render, 'M0 0', targets[1], pass)
  assert.equal(calls, 1)
  assert.notEqual(targets[0].firstChild, targets[1].firstChild)
  assert.notEqual(targets[0].querySelector('linearGradient')!.id, targets[1].querySelector('linearGradient')!.id)
  for (const target of targets.slice(0, 2)) {
    assert.equal(target.querySelector('path')!.getAttribute('stroke'), `url(#${target.querySelector('linearGradient')!.id})`)
  }
  renderInto(render, 'M0 0', targets[2], new Map())
  assert.equal(calls, 2)
  renderInto(render, 'M1 1', targets[0], pass)
  assert.equal(calls, 3)
  const unchanged = targets[0].firstChild
  renderInto(render, 'M1 1', targets[0], new Map())
  assert.equal(calls, 3)
  assert.equal(targets[0].firstChild, unchanged)
})

Deno.test('a replacement renderer invalidates the target and has its own projection inputs', () => {
  const { document } = parseHTML('<div></div>')
  const target = document.querySelector('div')!
  const pass = new Map()
  renderInto((value: string) => [value], 'same', target, pass)
  renderInto((value: string) => [`new ${value}`], 'same', target, pass)
  assert.equal(target.textContent, 'new same')
})

Deno.test('failed projections are neither admitted to a pass nor marked built on a target', () => {
  const { document } = parseHTML('<div></div>')
  const target = document.querySelector('div')!
  const pass = new Map()
  let calls = 0
  const render = () => { calls++; throw new Error('projection failed') }
  for (let i = 0; i < 2; i++) assert.throws(() => renderInto(render, 'same', target, pass), /projection failed/)
  assert.equal(calls, 2)
  assert.equal(pass.get(render).size, 0)
  assert.equal(target.textContent, '')
  const invalid = () => { calls++; return [{ tag: 'script' }] }
  for (let i = 0; i < 2; i++) assert.throws(() => renderInto(invalid, 'same', target, pass), /may not produce/)
  assert.equal(calls, 4)
  assert.equal(pass.get(invalid).size, 0)
  assert.equal(target.textContent, '')
})

Deno.test('first projection retains identical served structure and text nodes', () => {
  const { document } = parseHTML('<div><p><a rel="noopener noreferrer" target="_blank" href="/place">Map</a></p></div>')
  const target = document.querySelector('div')!
  const paragraph = target.firstChild
  const link = target.querySelector('a')!
  const text = link.firstChild
  const render = (value: string) => [{ tag: 'p', children: [{ tag: 'a', attrs: { href: '/place', target: '_blank' }, children: [value] }] }]
  renderInto(render, 'Map', target, new Map())
  assert.ok(target.firstChild === paragraph)
  assert.ok(target.querySelector('a') === link)
  assert.ok(link.firstChild === text)
  renderInto(render, 'Changed', target, new Map())
  assert.ok(target.firstChild !== paragraph)
  assert.equal(target.textContent, 'Changed')
})

Deno.test('served markup must match the sanitized tree including attributes and siblings', () => {
  for (const html of [
    '<p><a href="/other" rel="noopener noreferrer" target="_blank">Map</a></p>',
    '<p><a href="/place" target="_blank">Map</a></p>',
    '<p onclick="unsafe()"><a href="/place" rel="noopener noreferrer" target="_blank">Map</a></p>',
    '<p><a href="/place" rel="noopener noreferrer" target="_blank">Map</a></p><!--stale-->',
  ]) {
    const { document } = parseHTML(`<div>${html}</div>`)
    const target = document.querySelector('div')!
    const before = target.firstChild
    renderInto(() => [{ tag: 'p', children: [{ tag: 'a', attrs: { href: '/place', target: '_blank' }, children: ['Map'] }] }], '', target, new Map())
    assert.ok(target.firstChild !== before)
    assert.equal(target.childNodes.length, 1)
    assert.equal(target.querySelector('p')!.hasAttribute('onclick'), false)
    assert.equal(target.querySelector('a')!.getAttribute('href'), '/place')
    assert.equal(target.querySelector('a')!.getAttribute('rel'), 'noopener noreferrer')
  }
})

Deno.test('adopted SVG tooltips receive their behavior once', () => {
  const { document, Event } = parseHTML('<div><svg><g><g role="tooltip"><text>Value</text></g></g></svg></div>')
  const target = document.querySelector('div')!
  const svg = target.querySelector('svg')!
  const trigger = svg.querySelector('g')!
  const tooltip = svg.querySelector('[role=tooltip]')!
  const listen = trigger.addEventListener.bind(trigger)
  const events: string[] = []
  trigger.addEventListener = ((...args: Parameters<typeof trigger.addEventListener>) => { events.push(args[0]); return listen(...args) }) as typeof trigger.addEventListener
  const render = () => [{ tag: 'svg', children: [{ tag: 'g', children: [{ tag: 'g', attrs: { role: 'tooltip' }, children: [{ tag: 'text', children: ['Value'] }] }] }] }]
  renderInto(render, '', target, new Map())
  assert.ok(target.firstChild === svg)
  renderInto(render, '', target, new Map())
  assert.deepEqual(events, ['pointermove', 'pointerleave', 'focusin'])
  tooltip.setAttribute('transform', 'translate(1 2)')
  trigger.dispatchEvent(new Event('pointerleave'))
  assert.equal(tooltip.hasAttribute('transform'), false)
})

Deno.test('scoped SVG gradient identities still require replacement on adoption', () => {
  const render = () => [{ tag: 'svg', children: [
    { tag: 'defs', children: [{ tag: 'linearGradient', attrs: { id: 'paint' } }] },
    { tag: 'path', attrs: { d: 'M0 0', stroke: 'url(#paint)' } },
  ] }]
  const server = parseHTML('<div></div>').document.querySelector('div')!
  renderInto(render, '', server, new Map())
  const target = parseHTML(server.outerHTML).document.querySelector('div')!
  const before = target.firstChild
  const oldId = target.querySelector('linearGradient')!.id
  renderInto(render, '', target, new Map())
  assert.ok(target.firstChild !== before)
  const nextId = target.querySelector('linearGradient')!.id
  assert.notEqual(nextId, oldId)
  assert.equal(target.querySelector('path')!.getAttribute('stroke'), `url(#${nextId})`)
})

Deno.test('nested adopted SVGs bind only their own tooltips', () => {
  const group = { tag: 'g', children: [{ tag: 'g', attrs: { role: 'tooltip' }, children: [{ tag: 'text', children: ['Value'] }] }] }
  const render = () => [{ tag: 'svg', children: [group, { tag: 'svg', children: [group] }] }]
  const server = parseHTML('<div></div>').document.querySelector('div')!
  renderInto(render, '', server, new Map())
  const { document, Event } = parseHTML(server.outerHTML)
  const target = document.querySelector('div')!
  const before = target.firstChild
  const tooltips = [...target.querySelectorAll('[role=tooltip]')]
  const registrations = tooltips.map(tooltip => {
    const trigger = tooltip.parentElement!
    const listen = trigger.addEventListener.bind(trigger)
    const events: string[] = []
    trigger.addEventListener = ((...args: Parameters<typeof trigger.addEventListener>) => { events.push(args[0]); return listen(...args) }) as typeof trigger.addEventListener
    return events
  })
  renderInto(render, '', target, new Map())
  renderInto(render, '', target, new Map())
  assert.ok(target.firstChild === before)
  assert.equal(tooltips.length, 2)
  for (const [i, tooltip] of tooltips.entries()) {
    assert.deepEqual(registrations[i], ['pointermove', 'pointerleave', 'focusin'])
    tooltip.setAttribute('transform', 'translate(1 2)')
    tooltip.parentElement!.dispatchEvent(new Event('pointerleave'))
    assert.equal(tooltip.hasAttribute('transform'), false)
  }
})
