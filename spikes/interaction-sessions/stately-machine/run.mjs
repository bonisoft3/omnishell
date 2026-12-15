import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {startServer} from './server.mjs';

const server = await startServer();
const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const results = {environment: {node: process.version, chromium: browser.version(), react: '19.3.1', reactStately: '3.51.0'}, checks: {}};
async function bounded(label, operation) {
  let timer;
  try {
    await Promise.race([
      operation(),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), 30000); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
try {
  await page.goto(server.url);
  await page.waitForFunction(() => window.spike);
  results.checks.authority = await page.evaluate(() => spike.controller.inspect().authority);
  assert.ok(Object.values(results.checks.authority).every(value => value === 'undefined'));
  results.checks.machine = await page.evaluate(() => spike.controller.inspect().session);
  assert.deepEqual(results.checks.machine, {state: 'active', stopped: false});
  results.checks.commandGate = await page.evaluate(() => {
    const probe = spike.create();
    let message;
    try { probe.controller.command('toggle', 'atlas'); } catch (error) { message = error.message; }
    return {message, session: probe.controller.inspect().session, publications: probe.controller.inspect().publications, writes: probe.writes};
  });
  assert.deepEqual(results.checks.commandGate, {message: 'Command outside active session', session: {state: 'unadmitted', stopped: false}, publications: 0, writes: []});
  results.checks.admission = await page.evaluate(() => {
    try {
      spike.controller.admit({id: 'countries', items: [], selection: []});
    } catch (error) {
      return {message: error.message, state: spike.controller.inspect().session.state, writes: spike.writes.length};
    }
    throw new Error('Invalid admission unexpectedly succeeded');
  });
  assert.deepEqual(results.checks.admission, {message: 'Invalid admitted list items', state: 'active', writes: 0});
  results.checks.protocol = await page.evaluate(() => {
    const callbacks = spike.controller.debugCallbacks();
    const before = spike.controller.inspect().publications;
    const messages = [];
    try { callbacks.publish('{}', {}); } catch (error) { messages.push(error.message); }
    try { callbacks.publish(JSON.stringify(spike.controller.inspect().snapshot), {}); } catch (error) { messages.push(error.message); }
    return {messages, unchanged: spike.controller.inspect().publications === before};
  });
  assert.deepEqual(results.checks.protocol, {messages: ['Invalid Stately snapshot', 'Invalid Stately commands'], unchanged: true});
  results.checks.staleRemount = await page.evaluate(() => {
    const retained = spike.controller.debugCallbacks();
    spike.controller.admit({...spike.initial, selection: ['atlas']});
    const before = spike.controller.inspect().publications;
    const messages = [];
    try { retained.publish('{}', {}); } catch (error) { messages.push(error.message); }
    try { retained.output(['atlas']); } catch (error) { messages.push(error.message); }
    return {messages, unchanged: spike.controller.inspect().publications === before, writes: spike.writes.length};
  });
  assert.deepEqual(results.checks.staleRemount, {messages: ['Stale Stately publication', 'Stale Stately selection output'], unchanged: true, writes: 0});
  await page.evaluate(() => spike.controller.command('toggle', 'cirrus'));
  results.checks.multiple = await page.evaluate(() => ({selected: spike.controller.inspect().snapshot.selected, writes: spike.writes.slice()}));
  assert.deepEqual(results.checks.multiple, {selected: ['atlas', 'cirrus'], writes: [{id: 'countries', selection: ['atlas', 'cirrus']}]});
  await page.evaluate(() => { spike.controller.command('replace', 'atlas'); spike.controller.command('extend', 'ember'); });
  results.checks.range = await page.evaluate(() => ({selected: spike.controller.inspect().snapshot.selected, writes: spike.writes.slice()}));
  assert.deepEqual(results.checks.range, {selected: ['atlas', 'cirrus', 'drift', 'ember'], writes: [{id: 'countries', selection: ['atlas', 'cirrus']}, {id: 'countries', selection: ['atlas']}, {id: 'countries', selection: ['atlas', 'cirrus', 'drift', 'ember']}]});
  const beforeDisabled = await page.evaluate(() => spike.writes.length);
  await page.evaluate(() => spike.controller.command('toggle', 'boreal'));
  results.checks.disabled = await page.evaluate(() => ({selected: spike.controller.inspect().snapshot.selected, writes: spike.writes.length}));
  assert.deepEqual(results.checks.disabled, {selected: ['atlas', 'cirrus', 'drift', 'ember'], writes: beforeDisabled});
  results.checks.retainedDisabled = await page.evaluate(() => {
    const probe = spike.create();
    probe.controller.admit({...spike.initial, selection: ['atlas', 'boreal']});
    probe.controller.command('replace', 'atlas');
    return {selected: probe.controller.inspect().snapshot.selected, writes: probe.writes};
  });
  assert.deepEqual(results.checks.retainedDisabled, {selected: ['atlas'], writes: [{id: 'countries', selection: ['atlas']}]});
  results.checks.reentry = await page.evaluate(() => {
    let message;
    const probe = spike.create((output, controller) => {
      try { controller.command('toggle', 'atlas'); } catch (error) { message = error.message; }
    });
    probe.controller.admit(spike.initial);
    probe.controller.command('toggle', 'cirrus');
    return {message, writes: probe.writes, selected: probe.controller.inspect().snapshot.selected};
  });
  assert.deepEqual(results.checks.reentry, {message: 'Reentrant list session call', writes: [{id: 'countries', selection: ['atlas', 'cirrus']}], selected: ['atlas', 'cirrus']});
  const beforeAdmission = await page.evaluate(() => spike.writes.length);
  await page.evaluate(() => spike.controller.admit({id: 'countries', items: spike.initial.items.filter(item => item.id !== 'cirrus'), selection: ['drift']}));
  results.checks.removalAndAdmission = await page.evaluate(() => ({snapshot: spike.controller.inspect().snapshot, writes: spike.writes.length}));
  assert.deepEqual(results.checks.removalAndAdmission, {snapshot: {items: [{id: 'atlas', label: 'Atlas', disabled: false}, {id: 'boreal', label: 'Boreal', disabled: true}, {id: 'drift', label: 'Drift', disabled: false}, {id: 'ember', label: 'Ember', disabled: false}], selected: ['drift'], focused: null}, writes: beforeAdmission});
  results.checks.dispose = await page.evaluate(() => {
    const retained = spike.controller.debugCallbacks();
    const before = spike.controller.inspect().publications;
    spike.controller.dispose();
    const messages = [];
    try { spike.controller.command('toggle', 'atlas'); } catch (error) { messages.push(error.message); }
    try { retained.publish('{}', {}); } catch (error) { messages.push(error.message); }
    try { retained.output(['atlas']); } catch (error) { messages.push(error.message); }
    return {session: spike.controller.inspect().session, unchanged: spike.controller.inspect().publications === before, messages};
  });
  assert.deepEqual(results.checks.dispose, {session: {state: 'disposed', stopped: true}, unchanged: true, messages: ['Command outside active session', 'Stale Stately publication', 'Stale Stately selection output']});
  assert.deepEqual(errors, []);
  results.passed = true;
} finally {
  const cleanup = [];
  for (const [label, operation] of [['page close', () => page.close()], ['browser close', () => browser.close()], ['server close', () => server.close()]]) {
    try { await bounded(label, operation); } catch (error) { cleanup.push(error); }
  }
  results.behaviorPassed = results.passed === true;
  results.passed = results.behaviorPassed && cleanup.length === 0;
  results.cleanupErrors = cleanup.map(error => error.message);
  await writeFile(new URL('./results.json', import.meta.url), JSON.stringify({...results, errors}, null, 2) + '\n');
  if (cleanup.length) throw new AggregateError(cleanup, 'Spike cleanup failed');
}
console.log(JSON.stringify(results, null, 2));
