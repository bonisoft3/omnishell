// The platform half of the renderer role, and the terminal's DOM mutation
// story. A renderer is a pure (value) => nodes function — no DOM handle, no
// lifecycle, no mount or unmount, no refs, nothing to clean up — so there is
// no state for it to get wrong. Everything that decides what may reach the DOM
// lives here instead: the node schema, the tag and attribute allowlist, the
// URL-scheme check, and the builder.
//
// A node is either a string, which is always a text node, or
// {tag, attrs?, children?}. There is deliberately no node kind for raw markup.
// The schema cannot express it, so no renderer can ask for it, and the builder
// reaches for createElement and textContent and nothing else.
//
// Two kinds of refusal, on a deliberate line. A structural violation — an
// unknown tag, a malformed node, an attribute outside the allowlist — is a bug
// in the renderer, so it throws and the author fixes it. A URL that fails the
// scheme check is user data flowing through a legitimate attribute, so the
// attribute is dropped and the rest of the document still renders: a reader's
// own content must never be able to take the screen down.

// Anything else — javascript:, data:, vbscript: — is not a navigable URL the
// terminal will emit, because those are the schemes a browser executes rather than
// fetches. What passes is what a browser merely fetches or hands to a mail
// client, plus schemeless forms: "/path" and "#frag" resolve against the app's
// own origin, and "//host/path" keeps the scheme and changes the host, which
// reaches a third party exactly as an authored https:// URL already does.
// Refusing the protocol-relative spelling would deny nothing an author cannot
// spell another way. Third-party fetches from reader-authored prose are a real
// tracking surface, but the mechanism for that is an origin policy over every
// URL this emits, not a rule about one URL syntax.
const SCHEMES = new Set(["http", "https", "mailto"]);
const STRIPPED = /[\u0000-\u0020\u007f]/g;

// Exported because a renderer that knows a URL will be refused can present it
// better than a dropped attribute can — markdown leaves the author's link as
// the literal characters they typed. That is presentation; the builder applies
// this again regardless, which is the enforcement.
export function safeUrl(raw) {
  // Browsers strip ASCII whitespace and control characters before resolving a
  // URL, so "java\nscript:alert(1)" IS a javascript: URL by the time it is
  // navigated. The scheme test has to read what the browser will read.
  const url = String(raw).replace(STRIPPED, "");
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
  if (scheme === null) return url;
  return SCHEMES.has(scheme[1].toLowerCase()) ? url : null;
}

const GLOBAL_ATTRS = new Set(["class", "title", "lang", "dir"]);
const SVG_GLOBAL_ATTRS = new Set(["class", "title", "lang", "dir", "role", "aria-label"]);

// Prose elements, and only prose. Absent by decision, not by oversight:
// script/style (code, and this is the whole point), iframe/object/embed (the
// hatch is how a foreign document gets mounted, under a sandbox this path
// cannot express), form/input/button (mutations are forms the screen author
// wrote, never markup a renderer invented), link/meta/base (document-scoped
// authority), and math (its own attribute surface). SVG is the one narrow
// extension below: chart primitives with no embedded documents or resources.
const TAGS = {
  p: [], br: [], hr: [], div: [], span: [],
  h1: [], h2: [], h3: [], h4: [], h5: [], h6: [],
  ul: [], ol: ["start"], li: ["value"],
  blockquote: ["cite"], pre: [], code: [],
  em: [], strong: [], del: [], ins: [], mark: [], small: [], sub: [], sup: [], kbd: [], abbr: [],
  figure: [], figcaption: [],
  a: ["href", "target", "rel", "download"],
  img: ["src", "alt", "width", "height", "loading"],
  table: [], thead: [], tbody: [], tfoot: [], tr: [], caption: [],
  th: ["colspan", "rowspan", "scope"], td: ["colspan", "rowspan"],
};

// SVG has a different attribute and execution surface from HTML. Keep its
// vocabulary small and declarative: enough for charts, with no foreignObject,
// embedded images, animation, filters, or external resource references.
const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_TAGS = {
  svg: ["viewBox", "width", "height", "role", "aria-label", "focusable", "preserveAspectRatio"],
  defs: [],
  linearGradient: ["id", "gradientUnits", "x1", "y1", "x2", "y2"],
  stop: ["offset", "stop-color", "stop-opacity"],
  g: ["transform"], title: [], desc: [],
  line: ["x1", "y1", "x2", "y2", "stroke", "stroke-width", "stroke-dasharray"],
  polyline: ["points", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap"],
  polygon: ["points", "stroke", "stroke-width"],
  path: ["d", "stroke", "stroke-width", "stroke-linejoin", "stroke-linecap", "fill"],
  circle: ["cx", "cy", "r", "stroke", "stroke-width", "tabindex"],
  rect: ["x", "y", "width", "height", "rx", "stroke", "stroke-width", "fill"],
  text: ["x", "y", "dx", "dy", "text-anchor", "dominant-baseline"],
  a: ["href", "target", "rel", "aria-label", "tabindex"],
};

// A data-owned colour, such as a zone a source defines, is literal paint: six
// hex digits and nothing else. Any other paint value can name a url() paint
// server, which is a reference and a fetch, and colours the design names
// stay in its tokens, reached through a class. Stroke additionally admits a
// same-document #id gradient reference declared in <defs><linearGradient>.
const HEX_FILL = /^#[0-9a-fA-F]{6}$/;
const GRADIENT_ID = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const STROKE_PAINT = /^(?:#[0-9a-fA-F]{6}|url\(#[A-Za-z_][A-Za-z0-9_.-]*\))$/;

// Every allowlisted attribute that HTML treats as a URL. A URL-valued
// attribute added to TAGS but not here gives the builder an allowlisted
// attribute carrying an unchecked scheme, which is why this set is written
// beside TAGS rather than inferred from it.
const URL_ATTRS = new Set(["href", "src", "cite"]);
// A CSV download carries bytes without granting a navigable document or a
// second MIME interpretation. Its payload is encodeURIComponent output.
const RASTER_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const CSV_DOWNLOAD = /^data:text\/csv;charset=utf-8,(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-Fa-f]{2})*$/;

function checkAttr(tag, name, svg) {
  // data-* is refused ahead of the allowlist because its reason is different
  // and worth saying: the terminal's own binding vocabulary is data-*, so a
  // renderer that could emit one could forge a data-live region, a data-text
  // binding or a data-hatch mount out of a reader's prose.
  if (name.startsWith("data-")) {
    throw new Error(`renderer may not set ${name}: data-* is the terminal's own vocabulary`);
  }
  // on* would be script, and style is both an exfiltration channel and a
  // second opinion about appearance, which design tokens already own.
  if (name.startsWith("on") || name === "style") throw new Error(`renderer may not set ${name}`);
  const allowed = svg ? SVG_TAGS[tag] : TAGS[tag];
  const global = svg ? SVG_GLOBAL_ATTRS.has(name) : GLOBAL_ATTRS.has(name);
  if (!global && !allowed.includes(name)) {
    throw new Error(`renderer may not set ${name} on <${tag}>`);
  }
}

// The builder recurses once per level, so a tree deep enough overflows the
// stack before it renders. A renderer fed reader prose bounds its own nesting;
// this is the backstop for one that does not, and it is set where a real
// document never reaches it.
const MAX_DEPTH = 256;
const gradientSerials = new WeakMap();

function followSvgTooltips(svg) {
  if (typeof svg.querySelectorAll !== "function") return;
  for (const tooltip of svg.querySelectorAll('g[role="tooltip"]')) {
    if (tooltip.closest("svg") !== svg) continue;
    const trigger = tooltip.parentElement;
    trigger.addEventListener("pointermove", (event) => {
      const pointer = svg.createSVGPoint();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      const { x, y } = pointer.matrixTransform(svg.getScreenCTM().inverse());
      const box = tooltip.getBBox();
      const view = svg.viewBox.baseVal;
      const left = view.x + 8;
      const top = view.y + 8;
      const right = view.x + view.width - 8;
      const bottom = view.y + view.height - 8;
      const nextX = Math.max(left, Math.min(
        x + 12 + box.width <= right ? x + 12 : x - 12 - box.width,
        right - box.width,
      ));
      const nextY = Math.max(top, Math.min(
        y + 12 + box.height <= bottom ? y + 12 : y - 12 - box.height,
        bottom - box.height,
      ));
      tooltip.setAttribute("transform", `translate(${nextX - box.x} ${nextY - box.y})`);
    });
    const reset = () => tooltip.removeAttribute("transform");
    trigger.addEventListener("pointerleave", reset);
    trigger.addEventListener("focusin", reset);
  }
}

function toNode(document, node, depth = 0, inSvg = false, gradients = null) {
  if (typeof node === "string") return document.createTextNode(node);
  if (node === null || typeof node !== "object" || typeof node.tag !== "string") {
    throw new Error(`renderer produced ${JSON.stringify(node)}, not a string or {tag}`);
  }
  if (depth >= MAX_DEPTH) throw new Error(`renderer nested deeper than ${MAX_DEPTH} elements`);
  const { tag, attrs = {}, children = [] } = node;
  if (tag === "svg") gradients = { ids: new Map(), refs: [] };
  const svg = inSvg || tag === "svg";
  const allowedTags = svg ? SVG_TAGS : TAGS;
  if (!Object.hasOwn(allowedTags, tag)) throw new Error(`renderer may not produce <${tag}>`);
  // A string is iterable, so `children: "abc"` would spread into one text node
  // per code unit — a shape the schema does not describe quietly becoming a
  // different document. Same for attrs, whose entries would be its indices.
  if (!Array.isArray(children)) throw new Error(`<${tag}> children must be an array, got ${typeof children}`);
  if (attrs === null || typeof attrs !== "object" || Array.isArray(attrs)) {
    throw new Error(`<${tag}> attrs must be an object, got ${JSON.stringify(attrs)}`);
  }
  const el = svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    checkAttr(tag, name, svg);
    // `{target: cond ? "_blank" : undefined}` is how a conditional attribute
    // is written, and setAttribute stringifies: left alone it sets the literal
    // "undefined", which for target is a real browsing-context name.
    if (value === undefined || value === null) continue;
    if (name === "fill" && !HEX_FILL.test(String(value))) {
      throw new Error(`renderer fill must be a six-digit hex colour, got ${JSON.stringify(value)}`);
    }
    if (name === "stop-color" && !HEX_FILL.test(String(value))) {
      throw new Error(`renderer stop-color must be a six-digit hex colour, got ${JSON.stringify(value)}`);
    }
    if (name === "stroke" && !STROKE_PAINT.test(String(value))) {
      throw new Error(`renderer stroke must be a six-digit hex colour or local url(#id), got ${JSON.stringify(value)}`);
    }
    if (tag === "linearGradient" && name === "id" && !GRADIENT_ID.test(String(value))) {
      throw new Error(`renderer linearGradient id must be an identifier, got ${JSON.stringify(value)}`);
    }
    if (tag === "linearGradient" && name === "id") {
      const id = String(value);
      if (gradients.ids.has(id)) throw new Error(`renderer repeats gradient ${id}`);
      let scoped;
      let serial = gradientSerials.get(document) ?? 0;
      do { scoped = `pronto-gradient-${++serial}`; } while (document.getElementById(scoped));
      gradientSerials.set(document, serial);
      gradients.ids.set(id, scoped);
      el.setAttribute(name, scoped);
      continue;
    }
    if (name === "stroke" && String(value).startsWith("url(")) {
      gradients.refs.push({ el, id: String(value).slice(5, -1) });
      continue;
    }
    if (URL_ATTRS.has(name)) {
      const csv = !svg && tag === "a" && name === "href" && attrs.download !== undefined && attrs.download !== null && CSV_DOWNLOAD.test(String(value));
      const raster = !svg && tag === "img" && name === "src" && typeof value === "string" && value.length <= 2800000 && RASTER_IMAGE.test(value);
      const url = csv || raster ? String(value) : safeUrl(value);
      if (url === null) continue;
      el.setAttribute(name, url);
      continue;
    }
    el.setAttribute(name, String(value));
  }
  // A link opening a new context hands that context a live opener unless it is
  // told not to; the renderer never has to remember, because it cannot. Keyed
  // on the element, not the description: any path that puts a target on the
  // DOM is a path this has to see, whatever shape the description had.
  if (tag === "a" && el.hasAttribute("target")) el.setAttribute("rel", "noopener noreferrer");
  for (const child of children) el.append(toNode(document, child, depth + 1, svg, gradients));
  // Repeated chart instances share a document, so authored fragment IDs cannot
  // reach another instance's paint server.
  if (tag === "svg") {
    for (const { el: ref, id } of gradients.refs) {
      const scoped = gradients.ids.get(id);
      if (!scoped) throw new Error(`renderer references undeclared gradient ${id}`);
      ref.setAttribute("stroke", `url(#${scoped})`);
    }
  }
  return el;
}

/**
 * Replaces target's children with the renderer's nodes.
 *
 * The DOM is touched only when the description changes. A region re-binds on
 * every refresh, so a rendered article would otherwise be rebuilt whenever any
 * unrelated column moved — losing the reader's text selection every time.
 * Comparing descriptions, not DOM, is what makes re-rendering free and makes
 * idempotence structural rather than something each renderer has to earn.
 * First adoption compares sanitized nodes with the served DOM, retaining an
 * identical tree before a description has been recorded on the target.
 *
 * Replacing wholesale is deliberate, not a gap: a body either does not change
 * or changes entirely, and a tree differ was measured and declined. Three
 * things would overturn that — a live-preview editor, a streamed or generated
 * body, or comments appended while a reader reads. Hitting one of those means
 * reading plugins/omnishell/docs/screen-updates.md rather than reaching for a
 * library: it names the one that fits (morphdom, because it never creates
 * nodes and so leaves the allowlist owning that), and why the others do not.
 */
export function buildNodes(nodes, target) {
  if (!Array.isArray(nodes)) throw new Error(`renderer must return an array of nodes, got ${typeof nodes}`);
  const description = JSON.stringify(nodes);
  if (target._prontoRendered === description) return;
  const text = target.firstChild;
  if (nodes.length === 1 && typeof nodes[0] === "string" &&
      text?.nodeType === 3 && text.nextSibling === null && text.data === nodes[0]) {
    target._prontoRendered = description;
    return;
  }
  // Not `nodes.map(toNode)`: map passes the index as the second argument, so
  // every top-level block would start at its own ordinal depth and a long flat
  // article would be refused for its length.
  const built = nodes.map((node) => toNode(target.ownerDocument, node, 0));
  const adopts = target._prontoRendered === undefined && built.length === target.childNodes.length &&
    built.every((node, index) => node.isEqualNode(target.childNodes[index]));
  if (!adopts) target.replaceChildren(...built);
  for (const svg of target.querySelectorAll("svg")) followSvgTooltips(svg);
  target._prontoRendered = description;
}

/**
 * Runs a renderer over a source value and builds the result into target.
 *
 * The renderer identity and source are compared before evaluation: an
 * unchanged value costs one string comparison, where comparing the built
 * description still had to parse and serialise first — 0.18 ms per re-bind on
 * a 60-section article, spent on every refresh of every region holding one.
 * buildNodes keeps its own comparison, which catches the other case: two
 * different sources that render to the same thing.
 *
 * The source is recorded only after a successful build, so a renderer that
 * threw is retried next time rather than remembered as done.
 */
export function renderInto(render, source, target, pass) {
  if (target._prontoRenderer === render && target._prontoSource === source) return;
  let inputs = pass?.get(render);
  if (pass && !inputs) pass.set(render, inputs = new Map());
  const nodes = inputs?.has(source) ? inputs.get(source) : render(source);
  buildNodes(nodes, target);
  inputs?.set(source, nodes);
  target._prontoRenderer = render;
  target._prontoSource = source;
}

const nextTurn = () => new Promise(resolve => {
  if (typeof MessageChannel === "function") {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      channel.port2.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  } else {
    setTimeout(resolve, 0);
  }
});

/** Share the browser's task boundary across a screen's concurrent regions.
 * Callers retain ownership checks after a pause; this schedules no render. */
export function renderBudget(now = () => performance.now(), yieldTask = () =>
  globalThis.scheduler?.yield ? globalThis.scheduler.yield() : nextTurn()) {
  let deadline = now() + 4;
  let pending;
  const budget = () => {
    if (pending) return pending;
    if (now() < deadline) return undefined;
    pending = yieldTask().then(() => {
      deadline = now() + 4;
      pending = undefined;
    });
    return pending;
  };
  budget.reset = () => {
    if (!pending) deadline = now() + 4;
  };
  return budget;
}
