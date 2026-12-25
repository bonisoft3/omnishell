import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { prepareHostDomOwnership, ownsHostDomChildren, ownsHostDomScroll, ownsHostDomEditing, ownsHostDomAttribute, insideHostDom, rendererElements } from "../interpreter/dom-ownership.js";
import { interpretScreen, morphScreen, templateBinding, templateHash } from "../interpreter/screen.js";

const dom = {
  profile: "ui-sdk/token-editor-v1",
  opaque: [{root: "composer", part: "ui-token-input-editor"}],
  effects: {presentation: [{root: "composer"}, {root: "composer", part: "ui-token-input-editor", attributes: ["contenteditable", "role", "id", "aria-multiline", "data-slot", "data-empty"]}, {root: "mentions"}, {root: "mentions", part: "div[data-live]", attributes: ["id", "role"]}], selection: [{root: "composer", part: "ui-token-input-editor"}]},
};
const declarations = {editor: {src: "shell/hatches/editor.js", note: "Trusted editing", dom}};
const markup = '<section class="screen" data-screen="compose"><ui-token-input id="composer"><ui-token-input-editor aria-label="Message"></ui-token-input-editor><template><ui-token-input-token><strong data-text="{label}"></strong></ui-token-input-token></template><ui-trigger-menu id="mentions"><div data-live="people"><template data-item><p data-text="{label}"></p></template></div></ui-trigger-menu></ui-token-input></section>';
const parse = (html: string) => parseHTML(html).document.firstElementChild!;

Deno.test("repeated static owned parts preserve vendor contents without owning their siblings", async () => {
  const html = '<section><ui-otp-input id="otp"><span data-text="{label}">Host</span><ui-otp-input-slot></ui-otp-input-slot><ui-otp-input-slot></ui-otp-input-slot></ui-otp-input></section>';
  const declaration = {otp: {dom: {profile: 'otp', opaque: [{root: 'otp', part: 'ui-otp-input-slot', many: true}]}}};
  const live = parse(html);
  prepareHostDomOwnership(live, declaration);
  const slots = [...live.querySelectorAll('ui-otp-input-slot')];
  slots.forEach((slot, i) => slot.textContent = String(i + 1));
  const target = parse(html);
  prepareHostDomOwnership(target, declaration);
  await morphScreen(live, target);
  assert.deepEqual([...live.querySelectorAll('ui-otp-input-slot')], slots);
  assert.deepEqual(slots.map(slot => slot.textContent), ['1', '2']);
  assert.equal(rendererElements(live, '[data-text]').length, 1);
  assert.throws(() => prepareHostDomOwnership(parse(html.replaceAll('ui-otp-input-slot', 'b')), declaration), /at least one declared part/);
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('<ui-otp-input-slot>', '<ui-otp-input-slot data-text="{value}">')), declaration), /binding|subtree-writing/);
  prepareHostDomOwnership(live, {});
  assert(slots.every(slot => !ownsHostDomChildren(slot)));
});

Deno.test("optional opaque parts allow absence without weakening present-part ownership", async () => {
  const declaration = (target = {}) => ({field: {dom: {profile: 'field', opaque: [{root: 'field', part: 'small', many: true, optional: true, ...target}]}}});
  const html = '<section><div id="field"><label>Name</label></div></section>';
  const absent = parse(html);
  prepareHostDomOwnership(absent, declaration());
  assert.equal(ownsHostDomChildren(absent.querySelector('#field')), false);
  const present = parse(html.replace('</div>', '<small id="error-a">Required</small><small id="error-b">Invalid</small></div>'));
  prepareHostDomOwnership(present, declaration());
  for (const node of present.querySelectorAll('small')) assert(ownsHostDomChildren(node));
  present.querySelector('#error-a')!.textContent = 'Vendor message';
  const next = parse(html.replace('</div>', '<small id="error-a">Required</small><small id="error-b">Invalid</small></div>'));
  prepareHostDomOwnership(next, declaration());
  await morphScreen(present, next);
  assert.equal(present.querySelector('#error-a')!.textContent, 'Vendor message');
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('</div>', '<small data-text="{error}"></small></div>')), declaration()), /binding|subtree-writing/);
  assert.throws(() => prepareHostDomOwnership(parse(html), declaration({optional: false})), /optional part/);
  assert.throws(() => prepareHostDomOwnership(parse(html), declaration({part: undefined})), /optional part/);
  assert.throws(() => prepareHostDomOwnership(parse('<section></section>'), declaration()), /one static root/);
  assert.throws(() => prepareHostDomOwnership(parse(html), {field: {dom: {profile: 'field', opaque: [], effects: {presentation: [{root: 'field', part: 'small', optional: true}]}}}}), /optional part/);
});

Deno.test("optional selection parts allow absence while preserving editing ownership when present", () => {
  const declaration = {picker: {dom: {profile: 'picker', opaque: [], effects: {selection: [{root: 'picker', part: 'input', optional: true}]}}}};
  const absent = parse('<section><div id="picker"><button>Open</button></div></section>');
  prepareHostDomOwnership(absent, declaration);
  assert.equal(ownsHostDomEditing(absent.querySelector('#picker')), false);
  const present = parse('<section><div id="picker"><input type="search"></div></section>');
  prepareHostDomOwnership(present, declaration);
  assert.equal(ownsHostDomEditing(present.querySelector('input')), true);
  assert.throws(() => prepareHostDomOwnership(parse('<section><div id="picker"><input data-value="{query}"></div></section>'), declaration), /editing value conflicts/);
});

Deno.test("vendor static templates require an explicit grant and cannot hide renderer bindings", () => {
  const html = '<section><ui-rating id="rating"><template><ui-rating-item><span>★</span></ui-rating-item></template></ui-rating></section>';
  const profile = (templates?: string) => ({rating: {dom: {profile: 'rating', opaque: [{root: 'rating', ...(templates ? {templates} : {})}]}}});
  assert.throws(() => prepareHostDomOwnership(parse(html), profile()), /cannot contain template/);
  assert.throws(() => prepareHostDomOwnership(parse(html), profile('dynamic')), /template policy/);
  const root = parse(html);
  prepareHostDomOwnership(root, profile('static'));
  assert.equal(ownsHostDomChildren(root.querySelector('ui-rating')), true);
  for (const attribute of ['data-text="{label}"', 'data-live="people"', 'data-item', 'title="{label}"']) {
    assert.throws(() => prepareHostDomOwnership(parse(html.replace('<span>', `<span ${attribute}>`)), profile('static')), /conflicts with binding/);
  }
});

Deno.test("opaque ownership refuses conflicting bindings, dynamic roots, and competing owners", () => {
  for (const attribute of ['data-live="people"', 'data-text="literal"', 'data-text="{msg.title}"', 'data-route="other"', 'data-on-click="edit"', 'title="{label}"']) {
    const root = parse(markup.replace('<ui-token-input-editor ', `<ui-token-input-editor ${attribute} `));
    assert.throws(() => prepareHostDomOwnership(root, declarations), /conflicts with binding|outside dynamic regions|subtree-writing ancestor/);
  }
  for (const wrapper of ['<div data-live="people">', '<template data-item>']) {
    const root = parse(markup.replace('<ui-token-input id="composer">', `${wrapper}<ui-token-input id="composer">`).replace('</ui-token-input>', `</ui-token-input>${wrapper.startsWith('<div') ? '</div>' : '</template>'}`));
    assert.throws(() => prepareHostDomOwnership(root, declarations), /static root|dynamic regions/);
  }
  for (const attribute of ['data-text="literal"', 'data-text-format="plain"', 'data-hatch="other"', 'data-kinetic="other"']) {
    const root = parse(markup.replace('<ui-token-input id="composer">', `<ui-token-input id="composer" ${attribute}>`));
    assert.throws(() => prepareHostDomOwnership(root, declarations), /subtree-writing ancestor/);
  }
  const nested = parse(markup.replace('</ui-token-input-editor>', '<div id="other"></div></ui-token-input-editor>'));
  assert.throws(() => prepareHostDomOwnership(nested, {...declarations, other: {dom: {profile: "other", opaque: [], effects: {focus: [{root: "other"}]}}}}), /contains another component root/);
  assert.throws(() => prepareHostDomOwnership(parse(markup), {...declarations, again: declarations.editor}), /conflicts with|overlapping opaque/);
});

Deno.test("markup cannot grant opacity, while explicit token binding remains usable inside an owned editor", () => {
  const root = parse(markup);
  const editor = root.querySelector('ui-token-input-editor')!;
  editor.setAttribute('data-host-opaque', 'editor');
  assert.equal(ownsHostDomChildren(editor), false);
  prepareHostDomOwnership(root, declarations);
  assert.equal(ownsHostDomChildren(editor), true);
  const host = editor.ownerDocument.createElement('span');
  editor.append(host);
  const template = root.querySelector('template')!.content.firstElementChild!;
  const bind = templateBinding(template);
  bind(host, {label: 'Ana'});
  const label = host.querySelector('strong');
  bind(host, {label: 'Bea'});
  assert.equal(host.querySelector('strong'), label);
  assert.equal(label!.textContent, 'Bea');
  assert.equal(insideHostDom(label), true);
  assert.equal(rendererElements(root, '[data-text]').length, 0);
  assert.equal(rendererElements(root, '[data-live]').length, 1);
});

Deno.test("SSR adoption, locale changes, morphs, and read refreshes preserve already-upgraded opaque descendants without mounting hosts", async () => {
  const {document} = parseHTML(`<html><head></head><body><main id="mount">${markup}</main></body></html>`);
  const previous = {fetch: globalThis.fetch, document: globalThis.document};
  globalThis.document = document as any;
  globalThis.fetch = async (url) => new Response(String(url).endsWith('.css') ? '' : markup);
  const mount = document.getElementById('mount')!;
  const screen = mount.firstElementChild!;
  const editor = screen.querySelector('ui-token-input-editor')!;
  for (const [name, value] of Object.entries({contenteditable: 'true', role: 'textbox', id: 'composer-editor', 'aria-multiline': 'true', 'data-slot': 'token-input-editor', 'data-empty': ''})) editor.setAttribute(name, value);
  editor.innerHTML = '<span data-text="{msg.title}">reader edit</span><div data-live="forbidden"><form data-action="update"></form></div>';
  const list = screen.querySelector('[data-live="people"]')!;
  list.id = 'mentions-options';
  const held = editor.firstElementChild;
  const reads: string[] = [];
  let rows = [{id: 'ana', label: 'Ana'}];
  let wake: () => Promise<void> = async () => {};
  const store = {
    query: async (table: string) => { reads.push(table); return rows; },
    subscribe: (_table: string, callback: () => Promise<void>) => { wake = callback; return () => {}; },
  };
  let handle;
  try {
    handle = await interpretScreen(mount, 'https://ownership.test/', {screen: 'compose', hatches: ['editor'], files: {html: 'screen.html', css: 'screen.css', handlers: []}}, store, {}, {
      handlers: false, mountHostDom: false, hostDom: declarations,
      served: {screen, cas: templateHash(markup)}, messages: {default: {title: 'overwrite'}},
    });
    assert.equal(editor.firstElementChild === held, true);
    assert.equal(held!.textContent, 'reader edit');
    assert.deepEqual(reads, ['people']);
    const option = screen.querySelector('[data-live="people"] p');
    handle.localize();
    rows = [{id: 'ana', label: 'Ana updated'}];
    await wake();
    await handle.settle();
    assert.equal(screen.querySelector('[data-live="people"] p'), option);
    assert.equal(option!.textContent, 'Ana updated');
    await handle.morph(markup.replace('aria-label="Message"', 'aria-label="Revised message" class="revised"'));
    assert.equal(screen.querySelector('ui-token-input-editor') === editor, true);
    assert.equal(editor.firstElementChild === held, true);
    assert.equal(held!.textContent, 'reader edit');
    assert.equal(editor.getAttribute('aria-label'), 'Revised message');
    assert.equal(editor.getAttribute('class'), 'revised');
    assert.equal(screen.querySelector('[data-live="people"]') === list, true);
    assert.equal(list.querySelector('p') === option, true);
    for (const [name, value] of Object.entries({contenteditable: 'true', role: 'textbox', id: 'composer-editor', 'aria-multiline': 'true', 'data-slot': 'token-input-editor', 'data-empty': ''})) assert.equal(editor.getAttribute(name), value);
    assert.equal(reads.includes('forbidden'), false);
    await assert.rejects(() => handle!.morph(markup.replace('</ui-token-input-editor>', '<div data-live="hidden"></div></ui-token-input-editor>')), /conflicts with binding|subtree-writing ancestor/);
    assert.equal(editor.firstElementChild === held, true);
  } finally {
    handle?.stop();
    globalThis.fetch = previous.fetch;
    if (previous.document === undefined) Reflect.deleteProperty(globalThis, "document");
    else globalThis.document = previous.document;
  }
});

Deno.test("selection-owned inputs are excluded from generic drafts without transferring sibling controls or option structure", () => {
  const root = parse('<section><ui-combobox id="picker"><ui-combobox-input><input id="query"></ui-combobox-input><input id="ordinary"><div data-live="options"></div></ui-combobox></section>');
  const declarations = {picker: {dom: {profile: "ui-sdk/combobox-dialog-v1", opaque: [], effects: {selection: [{root: "picker", part: "ui-combobox-input input"}]}}}};
  prepareHostDomOwnership(root, declarations);
  assert.equal(ownsHostDomEditing(root.querySelector('#query')), true);
  assert.equal(ownsHostDomEditing(root.querySelector('#ordinary')), false);
  assert.equal(ownsHostDomChildren(root.querySelector('ui-combobox')), false);
  assert.equal(rendererElements(root, '[data-live]').length, 1);
  root.querySelector('#query')!.setAttribute('data-value', '{query}');
  assert.throws(() => prepareHostDomOwnership(root, declarations), /editing value conflicts/);
});

Deno.test("successful re-preparation releases prior structural, editing, and attribute ownership", () => {
  const root = parse(markup);
  const editor = root.querySelector('ui-token-input-editor')!;
  prepareHostDomOwnership(root, declarations);
  editor.innerHTML = '<span data-text="{label}">owned</span>';
  assert.equal(ownsHostDomAttribute(editor, 'contenteditable'), true);
  assert.equal(ownsHostDomEditing(editor), true);
  prepareHostDomOwnership(root, {});
  assert.equal(ownsHostDomChildren(editor), false);
  assert.equal(ownsHostDomEditing(editor), false);
  assert.equal(ownsHostDomAttribute(editor, 'contenteditable'), false);
  assert.equal(rendererElements(root, '[data-text]').length, 1);
});

Deno.test("generated trigger IDs retain their native buttons while authored IDs remain explicit", async () => {
  const html = '<section><ui-dialog id="dialog"><ui-dialog-trigger><button>Open</button></ui-dialog-trigger></ui-dialog></section>';
  const declarations = {dialog: {dom: {profile: "ui-sdk/combobox-dialog-v1", opaque: [], effects: {presentation: [
    {root: "dialog", part: "ui-dialog-trigger", attributes: ["data-slot"]},
    {root: "dialog", part: "ui-dialog-trigger button", attributes: ["id", "aria-controls"]},
  ]}}}};
  const live = parse(html);
  prepareHostDomOwnership(live, declarations);
  const button = live.querySelector('button')!;
  button.id = 'generated-trigger';
  button.setAttribute('aria-controls', 'dialog-content');
  const target = parse(html);
  prepareHostDomOwnership(target, declarations);
  await morphScreen(live, target);
  assert.equal(live.querySelector('button') === button, true);
  assert.equal(button.id, 'generated-trigger');
  assert.equal(button.getAttribute('aria-controls'), 'dialog-content');
  const explicit = parse(html.replace('<button>', '<button id="authored-trigger">'));
  prepareHostDomOwnership(explicit, declarations);
  await morphScreen(live, explicit);
  assert.equal(live.querySelector('button')!.id, 'authored-trigger');
});

Deno.test("nested components compose disjoint attributes but refuse duplicate attribute and editing writers", async () => {
  const html = '<section><ui-toolbar id="tools"><ui-toggle id="pin"><button id="button">Pin</button></ui-toggle><input id="query"></ui-toolbar></section>';
  const declarations = {
    toolbar: {dom: {profile: 'toolbar', opaque: [], effects: {presentation: [{root: 'tools', part: 'button', attributes: ['tabindex']}], focus: [{root: 'tools'}]}}},
    toggle: {dom: {profile: 'toggle', opaque: [], effects: {presentation: [{root: 'pin', part: 'button', attributes: ['aria-pressed']}], focus: [{root: 'pin'}]}}},
  };
  const live = parse(html);
  prepareHostDomOwnership(live, declarations);
  const button = live.querySelector('button')!;
  button.setAttribute('tabindex', '0');
  button.setAttribute('aria-pressed', 'true');
  const target = parse(html.replace('>Pin<', '>Pinned label<'));
  prepareHostDomOwnership(target, declarations);
  await morphScreen(live, target);
  assert.equal(live.querySelector('button'), button);
  assert.equal(button.textContent, 'Pinned label');
  assert.equal(button.getAttribute('tabindex'), '0');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  const duplicate = {dom: {profile: 'duplicate', opaque: [], effects: {presentation: [{root: 'tools', part: 'button', attributes: ['aria-pressed']}]}}};
  assert.throws(() => prepareHostDomOwnership(live, {...declarations, duplicate}), /conflicts with.*attribute:aria-pressed/);
  assert.equal(ownsHostDomAttribute(button, 'aria-pressed'), true);
  const editor = {dom: {profile: 'editor', opaque: [], effects: {selection: [{root: 'tools', part: 'input'}]}}};
  assert.throws(() => prepareHostDomOwnership(parse(html), {first: editor, second: editor}), /conflicts with.*editing/);
});

Deno.test("ancestor components cannot write through another component's opaque descendants", () => {
  const html = '<section><ui-toolbar id="tools"><ui-calendar id="calendar"><button>Day</button></ui-calendar></ui-toolbar></section>';
  const declarations = {
    calendar: {dom: {profile: 'calendar', opaque: [{root: 'calendar'}]}},
    toolbar: {dom: {profile: 'toolbar', opaque: [], effects: {presentation: [{root: 'tools', part: 'button', attributes: ['tabindex']}]}}},
  };
  assert.throws(() => prepareHostDomOwnership(parse(html), declarations), /competing writer inside opaque/);
});

Deno.test("explicit part scopes compose nested families across every owned operation", async () => {
  const html = '<section><ui-dialog id="outer"><ui-dialog-content id="outer-content" hidden><input id="outer-input"><i id="outer-generated"></i><ui-dialog id="inner"><article><ui-dialog-content id="inner-content" hidden><input id="inner-input"><i id="inner-generated"></i><p>Inner</p></ui-dialog-content></article></ui-dialog></ui-dialog-content></ui-dialog></section>';
  const declaration = (root: string) => ({dom: {profile: 'dialog', opaque: [{root, part: 'i', scope: 'ui-dialog'}], effects: {
    presentation: [{root, part: 'ui-dialog-content', scope: 'ui-dialog', attributes: ['hidden', `data-${root}`], styles: ['z-index']}],
    selection: [{root, part: 'input', scope: 'ui-dialog'}],
    scroll: [{root, part: 'ui-dialog-content', scope: 'ui-dialog'}],
    focus: [{root, part: 'input', scope: 'ui-dialog'}],
  }}});
  const declarations = {outer: declaration('outer'), inner: declaration('inner')};
  const live = parse(html);
  prepareHostDomOwnership(live, declarations);
  for (const [id, depth] of [['outer', '1'], ['inner', '2']]) {
    const content = live.querySelector<HTMLElement>(`#${id}-content`)!;
    content.removeAttribute('hidden');
    content.style.setProperty('z-index', depth);
    content.setAttribute(`data-${id}`, 'live');
    assert(ownsHostDomScroll(content));
    assert(ownsHostDomEditing(live.querySelector(`#${id}-input`)));
    assert(ownsHostDomChildren(live.querySelector(`#${id}-generated`)));
  }
  const inner = live.querySelector('#inner-content')!;
  assert.equal(ownsHostDomAttribute(inner, 'data-outer'), false);
  const target = parse(html.replace('>Inner<', '>Updated<'));
  prepareHostDomOwnership(target, declarations);
  await morphScreen(live, target);
  assert.equal(live.querySelector('#inner-content'), inner);
  assert.equal(inner.textContent, 'Updated');
  for (const [id, depth] of [['outer', '1'], ['inner', '2']]) {
    const content = live.querySelector<HTMLElement>(`#${id}-content`)!;
    assert.equal(content.hasAttribute('hidden'), false);
    assert.equal(content.getAttribute(`data-${id}`), 'live');
    assert.equal(content.style.getPropertyValue('z-index'), depth);
  }
  const unscoped = structuredClone(declarations);
  Reflect.deleteProperty(unscoped.outer.dom.effects.presentation[0], "scope");
  assert.throws(() => prepareHostDomOwnership(parse(html), unscoped), /conflicts with.*attribute:hidden/);
  for (const scope of ['', 'ui-popover', 1, '[']) {
    const invalid = structuredClone(declarations);
    invalid.outer.dom.effects.presentation[0].scope = scope as string;
    assert.throws(() => prepareHostDomOwnership(parse(html), invalid));
  }
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('id="inner"', 'id="outer"')), declarations), /one static root/);
});

Deno.test("scroll preservation is explicit and released with the declaration", async () => {
  const html = '<section><ui-scroll-area id="area"><div class="viewport">Content</div></ui-scroll-area></section>';
  const declarations = {area: {dom: {profile:'scroll-area', opaque:[], effects:{scroll:[{root:'area',part:'.viewport'}]}}}};
  const live = parse(html);
  prepareHostDomOwnership(live, declarations);
  const viewport = live.querySelector('.viewport')!;
  assert.equal(ownsHostDomScroll(viewport), true);
  const target = parse(html.replace('Content','Updated content'));
  prepareHostDomOwnership(target,declarations);
  await morphScreen(live,target);
  assert.equal(live.querySelector('.viewport'),viewport);
  assert.equal(viewport.textContent,'Updated content');
  assert.throws(() => prepareHostDomOwnership(live,{...declarations,again:declarations.area}), /conflicts with.*scroll/);
  prepareHostDomOwnership(live,{});
  assert.equal(ownsHostDomScroll(viewport),false);
});

Deno.test("inline style properties compose with authored dimensions and reject competing writers", async () => {
  const html = '<section><ui-scroll-area id="area"><div class="viewport" style="height:80px;width:200px">Content</div></ui-scroll-area></section>';
  const declarations = {area:{dom:{profile:'scroll',opaque:[],effects:{presentation:[{root:'area',part:'.viewport',styles:['overflow','overflow-x','overflow-y','scrollbar-width']}],scroll:[{root:'area',part:'.viewport'}]}}}};
  const live=parse(html);
  prepareHostDomOwnership(live,declarations);
  const viewport=live.querySelector('.viewport')! as HTMLElement;
  viewport.style.setProperty('overflow','auto');
  viewport.style.setProperty('scrollbar-width','none');
  const target=parse(html.replace('height:80px','height:100px'));
  prepareHostDomOwnership(target,declarations);
  await morphScreen(live,target);
  assert.equal(viewport.style.getPropertyValue('overflow'),'auto');
  assert.equal(viewport.style.getPropertyValue('scrollbar-width'),'none');
  assert.equal(viewport.style.getPropertyValue('height'),'100px');
  assert.throws(()=>prepareHostDomOwnership(parse(html.replace('height:80px','overflow:hidden')),declarations),/conflicts with authored inline style/);
  assert.throws(()=>prepareHostDomOwnership(parse(html.replace('height:80px','overflow-x:hidden')),declarations),/conflicts with authored inline style/);
  const full={dom:{profile:'other',opaque:[],effects:{presentation:[{root:'area',part:'.viewport',attributes:['style']}]}}};
  assert.throws(()=>prepareHostDomOwnership(parse(html),{...declarations,full}),/conflicts on style ownership/);
  assert.throws(()=>prepareHostDomOwnership(parse(html),{full,...declarations}),/conflicts on style ownership/);
});

Deno.test('owned attributes preserve live state until their authored value changes', async () => {
  const declarations = {popup: {dom: {profile: 'popup', opaque: [], effects: {presentation: [{root: 'popup', part: '.content', attributes: ['hidden', 'aria-label']} ]}}}};
  const markup = (attributes = 'hidden aria-label="Initial"', extra = '') => `<section><div id="popup"><div id="content" class="content" ${attributes}>Content</div>${extra}</div></section>`;
  const live = parse(markup());
  prepareHostDomOwnership(live, declarations);
  const content = live.querySelector('#content')!;
  const morph = async (html: string) => {
    const target = parse(html);
    prepareHostDomOwnership(target, declarations);
    await morphScreen(live, target);
  };
  content.removeAttribute('hidden');
  content.setAttribute('aria-label', 'Current state');
  await morph(markup());
  assert.equal(live.querySelector('#content'), content);
  assert.equal(content.hasAttribute('hidden'), false);
  assert.equal(content.getAttribute('aria-label'), 'Current state');
  await morph(markup('aria-label="Updated"'));
  assert.equal(content.getAttribute('aria-label'), 'Updated');
  content.setAttribute('hidden', '');
  content.setAttribute('aria-label', 'Next state');
  await morph(markup('aria-label="Updated"'));
  assert.equal(content.hasAttribute('hidden'), true);
  assert.equal(content.getAttribute('aria-label'), 'Next state');
  await morph(markup(''));
  assert.equal(content.hasAttribute('aria-label'), false);
  content.setAttribute('aria-label', 'Generated again');
  await morph(markup(''));
  assert.equal(content.getAttribute('aria-label'), 'Generated again');
  const inserted = '<div id="inserted" class="content" hidden>Inserted</div>';
  await morph(markup('', inserted));
  const fresh = live.querySelector('#inserted')!;
  fresh.removeAttribute('hidden');
  await morph(markup('', inserted));
  assert.equal(live.querySelector('#inserted'), fresh);
  assert.equal(fresh.hasAttribute('hidden'), false);
});

Deno.test('declared modal document effects retain inert only while an owned modal is visible', async () => {
  const declarations = {dialog: {dom: {profile: 'dialog', opaque: [], effects: {
    presentation: [{root: 'dialog', part: '.content', attributes: ['hidden']}],
    document: ['modal-outside-inert'],
  }}}};
  const html = '<section><button>Outside</button><div id="authored" inert>Authored</div><div id="dialog"><div class="content" aria-modal="true" hidden>Dialog</div></div></section>';
  const live = parse(html);
  prepareHostDomOwnership(live, declarations);
  const outside = live.querySelector('button')!;
  const content = live.querySelector('.content')!;
  content.removeAttribute('hidden');
  outside.setAttribute('inert', '');
  const target = parse(html.replace('Outside', 'Updated outside'));
  prepareHostDomOwnership(target, declarations);
  await morphScreen(live, target);
  assert.equal(live.querySelector('button'), outside);
  assert.equal(outside.hasAttribute('inert'), true);
  assert.equal(outside.textContent, 'Updated outside');
  assert.equal(ownsHostDomAttribute(outside, 'inert'), false);
  content.setAttribute('hidden', '');
  const closed = parse(html);
  prepareHostDomOwnership(closed, declarations);
  await morphScreen(live, closed);
  assert.equal(outside.hasAttribute('inert'), false);
  assert.equal(live.querySelector('#authored')!.hasAttribute('inert'), true);
  const noGrant = parse(html);
  const ordinary = {dialog: {dom: {...declarations.dialog.dom, effects: {...declarations.dialog.dom.effects, document: []}}}};
  prepareHostDomOwnership(noGrant, ordinary);
  noGrant.querySelector('.content')!.removeAttribute('hidden');
  noGrant.querySelector('button')!.setAttribute('inert', '');
  const fresh = parse(html);
  prepareHostDomOwnership(fresh, ordinary);
  await morphScreen(noGrant, fresh);
  assert.equal(noGrant.querySelector('button')!.hasAttribute('inert'), false);
});

Deno.test('repeated scroll ownership belongs to the scoped panels', () => {
  const root = parse('<section><div id="bar" class="bar"><ul></ul><ul></ul><div class="bar"><ul></ul></div></div></section>');
  const target = {root: 'bar', part: 'ul', scope: '.bar', many: true};
  const declaration = (effect: string, part: object) => ({bar: {dom: {profile: 'bar', opaque: [], effects: {[effect]: [part]}}}});
  prepareHostDomOwnership(root, declaration('scroll', target));
  assert.deepEqual([...root.querySelectorAll('ul')].map(ownsHostDomScroll), [true, true, false]);
  assert.throws(() => prepareHostDomOwnership(root, declaration('scroll', {...target, scope: undefined})), /multiplicity/);
  assert.throws(() => prepareHostDomOwnership(root, declaration('focus', target)), /multiplicity/);
});

Deno.test("opaque JSON attributes accept literal objects and reject nested bindings", () => {
  const declaration = {chart: {dom: {profile: "chart", opaque: [{root: "chart", jsonAttributes: ["data-chart-data"]}]}}};
  const chart = (data: unknown) => {
    const screen = parse('<section><div id="chart"><canvas></canvas></div></section>');
    screen.querySelector("canvas")!.setAttribute("data-chart-data", JSON.stringify(data));
    return screen;
  };
  prepareHostDomOwnership(chart({datasets: [{label: "Requests", data: [4, 2]}]}), declaration);
  for (const data of [{labels: ["{row.label}"]}, {datasets: [{"{key}": 42}]}]) {
    assert.throws(() => prepareHostDomOwnership(chart(data), declaration), /conflicts with binding/);
  }
});

Deno.test("repeated host-DOM targets own opaque parts inside templates, reject static IDs, and retain attributes across row morph", () => {
  const declaration = {
    dp: {
      dom: {
        profile: "ui-sdk/control-date-picker-v1",
        opaque: [{repeated: "row-dp", part: "ui-date-picker-content"}],
        effects: {
          presentation: [
            {repeated: "row-dp", writes: ["sdk-control-state"], attributes: ["open", "data-open", "data-closed"]},
            {repeated: "row-dp", part: "ui-date-picker-content", writes: ["sdk-control-part-state"], attributes: ["hidden", "data-open"]},
          ],
        },
      },
    },
  };
  const html = '<section><template data-item><form data-action="update"><ui-date-picker data-sdk-repeated="row-dp"><ui-date-picker-input><input type="text"></ui-date-picker-input><ui-date-picker-trigger><button type="button">Pick</button></ui-date-picker-trigger><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker></form></template></section>';
  const screen = parse(html);
  prepareHostDomOwnership(screen, declaration);
  const item = screen.querySelector("template")!.firstElementChild!;
  const content = item.querySelector("ui-date-picker-content")!;
  assert.equal(ownsHostDomChildren(content), true);
  assert.equal(ownsHostDomAttribute(item.querySelector("ui-date-picker")!, "data-open"), true);

  // Rejects static IDs, bindings in opaque content, and repeated roots outside dynamic scope.
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('data-sdk-repeated="row-dp"', 'id="dup" data-sdk-repeated="row-dp"')), declaration), /static id/);
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('<input type="text">', '<input id="dup" type="text">')), declaration), /static id/);
  assert.throws(() => prepareHostDomOwnership(parse(html.replace('<ui-date-picker-content hidden>', '<ui-date-picker-content hidden data-text="{x}">')), declaration), /conflicts with binding|subtree-writing/);
  assert.throws(() => prepareHostDomOwnership(parse('<section><ui-date-picker data-sdk-repeated="row-dp"><ui-date-picker-content hidden></ui-date-picker-content></ui-date-picker></section>'), declaration), /dynamic region or template/);

  // Empty or stale served markup may legitimately contain zero repeated instances;
  // authored markup requires at least one repeated root.
  const emptyServed = parse('<section><div data-live="items"></div></section>');
  prepareHostDomOwnership(emptyServed, declaration, {authored: false});
  assert.throws(() => prepareHostDomOwnership(emptyServed, declaration), /needs a repeated root/);

  // Create and edit templates may share a marker; each root is owned and checked.
  const template = html.slice('<section>'.length, -'</section>'.length);
  const shared = parse(`<section>${template}${template}</section>`);
  prepareHostDomOwnership(shared, declaration);
  for (const each of shared.querySelectorAll("template")) {
    assert.equal(ownsHostDomChildren(each.firstElementChild!.querySelector("ui-date-picker-content")!), true);
  }
  const second = template.replace('<input type="text">', '<input id="dup" type="text">');
  assert.throws(() => prepareHostDomOwnership(parse(`<section>${template}${second}</section>`), declaration), /static id/);
});
