const tags = new Set(['ui-token-input-token', 'ui-token-input-token-remove', 'span', 'strong', 'small', 'em']);
const attrs = new Set(['class', 'data-text', 'title', 'data-kind', 'aria-hidden', 'aria-label']);
const fields = new Set(['id', 'label', 'kind', 'badge']);

export function validateSlot(template) {
  if (!template?.content || template.content.childElementCount !== 1 || template.content.firstElementChild.localName !== 'ui-token-input-token') {
    throw Error('Token slot requires one ui-token-input-token root');
  }
  for (const element of template.content.querySelectorAll('*')) {
    if (!tags.has(element.localName)) throw Error(`Unsupported token slot element: ${element.localName}`);
    for (const attr of element.attributes) {
      if (!attrs.has(attr.name)) throw Error(`Unsupported token slot attribute: ${attr.name}`);
      for (const match of attr.value.matchAll(/\{([^{}]+)\}/g)) {
        if (!fields.has(match[1])) throw Error(`Undeclared token slot field: ${match[1]}`);
      }
    }
    if (element.hasAttribute('data-text') && element.childElementCount) throw Error('Token text binding cannot replace nested parts');
  }
}

export function rowOf(token) {
  const row = {id: token.id, label: token.label, kind: token.type, badge: token.data?.badge ?? ''};
  if (Object.values(row).some(value => typeof value !== 'string')) throw TypeError('Token slot inputs must be strings');
  return freeze(row);
}

const freeze = Object.freeze;
