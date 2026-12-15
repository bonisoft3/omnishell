import {transform} from 'esbuild';
import * as cssTree from 'css-tree';

const layer = '@layer ui-sdk {\n';
const tokenSelector = '  :where(:root, :host) {';
// The pinned calendar's default wrapper and literal arrows differ from the
// stylesheet's direct-part, icon-only examples.
const calendarDefaults = `
    :is(ui-calendar, ui-date-picker-content) > div:has(> ui-calendar-previous):has(> ui-calendar-heading):has(> ui-calendar-next) { display: contents; }
    :is(ui-calendar, ui-date-picker-content) :is(ui-calendar-previous, ui-calendar-next) > button:not(:empty)::before { content: none; }
`;

function hasScope(selector) {
  let found = false;
  cssTree.walk(selector, {
    visit: 'PseudoClassSelector',
    enter(node) {
      if (node.name === 'scope') found = true;
    },
  });
  return found;
}

function rootSelector(selector) {
  const qualified = cssTree.clone(selector);
  let before = null;
  for (let item = qualified.children.head; item; item = item.next) {
    if (item.data.type === 'Combinator') {
      before = item;
      break;
    }
    if (item.data.type === 'PseudoElementSelector') {
      before = item;
      break;
    }
  }
  const scope = cssTree.parse(':where(:scope)', {context: 'selector'}).children.first;
  qualified.children.insertData(scope, before);
  return qualified;
}

function includeScopeRoots(css) {
  const stylesheet = cssTree.parse(css);
  const rules = [];
  cssTree.walk(stylesheet, {
    visit: 'Rule',
    enter(node) {
      if (node.prelude.type === 'SelectorList' && !/keyframes$/i.test(this.atrule?.name ?? '')) rules.push(node);
    },
  });
  for (const rule of rules) {
    for (let item = rule.prelude.children.head; item; item = item.next) {
      if (!hasScope(item.data)) rule.prelude.children.insertData(rootSelector(item.data), item.next);
    }
  }
  return cssTree.generate(stylesheet);
}

export async function scopedStylesheet(upstream) {
  const {code} = await transform(upstream, {
    loader: 'css',
    supported: {nesting: false},
  });
  if (!code.startsWith(`${layer}${tokenSelector}`)) {
    throw Error('Unexpected @ui-sdk/web stylesheet layer or token selector');
  }
  if (!code.endsWith('}\n')) throw Error('Unexpected @ui-sdk/web stylesheet ending');
  if (code.split(tokenSelector).length !== 2) {
    throw Error('Unexpected @ui-sdk/web token selector count');
  }

  const content = code.slice(layer.length, -2).replace(tokenSelector, '    :scope {');
  return includeScopeRoots(`${layer}  @scope ([data-ui-sdk-style]) {\n${content}${calendarDefaults}  }\n}\n`);
}
