import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import {build} from 'esbuild';

test('notification hosts stay isolated before screen mount on upgrade and on later insertion', async () => {
  const bundle = await build({
    stdin: {
      contents: `import '@ui-sdk/web/overlays'; import {toast} from '@ui-sdk/web/toast'; import {overlays} from '@ui-sdk/core/overlays'; window.sdk={toast,overlays};`,
      resolveDir: new URL('..', import.meta.url).pathname,
    },
    bundle: true, write: false, platform: 'browser',
  });
  const browser = await chromium.launch();
  try {
    for (const upgrade of [true, false]) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const markup = '<ui-overlay-host></ui-overlay-host><ui-toast-region aria-label="Local alerts"></ui-toast-region>';
      if (upgrade) await page.setContent(markup);
      await page.addScriptTag({content: bundle.outputFiles[0].text});
      if (!upgrade) await page.evaluate(markup => {document.body.innerHTML = markup;}, markup);
      assert.equal(await page.evaluate(() => window.sdk.overlays.hasHost()), false);
      await page.evaluate(() => window.sdk.toast({title:'Ambient message'}));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(page.locator('ui-toast')).toHaveCount(0);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('retained notification hosts release the old queue on abort and render commands from the next mount', async () => {
  const bundle = await build({
    stdin: {
      contents: `import '@ui-sdk/web/overlays';
        import {createToaster} from '@ui-sdk/web/toast';
        import {mountNotifications} from './src/notifications.js';
        import {mountInteraction} from '../interaction-adapter.js';
        window.notifications = {createToaster, mountNotifications, mountInteraction};`,
      resolveDir: new URL('..', import.meta.url).pathname,
    },
    bundle: true, write: false, platform: 'browser',
  });
  const browser = await chromium.launch();
  try {
    for (const tag of ['ui-overlay-host', 'ui-toast-region']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setContent(`<section class="screen"><${tag} id="alerts"></${tag}><button command="--notify" commandfor="alerts" data-title="Current" data-duration="60000">Notify</button></section>`);
      await page.addScriptTag({content: bundle.outputFiles[0].text});
      await page.evaluate(() => {
        const {mountInteraction, mountNotifications, createToaster} = window.notifications;
        const root = document.querySelector('#alerts');
        const screen = root.closest('section');
        window.mount = () => {
          const session = new AbortController();
          mountInteraction(screen, session.signal, root.id, scope => mountNotifications(screen, scope));
          return session;
        };
        window.session = window.mount();
        window.registry = root.overlays;
        window.old = root.toaster ?? createToaster({overlays: window.registry});
      });
      await page.getByRole('button', {name:'Notify'}).click();
      await expect(page.locator('ui-toast-title')).toHaveText('Current');
      await page.evaluate(() => { window.session.abort(); window.old({title:'Expired', duration:60000}); });
      await expect(page.locator('ui-toast')).toHaveCount(0);
      if (tag === 'ui-overlay-host') assert.equal(await page.evaluate(() => window.registry.hasHost()), false);
      await page.evaluate(() => { window.session = window.mount(); });
      await page.getByRole('button', {name:'Notify'}).click();
      await expect(page.locator('ui-toast-title')).toHaveText('Current');
      await page.evaluate(() => { window.old({title:'Still expired', duration:60000}); });
      await expect(page.locator('ui-toast-title')).toHaveText('Current');
      const detached = await page.evaluate(() => {
        const root = document.querySelector('#alerts');
        const newer = window.mount();
        const active = root.overlays ?? root.toaster;
        window.session.abort();
        const kept = (root.overlays ?? root.toaster) === active;
        newer.abort();
        return {kept, cleared: (root.overlays ?? root.toaster) === undefined};
      });
      assert.deepEqual(detached, {kept:true, cleared:true});
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
