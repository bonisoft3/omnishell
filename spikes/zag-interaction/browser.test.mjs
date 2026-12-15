import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { startServer, ssrHtml } from './server.mjs';
test('actual SSR adoption, keyboard and admitted refresh', async () => {
 assert.equal(ssrHtml.includes('data-scope="combobox"'),false);
 const server=await startServer(); const browser=await chromium.launch({headless:true});
 try {
 const page=await browser.newPage(); const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});
 await page.goto(server.url,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.spike);
 assert.equal(await page.evaluate(()=>spike.retained),true);
 assert.equal(await page.evaluate(()=>Object.isFrozen(Object.prototype)),true);

 const first=page.locator('[data-id=j1] input'),second=page.locator('[data-id=j2] input');
 await first.fill('At'); assert.equal(await page.locator('[data-id=j1] .status').textContent(),'generating');
 assert.equal(await page.evaluate(()=>spike.store.writes.length),0);
 await first.press('ArrowDown'); await page.waitForTimeout(100);  await first.press('Enter');
 await page.waitForFunction(()=>spike.store.writes.length===1,undefined,{timeout:3000});
 await page.waitForFunction(()=>document.querySelector('[data-id=j1] .choice').textContent==='atlas');
 assert.equal(await page.locator('[data-id=j1] .status').textContent(),'generating');
 await second.fill('draft');
 assert.equal(await page.locator('[data-live-announcer]').count(),2);
 await page.evaluate(()=>spike.update('j1',{choice:'boreal'}));
 await page.waitForTimeout(100);
 assert.equal(await page.evaluate(()=>spike.store.writes.length),1);
 assert.equal(await second.inputValue(),'draft');
 assert.equal(await first.inputValue(),'Boreal');
 await page.evaluate(()=>{spike.store.rows[0].choice='cirrus';});
 await page.waitForTimeout(100);
 assert.equal(await first.inputValue(),'Boreal');
 await page.evaluate(()=>{spike.store.rows[0].choice='boreal';});
 await page.evaluate(()=>spike.update('j2',{options:[{value:'atlas',label:'Atlas updated'},{value:'boreal',label:'Boreal'},{value:'cirrus',label:'Cirrus'}]}));
 assert.equal(await second.inputValue(),'draft');assert.equal(await second.evaluate(n=>n===document.activeElement),true);
 await second.fill('');
 await second.press('ArrowDown');
 await page.locator('[data-id=j2] [data-value=cirrus]').hover();
 assert.equal(await page.evaluate(()=>spike.store.writes.length),1);
 await second.press('Escape');
 assert.equal(await second.getAttribute('aria-expanded'),'false');
 await second.press('Tab');assert.equal(await second.evaluate(n=>n!==document.activeElement),true);
 await page.keyboard.press('Shift+Tab');assert.equal(await second.evaluate(n=>n===document.activeElement),true);
 await page.evaluate(()=>{window.retired=document.querySelector('[data-id=j1] input');});
 await page.evaluate(()=>spike.remove('j1'));
 assert.equal(await page.locator('[data-live-announcer]').count(),0);
 await page.evaluate(()=>{retired.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));retired.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});
 await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>spike.store.writes.length),1);
 await second.fill('Cir');await second.press('ArrowDown');await second.press('Enter');
 await page.waitForFunction(()=>spike.store.writes.length===2);
 await second.press('ArrowDown');
 assert.equal(await page.locator('[data-live-announcer]').count(),2);
 await page.evaluate(()=>{spike.handle.stop();window.remaining=document.querySelector('[data-id=j2] input'); remaining.dispatchEvent(new InputEvent('input',{bubbles:true}));remaining.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));});
 await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>spike.store.writes.length),2);
 assert.equal(await page.evaluate(()=>spike.store.count()),0);
 assert.equal(await page.locator('[data-live-announcer]').count(),0);
 assert.deepEqual(errors,[]);
 } finally {await browser.close();await server.close();}
});

const countries = [
  { value: 'BR', label: 'Brazil' },
  { value: 'BN', label: 'Brunei', disabled: true },
  { value: 'CA', label: 'Canada' },
  { value: 'CL', label: 'Chile' },
];
async function withCountries(run) {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.spike);
    await page.evaluate(options => spike.update('j1', { options }), countries);
    await page.evaluate(() => {
      document.querySelector('[data-id=j1] form').addEventListener('submit', event => event.preventDefault());
    });
    const row = page.locator('[data-id=j1]');
    await run(page, row, row.locator('input'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await server.close();
  }
}

test('search has no-match state and commits labels as codes without changing generating', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('not a country');
    await expect(row.locator('[data-part=item]')).toHaveCount(0);
    await input.press('ArrowDown');
    await input.press('Enter');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await input.fill('bR');
    await expect(row.locator('[data-part=item]')).toHaveText(['Brazil', 'Brunei']);
    await expect(row.locator('[data-value=BN]')).toHaveAttribute('data-disabled', '');
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:BR$/);
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:BR$/);
    await input.press('ArrowUp');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:BR$/);
    await row.locator('[data-value=BN]').dispatchEvent('click');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await input.press('Enter');
    await expect(row.locator('.choice')).toHaveText('BR');
    await expect(input).toHaveValue('Brazil');
    await expect(row.locator('.status')).toHaveText('generating');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
    await input.press('Enter');
    await page.evaluate(() => spike.handle.settle());
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
  });
});

test('refresh removes highlighted option without replacing focused input or draft', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('c');
    await expect(row.locator('[data-part=item]')).toHaveText(['Canada', 'Chile']);
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:CA$/);
    await page.evaluate(() => { window.retainedInput = document.querySelector('[data-id=j1] input'); });
    await page.evaluate(options => spike.update('j1', { options }), countries.filter(item => item.value !== 'CA'));
    await expect(row.locator('[data-part=item]')).toHaveText(['Chile']);
    await expect(input).not.toHaveAttribute('aria-activedescendant', /:option:CA$/);
    await expect(input).toHaveValue('c');
    await expect(input).toBeFocused();
    assert.equal(await input.evaluate(node => node === window.retainedInput), true);
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:CL$/);
    await input.press('Escape');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
  });
});

test('external choice excluded by search gets its admitted label without echoed command', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('bra');
    await expect(row.locator('[data-part=item]')).toHaveText(['Brazil']);
    await page.evaluate(() => spike.update('j1', { choice: 'CA' }));
    await expect(input).toHaveValue('Canada');
    await expect(row.locator('.choice')).toHaveText('CA');
    await expect(input).toBeFocused();
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await input.fill('bra');
    await expect(row.locator('[data-part=item]')).toHaveText(['Brazil']);
    await page.evaluate(options => spike.update('j1', { options }), countries.map(item => ({ ...item })));
    await expect(input).toHaveValue('bra');
    await expect(row.locator('.choice')).toHaveText('CA');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(input).toHaveValue('Brazil');
    await expect(row.locator('.choice')).toHaveText('BR');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
  });
});

test('Tab and Shift+Tab leave an open popup through ordinary document order', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('bra');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await input.press('ArrowDown');
    await input.press('Tab');
    await expect(row.locator('.after')).toBeFocused();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await input.focus();
    await input.fill('can');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await input.press('ArrowDown');
    await input.press('Shift+Tab');
    await expect(page.locator('#before')).toBeFocused();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
  });
});

test('removal rejects retired input events and releases open live regions', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('bra');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(row.locator('[data-live-announcer]')).toHaveCount(2);
    await page.evaluate(async () => {
      window.retiredCountry = document.querySelector('[data-id=j1] input');
      retiredCountry.value = 'can';
      retiredCountry.dispatchEvent(new InputEvent('input', { bubbles: true }));
      await spike.remove('j1');
      retiredCountry.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      retiredCountry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await expect(row).toHaveCount(0);
    await expect(page.locator('[data-live-announcer]')).toHaveCount(0);
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    await page.evaluate(() => spike.handle.stop());
    assert.equal(await page.evaluate(() => spike.store.count()), 0);
  });
});

test('bounded catalogue admits 300 choices', async () => {
  await withCountries(async (page, row, input) => {
    await page.evaluate(() => spike.update('j1', {
      options: Array.from({ length: 300 }, (_, index) => ({ value: String(index), label: `Country ${index}` })),
    }));
    await input.fill('');
    await expect(row.locator('[data-part=item]')).toHaveCount(300);
    await input.fill('Country 299');
    await expect(row.locator('[data-part=item]')).toHaveText(['Country 299']);
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(row.locator('.choice')).toHaveText('299');
  });
});

test('Enter selects in a real parent form without submitting it', async () => {
  await withCountries(async (page, row, input) => {
    await page.evaluate(() => {
      window.submissions = 0;
      document.querySelector('[data-id=j1] form').addEventListener('submit', event => {
        event.preventDefault();
        window.submissions++;
      });
    });
    await input.fill('can');
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /:option:CA$/);
    await input.press('Enter');
    await expect(row.locator('.choice')).toHaveText('CA');
    assert.equal(await page.evaluate(() => submissions), 0);
    await row.locator('[type=submit]').click();
    assert.equal(await page.evaluate(() => submissions), 1);
  });
});

for (const draft of [null, 'Cir', '']) test(`SSR selected label and early draft ${JSON.stringify(draft)} survive delayed enhancement`, async () => {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/browser.bundle.js', async route => { await gate; await route.continue(); });
    await page.goto(server.url, { waitUntil: 'commit' });
    const row = page.locator('[data-id=j3]');
    const input = row.locator('input');
    await expect(input).toHaveValue('Boreal');
    assert.equal(await page.evaluate(() => typeof window.spike), 'undefined');
    await page.evaluate(() => { window.earlyInput = document.querySelector('[data-id=j3] input'); });
    if (draft !== null) await input.fill(draft);
    release();
    await page.waitForFunction(() => window.spike);
    await expect(input).toHaveValue(draft ?? 'Boreal');
    if (draft !== null) await expect(input).toBeFocused();
    assert.equal(await input.evaluate(node => node === earlyInput), true);
    await expect(row.locator('[data-part=item]')).toHaveText(draft === 'Cir' ? ['Cirrus'] : ['Atlas', 'Boreal', 'Cirrus']);
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
    if (draft !== null) {
      await input.press('ArrowDown');
      const code = draft === 'Cir' ? 'cirrus' : 'atlas';
      await expect(input).toHaveAttribute('aria-activedescendant', new RegExp(`:option:${code}$`));
      await input.press('Enter');
      await expect(row.locator('.choice')).toHaveText(code);
      assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
    }
    assert.deepEqual(errors, []);
  } finally {
    release();
    await browser.close();
    await server.close();
  }
});

test('selected label projection stays coherent after blur and option refresh', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('can');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(row.locator('.choice')).toHaveText('CA');
    await expect(input).toHaveValue('Canada');
    await page.locator('#before').focus();
    await page.evaluate(options => spike.update('j1', { options }), countries.map(item => item.value === 'CA' ? { ...item, label: 'Canada updated' } : item));
    assert.equal(await page.evaluate(() => spike.store.answer()[0].choiceLabel), 'Canada updated');
    await expect(input).toHaveValue('Canada updated');
    await expect(page.locator('#before')).toBeFocused();
    assert.equal(await page.evaluate(() => spike.store.writes.length), 1);
  });
});


test('component output handlers have no unchecked DOM-event ingress', async () => {
 const server = await startServer(); const browser = await chromium.launch({headless:true});
 try {
  const page = await browser.newPage();
  await page.goto(server.url); await page.waitForFunction(() => window.spike);
  await page.evaluate(async () => {
   const host = document.querySelector('[data-id=j1] [data-presentation-leaf]');
   for (const bubbles of [false, true]) {
    host.dispatchEvent(new CustomEvent('zag-select', { bubbles, detail: { value: 'atlas' } }));
    host.querySelector('input').dispatchEvent(new CustomEvent('zag-select', { bubbles, detail: { value: 'boreal', id: 'j2' } }));
   }
   await spike.handle.settle();
  });
  assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
  assert.equal(await page.locator('[data-id=j1] .status').textContent(), 'generating');
 } finally { await browser.close(); await server.close(); }
});

test('filtered selected-label refresh preserves draft then converges after dismissal', async () => {
  await withCountries(async (page, row, input) => {
    await page.evaluate(() => spike.update('j1', { choice: 'CA' }));
    await input.fill('bra');
    await expect(row.locator('[data-part=item]')).toHaveText(['Brazil']);
    await page.evaluate(options => spike.update('j1', { options }), countries.map(item => item.value === 'CA' ? { ...item, label: 'Canada updated' } : item));
    await expect(input).toHaveValue('bra');
    await expect(input).toBeFocused();
    await page.locator('#before').focus();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input).toHaveValue('Canada updated');
    await page.evaluate(async () => {
      for (let index = 0; index < 3; index++) await spike.update('j1', { status: 'generating' });
    });
    await expect(input).toHaveValue('Canada updated');
    await expect(page.locator('#before')).toBeFocused();
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
  });
});

test('empty selection and focused cleared drafts do not acquire a label', async () => {
  await withCountries(async (page, row, input) => {
    await input.fill('');
    await page.evaluate(options => spike.update('j1', { options }), countries);
    await expect(input).toHaveValue('');
    await page.locator('#before').focus();
    await page.evaluate(() => spike.update('j1', { status: 'generating' }));
    await expect(input).toHaveValue('');
    await page.evaluate(() => spike.update('j1', { choice: 'CA' }));
    await input.fill('');
    await page.evaluate(options => spike.update('j1', { options }), countries.map(item => item.value === 'CA' ? { ...item, label: 'Canada updated' } : item));
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(input).toHaveValue('');
    assert.equal(await page.evaluate(() => spike.store.writes.length), 0);
  });
});
