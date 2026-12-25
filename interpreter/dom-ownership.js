const owners = new WeakMap();
const editing = new WeakSet();
const scrolling = new WeakSet();
const presentation = new WeakMap();
const attributeSources = new WeakMap();
const attributeEdits = new WeakMap();
const modalOwners = new WeakSet();

function matchesTarget(root, target, element) {
  return (target.part === undefined ? root === element : root !== element && element.matches(target.part)) &&
    (target.scope === undefined || element.closest(target.scope) === root);
}

export function ownsHostDomAttribute(element, name) {
  for (let root = element; root; root = root.parentElement) {
    for (const target of presentation.get(root) ?? []) {
      if ((target.attributes ?? []).includes(name) && matchesTarget(root, target, element)) return true;
    }
  }
  return false;
}

export function ownsHostDomEditing(element) {
  return editing.has(element);
}

export function preservesHostDomAttribute(element, name) {
  return ownsHostDomAttribute(element, name) && !attributeEdits.get(element)?.has(name);
}

export function hasActiveHostDomModal(screen) {
  return [screen, ...screen.querySelectorAll('*')].some(root => modalOwners.has(root) &&
    [root, ...root.querySelectorAll('[aria-modal="true"]')].some(element =>
      element.getAttribute('aria-modal') === 'true' && !element.closest('[hidden]')));
}

export function retainHostDomDocumentAttributes(from, to) {
  if (from.nodeType === 1 && to.nodeType === 1) retainAttribute(from, to, 'inert');
}

export function ownsHostDomScroll(element) {
  return scrolling.has(element);
}

export function ownsHostDomChildren(element) {
  return owners.has(element);
}

export function insideHostDom(element, includeRoot = false) {
  for (let node = includeRoot ? element : element?.parentElement; node; node = node.parentElement) {
    if (ownsHostDomChildren(node)) return true;
  }
  return false;
}

export function rendererElements(root, selector) {
  return [...root.querySelectorAll(selector)].filter(element => !insideHostDom(element));
}

export function copyHostDomOwnership(from, to) {
  if (from === to) return;
  owners.delete(to);
  editing.delete(to);
  scrolling.delete(to);
  presentation.delete(to);
  attributeSources.delete(to);
  attributeEdits.delete(to);
  modalOwners.delete(to);
  if (owners.has(from)) owners.set(to, owners.get(from));
  if (editing.has(from)) editing.add(to);
  if (scrolling.has(from)) scrolling.add(to);
  if (presentation.has(from)) presentation.set(to, presentation.get(from));
  if (attributeSources.has(from)) attributeSources.set(to, attributeSources.get(from));
  if (attributeEdits.has(from)) attributeEdits.set(to, attributeEdits.get(from));
  if (modalOwners.has(from)) modalOwners.add(to);
}

function allElements(root) {
  const elements = [root, ...root.querySelectorAll('*')];
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    if (element.localName === 'template' && element.content) elements.push(...element.content.querySelectorAll('*'));
  }
  return elements;
}

const binding = /^data-(?:live|text(?:-.*)?|handler|on-.+|read(?:s|-.*)?|project|display-order|exit-motion|cortex|route(?:-.*)?|param-.+|locale(?:-.*)?|auth-.+|mutation-writes|machine(?:-.*)?|hatch|kinetic|key|template|item|action|entity|value(?:-.*)?|image-src|when|filter|select|order|empty(?:-.*)?)$/;

function hasOpaqueBinding(attribute, jsonAttributes) {
  if (binding.test(attribute.name)) return true;
  const expression = /\{[^{}]+\}/;
  if (!expression.test(attribute.value)) return false;
  if (!jsonAttributes?.includes(attribute.name) || !attribute.name.startsWith('data-')) return true;
  let bound = false;
  JSON.parse(attribute.value, (key, value) => {
    if (expression.test(key) || (typeof value === 'string' && expression.test(value))) bound = true;
    return value;
  });
  return bound;
}

function collectElements(root) {
  const elements = [];
  const inTemplate = new Set();
  const parents = new Map();
  const seen = new Set();
  const walk = (node, insideTemplate, parent) => {
    if (seen.has(node)) return;
    seen.add(node);
    elements.push(node);
    if (insideTemplate) inTemplate.add(node);
    if (parent !== null) parents.set(node, parent);
    const children = node.localName === 'template'
      ? (node.children.length > 0 ? node.children : node.content?.children ?? [])
      : node.children;
    const nextInside = insideTemplate || node.localName === 'template';
    for (const child of children) walk(child, nextInside, node);
  };
  walk(root, false, null);
  return {elements, inTemplate, parents};
}

function hasDynamicAncestorInside(element, root, parents) {
  for (let node = element; node && node !== root; node = parents ? parents.get(node) ?? node.parentElement : node.parentElement) {
    if (node.matches('template,[data-live]')) return true;
  }
  return false;
}

function refuseSubtreeWriter(element, screen, name, parents) {
  for (let ancestor = element; ancestor && (screen.contains(ancestor) || parents?.has(ancestor)); ancestor = parents?.get(ancestor) ?? ancestor.parentElement) {
    if (ancestor.matches('[data-text],[data-text-format],[data-hatch],[data-kinetic]')) throw Error(`Host-DOM ${name} has a conflicting subtree-writing ancestor`);
  }
}

// The manifest selects trusted owners. Markup can neither introduce one nor
// conceal a read inside it; upgraded vendor content is deliberately opaque.
export function prepareHostDomOwnership(screen, declarations, { authored = true } = {}) {
  const declared = Object.entries(declarations).filter(([, declaration]) => declaration.dom !== undefined);
  const {elements, inTemplate, parents} = collectElements(screen);
  const isDynamic = element => inTemplate.has(element) || Boolean(element.closest('[data-live],template'));
  const roots = [];
  const components = [];
  const editors = [];
  const scrollers = [];
  const attributes = new Map();
  const sources = new Map();
  const modals = [];
  const claims = new Map();
  const claim = (element, operation, name) => {
    const owned = claims.get(element) ?? new Map();
    const previous = owned.get(operation);
    if ((operation === 'attribute:style' && [...owned].some(([key, owner]) => key.startsWith('style:') && owner !== name)) ||
        (operation.startsWith('style:') && owned.has('attribute:style') && owned.get('attribute:style') !== name)) throw Error(`Host-DOM ${name} conflicts on style ownership`);
    if (previous !== undefined && previous !== name) throw Error(`Host-DOM ${name} conflicts with ${previous} on ${operation}`);
    owned.set(operation, name);
    claims.set(element, owned);
  };
  for (const [name, declaration] of declared) {
    const contract = declaration.dom;
    if (!contract || typeof contract.profile !== 'string' || !Array.isArray(contract.opaque)) throw Error(`Invalid host-DOM ownership contract: ${name}`);
    const resolved = new Map();
    const targets = [...contract.opaque, ...Object.values(contract.effects ?? {}).flat().filter(target => target && typeof target === 'object' && ('root' in target || 'repeated' in target))];
    for (const target of targets) {
      const repeated = target && typeof target === 'object' && 'repeated' in target;
      if (!target || (repeated ? ('root' in target || typeof target.repeated !== 'string' || !target.repeated.trim()) : typeof target.root !== 'string') || (target.part !== undefined && typeof target.part !== 'string')) throw Error(`Invalid host-DOM target: ${name}`);
      const matches = repeated
        ? elements.filter(element => element.getAttribute('data-sdk-repeated') === target.repeated)
        : elements.filter(element => element.id === target.root);
      if (repeated) {
        if (authored && matches.length !== 1) throw Error(`Host-DOM ${name} needs one repeated root [data-sdk-repeated="${target.repeated}"]`);
        if (authored) {
          const component = matches[0];
          if (!isDynamic(component)) throw Error(`Host-DOM ${name} repeated root [data-sdk-repeated="${target.repeated}"] must be inside a dynamic region or template`);
          if (component.hasAttribute('id') || component.querySelector('[id]')) throw Error(`Host-DOM ${name} repeated root [data-sdk-repeated="${target.repeated}"] cannot declare static id attributes`);
        }
      } else if (matches.length !== 1) {
        throw Error(`Host-DOM ${name} needs one static root #${target.root}`);
      }
      const resolvedParts = [];
      for (const component of matches) {
        const label = repeated ? `[data-sdk-repeated="${target.repeated}"]` : `#${target.root}`;
        if (target.scope !== undefined && (typeof target.scope !== 'string' || !target.scope.trim() || target.part === undefined || !component.matches(target.scope))) throw Error(`Invalid host-DOM scope for ${name}: root ${label} must match its part scope`);
        if (!repeated && (!screen.contains(component) || isDynamic(component))) throw Error(`Host-DOM ${name} root #${target.root} must be outside dynamic regions and templates`);
        if (!components.some(other => other.root === component && other.name === name)) components.push({root: component, name});
        refuseSubtreeWriter(component, screen, name, parents);
        const visual = contract.effects?.presentation?.includes(target);
        const parts = allElements(component).filter(element => matchesTarget(component, target, element));
        const scopedScroll = target.scope && contract.effects?.scroll?.includes(target);
        if (target.many !== undefined && (target.many !== true || !(contract.opaque.includes(target) || scopedScroll))) throw Error(`Invalid host-DOM multiplicity: ${name}`);
        if (target.optional !== undefined && (target.optional !== true || !target.part || !(contract.opaque.includes(target) || contract.effects?.selection?.includes(target)))) throw Error(`Invalid host-DOM optional part: ${name}`);
        if (!visual && (target.many ? !target.optional && parts.length === 0 : parts.length !== 1 && !(target.optional && parts.length === 0))) throw Error(`Host-DOM ${name} needs ${target.many ? 'at least one' : 'one'} declared part in ${label}`);
        if (visual && (target.attributes !== undefined || target.styles !== undefined)) {
          if (!Array.isArray(target.attributes ?? []) || (target.attributes ?? []).some(attribute => typeof attribute !== 'string')) throw Error(`Invalid host-DOM presentation attributes: ${name}`);
          if (authored) for (const element of parts) for (const attribute of element.attributes) {
            if ((target.attributes ?? []).includes(attribute.name) && /\{[^{}]+\}/.test(attribute.value)) throw Error(`Host-DOM ${name} presentation attribute ${attribute.name} conflicts with a binding`);
          }
          if (!Array.isArray(target.styles ?? []) || (target.styles ?? []).some(property => typeof property !== 'string' || !/^--[a-z_][a-z0-9_-]*$|^-?[a-z][a-z0-9-]*$/.test(property))) throw Error(`Invalid host-DOM presentation styles: ${name}`);
          for (const element of parts) {
            for (const attribute of target.attributes ?? []) {
              claim(element, `attribute:${attribute}`, name);
              const values = sources.get(element) ?? new Map();
              const previous = attributeSources.get(element);
              values.set(attribute, !authored && previous?.has(attribute) ? previous.get(attribute) : element.getAttribute(attribute));
              sources.set(element, values);
            }
            for (const property of target.styles ?? []) {
              if (authored && element.style.getPropertyValue(property)) throw Error(`Host-DOM ${name} style ${property} conflicts with authored inline style`);
              claim(element, `style:${property}`, name);
            }
          }
          const owned = attributes.get(component) ?? [];
          owned.push(target);
          attributes.set(component, owned);
        }
        if (contract.effects?.selection?.includes(target) && parts.length) {
          const editor = parts[0];
          if (authored && (editor.hasAttribute('data-value') || editor.hasAttribute('data-value-adapter') || /\{[^{}]+\}/.test(editor.getAttribute('value') ?? ''))) throw Error(`Host-DOM ${name} editing value conflicts with a declarative binding`);
          claim(editor, "editing", name);
          editors.push(editor);
        }
        if (contract.effects?.scroll?.includes(target)) {
          for (const part of parts) {
            claim(part, 'scroll', name);
            scrollers.push(part);
          }
        }
        for (const part of parts) resolvedParts.push({component, part, repeated});
      }
      resolved.set(target, resolvedParts);
    }
    for (const target of contract.opaque) {
      if (target.templates !== undefined && target.templates !== 'static') throw Error(`Invalid host-DOM template policy: ${name}`);
      for (const {component, part: root, repeated} of resolved.get(target)) {
        if (repeated ? hasDynamicAncestorInside(root, component, parents) : isDynamic(root)) throw Error(`Host-DOM ${name} owned part must be outside dynamic regions and templates`);
        refuseSubtreeWriter(root, screen, name, parents);
        if (roots.some(other => other.root.contains(root) || root.contains(other.root))) throw Error(`Host-DOM ${name} has overlapping opaque ownership`);
        if (authored) {
          for (const element of allElements(root)) {
            for (const attribute of element.attributes ?? []) {
              if (hasOpaqueBinding(attribute, target.jsonAttributes)) throw Error(`Host-DOM ${name} opaque content conflicts with binding ${attribute.name}`);
            }
            if (element.localName === 'form' || (element.localName === 'template' && target.templates !== 'static')) throw Error(`Host-DOM ${name} opaque content cannot contain ${element.localName}`);
          }
        }
        roots.push({root, name});
      }
    }
    if (contract.effects?.document?.includes('modal-outside-inert')) {
      for (const component of components) if (component.name === name) modals.push(component.root);
    }
  }
  for (const {root, name} of roots) {
    if (components.some(component => component.name !== name && root !== component.root && root.contains(component.root))) throw Error(`Host-DOM ${name} contains another component root`);
    const descendants = new Set(allElements(root).slice(1));
    for (const [element, operations] of claims) {
      if (descendants.has(element) && [...operations.values()].some(owner => owner !== name)) throw Error(`Host-DOM ${name} has a competing writer inside opaque content`);
    }
  }
  if (modals.length) for (const element of elements) {
    const values = sources.get(element) ?? new Map();
    const previous = attributeSources.get(element);
    values.set('inert', !authored && previous?.has('inert') ? previous.get('inert') : element.getAttribute('inert'));
    sources.set(element, values);
  }
  for (const element of elements) {
    owners.delete(element);
    editing.delete(element);
    scrolling.delete(element);
    presentation.delete(element);
    attributeSources.delete(element);
    attributeEdits.delete(element);
    modalOwners.delete(element);
  }
  for (const [root, targets] of attributes) presentation.set(root, targets);
  for (const [element, values] of sources) attributeSources.set(element, values);
  for (const element of modals) modalOwners.add(element);
  for (const {root, name} of roots) owners.set(root, name);
  for (const editor of editors) editing.add(editor);
  for (const scroller of scrollers) scrolling.add(scroller);
  return roots.map(({root}) => root);
}

function retainAttribute(previous, next, name) {
  const beforeSource = attributeSources.get(previous);
  const afterSource = attributeSources.get(next);
  const unchanged = beforeSource?.has(name) && afterSource?.has(name)
    ? beforeSource.get(name) === afterSource.get(name)
    : !next.hasAttribute(name);
  if (!unchanged) {
    const edits = attributeEdits.get(next) ?? new Set();
    edits.add(name);
    attributeEdits.set(next, edits);
    return;
  }
  if (previous.hasAttribute(name)) next.setAttribute(name, previous.getAttribute(name));
  else next.removeAttribute(name);
}

// Unchanged authored values are bootstrap defaults; only a source edit takes
// precedence over an owner's current state. Match IDs before Morphlex does.
export function retainHostDomAttributes(live, target) {
  const liveElements = [live, ...live.querySelectorAll('*')];
  for (const anchor of [target, ...target.querySelectorAll('*')]) {
    const targets = presentation.get(anchor);
    if (!targets) continue;
    const repeated = !anchor.id && anchor.hasAttribute('data-sdk-repeated');
    if (repeated && anchor.closest('template')) continue;
    const counterpart = anchor.id
      ? liveElements.filter(element => element.id === anchor.id)
      : repeated
      ? liveElements.filter(element => !element.closest('template') && element.getAttribute('data-sdk-repeated') === anchor.getAttribute('data-sdk-repeated'))
      : [];
    if (counterpart.length !== 1) continue;
    for (const part of targets) {
      const before = [counterpart[0], ...counterpart[0].querySelectorAll('*')].filter(element => matchesTarget(counterpart[0], part, element));
      const after = [anchor, ...anchor.querySelectorAll('*')].filter(element => matchesTarget(anchor, part, element));
      for (const next of after) {
        if (!target.contains(next) || next.closest('template') || (repeated ? hasDynamicAncestorInside(next, anchor) : next.parentElement?.closest('[data-live]'))) continue;
        const previous = before.length === 1 && after.length === 1 ? before[0] : next.id ? before.find(element => element.id === next.id) : undefined;
        if (!previous) continue;
        for (const name of part.attributes ?? []) {
          retainAttribute(previous, next, name);
        }
        for (const property of part.styles ?? []) {
          const value = previous.style.getPropertyValue(property);
          if (value) next.style.setProperty(property, value, typeof previous.style.getPropertyPriority === 'function' ? previous.style.getPropertyPriority(property) : '');
        }
      }
    }
  }
}
