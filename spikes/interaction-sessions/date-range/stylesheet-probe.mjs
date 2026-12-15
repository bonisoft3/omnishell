import {readFile, writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {chromium, expect} from '@playwright/test';

const css = await readFile('node_modules/@ui-sdk/web/browser/web.css', 'utf8');
const url = 'https://localhost:27073/dispatch';
const output = {
  source: {
    package: '@ui-sdk/web@0.1.0-beta.25',
    bytes: Buffer.byteLength(css),
    gzipBytes: gzipSync(css, {level: 9}).byteLength,
  },
  url,
  modes: {},
};

function sampleScript() {
  return () => {
    const trigger = document.querySelector('#reviewer-dialog-trigger');
    const arrow = trigger?.querySelector('[aria-hidden="true"]');
    const outside = document.querySelector('#stylesheet-probe-outside');
    const selected = [trigger, arrow, document.querySelector('[data-slot="dialog-content"]'), outside, outside?.querySelector('a'), outside?.querySelector('button')];
    const style = element => {
      if (!element) return null;
      const computed = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        selector: element.id ? `#${element.id}` : element.localName,
        slot: element.getAttribute('data-slot'),
        rect: {x: rect.x, y: rect.y, width: rect.width, height: rect.height},
        display: computed.display,
        alignItems: computed.alignItems,
        gap: computed.gap,
        padding: computed.padding,
        margin: computed.margin,
        border: computed.border,
        color: computed.color,
        backgroundColor: computed.backgroundColor,
        fontFamily: computed.fontFamily,
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        textDecorationLine: computed.textDecorationLine,
        boxSizing: computed.boxSizing,
        uiSpacing: computed.getPropertyValue('--ui-spacing').trim(),
      };
    };
    const tree = [...document.querySelectorAll('*')].map((element, index) => {
      const computed = getComputedStyle(element);
      return {
        index,
        tag: element.localName,
        id: element.id,
        slot: element.getAttribute('data-slot'),
        className: element.className,
        display: computed.display,
        color: computed.color,
        backgroundColor: computed.backgroundColor,
        fontFamily: computed.fontFamily,
        fontSize: computed.fontSize,
        lineHeight: computed.lineHeight,
        padding: computed.padding,
        margin: computed.margin,
        border: computed.border,
        boxSizing: computed.boxSizing,
      };
    });
    const text = trigger?.firstChild;
    const range = text?.nodeType === Node.TEXT_NODE ? document.createRange() : null;
    if (range) range.selectNode(text);
    const textRect = range?.getBoundingClientRect();
    return {
      selected: selected.map(style),
      textRect: textRect && {x: textRect.x, y: textRect.y, width: textRect.width, height: textRect.height},
      tree,
    };
  };
}

function differences(before, after) {
  return after.selected.flatMap((next, index) => {
    const previous = before.selected[index];
    if (!previous || previous.selector !== next.selector || previous.slot !== next.slot) return [];
    const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => key !== 'selector' && key !== 'slot' && JSON.stringify(previous[key]) !== JSON.stringify(value)).map(([key, value]) => [key, {before: previous[key], after: value}]));
    return Object.keys(changed).length ? [{element: {selector: next.selector, slot: next.slot}, changed}] : [];
  });
}

async function openPage(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
    viewport: {width: 1440, height: 1000},
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, {waitUntil: 'networkidle', timeout: 30_000});
  await expect(page.locator('#reviewer-dialog-trigger')).toBeVisible();
  await page.waitForFunction(() => {
    const ledes = [...document.querySelectorAll('.lede')];
    const headings = [...document.querySelectorAll('.writing-card-heading')];
    return ledes.length > 0 && headings.length > 0 && ledes.every(element => getComputedStyle(element).fontFamily.includes('Georgia')) && headings.every(element => getComputedStyle(element).display === 'flex');
  });
  const stable = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const signature = () => {
      const trigger = document.querySelector('#reviewer-dialog-trigger');
      const style = getComputedStyle(trigger);
      const rect = trigger.getBoundingClientRect();
      return JSON.stringify({
        stylesheetCount: document.styleSheets.length,
        rect: [rect.x, rect.y, rect.width, rect.height],
        display: style.display,
        padding: style.padding,
        ledeFonts: [...document.querySelectorAll('.lede')].map(element => getComputedStyle(element).font),
        headingDisplays: [...document.querySelectorAll('.writing-card-heading')].map(element => getComputedStyle(element).display),
      });
    };
    for (let frameCount = 0; frameCount < 60; frameCount += 1) {
      await frame();
      const before = signature();
      await frame();
      if (before === signature()) return true;
    }
    return false;
  });
  if (!stable) throw new Error('Dispatch styles did not settle');
  await page.evaluate(() => {
    const outside = document.createElement('section');
    outside.id = 'stylesheet-probe-outside';
    const link = document.createElement('a');
    link.href = '#probe';
    link.textContent = 'Outside link';
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-slot', 'button');
    button.textContent = 'Outside pre-upgrade slot';
    outside.append(link, button);
    document.body.append(outside);
  });
  return {context, page, errors};
}

async function measure(browser, name, injected) {
  const {context, page, errors} = await openPage(browser);
  try {
    const before = await page.evaluate(sampleScript());
    if (!injected) {
      await page.screenshot({path: 'stylesheet-baseline-closed.png', fullPage: true});
      return {before: before.selected, textBefore: before.textRect, after: before.selected, textAfter: before.textRect, changed: [], errors};
    }
    const stylesheet = await page.evaluate(source => {
      const style = document.createElement('style');
      style.id = 'stylesheet-probe-injected';
      style.textContent = source;
      document.head.append(style);
      return {ruleCount: style.sheet?.cssRules.length ?? 0, textLength: style.textContent.length};
    }, injected);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const after = await page.evaluate(sampleScript());
    await page.screenshot({path: `stylesheet-${name}-closed.png`, fullPage: true});
    await page.locator('#reviewer-dialog-trigger').click();
    await expect(page.locator('[data-slot="dialog-content"]')).toBeVisible();
    await page.screenshot({path: `stylesheet-${name}-open.png`, fullPage: true});
    return {stylesheet, before: before.selected, textBefore: before.textRect, after: after.selected, textAfter: after.textRect, changed: differences(before, after), errors};
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({headless: true, args: ['--ignore-certificate-errors']});
try {
  output.modes.baseline = await measure(browser, 'baseline', null);
  output.modes.raw = await measure(browser, 'raw', css);
  output.modes.scoped = await measure(browser, 'scoped', `@scope (#app) {\n${css}\n}`);
} finally {
  await browser.close();
}

await writeFile('stylesheet-results.json', `${JSON.stringify(output, null, 2)}\n`);

expect(output.modes.raw.after[0].alignItems).toBe('center');
expect(output.modes.raw.after[0].gap).toBe('6px');
expect(output.modes.raw.after[5].display).toBe('inline-flex');
expect(output.modes.scoped.after[5].display).toBe('inline-block');
expect(output.modes.raw.after[0].uiSpacing).toBe('0.25rem');
expect(output.modes.scoped.after[0].uiSpacing).toBe(output.modes.scoped.before[0].uiSpacing);
expect(output.modes.scoped.after[5].uiSpacing).toBe('');
