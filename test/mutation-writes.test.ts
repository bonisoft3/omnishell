import assert from 'node:assert/strict'
import { parseMutationWrites, assertMutationWrites } from '../interpreter/fragment.js'
import { parseHTML } from 'linkedom'
import { localMutationPrefix } from '../interpreter/document.js'
import { projectScreen } from '../read-markup.ts'

Deno.test('mutation outputs distinguish unknown, no writes and declared tables', () => {
  assert.equal(parseMutationWrites(undefined), null)
  assert.deepEqual(parseMutationWrites(''), [])
  assert.deepEqual(parseMutationWrites('archive_page, export_row'), ['archive_page', 'export_row'])
  for (const text of ['a,a', 'a,', '{table}', 'a?limit=1']) assert.throws(() => parseMutationWrites(text))
  assertMutationWrites({ updates: [{ entity: 'anything' }] }, null, 'source')
  assertMutationWrites({ updates: [] }, [], 'source')
  assert.throws(() => assertMutationWrites({ updates: [{}] }, [], 'source'))
  assertMutationWrites({ updates: [{}] }, ['source'], 'source')
  assert.throws(() => assertMutationWrites({ updates: [{ entity: 'allowed' }, { entity: 'other' }] }, ['allowed'], 'source'))
  for (const result of [{ effects: [{}] }, { then: { type: 'later' } }]) {
    assert.throws(() => assertMutationWrites(result, ['source'], 'source'))
  }
})

Deno.test('markup projects mutation output tables, including nested producers', () => {
  const projected = projectScreen('<div data-live="source"><template data-item><div data-live="detail" data-on-mutation="fold" data-mutation-writes="archive_page"></div></template></div>')
  assert(projected.writes.some(write => write.table === 'archive_page' && write.op === 'reduce'))
  assert.throws(() => projectScreen('<div data-live="source" data-mutation-writes="archive_page"></div>'))
})

Deno.test('local prefix proof rejects incomplete or response-affecting dependencies', () => {
  const cfg = {local: {summary: 'tab'}}
  const read = (html: string, config = cfg) => localMutationPrefix(parseHTML(html).document.firstElementChild, config)
  const good = '<section><div data-live="team"><h1>Team</h1><div data-live="match" data-on-mutation="fold" data-mutation-writes="summary"></div><div data-live="summary"></div></div></section>'
  assert.equal(typeof read(good), 'function')
  for (const html of [
    good.replace('data-mutation-writes="summary"', ''),
    good.replace('data-mutation-writes="summary"', 'data-mutation-writes="team"'),
    good.replace('<h1>Team</h1>', '<div data-live="summary"><h1>Changes</h1></div>'),
    good.replace('<h1>Team</h1>', '<div data-live="summary"><template data-item><h1>Later title</h1></template></div>'),
    good.replace('<h1>Team</h1>', '<div data-live="match" data-hydrating><h1>Pending title</h1></div>'),
    good.replace('<h1>Team</h1>', '<div data-machine="{&quot;always&quot;:{}}"></div>'),
    good.replace('<h1>Team</h1>', '<span data-text-format="custom"></span>'),
    good.replace('data-live="team"', 'data-live="team" data-select="*,summary(*)"'),
    good.replace('data-live="team"', 'data-live="team" data-template="shared"'),
    '<section><div data-live="summary"></div></section>',
  ]) assert.equal(read(html), null, html)
  assert.equal(read(good, {...cfg, endowments: {handler: ['clock']}} as typeof cfg), null)
  assert.notEqual(read(good, {...cfg, endowments: {handler: ['Intl']}} as typeof cfg), null)
  const {document} = parseHTML(good)
  const detached = document.createElement('template')
  detached.innerHTML = '<div data-live="match" data-on-mutation="unknown"></div>'
  const region = document.querySelector('[data-live="team"]') as Element & {_prontoItemTemplates: HTMLTemplateElement[]}
  region._prontoItemTemplates = [detached]
  assert.equal(localMutationPrefix(document.firstElementChild, cfg), null)
})

Deno.test('local prefix admits passive local charts and remote embed dependencies', () => {
  const cfg = {local: {summary: 'tab'}, schema: {team: {fields: [{name: 'state_id', ref: 'summary'}]}}}
  const chart = {field: 'state', initial: 'idle', states: {idle: {on: {click: {effect: {op: 'create', entity: 'team'}}}}}}
  const html = (machine: unknown, select = '*,country(name)') => `<section><div data-live="team" data-select="${select}"><h1>Team</h1><div data-live="summary" data-machine='${JSON.stringify(machine)}'><span data-text-format="custom"></span></div></div></section>`
  const read = (markup: string) => localMutationPrefix(parseHTML(markup).document.firstElementChild, cfg)
  assert.equal(typeof read(html(chart)), 'function')
  assert.equal(read(html(chart, '*,state_id(name)')), null)
  assert.equal(read(html(chart).replace('<h1>', '<i data-read-extra="team?select=state_id(name)"></i><h1>')), null)
  assert.equal(read(html(chart).replace('<h1>', '<div data-live="team" data-hydrating><span data-text-format="custom"></span></div><h1>')), null)
  for (const addition of [
    {always: 'idle'}, {after: {'1': 'idle'}}, {invoke: {src: 'observe'}},
    {entry: {assign: {value: 1}}}, {exit: {effect: {entity: 'team'}}},
    {on: {refused: {effect: {entity: 'team'}}}}, {on: {sync_ack: {raise: 'click'}}},
  ]) assert.equal(read(html({...chart, ...addition})), null)
  assert.equal(read(html(chart).replace('<h1>Team</h1>', '').replace('</section>', '<h1>Late title</h1></section>')), null)
})
