import playwright from '../../../components/ui-sdk/node_modules/@playwright/test/index.js';

const { chromium } = playwright;

export const baseUrl = process.env.EFFECT_BOUNDARY_BASE_URL ?? 'https://localhost:27073';

function required(value, message) {
  if (!value) throw Error(message);
  return value;
}

async function settle(page) {
  await page.waitForTimeout(80);
}

async function capture(page, name) {
  await settle(page);
  return page.evaluate(name => {
    const records = globalThis.__interactionEffectMutations.splice(0);
    const count = new Map();
    for (const record of records) {
      const key = [record.type, record.scope, record.target, record.attribute ?? '', record.added.join(','), record.removed.join(',')].join('|');
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    return {
      name,
      records,
      summary: Object.fromEntries(count),
      focus: document.activeElement?.id || document.activeElement?.localName || null,
      selection: document.getSelection()?.toString() ?? '',
      scroll: { html: document.documentElement.scrollTop, body: document.body.scrollTop },
      document: {
        htmlStyle: document.documentElement.getAttribute('style'),
        bodyStyle: document.body.getAttribute('style'),
        bodyChildren: [...document.body.children].map(element => ({
          tag: element.localName,
          id: element.id,
          announcer: element.getAttribute('data-ui-sdk-announcer'),
        })),
        sdkStyleIds: [...document.head.querySelectorAll('style[id^="ui-sdk-"]')].map(element => element.id).sort(),
        dialogViewports: [...document.querySelectorAll('ui-dialog-viewport')].map(element => element.id || '(anonymous)'),
      },
    };
  }, name);
}

async function installObserver(page) {
  await page.addInitScript(() => {
    const describe = node => {
      if (node.nodeType === Node.TEXT_NODE) return '#text';
      if (node.nodeType !== Node.ELEMENT_NODE) return `#${node.nodeType}`;
      let value = node.localName;
      if (node.id) value += `#${node.id}`;
      if (node.hasAttribute('data-ui-sdk-announcer')) value += '[data-ui-sdk-announcer]';
      if (node.hasAttribute('data-slot')) value += `[data-slot=${node.getAttribute('data-slot')}]`;
      return value;
    };
    const key = node => {
      const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      if (!element) return '#document';
      const parts = [];
      for (let current = element; current && current.nodeType === Node.ELEMENT_NODE; current = current.parentElement) {
        const siblings = [...current.parentElement?.children ?? []].filter(sibling => sibling.localName === current.localName);
        parts.unshift(`${current.localName}${current.id ? `#${current.id}` : `:nth-of-type(${siblings.indexOf(current) + 1})`}`);
      }
      return parts.join('>');
    };
    const scope = node => {
      const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      if (!element) return 'document';
      const editor = element.closest('ui-token-input-editor');
      if (editor) return `editor:#${editor.id}`;
      const combobox = element.closest('ui-combobox');
      if (combobox) return `combobox:#${combobox.id}`;
      const dialog = element.closest('ui-dialog');
      if (dialog) return `dialog:#${dialog.id}`;
      const tokenInput = element.closest('ui-token-input');
      if (tokenInput) return `token-support:#${tokenInput.id}`;
      return 'document';
    };
    globalThis.__interactionEffectNodeKey = key;
    globalThis.__interactionEffectMutations = [];
    new MutationObserver(mutations => {
      for (const mutation of mutations) {
        globalThis.__interactionEffectMutations.push({
          type: mutation.type,
          scope: scope(mutation.target),
          target: describe(mutation.target),
          targetKey: key(mutation.target),
          attribute: mutation.attributeName,
          optionList: mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target.closest('ui-combobox-list')?.id ?? null : mutation.target.parentElement?.closest('ui-combobox-list')?.id ?? null,
          added: mutation.type === 'childList' ? [...mutation.addedNodes].map(describe) : [],
          removed: mutation.type === 'childList' ? [...mutation.removedNodes].map(describe) : [],
        });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

const actionStages = new Set([
  'editor mention query',
  'editor mention accept',
  'editor mention remove',
]);

function has(summary, fragment) {
  return Object.keys(summary).some(key => key.includes(fragment));
}

function structuralRecord(record) {
  return record.type === 'childList' && [...record.added, ...record.removed].some(node => node !== '#text');
}

export function assertStructuralPolicy(stage) {
  for (const record of stage.records.filter(structuralRecord)) {
    if (record.scope.startsWith('editor:#')) continue;
    const announcer = record.scope === 'document' && record.target === 'body' && record.added.length > 0 && record.added.every(node => node === 'div[data-ui-sdk-announcer]') && record.removed.length === 0;
    if (announcer) continue;
    throw Error(`${stage.name}: unexpected structural mutation at ${record.scope} ${record.target}`);
  }
}

export function assertNoOptionListStructuralMutation(stage) {
  for (const record of stage.records.filter(structuralRecord)) {
    if (record.optionList === 'reviewer-picker-list') throw Error(`${stage.name}: option-list structure changed`);
  }
}

export function assertModalPresentationPolicy(stage) {
  if (!['dialog open', 'dialog close'].includes(stage.name)) throw Error(`${stage.name}: modal presentation policy applies only to modal lifecycle stages`);
  for (const record of stage.records) {
    if (record.type !== 'attributes') continue;
    const local = record.scope.startsWith('dialog:#') || record.scope.startsWith('combobox:#');
    const inert = record.attribute === 'inert' && stage.modalInertTargets?.includes(record.targetKey);
    const scrollLock = record.scope === 'document' && record.target === 'html' && record.attribute === 'style';
    if (!local && !inert && !scrollLock) throw Error(`${stage.name}: unexpected external presentation write ${record.target}.${record.attribute}`);
  }
}

export function assertDefaultFocusTarget(target, expected) {
  if (target !== expected) throw Error(`Unexpected restored focus: ${target}`);
}

function verify(report) {
  const stage = name => required(report.stages.find(value => value.name === name), `Missing ${name} stage`);
  const startup = stage('dispatch startup');
  required(JSON.stringify(startup.document.sdkStyleIds) === JSON.stringify(['ui-sdk-hidden', 'ui-sdk-popover-reset', 'ui-sdk-token-input', 'ui-sdk-web-1']), 'Unexpected SDK document-service baseline');
  required(stage('dispatch ready baseline').records.length === 0, 'SDK document-service baseline was not idle');
  const mention = stage('editor mention query');
  required(has(mention.summary, 'token-support:#dispatch-composer|ui-trigger-menu-content'), 'Mention popup escaped its authored token-input support subtree');
  required(has(mention.summary, 'document|body||div[data-ui-sdk-announcer]'), 'Missing document-owned SDK announcer');
  const accept = stage('editor mention accept');
  required(has(accept.summary, 'editor:#dispatch-composer-editor'), 'Accepted token was not rendered below the editor root');
  for (const candidate of report.stages.filter(stage => actionStages.has(stage.name))) assertStructuralPolicy(candidate);
  const open = stage('dialog open');
  required(has(open.summary, 'document|html|style'), 'Dialog did not lock document scrolling');
  required(has(open.summary, '|inert'), 'Dialog did not mark document siblings inert');
  required(open.document.htmlStyle === 'overflow: hidden; scroll-behavior: auto;', `Unexpected dialog scroll lock ${open.document.htmlStyle}`);
  assertModalPresentationPolicy(open);
  assertNoOptionListStructuralMutation(stage('dialog combobox query'));
  required(report.comboStructureStable, 'Combobox query changed the authored option-list structure');
  const close = stage('dialog close');
  assertModalPresentationPolicy(close);
  assertDefaultFocusTarget(close.focus, 'reviewer-dialog-trigger');
  required(!close.document.htmlStyle, 'Dialog left document scroll locking in place');
  const mobile = stage('fieldnotes mobile dialog open');
  required(mobile.document.dialogViewports.length === 0, 'Current mobile composition created a sheet viewport');
  required(report.mobilePresentation === 'dialog', 'Current mobile composition selected a non-default dialog presentation');
  required(report.suspension.dispatchHidden, 'Screen navigation did not suspend dispatch');
  required(!report.suspension.packageReady, 'Suspended editor retained its adapter lease');
  required(!report.suspension.menuOpen && report.suspension.menuHidden, 'Suspended editor retained an open mention popup');
}

async function dispatchScenario(page) {
  await page.goto(`${baseUrl}/dispatch`, { waitUntil: 'domcontentloaded' });
  await page.locator('#dispatch-composer[data-package-ready="true"]').waitFor({ state: 'attached' });
  await page.locator('#reviewer-picker[data-package-ready="true"]').waitFor({ state: 'attached' });
  const stages = [await capture(page, 'dispatch startup'), await capture(page, 'dispatch ready baseline')];
  const editor = page.locator('#dispatch-composer ui-token-input-editor');
  await editor.fill('Draft @an');
  await page.getByRole('option', { name: /Ana Silva/ }).waitFor();
  stages.push(await capture(page, 'editor mention query'));
  await page.keyboard.press('Enter');
  await page.locator('#dispatch-composer ui-token-input-token').waitFor({ state: 'attached' });
  stages.push(await capture(page, 'editor mention accept'));
  await page.locator('#dispatch-composer ui-token-input-token-remove').click();
  stages.push(await capture(page, 'editor mention remove'));
  const modalInertTargets = await page.evaluate(() => {
    const dialog = document.querySelector('#reviewer-dialog');
    const content = dialog.querySelector('ui-dialog-content');
    const backdrop = dialog.querySelector('ui-dialog-backdrop');
    return [...document.querySelectorAll('*')]
      .filter(element => element !== document.documentElement && element !== document.body && !content.contains(element) && !element.contains(content) && !backdrop.contains(element) && !element.contains(backdrop))
      .map(element => globalThis.__interactionEffectNodeKey(element));
  });
  await page.getByRole('button', { name: /choose reviewer/i }).click();
  await page.locator('#reviewer-dialog ui-dialog-content').waitFor({ state: 'visible' });
  const opened = await capture(page, 'dialog open');
  opened.modalInertTargets = modalInertTargets;
  stages.push(opened);
  const input = page.locator('#reviewer-picker ui-combobox-input input');
  const optionStructure = await page.locator('#reviewer-picker-list').evaluate(list => [...list.children].map(item => `${item.localName}:${item.getAttribute('data-id') ?? ''}`));
  await input.fill('ben');
  await page.locator('#reviewer-picker ui-combobox-item[value="ben"]').waitFor({ state: 'visible' });
  stages.push(await capture(page, 'dialog combobox query'));
  const comboStructureStable = JSON.stringify(optionStructure) === JSON.stringify(await page.locator('#reviewer-picker-list').evaluate(list => [...list.children].map(item => `${item.localName}:${item.getAttribute('data-id') ?? ''}`)));
  await input.press('ArrowDown');
  await input.press('Enter');
  stages.push(await capture(page, 'dialog combobox select'));
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('#reviewer-dialog ui-dialog-content').waitFor({ state: 'hidden' });
  const closed = await capture(page, 'dialog close');
  closed.modalInertTargets = modalInertTargets;
  stages.push(closed);
  await editor.fill('Suspend @an');
  await page.getByRole('option', { name: /Ana Silva/ }).waitFor();
  await page.locator('.notes-link').click();
  await page.locator('[data-screen="notes"]').waitFor({ state: 'visible' });
  const navigation = await capture(page, 'screen navigation suspension');
  const suspension = await page.evaluate(() => {
    const composer = document.querySelector('#dispatch-composer');
    const menu = document.querySelector('#dispatch-mentions-content');
    return {
      dispatchHidden: composer ? !composer.checkVisibility() : false,
      packageReady: composer?.hasAttribute('data-package-ready') ?? false,
      menuOpen: menu?.hasAttribute('data-open') ?? false,
      menuHidden: menu?.hidden ?? false,
    };
  });
  return { stages: [...stages, navigation], suspension, comboStructureStable };
}

async function fieldnotesMobileScenario(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    const page = await context.newPage();
    await installObserver(page);
    await page.goto(`${baseUrl}/fieldnotes`, { waitUntil: 'domcontentloaded' });
    await page.locator('#fieldnotes-reviewer[data-package-ready="true"]').waitFor({ state: 'attached' });
    await capture(page, 'fieldnotes mobile startup');
    await page.getByRole('button', { name: /assign collaborator/i }).click();
    await page.locator('#fieldnotes-dialog ui-dialog-content').waitFor({ state: 'visible' });
    const stage = await capture(page, 'fieldnotes mobile dialog open');
    const presentation = await page.locator('#fieldnotes-dialog ui-dialog-content').getAttribute('data-presentation');
    return { stage, presentation };
  } finally {
    await context.close();
  }
}

export async function probe() {
  const browser = await chromium.launch({ headless: true, args: ['--ignore-certificate-errors'] });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await installObserver(page);
      const desktop = await dispatchScenario(page);
      const mobile = await fieldnotesMobileScenario(browser);
      const report = {
        baseUrl,
        stages: [...desktop.stages, mobile.stage],
        suspension: desktop.suspension,
        comboStructureStable: desktop.comboStructureStable,
        mobilePresentation: mobile.presentation,
      };
      verify(report);
      return report;
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.main) console.log(JSON.stringify(await probe(), null, 2));
