import { startServer } from './server.mjs';
import { chromium } from '@playwright/test';
const server = await startServer();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => window.spike);
  const result = await page.evaluate(async () => {
    const input = document.querySelector('[data-id=j1] input');
    input.focus();
    input.value = 'At';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    document.querySelector('#before').focus();
    const read = () => ({ expanded: input.getAttribute('aria-expanded'), focus: document.activeElement.id });
    const immediate = read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { immediate, afterFrames: read() };
  });
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
  await server.close();
}
