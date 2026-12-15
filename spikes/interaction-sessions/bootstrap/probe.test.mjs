import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium, expect} from '@playwright/test';
import {packageScreen} from '../four-library-probe/prepare.mjs';
import {serve} from '../four-library-probe/server.mjs';
import {scopedTab} from './vendor.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const sites = {};
let dir, browser;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'omnishell-bootstrap-'));
  const css = await read('./node_modules/bootstrap/dist/css/bootstrap.min.css');
  for (const name of ['tabs','modal']) {
    const fixture = await packageScreen(join(dir,name), {
      name, widget:await read('./' + name + '.html'), field:'collection', imports:[],
      host:name === 'tabs' ? '../bootstrap/host.js' : '../bootstrap/modal-host.js',
      plugins:name === 'tabs' ? [scopedTab] : [], css:'\n@scope (#candidate) {\n' + css + '\n}',
    });
    assert.deepEqual(fixture.react, []);
    sites[name] = await serve(fixture.site);
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  for (const site of Object.values(sites)) await site.close();
  if (dir) await rm(dir, {recursive:true,force:true});
});

async function visit(t, name) {
  const page = await browser.newPage();
  t.after(() => page.close());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(sites[name].url);
  page.setDefaultTimeout(5000);
  return page;
}

test('scoped Bootstrap keyboard and pointer choices commit once, replay silently, and survive remount', async t => {
  const page = await visit(t,'tabs');
  const all = page.getByRole('tab',{name:'All places'});
  const saved = page.getByRole('tab',{name:'Saved places'});
  await expect(page.locator('#candidate')).toHaveAttribute('data-probe-ready','true');
  await all.click({trial:true});
  await page.evaluate(() => {
    globalThis.writes = 0;
    document.addEventListener('change', e => { if (e.target.id === 'probe-commit') globalThis.writes++; });
    const other = document.createElement('section');
    other.dataset.screen = 'other';
    other.hidden = true;
    other.id = 'second-screen';
    other.append(document.querySelector('#candidate').cloneNode(true));
    document.body.prepend(other);
  });
  const state = () => page.evaluate(() => [globalThis.__prontoStore.answer('search')[0].collection,globalThis.writes]);
  await page.locator('#second-screen #saved-tab').dispatchEvent('click');
  await expect(page.locator('#second-screen #all-tab')).toHaveAttribute('aria-selected','true');
  await all.press('ArrowRight');
  await expect(saved).toBeFocused();
  await expect(saved).toHaveAttribute('aria-selected','true');
  await expect(page.getByRole('tabpanel',{name:'Saved places'})).toBeVisible();
  await expect(page.locator('#second-screen #saved')).not.toHaveClass(/active/);
  await expect.poll(state).toEqual(['saved',1]);
  await page.evaluate(() => globalThis.__prontoStore.pose('search',{id:'filters',collection:'all'}));
  await expect(all).toHaveAttribute('aria-selected','true');
  assert.deepEqual(await state(), ['all',1]);
  await saved.click();
  await expect.poll(state).toEqual(['saved',2]);
  await page.locator('#leave').dispatchEvent('click');
  await expect(page.locator('#outside')).toBeVisible();
  await page.locator('#back').click();
  await expect(saved).toHaveAttribute('aria-selected','true');
  await saved.click({trial:true});
  await saved.press('Home');
  await expect(all).toBeFocused();
  await expect.poll(state).toEqual(['all',3]);
});

test('stock Bootstrap modal acquires document state and dispose on departure leaves scroll locked', async t => {
  const page = await visit(t,'modal');
  const open = page.getByRole('button',{name:'Open dialog'});
  const dialog = page.getByRole('dialog');
  await expect(page.locator('.modal')).toHaveAttribute('data-probe-ready','true');
  await open.dispatchEvent('click');
  await expect(dialog).toBeFocused();
  await expect(page.locator('body > .modal-backdrop')).toHaveCount(1);
  await dialog.press('Escape');
  await expect(open).toBeFocused();
  await expect(page.locator('body')).not.toHaveClass(/modal-open/);
  await expect(page.locator('.modal')).toHaveAttribute('data-probe-ready','true');
  await open.dispatchEvent('click');
  await expect(dialog).toBeFocused();
  await page.locator('#leave').dispatchEvent('click');
  const outside = page.locator('#outside');
  await outside.focus();
  await expect(outside).toBeFocused();
  await expect(page.locator('body > .modal-backdrop')).toHaveCount(0);
  await expect(page.locator('body')).toHaveClass(/modal-open/);
  await expect(page.locator('body')).toHaveCSS('overflow','hidden');
});
