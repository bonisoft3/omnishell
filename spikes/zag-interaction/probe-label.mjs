import { startServer } from './server.mjs';
import { chromium } from '@playwright/test';
const server = await startServer();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => window.spike);
  const input = page.locator('[data-id=j3] input');
  await input.fill('Cir');
  await page.waitForFunction(() => document.querySelectorAll('[data-id=j3] [data-part=item]').length === 1);
  await page.evaluate(() => spike.update('j3', { options: spike.store.rows[2].options.map(item => item.value === 'boreal' ? { ...item, label: 'Boreal updated' } : item) }));
  const focusedDraft = await input.inputValue();
  await page.locator('#before').focus();
  await page.waitForFunction(() => document.querySelector('[data-id=j3] input').getAttribute('aria-expanded') === 'false');
  const afterBlur = await input.inputValue();
  await page.evaluate(() => spike.update('j3', { status: 'generating' }));
  console.log(JSON.stringify({ focusedDraft, afterBlur, afterAdmission: await input.inputValue(), projected: await page.evaluate(() => spike.store.answer()[2].choiceLabel) }));
} finally {
  await browser.close();
  await server.close();
}
