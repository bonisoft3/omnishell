const tag = 'ui-waterfall';
const fields = new Set(['value', 'label', 'start', 'duration', 'children']);

export const waterfallItems = {
  accepts(items) {
    if (!Array.isArray(items)) return false;
    const keys = new Set();
    let start = Infinity;
    let end = -Infinity;
    const pending = [...items];
    while (pending.length) {
      const item = pending.pop();
      if (!item || typeof item !== 'object' || Object.keys(item).some(key => !fields.has(key)) ||
          typeof item.value !== 'string' || !item.value || keys.has(item.value) || typeof item.label !== 'string' ||
          !Number.isFinite(item.start) || !Number.isFinite(item.duration) || item.duration < 0) return false;
      keys.add(item.value);
      start = Math.min(start, item.start);
      end = Math.max(end, item.start + item.duration);
      if (item.children !== undefined) {
        if (!Array.isArray(item.children)) return false;
        for (const child of item.children) pending.push(child);
      }
    }
    return !keys.size || Number.isFinite(end - start);
  },
  equal: (left, right) => left === right || JSON.stringify(left) === JSON.stringify(right),
};

export const waterfallProfile = {
  tag, entry: '@ui-sdk/web/waterfall', state: {property:'items', codec:'waterfall-items', readOnly:true},
  static: {locale:{type:'string'}}, interactiveParts: [],
  partAttributes: {'ui-waterfall-axis': {'max-ticks':{type:'number'}}, 'ui-waterfall-mark': {time:{type:'number'}}},
  dom: {opaque: [{}], presentation:[{writes:['sdk-control-state'], attributes:['data-package-ready']}],
    focus:[{}], selection:[], scroll:[], document:['ui-sdk-shared-styles']},
};

export function validateWaterfall(root) {
  const parents = {
    'ui-waterfall-header-row': tag,
    'ui-waterfall-column-header': 'ui-waterfall-header-row',
    'ui-waterfall-axis': 'ui-waterfall-column-header',
    'ui-waterfall-mark': 'ui-waterfall-column-header',
  };
  for (const element of root.querySelectorAll('*')) {
    if (parents[element.localName] !== element.parentElement.localName || element.matches('[for],[as-child],[tabindex],[contenteditable]')) {
      throw Error('A row-bound waterfall generates its trace rows. Author only its header, columns, axes and marks.');
    }
    if (element.hasAttribute('max-ticks')) {
      const ticks = Number(element.getAttribute('max-ticks'));
      if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > 1000) throw Error('Waterfall max-ticks must be between 1 and 1000');
    }
  }
}
