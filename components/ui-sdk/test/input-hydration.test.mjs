import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const entries = await build({
  stdin: {contents: "import '@ui-sdk/web/autocomplete'; import '@ui-sdk/web/combobox';", resolveDir: new URL('..', import.meta.url).pathname},
  bundle: true, write: false, platform: 'browser',
});

test('SDK input binding adopts the live edit and selection on upgrade and later connection', async () => {
  const browser = await chromium.launch();
  try {
    for (const upgrade of [true, false]) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      if (!upgrade) await page.addScriptTag({content: entries.outputFiles[0].text});
      await page.evaluate(() => {
        const section = document.createElement('section');
        for (const family of ['autocomplete', 'combobox']) {
          const root = document.createElement('ui-' + family);
          root.innerHTML = '<ui-' + family + '-input><input aria-label="Search" value="Original"></ui-' + family + '-input>';
          const input = root.querySelector('input');
          input.value = 'User edit';
          input.setSelectionRange(1, 5, 'backward');
          section.append(root);
        }
        section.insertAdjacentHTML('beforeend', '<ui-autocomplete id="locked" read-only value="Model"><ui-autocomplete-input><input aria-label="Locked"></ui-autocomplete-input></ui-autocomplete>');
        section.querySelector('#locked input').value = 'Unaccepted edit';
        document.body.append(section);
        section.querySelector('ui-combobox input').focus();
      });
      if (upgrade) await page.addScriptTag({content: entries.outputFiles[0].text});
      const snapshot = (root, property) => {
        const input = root.querySelector('input');
        return [root[property], input.value, input.selectionStart, input.selectionEnd, input.selectionDirection];
      };
      for (const [family, property] of [['autocomplete','value'], ['combobox','query']]) {
        const root = page.locator('ui-' + family).first();
        assert.deepEqual(await root.evaluate(snapshot, property), ['User edit','User edit',1,5,'backward'], family + ' upgrade=' + upgrade);
        await root.evaluate((root, property) => {root[property] = 'From model';}, property);
        assert.equal(await root.locator('input').inputValue(), 'From model');
      }
      assert.equal(await page.locator('#locked input').inputValue(), 'Model');
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
