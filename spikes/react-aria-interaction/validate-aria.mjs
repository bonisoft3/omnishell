import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';
import {lifecycleCandidate} from './lifecycle/patch.mjs';

const candidate = process.argv.includes('--lifecycle-candidate');
const ssr = process.argv.includes('--ssr');
const fixture = new URL(ssr ? '../react-aria-ssr/' : './', import.meta.url);
const patches = lifecycleCandidate();
const revision = ssr ? createHash('sha256').update((await Promise.all(['../react-aria-interaction/admission.js', 'component.jsx', 'ssr.jsx', 'adapter.jsx', 'package-lock.json', ...(candidate ? ['../react-aria-interaction/lifecycle/patch.mjs'] : [])].map(name => readFile(new URL(name, fixture))))).join('\n')).update(String(candidate)).digest('hex') : '';
const settings = {bundle: true, format: 'esm', target: 'es2022', minify: true, write: false, define: {'process.env.NODE_ENV': '"production"', ISLAND_STRICT_EFFECTS: 'false', __COUNTRY_REVISION__: JSON.stringify(revision)}};
const bundle = await build({...settings, plugins: candidate ? [patches.plugin] : [], entryPoints: [fileURLToPath(new URL('browser.js', fixture))], platform: 'browser'});
if (candidate) assert.equal(patches.applied.length, 3);
await writeFile(new URL('browser.bundle.js', fixture), bundle.outputFiles[0].contents);
if (ssr) {
  const serverBundle = await build({...settings, platform: 'node', packages: 'external', entryPoints: [fileURLToPath(new URL('ssr.jsx', fixture))]});
  await writeFile(new URL('ssr.bundle.mjs', fixture), serverBundle.outputFiles[0].contents);
}
const {startServer} = await import(new URL('server.mjs', fixture).href);
const server = await startServer();
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
const axeSource = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let auditContext;
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const results = {ssr, variant: candidate ? 'isolated-lifecycle-candidate' : 'baseline', browser: browser.version(), axe: '4.14.1', scope: 'isolated-world auditor over live component hosts and portaled popovers; no disabled rules', states: []};
async function inspect(state) {
  const contract = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('[role=combobox]')];
    const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
    const rows = inputs.map(input => {
      const references = attribute => (input.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean).map(id => ({id, count: ids.filter(value => value === id).length, node: document.getElementById(id)}));
      const labels = references('aria-labelledby');
      const lists = references('aria-controls');
      const active = references('aria-activedescendant');
      const descriptions = references('aria-describedby');
      return {id: input.id, expanded: input.getAttribute('aria-expanded'),
        named: labels.length > 0 && labels.every(ref => ref.count === 1 && ref.node.textContent.trim()),
        controlled: lists.every(ref => ref.count === 1 && ref.node.getAttribute('role') === 'listbox'), listCount: lists.length,
        activeValid: active.every(ref => ref.count === 1 && ref.node.getAttribute('role') === 'option' && lists.some(list => list.node.contains(ref.node))),
        activeCount: active.length, descriptionsValid: descriptions.every(ref => ref.count === 1)};
    });
    return {duplicateIds: ids.filter((id, index) => ids.indexOf(id) !== index), rows, frozen: Object.isFrozen(Object.prototype)};
  });
  if (state !== 'server-before-hydration') assert.equal(contract.frozen, true);
  assert.deepEqual(contract.duplicateIds, []);
  assert.equal(contract.rows.length, 3);
  for (const row of contract.rows) {
    assert.equal(row.named, true);
    assert.equal(row.controlled, true);
    if (row.expanded === 'true') assert.equal(row.listCount, 1);
    assert.equal(row.activeValid, true);
    assert.equal(row.descriptionsValid, true);
  }
  const response = await cdp.send('Runtime.evaluate', {contextId: auditContext, expression: 'axe.run({include: [[\'[data-presentation-leaf="react-aria-combobox"]\'], [".react-aria-Popover"]]})', awaitPromise: true, returnByValue: true});
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  const audit = response.result.value;
  results.states.push({state, contract, passes: audit.passes.map(rule => rule.id), violations: audit.violations, incomplete: audit.incomplete});
  await writeFile(`aria-results${ssr ? '-ssr' : ''}${candidate ? '-candidate' : ''}.json`, JSON.stringify(results, null, 2) + '\n');
  assert.deepEqual(audit.violations.map(rule => ({id: rule.id, impact: rule.impact, targets: rule.nodes.map(node => node.target)})), []);
}
try {
  await page.goto(server.url);
  await page.waitForFunction(() => window.spike || window.beginHydration);
  const {frameTree} = await cdp.send('Page.getFrameTree');
  ({executionContextId: auditContext} = await cdp.send('Page.createIsolatedWorld', {frameId: frameTree.frame.id, worldName: 'omnishell-axe-audit'}));
  const injected = await cdp.send('Runtime.evaluate', {contextId: auditContext, expression: axeSource});
  if (injected.exceptionDetails) throw new Error(injected.exceptionDetails.exception?.description ?? injected.exceptionDetails.text);
  if (ssr) {
    await inspect('server-before-hydration');
    await page.evaluate(() => beginHydration());
    await page.waitForFunction(() => window.spike);
  }
  const input = page.locator('[data-id=j1] input');
  await expect(input).toHaveAccessibleName('Country');
  await inspect('closed');
  await input.fill('Cir');
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /\S+/);
  await inspect('filtered-highlighted');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[data-id=j1] .choice')).toHaveText('cirrus');
  await inspect('selected');
  await page.evaluate(() => spike.update('j1', {choice: '', options: spike.store.rows[0].options.map(item => ({...item, disabled: item.value === 'atlas'}))}));
  await input.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('option', {name: 'Atlas', exact: true})).toHaveAttribute('aria-disabled', 'true');
  await inspect('disabled-option');
  await input.press('Escape');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => Object.isFrozen(Object.prototype)), true);
  console.log(JSON.stringify({states: results.states.length, violations: 0, incomplete: results.states.map(item => ({state: item.state, rules: item.incomplete.map(rule => rule.id)}))}));
} finally {
  await context.close();
  await browser.close();
  await server.close();
}
