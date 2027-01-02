// Screen interpreter: hydrates one emitted screen (HTML + CSS) against the
// store. The binding vocabulary is the pronto SPEC's; the shell owns every
// effect and the whole state machine — screens only style states.
import { presentationOutputs } from "./presentation-outputs.js";
import { bindCommands, copyButtons, nativeButtonCommand, pasteButtons } from "./action-binding.js";
import { bindScreenShortcuts, screenShortcuts } from "./screen-shortcuts.js";
import { withSignal } from "./abort.js";
import { readOf } from "./read-contract.js";
import { parseMarkup } from "./markup.js";
import { resolveMachineReferences } from "./row-attachments.js";
import { renderBudget, renderInto } from "./render.js";
import { mountHatch, selfSrc, subdomainSrc } from "./hatch.js";
import {
  ABSENT,
  parseMutationWrites,
  assertMutationWrites,
  binding,
  compareBy,
  directionOf,
  EVENT_FIELDS,
  fillFilter,
  machineCandidates,
  machineShape,
  parseFilter,
  OrderError,
  parseFilterSpec,
  parseOrder,
  parseReadSpec,
  holdUnboundLoads,
  PLACEHOLDER,
  PLACEHOLDERS,
  ProgramError,
  ClientFlagsPending,
  routeHref,
  routeParams,
  SCROLL_EVENTS,
  SITE_URL,
  siteUrl,
  Unanswered,
  IMAGE_WIDTHS,
  uuidCreateRow,
} from "./fragment.js";
import { evaluateRole } from "./jessie.js";
import { ownsHostDomScroll, ownsHostDomChildren, preservesHostDomAttribute, hasActiveHostDomModal, retainHostDomDocumentAttributes, insideHostDom, rendererElements, copyHostDomOwnership, retainHostDomAttributes } from "./dom-ownership.js";
import { createTime } from "./time.js";
import { hostDomScreen } from "./host-dom.js";
import { observeActor } from "./observe-actor.js";
import { invokedActors } from "./invoked-actors.js";
import { commandReceipt, machineEngine } from "./machine-engine.js";
import { assetURL, skeletonRoutes } from "./preloads.js";

export class AssetMissing extends Error {
  constructor(url, status = 404) {
    super(`${status} fetching ${url}`);
    this.name = "AssetMissing";
    this.url = url;
    this.status = status;
  }
}

// The HTML invoker commands a browser runs itself (the `command` attribute).
const BUILTIN_COMMANDS = new Set(["show-modal", "close", "request-close", "show-popover", "hide-popover", "toggle-popover"]);

// The clicks whose command has been announced. Page-wide, as a click is: it
// bubbles through every region it sits in, and each wires its own listeners.
const announcedClicks = new WeakSet();

/** Whether a click on `el` submits the form it sits in. */
const submitsForm = (el) => el.closest?.("form") != null &&
  ((el.tagName === "BUTTON" && (el.getAttribute("type") ?? "submit").toLowerCase() === "submit") ||
    (el.tagName === "INPUT" && (el.getAttribute("type") ?? "").toLowerCase() === "submit"));

export async function fetchText(url, init, document = globalThis.document) {
  const res = await fetch(assetURL(url, document), init).catch((err) => {
    // fetch rejects with a TypeError when no answer arrived at all.
    throw err instanceof TypeError ? new Unanswered(`nothing answered ${url}: ${err.message}`, { cause: err }) : err;
  });
  if (res.status >= 500) throw new Unanswered(`${res.status} fetching ${url}`);
  if (res.status === 404 || res.status === 410) throw new AssetMissing(url, res.status);
  if (!res.ok) throw new Error(`${res.status} fetching ${url}`);
  return res.text();
}

// A screen's stylesheet. One replacing another is swapped once it has loaded
// what it imports, so a screen on show is never drawn between two releases'
// styles; a first one, or one that imports nothing, applies as it is written.
const TOP_DOWN_HYDRATION_CSS = ".screen [data-hydrating] > * { display: none !important; } .screen form[data-form-pending] { opacity: .6; }";
const hydrationDocs = new WeakSet();
function ensureHydrationStyle(doc) {
  if (hydrationDocs.has(doc)) return;
  if (typeof CSSStyleSheet === "function" && Array.isArray(doc.adoptedStyleSheets)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(TOP_DOWN_HYDRATION_CSS);
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
    hydrationDocs.add(doc);
  }
}
const stylesheetLoads = new WeakMap();
export function activateScreenStyle(activeId, document = globalThis.document) {
  if (!activeId.startsWith("screen-css-")) return;
  for (const s of document.head?.querySelectorAll?.('style[id^="screen-css-"]') ?? []) {
    const off = s.id !== activeId;
    s.media = off ? "not all" : "";
    s.disabled = off;
  }
}
const hasVisibleScreen = (screenName, document) =>
  [...(document.querySelectorAll?.(`[data-screen="${screenName}"]`) ?? [])]
    .some((el) => !el.hidden && !el.closest?.("[hidden]"));
function applyScreenStyle(style, id, isActive) {
  if (isActive()) {
    style.media = "";
    style.disabled = false;
    activateScreenStyle(id, style.ownerDocument);
  } else if (!id.startsWith("screen-css-") || !hasVisibleScreen(id.slice(11), style.ownerDocument)) {
    style.media = "not all";
    style.disabled = true;
  }
}
function installStyle(document, id, css, isActive = () => true) {
  const prior = document.getElementById(id);
  if (prior !== null && prior.textContent === css && !stylesheetLoads.has(prior)) {
    applyScreenStyle(prior, id, isActive);
    return Promise.resolve();
  }
  if (prior === null || (!css.includes("@import") && !stylesheetLoads.has(prior))) {
    const style = prior ?? document.head.appendChild(Object.assign(document.createElement("style"), { id }));
    if (style.textContent !== css) style.textContent = css;
    applyScreenStyle(style, id, isActive);
    return Promise.resolve();
  }
  const loading = stylesheetLoads.get(prior);
  if (loading?.css === css) return loading.ready;
  if (loading && !loading.done) return loading.ready.then(() => installStyle(document, id, css, isActive));
  const style = document.createElement("style");
  style.id = id;
  // Populate before insertion: appending an empty sheet first can fire a
  // load event before its imports finish. Keep the prior sheet until ready.
  style.textContent = css;
  const entry = { css, done: false, ready: null };
  entry.ready = new Promise((resolve, reject) => {
    const finish = (event) => {
      entry.done = true;
      style.removeEventListener("load", finish);
      style.removeEventListener("error", finish);
      if (event.type === "load") {
        prior?.remove();
        applyScreenStyle(style, id, isActive);
        resolve();
      } else {
        style.remove();
        if (prior) prior.id = id;
        reject(new Error(`failed to load stylesheet ${id}`));
      }
    };
    style.addEventListener("load", finish);
    style.addEventListener("error", finish);
  });
  stylesheetLoads.set(style, entry);
  if (prior) {
    prior.removeAttribute("id");
    prior.after(style);
  } else document.head.append(style);
  return entry.ready;
}

// A screen's files asked for ahead of its mount, each taken once. A file the
// release maps to its content's address is the same bytes for as long as that
// address is served, so the tab keeps it, markup and modules alike: a screen
// drawn again mounts in the frame it was asked for, where fetching them anew
// left the area under the chrome empty for each request. Any other file is
// fetched for each mount, so a redeployed screen is never served from here.
const prefetched = new Map();
const kept = new Map();
const screenFile = (url, document) => {
  const canonical = url;
  url = assetURL(url, document);
  const have = kept.get(url.href);
  if (have !== undefined) return have;
  const ahead = prefetched.get(url.href);
  prefetched.delete(url.href);
  const pending = ahead ?? fetchText(url, undefined, document);
  if (url.pathname !== canonical.pathname) {
    kept.set(url.href, pending);
    pending.catch(() => kept.delete(url.href));
  }
  return pending;
};

/** A release's moved files, by pathname: a screen mounted later fetches them anew. */
export function forgetFiles(pathnames) {
  for (const held of [kept, prefetched]) {
    for (const href of [...held.keys()]) if (pathnames.includes(new URL(href).pathname)) held.delete(href);
  }
}

/** Starts a route's markup and stylesheet loading before the mount that reads
 * them exists. The stylesheet is installed the moment it lands, so the shared
 * sheets it @imports load beside the data plane rather than after it. */
export function prefetchScreen(appBase, route) {
  const document = globalThis.document;
  const html = assetURL(new URL(route.files.html, appBase), document);
  const css = assetURL(new URL(route.files.css, appBase), document);
  const styleId = `screen-css-${route.screen}`;
  const ahead = [
    [html, kept.get(html.href) ?? prefetched.get(html.href) ?? fetchText(html, undefined, document)],
    [css, (kept.get(css.href) ?? prefetched.get(css.href) ?? fetchText(css, undefined, document)).then((text) => {
      if (!document.getElementById(styleId)) {
        const hasActiveOther = [...(document.head?.querySelectorAll?.('style[id^="screen-css-"]') ?? [])]
          .some((s) => s.id !== styleId && !s.disabled);
        const style = document.createElement("style");
        style.id = styleId;
        style.textContent = text;
        if (hasActiveOther) style.media = "not all";
        document.head.append(style);
        if (hasActiveOther) style.disabled = true;
      }
      return text;
    })],
    ...["handlers", "renderers", "adapters"].flatMap((kind) =>
      (route.files[kind] ?? []).map((path) => {
        const url = assetURL(new URL(path, appBase), document);
        return [url, kept.get(url.href) ?? prefetched.get(url.href) ?? fetchText(url, undefined, document)];
      }),
    ),
  ];
  for (const [url, pending] of ahead) {
    // The mount awaits this promise and throws what it threw; the mark only
    // keeps a failure from being reported a second time before then.
    pending.catch(() => {});
    if (!kept.has(url.href)) prefetched.set(url.href, pending);
  }
  return ahead[0][1];
}

// A page being left takes its requests with it: what fails then failed because
// the document is going, and is not said.
let leaving = false;
globalThis.addEventListener?.("pagehide", () => { leaving = true; });
globalThis.addEventListener?.("pageshow", () => { leaving = false; });
const logError = (err) => {
  if (!leaving) console.error(err);
};

/** The reads a screen's markup declares that its address alone decides, as its regions will ask
 * them. A region in a row's template, or reading anything but the params, waits for its mount. */
export function addressedReads(text, params) {
  const ctx = { params };
  const reads = [];
  for (const region of parseMarkup(document, text).querySelectorAll("[data-live]")) {
    const { live: table, filter, order, select } = region.dataset;
    if ([...(filter ?? "").matchAll(PLACEHOLDERS)].some(([, expr]) => !expr.startsWith("param."))) continue;
    const parsed = order === undefined || order === "" ? undefined : parseOrder(order, table);
    if (parsed !== undefined && parsed.literal === undefined) continue;
    const opts = {};
    if (filter) opts.filter = interpolateFilter(filter, ctx);
    if (select) opts.select = select;
    if (parsed !== undefined) opts.order = parsed.literal;
    reads.push({ table, order: opts.order, opts });
  }
  return reads;
}

// A slot read that matched more than one row. Its own type so the outage
// guard can tell a broken cardinality invariant from a dead gateway.
export class SlotCardinalityError extends ProgramError {}
export class KindAdmissionError extends ProgramError {}
// A row hydrating inside its own shape. Its own type so the outage guard can
// tell cyclic data from a dead gateway.
export class TemplateCycleError extends ProgramError {}
// A malformed data-project. Its own type for the same reason: a nested region
// hydrates inside its parent's refresh, so the outage guard would otherwise
// dress a wrong program as a dead gateway and retry it on a backoff forever.
export class ProjectionError extends ProgramError {}
// A data-key naming a key outside APG's set, or a form that is not one.
export class KeyBindingError extends ProgramError {}

// The terminal's own generator, seeded from the URL when one asks. Every draw
// an app makes comes through here, so a replay is a property of the terminal
// rather than something each app has to arrange.
const params = new URLSearchParams(globalThis.location?.search ?? "");
// How fast the terminal's clock runs. A reduce says how long to wait in the
// table's own seconds; ?tempo= says how many of those go by in one of ours.
// Shortening a wait is not the same as removing one: a mutation landing while
// a chain waits is the whole shape of the bug this bounds, and it still lands
// inside a tenth of a beat. Removing the wait would take the window with it.
const TEMPO = Math.min(50, Math.max(1, Number(params.get("tempo")) || 1));
if (TEMPO > 1 && typeof globalThis.document?.addEventListener === "function") {
  const scaleAnimations = () => {
    for (const a of globalThis.document.getAnimations?.() ?? []) {
      if (a.timeline instanceof globalThis.DocumentTimeline && a.playbackRate === 1) {
        a.playbackRate = TEMPO;
      }
    }
  };
  globalThis.document.addEventListener("transitionrun", scaleAnimations, true);
  globalThis.document.addEventListener("animationstart", scaleAnimations, true);
}

// A clock something else can hold. Under ?clock=manual no wait comes due on
// its own: it joins a queue, and whoever holds the clock says when time has
// passed. A driver that owns the clock never samples a state it has already
// missed and never waits real seconds for one it has not reached — and the
// waits themselves stay, so a mutation landing while a chain is waiting still
// lands there.
const MANUAL = params.get("clock") === "manual";
const epoch = params.get("epoch");
// A browser driver can subscribe before reading __prontoBusy. Completing
// a write, discarding a store wake or arming a delay need not touch the DOM.
const progress = () => globalThis.__prontoProgress?.dispatchEvent(new Event("change"));
const { time, clock } = createTime({ manual: MANUAL, epoch: epoch === null ? Date.now() : Date.parse(epoch), progress });

// How much the terminal still has in flight, for a driver outside the page.
//
// Without it the only question a driver can ask is "has the DOM stopped
// changing", which is a guess in both directions: it cannot tell a screen that
// has finished from one between two refreshes, and it sees nothing at all of a
// repaint or a wait that has not come due. The terminal knows both exactly —
// `regions` is refreshes running now, `waits` the delays it is holding — so it
// says so rather than leaving a caller to sleep for a number.
//
// Reported always, not only under a held clock: a driver on the real clock
// still wants to know when a refresh has landed. Under `?clock=manual` the two
// numbers together are the whole answer, because nothing becomes due that a
// caller did not advance to.
//
// `waits` counts TIMERS THE CLOCK HOLDS and not arrows still to fire: a chart's
// timer is cancelled when its state is left, but one that comes due may find
// every arrow it could take declined. So the number a driver can act on is
// zero-or-not, and reading it as "transitions pending" would count a wait that
// moves nothing.
//
// `syncing` is the store's: tables whose rows are still on their way into the
// tab (data-sync.js `syncing`). A region can answer from the server while its
// eager table is still loading, so `regions` at zero does not say the tab holds
// those rows; `syncing` at zero says no eager sync or local preparation a read
// started is in progress, which is what a driver about to go offline waits
// for, rather than asking `__prontoStore.answer` table by table. It is not
// that every table answers from the tab: a table whose preparation failed is
// not in progress and does not answer either. A table posed into
// (`__prontoPose`) is not counted, its snapshot in or not, so a driver that
// poses rows cannot read `syncing` as holding the server's. A provisional
// session's collections count as local from the start, empty as they are.
//
// `regions` counts every piece of a shown screen's present work (its
// `track`): refreshes and fold runs, and a form's write and a gesture's
// handler too. Counting only refreshes left the report idle from a submit
// until the write it started landed and woke its folds — tens of milliseconds
// in a browser — so a driver that typed the next field there wrote over a slot
// the fold had not read yet. It also counts the store's posted wakes
// (data-sync.js `wakes`): a write can settle before the regions it moves are
// told, and a wake already posted is a refresh already decided.
//
// Each mount keeps its own count, and only a shown one is reported: a screen
// held for a back press is not what the driver is looking at, and a stopped
// one leaves the set, so a request it never finished holds no one busy. A
// screen out of the document counts for no one either: the shell discards a
// screen still loading by removing it, before there is a handle to stop. The
// clock's reset still refuses over any mount's work in the document, shown or
// held.
const mounts = new Set();
const busyOf = (shown) => {
  let n = 0;
  for (const mount of mounts) if (mount.attached() && (!shown || mount.shown())) n += mount.count;
  return n;
};
globalThis.__prontoBusy = () => ({
  regions: busyOf(true) + (globalThis.__prontoStore?.wakes?.() ?? 0),
  waits: clock.due().length,
  syncing: globalThis.__prontoStore?.syncing?.() ?? 0,
});
// The seed's generators, declared ahead of the clock because a held clock can
// rewind them: a replay is the same seed from the same start, and `reset` is
// what puts the start back. Each actor draws from a stream of its own, seeded
// from the seed and the actor's name, so what one draws never depends on when
// another ran: two reduces whose first steps race on the network's timing
// would otherwise swap draws from run to run. The terminal's own keys draw
// from the unnamed stream, ordered by the gestures that mint them.
const seeded = params.get("seed");
const origin = seeded === null ? 0 : Number(seeded) >>> 0;
const streams = new Map();
let drawn = 0;
// The reduce each draw is made for, by the name the markup calls it.
const actorOf = new WeakMap();
const lateReduce = (handlers, name) => {
  const reduce = (...args) => handlers.get(name)(...args);
  actorOf.set(reduce, name);
  return reduce;
};
if (MANUAL) {
  globalThis.__prontoClock = {
    // Returns how many waits are still outstanding, so a caller can tell a
    // table that is thinking from one that has stopped.
    advance: clock.advance,
    // Back to table time zero and the seed's first draw, so a second mount in
    // the same process replays the first one rather than continuing it. A
    // queued wait or a refresh in flight belongs to a screen still running:
    // rewinding under it would fire that wait at a time it was never armed
    // for, so a dirty queue is refused, not cleared.
    reset() {
      const busy = busyOf(false);
      if (clock.due().length > 0 || busy > 0) {
        throw new Error(`reset over ${clock.due().length} waits, ${busy} regions`);
      }
      clock.reset();
      streams.clear();
      drawn = 0;
    },
    // What is queued and how far off each is, soonest first, so a driver can
    // jump to the next thing that happens instead of stepping toward it, and
    // can tell a metronome from a wait that ends.
    due: clock.due,
    // Jumps to the soonest wait and returns the due() entries that fired, so a
    // driver steps to the next thing that happens instead of guessing a number
    // of milliseconds. Waits sharing the instant fire together; an empty queue
    // returns nothing and leaves time where it is.
    next() {
      const queued = this.due();
      if (queued.length === 0) return [];
      const soonest = queued[0].in;
      this.advance(soonest);
      return queued.filter((d) => d.in === soonest);
    },
    // How many draws the screen has made since the last reset: two runs that
    // drew a different number of times took different paths.
    draws: () => drawn,
  };
}
// Every wait says what armed it. The label is what due() reports, and a held
// clock with an unlabelled wait could only answer "something". `cancelling`
// is handed the wait's cancel: a cancelled wait never comes due, and a held
// clock stops counting it.
const rest = (ms, label, cancelling) => new Promise(resolve => {
  const cancel = time.after(ms, resolve, label);
  cancelling?.(cancel);
});
// The clock the screen reads, not the one the host runs: a held clock answers
// from where the caller advanced it, so a row stamped {now} lands on the same
// instant in every run. `?epoch` names that start; unset it starts at zero.
// A `timestamp` type is six fractional digits; toISOString spells three, so
// the stamp is padded rather than left a spelling the column refuses and every
// other holder of the same instant disagrees with.
const stamp = (ms) => new Date(ms).toISOString().replace(/\.(\d{3})Z$/, ".$1000Z");
const now = () => {
  if (!MANUAL) return stamp(Date.now());
  // A held clock with no start would stamp 1970, which reads as a fixture
  // mistake rather than a missing knob — so the screen says which it is.
  if (epoch === null) throw new Error("a held clock stamps {now} only from an ?epoch");
  return stamp(time.now());
};
// The same clock for a host that runs server-shaped timers in the page: mecha's
// page cluster sweeps its schedules and resumes its computations on it, so
// advance() steps them with the screen's own waits, due() lists them and
// `waits` counts them. Its instant starts at `?epoch`, or where the page
// loaded without one. Absent on the real clock, where the host keeps its own.
// The instant an event happened, in milliseconds: every event a handler meets
// carries it as `at`, read off this clock, so a replay hands each handler the
// instant it had the first time.
const stamped = (event) => (event.at === undefined ? { ...event, at: time.now() } : event);
export const heldTime = MANUAL ? {
  now: time.now,
  after: (ms, fire, label = { kind: "cluster" }) => {
    let cancel;
    rest(ms, label, (value) => { cancel = value; }).then(fire);
    return () => cancel();
  },
} : undefined;
const hostDomTime = {
  now: time.now,
  after: (ms, fire, label = { kind: "host-dom" }) => time.after(ms, fire, label),
};
const streamOf = (actor) => {
  let stream = streams.get(actor);
  if (stream === undefined) {
    let entropy = origin;
    for (const ch of actor) entropy = Math.imul(entropy ^ ch.codePointAt(0), 0x01000193) >>> 0;
    stream = { entropy };
    streams.set(actor, stream);
  }
  return stream;
};
const draw = (actor = "") => {
  drawn += 1;
  if (seeded === null) return crypto.getRandomValues(new Uint32Array(1))[0];
  const stream = streamOf(actor);
  stream.entropy = (stream.entropy + 0x6D2B79F5) >>> 0;
  const entropy = stream.entropy;
  let t = Math.imul(entropy ^ (entropy >>> 15), 1 | entropy);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
};
// A key the terminal mints for a row, a blob or a reduce: four draws laid out
// as a version-4 uuid, so a replayed create writes the same key. Its draws are
// the seed's or getRandomValues, which unlike randomUUID needs no secure context.
const mintUuid = (actor) => {
  const hex = [draw(actor), draw(actor), draw(actor), draw(actor)].map((n) => n.toString(16).padStart(8, "0")).join("");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
};

// Every role resolves the same way: the attribute names the role, its value
// names the module, and route.files.handlers is the app's list of Jessie
// sources whatever role each one plays.
function loadModule(appBase, path, role, endowmentsMap, document) {
  const url = new URL(path, appBase);
  const granted = endowmentsMap[path] ?? [];
  return screenFile(url, document).then((source) => evaluateRole(source, role, granted));
}

export function hasOnMutation(root) {
  if (insideHostDom(root)) return false;
  if (root.hasAttribute?.("data-on-mutation")) return true;
  if ((root.querySelectorAll ? rendererElements(root, "[data-on-mutation]") : []).length > 0) return true;
  for (const el of [root, ...(root.querySelectorAll ? rendererElements(root, "[data-live]") : [])]) {
    for (const tmpl of el._prontoItemTemplates ?? []) {
      const itemRoot = tmpl.content?.firstElementChild;
      if (itemRoot && hasOnMutation(itemRoot)) return true;
    }
  }
  return false;
}

async function loadRole(screen, appBase, route, attr, role, listed = "handlers", endowmentsMap, document) {
  const entries = [];
  const seen = new Set();
  for (const el of rendererElements(screen, `[${attr}]`)) {
    const name = el.getAttribute(attr);
    if (seen.has(name)) continue;
    seen.add(name);
    const path = (route.files[listed] ?? []).find((p) => p.split("/").pop() === `${name}.js`);
    if (!path) throw new Error(`no Jessie module for ${attr}="${name}"`);
    entries.push(loadModule(appBase, path, role, endowmentsMap, document).then((m) => [name, m]));
  }
  return new Map(await Promise.all(entries));
}

// data-on-<dom-event>="<declared handler>". The event name is the DOM's, so
// there is no vocabulary of ours to keep and no allow-list to maintain: the
// check is that the name is an event and that the handler is declared. The
// value is a REFERENCE and never a body, which is what keeps the assembly
// lintable and the reduce pure — an inline on<event> would be neither.
const onAttrs = (el) => {
  const out = [];
  const attrs = el.attributes;
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i];
    if (a.name.startsWith("data-on-")) out.push({ event: a.name.slice("data-on-".length), name: a.value });
  }
  return out;
};

/** The adapter a control names, or undefined. Modules are loaded once per
 * screen and reached through the ctx every binding already carries. null is
 * the fixture adapter, which evaluates no module at all: a control binds its
 * column's text there, the way a handler wired to nothing does nothing. A map
 * that lacks the name is the other thing entirely — a screen naming a module
 * the route does not carry. */
function adapterOf(el, ctx) {
  const name = el.dataset?.valueAdapter;
  if (name === undefined || ctx?.adapters === null) return undefined;
  const adapter = ctx?.adapters?.get(name);
  if (adapter === undefined) throw new Error(`no Jessie module for data-value-adapter="${name}"`);
  return adapter;
}

async function loadAdapters(screen, appBase, route, endowmentsMap, document) {
  const loaded = await loadRole(screen, appBase, route, "data-value-adapter", "adapter", "adapters", endowmentsMap, document);
  // A control in an item template is bound per row, and its markup is not in
  // the screen's own tree — the same reason loadHandlers and loadRenderers
  // walk withTemplates.
  const entries = [];
  const seen = new Set(loaded.keys());
  for (const scope of withTemplates(screen)) {
    for (const el of rendererElements(scope, "[data-value-adapter]")) {
      const name = el.getAttribute("data-value-adapter");
      if (seen.has(name)) continue;
      seen.add(name);
      const path = (route.files.adapters ?? []).find((p) => p.split("/").pop() === `${name}.js`);
      if (!path) throw new Error(`no Jessie module for data-value-adapter="${name}"`);
      entries.push(loadModule(appBase, path, "adapter", endowmentsMap, document).then((m) => [name, m]));
    }
  }
  for (const [name, m] of await Promise.all(entries)) loaded.set(name, m);
  return loaded;
}

async function loadHandlers(screen, appBase, route, endowmentsMap, document) {
  const loaded = await loadRole(screen, appBase, route, "data-handler", "handler", "handlers", endowmentsMap, document);
  const entries = [];
  const seen = new Set(loaded.keys());
  const add = (name, path) => {
    seen.add(name);
    entries.push(loadModule(appBase, path, "handler", endowmentsMap, document).then((m) => [name, m]));
  };
  // The same modules, reached by the other spelling. An item's handler lives in
  // a template, whose markup is never in the screen's own tree.
  for (const scope of withTemplates(screen)) {
    for (const el of rendererElements(scope, "*")) {
      for (const { name } of onAttrs(el)) {
        if (seen.has(name)) continue;
        const path = route.files.handlers.find((f) => f.split("/").pop() === `${name}.js`);
        if (!path) throw new Error(`no Jessie module for data-on-* handler "${name}"`);
        add(name, path);
      }
    }
  }
  // A machine's leaves, reached by the third spelling: value positions in
  // data-machine JSON. Guards and reference delays MUST resolve; an assign
  // string is a reference exactly when it names a declared module (lint
  // refuses the shadowing literal, so resolution is never a guess).
  for (const scope of withTemplates(screen)) {
    for (const el of rendererElements(scope, "[data-machine]")) {
      // This scan reaches every machine on the screen, and one may sit on an
      // element that is not a region — the message is the guard's whole value.
      const where = el.dataset.live ?? el.id ?? el.localName;
      for (const shape of declaredCharts(el.getAttribute("data-machine"), where).map(machineShape)) {
        for (const name of shape.refs) {
          if (seen.has(name)) continue;
          const path = route.files.handlers.find((f) => f.split("/").pop() === `${name}.js`);
          if (!path) throw new Error(`no Jessie module for machine reference "${name}"`);
          add(name, path);
        }
        for (const name of shape.assignStrings) {
          if (seen.has(name)) continue;
          const path = route.files.handlers.find((f) => f.split("/").pop() === `${name}.js`);
          if (path) add(name, path);
        }
      }
    }
  }
  for (const [name, m] of await Promise.all(entries)) loaded.set(name, m);
  for (const [name, module] of loaded) actorOf.set(module, name);
  return loaded;
}

// An item template's markup never appears in the screen's own tree, and a
// template's own content hides any template nested inside it, so anything
// resolved before hydration has to walk every content fragment, depth-first.
const withTemplates = (screen) => {
  const scopes = [screen];
  for (const scope of scopes) {
    for (const t of rendererElements(scope, "template[data-item]")) scopes.push(t.content);
  }
  return scopes;
};

// data-text-format names one of two things. plain, datetime, date, date-medium,
// time, number and language are value formatting — text in, text out, no
// DOM. Any other name is a renderer: a Jessie module the app declared in
// files.renderers, resolved by basename exactly as a handler is.
const TEXT_FORMATS = new Set(["plain", "datetime", "date", "date-medium", "time", "number", "language"]);

// The built-ins that format the looked-up VALUE rather than interpolate a
// sentence around it. plain is not one: it is the default spelled out.
const VALUE_FORMATS = new Set(["datetime", "date", "date-medium", "time", "number", "language"]);

async function loadRenderers(screen, appBase, route, endowmentsMap, document) {
  const declared = route.files.renderers ?? [];
  for (const path of declared) {
    const name = path.split("/").pop().replace(/\.js$/, "");
    // Shadowing a built-in would be silent: the screen keeps rendering, just
    // never with the module the app shipped.
    if (TEXT_FORMATS.has(name)) {
      throw new Error(`renderer "${name}" collides with a built-in data-text-format`);
    }
  }
  const entries = [];
  const seen = new Set();
  for (const scope of withTemplates(screen)) {
    for (const el of rendererElements(scope, "[data-text-format]")) {
      const name = el.dataset.textFormat;
      if (TEXT_FORMATS.has(name) || seen.has(name)) continue;
      seen.add(name);
      const path = declared.find((p) => p.split("/").pop() === `${name}.js`);
      if (!path) throw new Error(`no renderer module for data-text-format="${name}"`);
      entries.push(loadModule(appBase, path, "renderer", endowmentsMap, document).then((m) => [name, m]));
    }
  }
  return Object.fromEntries(await Promise.all(entries));
}

// Attributes the hydrator itself consumes; never interpolated in place, so
// their placeholders survive until each region resolves them in its own
// context.
// Declarations the binder must leave standing: each is read with its
// placeholders intact, against a row the binder is not the one holding. Setting
// one would consume the template — an order map bound once would answer its
// first key forever, which is a sort that never sorts again.
const REGION_ATTRS = new Set([
  "data-text", "data-filter", "data-select", "data-empty", "data-empty-row", "data-when",
  "data-project", "data-order", "data-display-order", "data-exit-motion", "data-machine", "data-cortex",
  "data-value-label",
]);

/** Whether the running region `h` is not the one `from` states. */
const moved = (h, from) => readOf(from) !== h.read || listRegion(from) !== h.binds;

const WHOLE_PLACEHOLDER = new RegExp(`^${PLACEHOLDER.source}$`);
// The key a slot's own entry is kept under, beside a list's rows.
const SLOT = Symbol("slot");

// Parts per thousand of the box or range, as an integer: no rounding to decide
// and no float to compare, so a replay reproduces the column exactly rather
// than nearly. The stylesheet divides it back out, which is where pixels belong.
const POINTER_SCALE = 1000;
const perMille = (n) => Math.min(POINTER_SCALE, Math.max(0, Math.round(n * POINTER_SCALE)));
const registeredScrollReach = new WeakSet();

function ensureScrollReachProperty(doc) {
  const css = doc?.defaultView?.CSS ?? globalThis.CSS;
  if (typeof css?.registerProperty !== "function" || registeredScrollReach.has(css)) return;
  try {
    css.registerProperty({
      name: "--scroll-reach",
      syntax: "<length>",
      inherits: false,
      initialValue: "0px",
    });
  } catch (err) {
    if (err?.name !== "InvalidModificationError") throw err;
  }
  registeredScrollReach.add(css);
}

/**
 * Scroll offset as parts per thousand of the scrollable range, plus block-axis
 * proximity booleans against the stylesheet's `--scroll-reach` (plus 1 px to
 * absorb fractional scrollTop against integer scrollHeight/clientHeight).
 * Offsets are normalized for RTL and vertical writing modes per CSSOM View.
 */
function scrollIn(el) {
  ensureScrollReachProperty(el?.ownerDocument);
  const view = el?.ownerDocument?.defaultView ?? globalThis;
  const style = view?.getComputedStyle?.(el);
  const rawReach = style?.getPropertyValue?.("--scroll-reach")?.trim() ?? "";
  const parsedReach = Number.parseFloat(rawReach);
  const reach = Number.isFinite(parsedReach) && parsedReach > 0 ? parsedReach : 0;
  const direction = style?.direction || style?.getPropertyValue?.("direction")?.trim() || "ltr";
  const writingMode = style?.writingMode || style?.getPropertyValue?.("writing-mode")?.trim() || "horizontal-tb";
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const scrollTop = num(el?.scrollTop);
  const scrollLeft = num(el?.scrollLeft);
  const maxY = Math.max(0, num(el?.scrollHeight) - num(el?.clientHeight));
  const maxX = Math.max(0, num(el?.scrollWidth) - num(el?.clientWidth));
  const horizontal = writingMode === "horizontal-tb" || writingMode === "";
  const verticalRl = writingMode === "vertical-rl" || writingMode === "sideways-rl";
  const sidewaysLr = writingMode === "sideways-lr";
  const rtl = direction === "rtl";
  const offsetX = ((horizontal && rtl) || verticalRl) ? -scrollLeft : scrollLeft;
  const offsetY = (!horizontal && (sidewaysLr ? !rtl : rtl)) ? -scrollTop : scrollTop;
  const blockOffset = horizontal ? offsetY : offsetX;
  const blockMax = horizontal ? maxY : maxX;
  return {
    scrollY: maxY > 0 ? perMille(offsetY / maxY) : 0,
    scrollX: maxX > 0 ? perMille(offsetX / maxX) : 0,
    atEnd: (blockMax - blockOffset) <= reach + 1,
    atStart: blockOffset <= reach + 1,
  };
}
// Types whose default action and an app's answer cannot both stand. Closed, and
// the cancel is the arrow's: answering one IS the markup declaring the gesture.
const DISPLACING_EVENTS = new Set(["contextmenu"]);

/**
 * Where in the affordance's own box the pointer was.
 *
 * The frame is the ELEMENT and never the viewport. Viewport pixels would have
 * to be pinned for a replay to mean anything, and a window resized mid-session
 * makes any one pin a lie; an element the replay also renders is a frame it
 * already has. The app sees the quotient and never the divisor, so no chart can
 * depend on the geometry it was measured against — idempotence under a resize
 * is structural rather than a contract someone keeps.
 */
function pointerIn(e, el) {
  if (typeof e?.clientX !== "number" || typeof e?.clientY !== "number") return {};
  const box = el?.getBoundingClientRect?.();
  // A zero-width box has no interior to be a fraction of, and dividing by it
  // would write Infinity into the row and call it a position.
  if (!box || !(box.width > 0) || !(box.height > 0)) return {};
  return {
    pointerX: perMille((e.clientX - box.left) / box.width),
    pointerY: perMille((e.clientY - box.top) / box.height),
  };
}
// data-read-* is a prefix family, so membership is a function rather than the
// Set alone: wireEvents resolves a named read's placeholders per step against
// the region's current row, which only works while the attribute still
// carries them.
const regionAttr = (name) => REGION_ATTRS.has(name) || name.startsWith("data-read-");
// Attributes the browser resolves as URLs, where the empty string is not
// "unset" but a reference to the current document.
const URL_ATTRS = new Set(["src", "href", "srcset", "poster", "action", "formaction", "data"]);
// A bound boolean attribute is absent when its value is empty or "false".
// `disabled=""` is disabled, so interpolating an empty string would pin the
// control shut — the same trap URL_ATTRS exists for, and the same answer.
const BOOL_ATTRS = new Set([
  "disabled", "checked", "readonly", "required", "selected", "hidden", "open", "multiple",
]);
const BLANK_PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const IMAGE_FALLBACK_WIDTH = 640;
const IMAGE_PLAIN = "/img/insecure/plain/";

/** Markup that would waste data-image-src, refused wherever it renders. Each of these still
 * draws a picture, or nothing, so nothing else says: without sizes a browser assumes the whole
 * viewport, and auto only counts on a lazy image. */
function checkImageSrc(el, template) {
  if (el.localName !== "img") throw new Error(`data-image-src on <${el.localName}>; it binds an <img>`);
  if (!PLACEHOLDER.test(template)) throw new Error(`data-image-src="${template}" binds a column; a literal picture is a plain src`);
  const sizes = el.getAttribute("sizes");
  if (!sizes) throw new Error(`data-image-src="${template}" needs sizes`);
  if (/^\s*auto\b/i.test(sizes) && el.getAttribute("loading") !== "lazy") {
    throw new Error(`data-image-src="${template}" has sizes="${sizes}", and auto needs loading="lazy"`);
  }
}

/** A blob plane picture offered at each width, for the browser to choose by the
 * space it has. Anything else has no size to ask for: a seeded `data:` picture
 * stays itself, and a blank is the same deliberate blank a bound src is. */
function bindImageSrc(el, value) {
  // srcset splits its candidates on spaces and commas, which a src keeps as written.
  const key = value.slice(IMAGE_PLAIN.length).replace(/[\s,]/g, encodeURIComponent);
  const fitted = (w) => `/img/insecure/rs:fit:${w}:${w}/plain/${key}`;
  const sized = value.startsWith(IMAGE_PLAIN);
  const srcset = sized ? IMAGE_WIDTHS.map((w) => `${fitted(w)} ${w}w`).join(", ") : null;
  const src = sized ? fitted(IMAGE_FALLBACK_WIDTH) : value || BLANK_PIXEL;
  // Setting either again makes the browser choose again, and a region re-binds often.
  if (el.getAttribute("srcset") !== srcset) {
    if (srcset === null) el.removeAttribute("srcset");
    else el.setAttribute("srcset", srcset);
  }
  if (el.getAttribute("src") !== src) el.setAttribute("src", src);
}


/** The language a screen is rendering in, from the most explicit thing its
 * context carries. The app's own default at the end and never a literal: a
 * language spelled here would outlive the catalogue it names the moment an app
 * renames its default, and every lookup would miss against a tag nothing
 * ships. Undefined for an app declaring no locales at all, which is most of
 * them. */
function localeOf(ctx) {
  return ctx?.params?.locale || ctx?.locale || ctx?.row?.locale || ctx?.i18n?.default;
}

const LOCALE_TAGS = new Map();
function parseLocaleTag(tag) {
  if (typeof tag !== "string") return null;
  const trimmed = tag.trim();
  if (trimmed === "") return null;
  let parsed = LOCALE_TAGS.get(trimmed);
  if (parsed !== undefined) return parsed;
  try {
    const loc = new Intl.Locale(trimmed);
    parsed = {
      language: loc.language,
      script: loc.script,
      maxScript: loc.maximize().script,
      region: loc.region,
      baseName: loc.baseName,
    };
  } catch (err) {
    if (err instanceof RangeError) parsed = null;
    else throw err;
  }
  LOCALE_TAGS.set(trimmed, parsed);
  return parsed;
}

/** Refines a bare language tag (e.g. `en`, `pt`) with the reader's own
 * browser region when a same-language entry in `ctx.preferredLocales` carries
 * one; explicit regional declarations (`pt-BR`, `en-US`) and SSR/harness contexts
 * without `preferredLocales` stay unchanged. */
export function formatLocaleOf(ctx, base = localeOf(ctx)) {
  if (!base) return "en-US";
  if (!Array.isArray(ctx?.preferredLocales) || ctx.preferredLocales.length === 0) return base;
  const parsedBase = parseLocaleTag(base);
  if (!parsedBase || parsedBase.region !== undefined) return base;
  for (const cand of ctx.preferredLocales) {
    const parsedCand = parseLocaleTag(cand);
    if (!parsedCand || parsedCand.region === undefined) continue;
    if (parsedCand.language !== parsedBase.language) continue;
    if (parsedBase.script !== undefined && parsedCand.maxScript !== parsedBase.script) continue;
    return parsedCand.baseName;
  }
  return base;
}

// A binding the row does not carry: its own type so a row's message can tell
// it from every other failure, which still stops the screen.
class MissingBinding extends Error {}

// {msg.x} and {msg[col]} read the catalogue and {.site.url} the app; everything
// else is `binding`'s.
/** The region contexts enclosing a child of `ctx`, nearest first: `ctx` itself
 * when it is a region's, held by reference so a slot's row read later is its
 * current one. */
function enclosingOf(ctx) {
  return ctx.table === undefined ? (ctx.enclosing ?? []) : [ctx, ...(ctx.enclosing ?? [])];
}

function lookup(expr, ctx) {
  const { row, params, messages, locale, i18n } = ctx ?? {};
  // {msg[column]} names the message a ROW carries: the writer stored a key
  // rather than a sentence, so the text it stands for is the reader's to
  // choose. A column that has said nothing yet stands for nothing, which is
  // not the same as naming a message the catalogue is missing.
  const rowMsg = /^msg\[([a-z][a-z0-9_]*)\]$/.exec(expr);
  if (expr.startsWith("msg.") || rowMsg !== null) {
    const key = rowMsg === null ? expr.slice("msg.".length) : String((row ?? {})[rowMsg[1]] ?? "");
    if (rowMsg !== null && key === "") return "";
    const activeLocale = localeOf(ctx);
    let catalog = messages;
    if (catalog && activeLocale && activeLocale in catalog && typeof catalog[activeLocale] === "object") {
      catalog = catalog[activeLocale];
    }
    const resolveFrom = (dict) => {
      if (!dict || typeof dict !== "object") return undefined;
      if (key in dict) return dict[key];
      let v = dict;
      for (const seg of key.split(".")) {
        if (v == null || !(seg in Object(v))) return undefined;
        v = v[seg];
      }
      return v;
    };
    let val = resolveFrom(catalog);
    // The app's declared default and nothing else. A language spelled here
    // names a catalogue the app may not ship — `pt` stood here and stopped
    // answering the day truco declared `pt-BR` — and a miss against one is
    // indistinguishable from a key nobody wrote.
    if (val === undefined && messages && catalog !== messages) {
      val = resolveFrom(messages[i18n?.default]) ?? resolveFrom(messages.default);
    }
    if (val === undefined) {
      // A name written in the markup that no catalogue answers is the author's
      // mistake and stops the screen. A name a ROW carries is data: the
      // catalogue may not have caught up with it yet, and a row is never
      // allowed to take the screen down — it surfaces as the key itself, which
      // is what check-i18n reads and reports.
      if (rowMsg !== null) return key;
      throw new Error(`unknown message {${expr}}`);
    }
    if (Array.isArray(val)) {
      if (rowMsg === null) return evaluateAst(val, ctx, activeLocale);
      // A row's message whose taken arms bind a column the row lacks is data
      // too: the key surfaces for check-i18n instead of taking the screen down.
      try {
        return evaluateAst(val, ctx, activeLocale);
      } catch (err) {
        if (err instanceof MissingBinding) return key;
        throw err;
      }
    }
    return val;
  }
  if (expr === SITE_URL) return siteUrl(ctx?.cfg);
  const v = binding(expr, row, params);
  if (v !== ABSENT) return v;
  // `{table.column}` the row does not answer names the nearest enclosing
  // region over that table: a device's key reaches a read nested under a
  // session's row. The row's own embed of the same name answers first.
  const dot = expr.indexOf(".");
  if (dot > 0) {
    const outer = (ctx === undefined ? [] : enclosingOf(ctx)).find((e) => e.table === expr.slice(0, dot) && e.row !== undefined);
    if (outer !== undefined) {
      const w = binding(expr.slice(dot + 1), outer.row, params);
      if (w !== ABSENT) return w;
    }
  }
  const r = row ?? {};
  // An optimistic insert carries only the submitted fields; DB-defaulted
  // columns materialize when the synced row arrives. Bind blank instead of
  // crashing the screen out from under the pending row.
  if (r.$hasPendingWrites === true) return undefined;
  throw new MissingBinding(`binding {${expr}} not in row [${Object.keys(r)}]`);
}

/**
 * Evaluates a compile-time FormatJS ICU MessageFormat AST in pure SES.
 * Handles literals (0), arguments (1), selects (5), plurals (6), and pounds (7).
 */
export function evaluateAst(ast, ctx, locale, pound) {
  if (typeof ast === "string") return ast;
  if (!Array.isArray(ast)) return String(ast ?? "");
  const loc = locale ?? localeOf(ctx) ?? "en-US";
  let out = "";
  for (const node of ast) {
    switch (node.type) {
      case 0:
        out += node.value;
        break;
      case 1:
        out += String(lookup(node.value, ctx) ?? "");
        break;
      case 5: {
        const val = String(lookup(node.value, ctx) ?? "");
        const opt = node.options?.[val] ?? node.options?.other;
        if (opt?.value !== undefined) {
          out += evaluateAst(opt.value, ctx, loc, pound);
        }
        break;
      }
      case 6: {
        const countVal = lookup(node.value, ctx);
        if (countVal === null || countVal === undefined || countVal === "" || !Number.isFinite(Number(countVal))) {
          throw new ProgramError(`plural "${node.value}" reads ${JSON.stringify(countVal)}, which is not a count`);
        }
        const count = Number(countVal);
        const offset = node.offset ?? 0;
        const n = count - offset;
        const exact = `=${count}`;
        const pr = pluralRulesFor(loc);
        const category = pr.select(n);
        const opt = node.options?.[exact] ?? node.options?.[category] ?? node.options?.other;
        if (opt?.value !== undefined) {
          const formattedPound = numberFormatFor(formatLocaleOf(ctx, loc)).format(n);
          out += evaluateAst(opt.value, ctx, loc, formattedPound);
        }
        break;
      }
      case 7:
        out += pound ?? "";
        break;
      default:
        throw new ProgramError(`unsupported ICU node type: ${node.type}`);
    }
  }
  return out;
}

// Constructing a PluralRules is expensive and this runs per binding per
// refresh, which is what FORMATTERS below is kept for too.
const PLURALS = new Map();
function pluralRulesFor(locale) {
  let rules = PLURALS.get(locale);
  if (rules === undefined) {
    rules = new Intl.PluralRules(locale);
    PLURALS.set(locale, rules);
  }
  return rules;
}

// The human timestamp behind data-text-format="datetime" bindings — raw column
// text (ISO / postgres timestamptz) never reaches the user. Unparsable values
// pass through so fixture rows stay visible in the storybook.
//
// Date and time are formatted APART and joined with our own ", ": one formatter
// carrying both would interpose CLDR's date-time connector, which reads ", " on
// V8 but " at " on JSC, making the format browser-dependent. That hazard is
// about one formatter spanning both fields, not about locales — so the split
// is what lets the reader's own language through rather than an argument for
// pinning it.
//
// The zone is the reader's, and `undefined` is how Intl spells that. It is
// passed rather than read because the checks render the same screens off a
// reader's machine — linkedom under deno, chromium under CI — where an ambient
// zone would make every date-bearing frame differ by where it was rendered.
// The storybook pins UTC, for the checks and for prerendered documents, and the
// test harness pins it for its cases; nothing else does.
//
// Constructing a DateTimeFormat is expensive and this runs per binding per
// refresh, so the pair is built once per (locale, zone) and kept.
const FORMATTERS = new Map();
function formattersFor(locale, timeZone) {
  const key = `${locale} ${timeZone ?? ""}`;
  let pair = FORMATTERS.get(key);
  if (pair === undefined) {
    pair = {
      numericDate: new Intl.DateTimeFormat(locale, { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
      mediumDate: new Intl.DateTimeFormat(locale, { timeZone, year: "numeric", month: "short", day: "numeric" }),
      civilDate: new Intl.DateTimeFormat("en-US-u-ca-iso8601-nu-latn", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
      date: new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" }),
      // h23, because the adjacent h24 cycle renders midnight "24:00" and
      // omitting the cycle gives an en-US reader "12:00 AM".
      time: new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    };
    FORMATTERS.set(key, pair);
  }
  return pair;
}

/** Exported so tests can pin the shape without hydrating a screen. `ctx` is a
 * screen's, and a caller that has none is asking for the app's default
 * language in the reader's own zone. */
export function formatDatetime(value, ctx) {
  if (value == null || value === "") return "";
  // Date takes postgres' "2026-08-02 09:00:00+00" as it stands; it is the
  // T-substitution that forces the offset repair beside it. The offset repair
  // mangles a date-only value, which falls through to the passthrough below.
  const iso = String(value).replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(value);
  // An app that declares no locales names no language, and this is every such
  // app's every screen — not an error path. It renders what every app rendered
  // before a declared locale reached here at all, which is the change this is
  // deliberately not making: an app wanting its dates in its own language says
  // so by declaring one.
  const { date, time } = formattersFor(formatLocaleOf(ctx), ctx?.timeZone);
  return `${date.format(d)}, ${time.format(d)}`;
}

const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;
function calendarValue(value) {
  const text = String(value);
  const civil = CIVIL_DATE.test(text);
  if (!civil && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(text)) return undefined;
  const day = text.slice(0, 10);
  const calendar = new Date(`${day}T00:00:00Z`);
  if (isNaN(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== day) return undefined;
  const date = new Date(civil ? `${text}T00:00:00Z` : text.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  if (isNaN(date.getTime()) || (civil && date.toISOString().slice(0, 10) !== text)) return undefined;
  return { date, civil };
}

export function formatTime(value, ctx) {
  if (value == null || value === "") return "";
  const parsed = calendarValue(value);
  if (parsed === undefined) return String(value);
  if (parsed.civil) return "";
  return formattersFor(formatLocaleOf(ctx), ctx?.timeZone).time.format(parsed.date);
}

function formatCalendarDate(value, ctx, field) {
  if (value == null || value === "") return "";
  const parsed = calendarValue(value);
  if (parsed === undefined) return String(value);
  return formattersFor(formatLocaleOf(ctx), parsed.civil ? "UTC" : ctx?.timeZone)[field].format(parsed.date);
}

export function formatDate(value, ctx) {
  return formatCalendarDate(value, ctx, "numericDate");
}

export function formatDateMedium(value, ctx) {
  return formatCalendarDate(value, ctx, "mediumDate");
}

/** Civil dates are labels; only instants cross the reader's timezone. */
export function localDate(value, ctx) {
  if (value == null || value === "") return "";
  const parsed = calendarValue(value);
  if (parsed === undefined) {
    if (ctx?.inert === true) return String(value);
    throw new ProjectionError(`invalid date ${JSON.stringify(value)}`);
  }
  if (parsed.civil) return String(value);
  const parts = Object.fromEntries(formattersFor("en-US", ctx?.timeZone).civilDate.formatToParts(parsed.date)
    .map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}

// The reader's own digits behind data-text-format="number" — a
// group separator is "." to a Brazilian and "," to an American, and a column's
// ASCII spelling is neither.
//
// Built once per locale: this runs per binding per refresh.
const NUMBERS = new Map();
function numberFormatFor(locale) {
  let fmt = NUMBERS.get(locale);
  if (fmt === undefined) {
    fmt = new Intl.NumberFormat(locale);
    NUMBERS.set(locale, fmt);
  }
  return fmt;
}

/** Exported so tests can pin the shape without hydrating a screen. Plain
 * number and decimal formatting using the reader's locale. */
export function formatNumber(value, ctx) {
  if (value == null || value === "") return "";
  const text = String(value).trim();
  if (!Number.isFinite(Number(text))) return text;
  // The string, not Number(text): a value wider than a double survives to the
  // formatter, which reads a decimal literal exactly.
  return numberFormatFor(formatLocaleOf(ctx)).format(text);
}

const LANGUAGE_NAMES = new Map();

export function formatLanguage(value, ctx) {
  const text = String(value ?? "").trim();
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(text)) return text;
  const locale = formatLocaleOf(ctx);
  let names = LANGUAGE_NAMES.get(locale);
  if (!names) {
    names = new Intl.DisplayNames([locale], { type: "language" });
    LANGUAGE_NAMES.set(locale, names);
  }
  return names.of(text.split("-")[0].toLowerCase());
}

/**
 * A region's derived columns. The clause set is closed and the refusals behind
 * it are the design; both are stated in
 * plugins/omnishell/docs/accessibility.md.
 *
 * Those refusals are why no incremental-view engine appears here: every answer
 * is a function of rows the region already holds at refresh, so the pass it
 * runs anyway computes them exactly.
 */
// The clauses that name a row of the region rather than answering about one:
// each is a key for a gesture to write, and each admits a partition column.
const LANE_KINDS = new Set(["next", "prev", "first", "last"]);

export function parseProjection(spec, table) {
  let declared;
  try {
    declared = JSON.parse(spec);
  } catch {
    throw new ProjectionError(`region "${table}": data-project is not JSON`);
  }
  // Valid JSON that is not a map of clauses, which the parse guard above lets
  // through: `null` reaches Object.entries and throws, and a bare `true` or `42`
  // answers no entries at all — a projection that states nothing.
  if (declared === null || typeof declared !== "object" || Array.isArray(declared)) {
    throw new ProjectionError(
      `region "${table}": data-project is ${JSON.stringify(declared)}, not an object of clauses`,
    );
  }
  return Object.entries(declared).map(([name, clause]) => {
    if (clause === "index" || clause === "count") return { name, kind: clause };
    if (LANE_KINDS.has(clause)) return { name, kind: clause, by: undefined };
    const obj = clause === null || typeof clause !== "object" || Array.isArray(clause) ? undefined : clause;
    if (obj !== undefined && "at" in obj && Object.keys(obj).length === 1 && typeof obj.at === "string") {
      return { name, kind: "at", value: obj.at };
    }
    if (obj !== undefined && ("changed" in obj || "date" in obj)) {
      const kind = "date" in obj ? "date" : "changed";
      const columns = obj[kind];
      if (Object.keys(obj).length !== 1 || !Array.isArray(columns) || columns.length === 0 ||
        columns.some((column) => typeof column !== "string" || column.trim().length === 0)) {
        throw new ProjectionError(
          `region "${table}": data-project "${name}" is ${JSON.stringify(clause)}; a ${kind === "date" ? "date" : "boundary"} clause is {"${kind}": [column, ...]}`,
        );
      }
      return { name, kind, columns };
    }
    // A lane clause's partition, in the same key-is-the-kind shape `eq` uses:
    // {"next": "col"} is the neighbour among the rows sharing this row's `col`.
    // A minor axis walked without one runs off the end of its lane into the
    // head of the next, which is a wrong answer rather than a missing one.
    const by = obj === undefined ? undefined : [...LANE_KINDS].find((k) => k in obj);
    if (by !== undefined) {
      if (typeof obj[by] !== "string" || Object.keys(obj).length !== 1) {
        throw new ProjectionError(
          `region "${table}": data-project "${name}" is ${JSON.stringify(clause)}; a partitioned lane clause is {"${by}": column}`,
        );
      }
      return { name, kind: by, by: obj[by] };
    }
    const eq = obj?.eq;
    if (
      !Array.isArray(eq) || eq.length !== 2 ||
      typeof eq[0] !== "string" || typeof eq[1] !== "string"
    ) {
      throw new ProjectionError(
        `region "${table}": data-project "${name}" is ${JSON.stringify(clause)}; a clause is "index", "count", ${
          [...LANE_KINDS].map((k) => `"${k}"`).join(", ")
        }, {"<lane>": column}, {"changed": [column, ...]}, {"date": [column, ...]}, {"at": value} or {"eq": [column, value]}`,
      );
    }
    return { name, kind: "eq", column: eq[0], value: eq[1] };
  });
}

function parseDisplayOrder(spec, table) {
  return spec.split(",").map((term) => {
    const match = /^([a-z_][a-z0-9_]*)(?:\.(asc|desc))?(?:\.(nullsfirst|nullslast))?$/i.exec(term.trim());
    if (match === null) throw new OrderError(`region "${table}": invalid data-display-order term ${JSON.stringify(term)}`);
    return { column: match[1], sign: match[2]?.toLowerCase() === "desc" ? -1 : 1, nulls: match[3]?.toLowerCase() };
  });
}

function displayRows(rows, order, table) {
  if (order.length === 0) return rows;
  for (const row of rows) for (const { column } of order) {
    if (!(column in row)) throw new OrderError(`region "${table}": data-display-order reads {${column}}, not in row [${Object.keys(row)}]`);
  }
  // Stable sort retains fetched order for ties and never mutates the store's window.
  return [...rows].sort((a, b) => {
    for (const { column, sign, nulls } of order) {
      const x = a[column], y = b[column];
      if (x == null && y == null) continue;
      const missing = nulls === "nullsfirst" ? -1 : nulls === "nullslast" ? 1 : sign;
      if (x == null) return missing;
      if (y == null) return -missing;
      if (x < y) return -sign;
      if (x > y) return sign;
    }
    return 0;
  });
}

function orderOf(parsed, ctx, table) {
  if (parsed === undefined) return undefined;
  if (parsed.literal !== undefined) return parsed.literal;
  let key;
  try {
    key = interpolate(parsed.by, ctx);
  } catch (err) {
    // lookup's own error is a plain one, and this resolves inside the parent's
    // refresh where the dead-gateway guard is standing.
    throw new OrderError(`region "${table}": data-order "${parsed.by}" — ${err.message}`);
  }
  // A key the map does not carry is the program wrong, not a reader's mistake:
  // the column is written by a form the same declaration generated.
  if (!(key in parsed.of)) {
    throw new OrderError(
      `region "${table}": data-order "${parsed.by}" is "${key}", which is not one of ${Object.keys(parsed.of).join(", ")}`,
    );
  }
  return parsed.of[key];
}

/**
 * An `eq` clause's answer. A column the row lacks is a program error, the same
 * rule a binding holds to and for the same reason — answering "false" for a
 * column nobody wrote is a tablist where nothing is ever selected, which is
 * plausible and unreported. The one exception is a binding's too: a row whose
 * write is still in flight carries only the submitted fields.
 */
function eqAnswer(row, p, table) {
  if (!(p.column in row)) {
    if (row.$hasPendingWrites !== true) {
      throw new ProjectionError(
        `region "${table}": data-project "${p.name}" reads {${p.column}}, not in row [${Object.keys(row)}]`,
      );
    }
    return "false";
  }
  return String(row[p.column]) === p.want ? "true" : "false";
}

/**
 * Everything a nested region's own element interpolates from the row it hangs
 * under. That is a LIST region's own attributes and its `data-project`: a list
 * has many rows, so the only row its own element can be about is the enclosing
 * one. A SLOT has one, binds its element from that, and takes nothing from
 * here — which is why `data-total="{total_count}"` on a singleton resolves
 * against the row the singleton found and not against its parent's.
 *
 * The filter is compared separately: a moved filter is a moved read, and has to
 * re-hydrate rather than re-render.
 */
/**
 * A declaration resolved against the row a region hangs under. For a NESTED
 * region every one of these runs inside the parent's refresh, where the outage
 * guard is standing, so lookup's plain "not in row" would be dressed as a dead
 * gateway and retried on a backoff while the markup is what is wrong.
 */
function fromEnclosing(resolve, table, what) {
  try {
    return resolve();
  } catch (err) {
    throw new ProgramError(`region "${table}": ${what} — ${err.message}`);
  }
}

/**
 * The charts a region runs. One `data-machine` is one chart; a LIST is several,
 * which is how a caret sits beside the pattern's own state without either
 * chart learning about the other (machine.cue's parallel machines).
 *
 * They share the row and must not share a column. Columns are `machineLint`'s
 * to refuse, because two charts writing one column is decidable off the markup
 * and a runtime arbitrating it would have to pick a winner. FIELDS are refused
 * here, because everything below keys its listeners, its timer generation and
 * its armed state by field — two charts over one field would silently take
 * each other's.
 */
function declaredCharts(spec, table) {
  let value;
  try {
    value = JSON.parse(spec);
  } catch {
    throw new ProgramError(`region "${table}": data-machine is not JSON: ${spec}`);
  }
  const rawCharts = Array.isArray(value) ? value : [value];
  if (rawCharts.length === 0) {
    throw new ProgramError(`region "${table}": data-machine states no chart`);
  }
  const charts = [];
  for (const chart of rawCharts) {
    if (chart === null || typeof chart !== "object" || Array.isArray(chart)) {
      throw new ProgramError(`region "${table}": data-machine holds ${JSON.stringify(chart)}, which is not a chart`);
    }
    const contextIn = (node) => "context" in node || Object.values(node.states ?? {}).some(contextIn);
    if (contextIn(chart)) {
      throw new ProgramError(`region "${table}": chart context is not supported; declare the entity's field defaults`);
    }
    if (chart.type === "parallel") {
      for (const [regionName, regionNode] of Object.entries(chart.states ?? {})) {
        charts.push({
          field: regionNode.field ?? regionName,
          initial: regionNode.initial,
          on: { ...chart.on, ...regionNode.on },
          states: regionNode.states ?? {},
          after: regionNode.after,
          always: regionNode.always,
          onDone: regionNode.onDone,
          entry: regionNode.entry,
          exit: regionNode.exit,
          invoke: regionNode.invoke,
        });
      }
    } else {
      charts.push(chart);
    }
  }
  const fields = charts.map((c) => c.field);
  const twice = fields.find((f, i) => fields.indexOf(f) !== i);
  if (twice !== undefined) {
    throw new ProgramError(`region "${table}": two charts run over the field "${twice}"; parallel charts hold disjoint columns`);
  }
  return charts;
}

/** A JSON declaration off the markup. Malformed is a SyntaxError and `null`
 * parses, so neither reaches a reader without this. */
function declared(spec, table, what) {
  let value;
  try {
    value = JSON.parse(spec);
  } catch {
    throw new ProgramError(`region "${table}": ${what} is not JSON: ${spec}`);
  }
  // Arrays are objects; parseProjection's sibling guard says so too.
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new ProgramError(`region "${table}": ${what} is ${spec}, not an object`);
  }
  return value;
}

function nestedBindings(el, ctx) {
  const stash = el._prontoAttrs ?? {};
  const names = new Set([...(el.attributes ?? [])].map((a) => a.name));
  for (const name of Object.keys(stash)) names.add(name);
  const out = [];
  for (const name of [...names].sort()) {
    if (name !== "data-project" && !name.startsWith("data-read-") && regionAttr(name)) continue;
    const template = stash[name] ?? el.getAttribute(name);
    if (template === null || !PLACEHOLDER.test(template)) continue;
    // A named read resolves when its fold runs, against the context the fold
    // is handed (a slot's own row among them); a name this row does not answer
    // cannot move with it, so it keys the region as written.
    if (name.startsWith("data-read-")) {
      try {
        out.push(`${name}=${interpolate(template, ctx)}`);
      } catch (err) {
        if (!(err instanceof MissingBinding)) throw err;
        out.push(`${name}=${template}`);
      }
      continue;
    }
    out.push(`${name}=${fromEnclosing(() => interpolate(template, ctx), el.dataset.live, name)}`);
  }
  return out.join("\u0000");
}

// A template's text split around its placeholders, kept: the same few strings
// are interpolated once per row of every list. Odd entries are the
// expressions. Bounded, since a caller may hand it text no markup wrote.
const splitTemplates = new Map();
function interpolate(template, ctx) {
  if (Array.isArray(template)) return evaluateAst(template, ctx, localeOf(ctx));
  let parts = splitTemplates.get(template);
  if (parts === undefined) {
    if (splitTemplates.size >= 4096) splitTemplates.clear();
    parts = template.split(PLACEHOLDERS);
    splitTemplates.set(template, parts);
  }
  let out = parts[0];
  for (let i = 1; i < parts.length; i += 2) out += String(lookup(parts[i], ctx) ?? "") + parts[i + 1];
  return out;
}

function interpolateFilter(template, ctx) {
  return fillFilter(template, (expr) => lookup(expr, ctx));
}

// Hidden data-value grammar: literal "null" → JSON null; {now} → the terminal
// clock at submit time; anything else resolves from the form's row/param
// context.
function resolveHidden(template, ctx) {
  if (template === "null") return null;
  return template.replace(PLACEHOLDERS, (_, expr) =>
    expr === "now" ? now() : String(lookup(expr, ctx) ?? ""),
  );
}

/* --- a route's address, as markup states it ------------------------------
 *
 * The composition itself is fragment.js's (routeHref), and so is reading a
 * link's :params (routeParams), which the chrome asks too; this reads a
 * form's.
 */

export { routeParams };

/** The form's own inputs, by name: what a data-action="navigate" form fills
 * its route's :params from. */
export function formParams(form) {
  const out = {};
  for (const input of rendererElements(form, "[name]")) out[input.name] = input.value;
  return out;
}

const raf = (fn) => (globalThis.requestAnimationFrame ?? ((f) => setTimeout(f, 0)))(fn);

// moveBefore relocates a node without the teardown insertBefore implies
// (dropped focus, restarted animations, reloading iframes). It is defined on
// the ParentNode mixin, so it is on Element and NOT on Node.prototype, where a
// probe finds nothing and wrongly concludes the engine lacks it.
// Chromium-only.
const HAS_MOVE_BEFORE = typeof globalThis.Element?.prototype?.moveBefore === "function";

// Motion slots drive whatever keyframes the design layer binds, so a slot released
// before its animation ends cancels it mid-play. Both slots therefore wait on
// the animations the stamp actually started, and fall back to releasing at
// once where none run — a reduced-motion viewer, or an engine without the
// Animations API.
//
// Asked when the pass has placed its nodes (answerSettles), not a frame later:
// getAnimations resolves style itself, so it already sees what data-enter or
// data-exit started, and a row with nothing to play leaves before the paint
// instead of standing one frame inert. The frame is the fallback for a node no
// pass has placed yet.
const settling = new Set();
function settle(node, done) {
  const entry = { node, done };
  settling.add(entry);
  entry.frame = globalThis.requestAnimationFrame?.(() => answer(entry));
  if (entry.frame === undefined) setTimeout(() => answer(entry), 0);
}

function answer(entry, running = entry.node.getAnimations?.({ subtree: true }) ?? []) {
  if (!settling.delete(entry)) return;
  if (entry.frame !== undefined) globalThis.cancelAnimationFrame?.(entry.frame);
  if (running.length === 0) return entry.done();
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    entry.done();
  };
  Promise.allSettled(running.map((a) => a.finished)).then(finish);
  setTimeout(finish, MOTION_CAP_MS);
}

/** Answers every settle whose node is in the document and can say what it is
 * playing; an engine without the Animations API keeps its frame. Every node is
 * read before any is released, so style resolves once for the pass. */
function answerSettles() {
  const placed = [...settling].filter((e) => e.node.isConnected && typeof e.node.getAnimations === "function");
  const running = placed.map((e) => e.node.getAnimations({ subtree: true }));
  placed.forEach((e, i) => answer(e, running[i]));
}

/** The nodes of `order` that keep their place when a list is re-placed: the
 * longest run of them already in document order (`at` maps each node in the
 * region to its index). Every other node moves, so a swap moves two rows, not
 * every row between them. */
function steadyNodes(order, at) {
  const tails = []; // tails[n]: the order index ending the best run of length n + 1
  const tailAt = [];
  const prev = new Int32Array(order.length);
  for (let k = 0; k < order.length; k++) {
    const p = at.get(order[k]);
    if (p === undefined) continue;
    let lo = tails.length;
    if (lo > 0 && tailAt[lo - 1] > p) {
      let hi = lo - 1;
      lo = 0;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tailAt[mid] < p) lo = mid + 1;
        else hi = mid;
      }
    }
    prev[k] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = k;
    tailAt[lo] = p;
  }
  const steady = new Set();
  for (let k = tails.length > 0 ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) steady.add(order[k]);
  return steady;
}

function playEnter(node) {
  node.dataset.enter = "";
  settle(node, () => delete node.dataset.enter);
}

// A departing node stays in the list until its animation finishes — the thing
// that was impossible while every render rebuilt the list. The cap is a leak
// guard: an animation that never settles must not strand the node forever.
const MOTION_CAP_MS = 1000;

// How many rows may arrive or leave in one pass and still be a gesture. Motion
// costs a frame and a style resolution PER NODE — `settle` asks each one what
// it is animating — so a pass moving a thousand rows spends a thousand of those
// on motion no reader can follow. Past this many the pass is a load, which is
// the same judgement the first paint already makes.
const GESTURE = 32;
// A leaving row is no longer the data: while it plays, nothing may click it,
// read it or resolve an id to it — the row that replaces it may carry the same
// ids.
function playExit(node, done) {
  node.dataset.exit = "";
  node.setAttribute("inert", "");
  node.setAttribute("aria-hidden", "true");
  for (const el of [node, ...rendererElements(node, "[id]")]) el.removeAttribute("id");
  settle(node, done);
}

/** Forms under a scope, the scope included when it is itself one. */
const formsIn = (scope) => [
  ...(scope.matches?.("form[data-action]") ? [scope] : []),
  ...rendererElements(scope, "form[data-action]"),
];

// Templates carry the guard into rows cloned after the screen has mounted.
function pendingForms(root) {
  for (const scope of withTemplates(root)) for (const form of formsIn(scope)) {
    if (form.hasAttribute("inert") && !form.hasAttribute("data-form-pending")) continue;
    form.setAttribute("data-form-pending", "");
    form.setAttribute("inert", "");
    form.setAttribute("aria-busy", "true");
  }
}

/** Hatches under a node, the node included when it is itself one — bindHatches
 * mounts on the scope root too, so every release sweep must reach it. */
const hatchesIn = (node) => [
  ...(node.matches?.("[data-hatch]") ? [node] : []),
  ...rendererElements(node, "[data-hatch]"),
];

/** Whether `el` sits under a node committed to exit — playExit stamps the mark
 * and the node stays in the tree until its animation ends, so a query over the
 * live DOM reaches members the region has already let go of. */
function midExit(el, scope) {
  for (let n = el; n && n !== scope; n = n.parentElement) {
    if (n.hasAttribute?.("data-exit")) return true;
  }
  return false;
}

/** Whether `el` is the scope's own to bind: nothing between it and the scope
 * declares a read. */
function ownedBy(el, scope) {
  if (insideHostDom(el)) return false;
  for (let n = el; n && n !== scope; n = n.parentElement) {
    // An attribute probe, not a selector match: this runs once per ancestor
    // of every element bound, and a match is an order of magnitude dearer.
    if (n.hasAttribute?.("data-live")) return false;
  }
  return true;
}

/**
 * Take a region's rendered output away, for a singleton whose row is gone.
 *
 * The output has to stop being the last row's, and it cannot become the
 * template's either: restoring `src="{image_url}"` is what makes a browser
 * request the literal placeholder, and blanking it to "" requests the page
 * itself. So a bound attribute goes back to absent, which asks for nothing.
 * Text goes to empty, which is what every binder already does for a column an
 * unconfirmed row has not got yet.
 */
function clearBindings(scope) {
  for (const el of [scope, ...rendererElements(scope, "*")]) {
    if (!ownedBy(el, scope)) continue;
    if (el.parentElement?.closest("[data-text-format]")) continue;
    for (const name of Object.keys(el._prontoAttrs ?? {})) {
      // Resolved at submit (resolveHidden), never bound back.
      if (name === "data-value" && el.type === "hidden") continue;
      // Read again for the row that next stands here.
      if (name === "data-bind-open") continue;
      el.removeAttribute(name);
    }
    if (el.hasAttribute("data-bind-open")) {
      el.open = false;
      holdOpen(el, undefined);
    }
  }
  const targets = scope.matches?.("[data-text]") ? [scope] : [];
  targets.push(...rendererElements(scope, "[data-text]"));
  for (const el of targets) {
    if (!ownedBy(el, scope)) continue;
    if (el.parentElement?.closest("[data-text-format]")) continue;
    el.textContent = "";
  }
}

// Regions whose content model is phrasing. A <p> inside one is markup no
// author could have written: it ends the container's phrasing flow, and a
// parser meeting it in a served page closes the container around it.
const PHRASING_REGION = /^(A|ABBR|B|BUTTON|CODE|EM|I|LABEL|OUTPUT|P|SMALL|SPAN|STRONG|H[1-6])$/;

/** The element a note may be, from the region it stands in: a list admits only
 * li, a table section only a row, a phrasing container only phrasing, and
 * everything else takes the paragraph the note reads as. */
const noteTag = (tag) =>
  /^(UL|OL)$/.test(tag) ? "li" : TABLE_SECTION.test(tag) ? "tr" : PHRASING_REGION.test(tag) ? "span" : "p";
const TABLE_SECTION = /^(THEAD|TBODY|TFOOT)$/;

/** How many columns a table section's note spans: the cells of the table
 * head's last row, else of the row its items are stamped from, else of a
 * slot's own row. */
function noteColumns(region, item) {
  const rowOf = (parent) => [...(parent?.children ?? [])].filter((c) => c.tagName === "TR");
  const table = region.closest("table");
  const head = [...(table?.children ?? [])].find((c) => c.tagName === "THEAD");
  const row = rowOf(head).at(-1) ?? rowOf(item?.content ?? item)[0] ?? rowOf(region)[0];
  if (row === undefined) {
    throw new ProgramError(
      `region "${region.dataset.live}": an empty note in a ${region.tagName.toLowerCase()} spans the table's columns, and the table has no thead row, no item row and no row of its own to count them by`,
    );
  }
  return [...row.children]
    .filter((c) => c.tagName === "TD" || c.tagName === "TH")
    .reduce((n, c) => n + Number(c.getAttribute("colspan") ?? 1), 0);
}

/**
 * The copy `data-empty` declares, for a region holding nothing: a list with no
 * rows, or a slot whose row is gone.
 *
 * Copy that is empty is no copy: a region declaring the empty string has
 * declared nothing to show, and a note holding it would put an element where
 * the region says there is none.
 *
 * A list's own sweep takes the note away; a slot has no sweep — its children
 * are the markup — so the node is held on the region rather than found by its
 * class, which is the app's to style and to author elsewhere.
 */
/** A form with no submit button submits on change: its controls carry the
 * row's state rather than an edit waiting to be sent. */
export function submitsOnChange(form) {
  return form !== null && form !== undefined && !form.querySelector('button, [type="submit"]');
}

function emptyNote(region, copy, ctx, item) {
  const document = region.ownerDocument;
  region._prontoEmpty?.remove();
  region._prontoEmpty = undefined;
  if (!copy) return;
  const note = document.createElement(noteTag(region.tagName));
  note.className = "empty";
  const text = ctx && PLACEHOLDER.test(copy)
    ? interpolate(copy, ctx)
    : copy;
  // A row's only content is cells: a paragraph in a table section is moved
  // out of the table by a parser reading the served page.
  if (TABLE_SECTION.test(region.tagName)) {
    const cell = document.createElement("td");
    cell.setAttribute("colspan", String(noteColumns(region, item)));
    cell.textContent = text;
    note.append(cell);
  } else note.textContent = text;
  region._prontoEmpty = note;
  region.append(note);
}

function bindText(el, ctx, renderers, pass) {
  const textAttr = el.getAttribute("data-text");
  if (textAttr === null) return;
  const format = el.getAttribute("data-text-format") ?? undefined;
  // Written only where it differs: a served row already saying it keeps
  // its text node, and the reader's selection in it.
  const write = (text) => {
    if (el.hasAttribute("data-auth-field")) {
      el._prontoAuthAnonymous = text;
      if (el._prontoAuthOverride !== undefined) text = el._prontoAuthOverride;
    }
    if (el.textContent !== text) el.textContent = text;
  };
  if (VALUE_FORMATS.has(format)) {
    write(textAttr.replace(PLACEHOLDERS, (_, expr) =>
      ({ datetime: formatDatetime, date: formatDate, "date-medium": formatDateMedium, time: formatTime, number: formatNumber, language: formatLanguage })[format](lookup(expr, ctx), ctx),
    ));
  } else if (format !== undefined && format !== "plain") {
    const render = renderers[format];
    // Every format resolves at hydration, so an unresolved one can only be
    // the fixture adapter, which evaluates no Jessie. It shows the value as
    // text there, the way it shows a widget's markup unenhanced.
    if (render === undefined) write(interpolate(textAttr, ctx));
    else renderInto(render, interpolate(textAttr, ctx), el, pass);
  } else {
    write(interpolate(textAttr, ctx));
  }
}

function bindTexts(scope, ctx, renderers = {}, pass) {
  const visit = (el) => {
    bindText(el, ctx, renderers, pass);
    if (ownsHostDomChildren(el) || el.hasAttribute("data-text-format") || el.localName === "template") return;
    for (let child = el.firstElementChild; child !== null; child = child.nextElementSibling) {
      if (!child.hasAttribute("data-live")) visit(child);
    }
  };
  visit(scope);
}

const SDK_VALUE_BINDINGS = new Map([
  ["ui-date-picker", "nullable-string"],
  ["ui-select", "select"],
  ["ui-combobox", "select"],
  ["ui-password-input", "string"],
  ["ui-otp-input", "string"],
  ["ui-slider", "slider"],
  ["ui-radio-group", "choice"],
  ["ui-tabs", "choice"],
  ["ui-checkbox", "checked"],
  ["ui-switch", "checked"],
]);
/** A choice that is no form's field has no unsent edit: its handler writes the
 * pick, so the row always moves it. */
const heldByRow = (el) => ["choice", "checked"].includes(SDK_VALUE_BINDINGS.get(el.localName)) &&
  (!el.hasAttribute("name") || el.closest("form") === null);

/** Names selections whose options the list has not loaded, as the row states
 * them in data-value-label. A label seen in the list wins: right after a
 * submit the row can hold the new selection beside the previous names.
 * Returns whether a drawn selection has a new name. */
function bindSelectedLabels(el, valueTemplate, ctx) {
  const template = el.getAttribute("data-value-label");
  if (template === null) return false;
  if (!WHOLE_PLACEHOLDER.test(template)) throw new ProgramError(`data-value-label="${template}" must be one placeholder`);
  const keys = [lookup(valueTemplate.slice(1, -1), ctx) ?? []].flat();
  const names = [lookup(template.slice(1, -1), ctx) ?? []].flat();
  const mounted = el._prontoLabels !== undefined;
  const labels = (el._prontoLabels ??= { names: undefined, stated: new Map(), seen: new Map() });
  // Names that have not moved are the previous selection's: each stays with
  // the key it named, and a key they never named shows as itself.
  const text = JSON.stringify(names);
  let renamed = false;
  if (names.length === keys.length && text !== labels.names) {
    keys.map(String).forEach((key, index) => {
      const name = names[index] ?? undefined;
      if (labels.stated.get(key) !== name) renamed = true;
      labels.stated.set(key, name);
      labels.seen.delete(key);
    });
    labels.names = text;
  }
  if (mounted && !renamed) return false;
  // A new function has the component draw its chips again.
  el.itemToLabel = (key) => {
    const option = [...el.querySelectorAll("ui-combobox-item")].find((item) => item.getAttribute("value") === key);
    if (option?.hasAttribute("label")) labels.seen.set(key, option.getAttribute("label"));
    return labels.seen.get(key) ?? labels.stated.get(key) ?? key;
  };
  return mounted;
}

/** Admits a row's open state to the component that shows it (wireOpen writes
 * the other way). A change of the reader's still on its way to the row holds,
 * and the row is read again once it lands. */
function admitOpen(el, template, ctx) {
  if (!WHOLE_PLACEHOLDER.test(template)) throw new ProgramError(`data-bind-open="${template}" must be one placeholder`);
  if (ctx.inert) return;
  const open = Boolean(lookup(template.slice(1, -1), ctx));
  if (Boolean(el.open) === open) return;
  if (el._prontoOpening > 0) el._prontoOpenStale = true;
  else el.open = open;
}

/** What a `method="dialog"` form closes. */
const ROW_OVERLAYS = "ui-dialog, ui-alert-dialog, ui-popover, ui-drawer";

/** Names what keeps a component's open state: the row it shows now, or nothing
 * while no row stands, when it does not open. One listener asks for whichever
 * holder stands, since an element outlives the regions hydrated on it. */
function holdOpen(el, holder) {
  el._prontoHolder = holder;
  if (el._prontoOpening !== undefined) return;
  el._prontoOpening = 0;
  el.addEventListener("openchange", async (event) => {
    if (event.target !== el || event.defaultPrevented || !el.hasAttribute("data-bind-open")) return;
    const writer = el._prontoHolder;
    if (!writer?.stands()) return event.preventDefault();
    el._prontoOpening += 1;
    let kept = false;
    try {
      kept = await writer.write(event.detail.value);
    } catch {
      // The write's own track reports it; the component goes back to its row.
    }
    el._prontoOpening -= 1;
    const now = el._prontoHolder;
    if (!kept || now?.ctx !== writer.ctx) el._prontoOpenStale = true;
    if (el._prontoOpening > 0 || !el._prontoOpenStale) return;
    el._prontoOpenStale = false;
    if (now === undefined) el.open = false;
    else now.reread();
  });
}

/** Marks a control edited once the reader types into it, until its form
 * resets, so no binding overwrites what has not been sent. */
function guardEdits(el) {
  if (el._prontoDirtyWired) return;
  el._prontoDirtyWired = true;
  el.addEventListener("input", () => {
    if (!el._prontoWriting) el._prontoDirty = true;
  });
  if (SDK_VALUE_BINDINGS.has(el.localName)) {
    const mark = (event) => {
      if (!el._prontoWriting && event.detail?.reason !== "reset") el._prontoDirty = true;
    };
    el.addEventListener("valuechange", mark);
    el.addEventListener("checkedchange", mark);
  }
  el.closest("form")?.addEventListener("reset", () => {
    el._prontoDirty = false;
  });
}

// Nodes a renderer produced are the row's own content, not authored markup.
function insideRendered(el) {
  for (let parent = el.parentElement; parent !== null; parent = parent.parentElement) {
    if (parent.hasAttribute("data-text-format")) return true;
  }
  return false;
}

function bindAttributes(scope, ctx) {
  if (insideRendered(scope)) return;
  // Renderer output has no bindings; nested regions bind against their own
  // rows, and a template's markup against the rows it stamps (a DOM without
  // template content keeps it as children). Prune all three before walking a
  // potentially large chart or list.
  const visit = (el) => {
    bindElementAttributes(el, ctx, true);
    if (ownsHostDomChildren(el) || el.hasAttribute("data-text-format") || el.localName === "template") return;
    for (let child = el.firstElementChild; child !== null; child = child.nextElementSibling) {
      if (!child.hasAttribute("data-live")) visit(child);
    }
  };
  visit(scope);
}

/** Whether any of the element's own attributes is a binding. */
function hasBoundAttribute(el) {
  const attrs = el.attributes ?? [];
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i];
    if (!regionAttr(a.name) && PLACEHOLDER.test(a.value)) return true;
  }
  return false;
}

/** Clones and validated adopted rows share template binding paths. Renderers and hatches
 * own their descendants at event wiring; nested regions own their bindings. */
function bindingPlan(root) {
  const plan = [];
  // A data-text with elements under it writes over them, and the walks then
  // never reach them; a plan made before the write would. Such a template is
  // walked, row by row, as before.
  let exact = true;
  const walk = (el, path, bindable, owned) => {
    const step = {
      path,
      attr: bindable && (hasBoundAttribute(el) || el.hasAttribute("data-image-src") || (el.hasAttribute("data-route") && el.localName !== "form")),
      text: bindable && el.hasAttribute("data-text"),
      event: owned && onAttrs(el).length > 0,
      open: owned && (el.hasAttribute("data-text-format") || el.hasAttribute("data-hatch")),
    };
    if (step.attr || step.text || step.event || step.open) plan.push(step);
    if (step.text && !el.hasAttribute("data-text-format") && el.firstElementChild !== null) exact = false;
    if (ownsHostDomChildren(el)) return;
    const below = bindable && !el.hasAttribute("data-text-format") && el.localName !== "template";
    let i = 0;
    for (let child = el.firstElementChild; child !== null; child = child.nextElementSibling, i++) {
      const nested = child.hasAttribute("data-live");
      walk(child, [...path, i], below && !nested, owned && !step.open && !nested);
    }
  };
  walk(root, [], true, true);
  return exact ? plan : undefined;
}

/** The plan's elements in a structurally matching row, by path. By sibling
 * steps, not `children`: each element's `children` is a live collection the
 * document then invalidates on every insertion, and ten thousand rows' worth
 * makes placing them quadratic. */
function planned(plan, node) {
  const els = plan.map(({ path }) => {
    let el = node;
    for (const i of path) {
      el = el.firstElementChild;
      for (let k = 0; k < i; k++) el = el.nextElementSibling;
    }
    return el;
  });
  return { plan, els, unbound: true };
}

/** bindAttributes then bindTexts over a matching row, by its plan: the same
 * elements in the same order, without the walk. */
function bindPlanned(scope, { plan, els }, ctx, renderers = {}, pass) {
  if (!insideRendered(scope)) {
    for (let i = 0; i < plan.length; i++) if (plan[i].attr) bindElementAttributes(els[i], ctx, true);
  }
  for (let i = 0; i < plan.length; i++) if (plan[i].text) bindText(els[i], ctx, renderers, pass);
}

/** Static, inert content slots owned by a trusted host; events and nested reads are not mounted here. */
export function templateBinding(template) {
  const source = template.cloneNode(true);
  const plan = bindingPlan(source);
  if (!plan || plan.some(step => step.event || step.open) || source.matches("[data-live],template,form") || source.querySelector("[data-live],template,form")) {
    throw new Error("content slot requires a static binding plan without effects or nested reads");
  }
  const instances = new WeakMap();
  return (host, row) => {
    let instance = instances.get(host);
    if (!instance) {
      const node = source.cloneNode(true);
      instance = {node, bound: planned(plan, node)};
      host.replaceChildren(node);
      instances.set(host, instance);
    }
    if (instance.node.parentNode !== host) throw new Error("content slot ownership changed");
    bindPlanned(instance.node, instance.bound, {row, params: {}, messages: {}});
  };
}

/**
 * One element's bound attributes. Split out because a LIST region's own
 * element belongs to nobody else's pass: its parent's stops at it (ownedBy
 * refuses any [data-live] between the element and the scope) and its own pass
 * binds the items. A slot has always bound its own element; this is the same
 * thing for the branch that renders rows, and it is what lets a container hold
 * aria-activedescendant naming a row of the list inside it.
 */
function bindElementAttributes(el, ctx, insideWalk = false) {
  const document = el.ownerDocument;
  // Nodes a renderer produced are the row's own content, not authored
  // markup: nothing in them is a binding, and the braces an author wrote
  // name no column.
  if (!insideWalk && insideRendered(el)) return;
  if (el.hasAttribute?.("data-image-src")) checkImageSrc(el, el.getAttribute("data-image-src"));
  // setAttribute would consume the placeholder template; persistent regions
  // (singletons) re-bind on every refresh, so originals are stashed.
  let stash = el._prontoAttrs;
  const attrs = el.attributes ?? [];
  if (stash !== undefined || hasBoundAttribute(el)) {
    stash ??= (el._prontoAttrs = {});
    // The names to consider are the element's attributes AND every name already
    // stashed. A binding that resolved to nothing had its attribute removed —
    // an empty boolean is absent, an empty href is not a URL — and iterating
    // only what is present would never visit it again, leaving it dead at the
    // first empty value it ever took.
    const names = new Set([...attrs].map((a) => a.name));
    for (const name of Object.keys(stash)) names.add(name);
    for (const name of names) {
      if (regionAttr(name)) continue;
      const template = stash[name] ?? el.getAttribute(name);
      if (template === null || !PLACEHOLDER.test(template)) continue;
      stash[name] = template;
      const attr = { name, value: template };
      if (name === "data-bind-open") {
        admitOpen(el, template, ctx);
        continue;
      }
      // The fixture adapter: an interpolated img src would fire a real request
      // the moment it is set; a transparent pixel keeps the layout box instead.
      if (ctx.inert && el.localName === "img" && (attr.name === "src" || attr.name === "data-image-src")) {
        el.setAttribute("src", BLANK_PIXEL);
        continue;
      }
      if (attr.name === "data-value") {
        if (el.type === "hidden") continue; // resolved at submit (resolveHidden)
        // Unsent edits are not the store's to overwrite. Regions re-bind on
        // any change to their table, so pinning a note elsewhere on the
        // screen would otherwise wipe an unsaved body — and waiting for focus
        // is not enough, because the wipe lands just as happily on text the
        // user typed and then clicked away from. The control stays untouched
        // until its form submits or resets, which is what clears the mark.
        // Checkboxes are exempt: their value IS the state, and a refused
        // toggle has to roll back where the user can see it. So is any control
        // whose form submits on change, for the same reason: the reader's pick
        // was the write, there is no unsent edit to protect, and a focused
        // select left un-bound goes on showing a value the row no longer holds.
        // A machine's control is the other exception: its arrows write every
        // keystroke into the row, so the row is what the reader typed, and a
        // machine that clears the column must clear the control. Only focus
        // holds it, so a rebind never moves the caret under the reader.
        const machined = el.closest("[data-machine]") !== null;
        const focused = el === document.activeElement || (SDK_VALUE_BINDINGS.has(el.localName) && el.contains(document.activeElement));
        if (machined && focused) continue;
        if (!machined && el.type !== "checkbox" && !heldByRow(el) && !submitsOnChange(el.closest("form"))) {
          if (el._prontoDirty || focused) continue;
          guardEdits(el);
        }
        if (el.type === "checkbox") {
          el.checked = Boolean(lookup(template.slice(1, -1), ctx));
          continue;
        }
        // The inverse of what values() reads back: a group's members share one
        // name and the checked one carries the column, so binding checks the
        // member whose value the column already holds and a round trip is a
        // fixed point.
        if (el.type === "radio") {
          el.checked = String(lookup(template.slice(1, -1), ctx) ?? "") === el.value;
          continue;
        }
        // A control's value is the control's own spelling and a column's is its
        // canonical type; data-value-adapter names the module that maps between them,
        // and a control naming none binds the column's text unchanged
        // (plugins/omnishell/REFERENCE.md#adapters).
        const adapter = adapterOf(el, ctx);
        if (adapter !== undefined) {
          const value = adapter.format(interpolate(template, ctx), { zone: ctx.timeZone, locale: localeOf(ctx) });
          el._prontoWriting = true;
          try {
            el.value = el.localName === "ui-date-picker" && value === "" ? null : value;
          } finally {
            el._prontoWriting = false;
          }
          if (el.localName === "select") el._prontoBound = el.value === value ? undefined : value;
          continue;
        }
        // The property, not the attribute: once a reader has typed, the
        // attribute no longer moves what the control shows.
        if (el.localName === "textarea" || el.localName === "select" || el.localName === "input") {
          const value = interpolate(template, ctx);
          el.value = value;
          // A select's options may be a list still to arrive; it re-applies this.
          if (el.localName === "select") el._prontoBound = el.value === value ? undefined : value;
          continue;
        }
        const sdkKind = SDK_VALUE_BINDINGS.get(el.localName);
        if (sdkKind !== undefined) {
          el._prontoWriting = true;
          try {
            if (sdkKind === "string") {
              el.value = interpolate(template, ctx);
            } else if (sdkKind === "checked") {
              const raw = lookup(template.slice(1, -1), ctx);
              el.checked = raw === "mixed" && el.localName === "ui-checkbox" ? raw : raw === true || raw === "true";
            } else if (sdkKind === "nullable-string" || sdkKind === "choice") {
              const value = interpolate(template, ctx);
              el.value = value === "" ? null : value;
            } else if (sdkKind === "select") {
              const renamed = el.localName === "ui-combobox" && bindSelectedLabels(el, template, ctx);
              const multiple = el.hasAttribute("multiple") && el.getAttribute("multiple") !== "false";
              if (multiple) {
                const raw = lookup(template.slice(1, -1), ctx);
                el.value = Array.isArray(raw) ? raw : raw === null || raw === undefined || raw === "" ? [] : [String(raw)];
              } else {
                const value = interpolate(template, ctx);
                // The input takes a selection's name only as its value arrives.
                if (renamed && el.value === value) el.value = null;
                el.value = value === "" ? null : value;
              }
            } else if (sdkKind === "slider") {
              if (/^\{[^{}]+\}$/.test(template)) {
                const raw = lookup(template.slice(1, -1), ctx);
                if (Array.isArray(raw)) el.value = raw.map(Number);
                else if (typeof raw === "string" && raw.trim().startsWith("[")) {
                  const parsed = JSON.parse(raw);
                  el.value = Array.isArray(parsed) ? parsed.map(Number) : Number(raw);
                } else {
                  el.value = raw === null || raw === undefined || raw === "" ? null : Number(raw);
                }
              } else {
                const value = interpolate(template, ctx);
                el.value = value === "" ? null : Number(value);
              }
            }
          } finally {
            el._prontoWriting = false;
          }
          continue;
        }
      }
      const value = interpolate(template, ctx);
      if (attr.name === "data-image-src") {
        bindImageSrc(el, value);
        continue;
      }
      if (BOOL_ATTRS.has(attr.name)) {
        const present = value !== "" && value !== "false";
        if (present) el.setAttribute(attr.name, value);
        else el.removeAttribute(attr.name);
        if (
          attr.name === "checked" && el.localName === "input" &&
          (el.type === "checkbox" || el.type === "radio")
        ) el.checked = present;
        continue;
      }
      // A URL attribute that resolves to nothing must not stay empty: the
      // empty string is a valid relative URL meaning "this document", so
      // `src=""` fetches the page and paints it as a broken image.
      if (value === "" && URL_ATTRS.has(attr.name)) {
        // An <img> is sized by CSS whether or not it has a source, and a
        // sized <img> with no src at all still gets the engine's missing-image
        // glyph — so the screen's own treatment for the unset case (a filled
        // circle, a hairline) is drawn over rather than revealed. The
        // transparent pixel is how markup says "this image is deliberately
        // blank": no request, no glyph, the element's own background shows.
        if (el.localName === "img" && attr.name === "src") el.setAttribute("src", BLANK_PIXEL);
        else el.removeAttribute(attr.name);
        continue;
      }
      el.setAttribute(attr.name, value);
    }
  }
  // Last, because the params it reads are the ones the loop above just
  // resolved. A row-bound link therefore re-addresses itself whenever its
  // region re-binds, and data-locale is how a language switcher links to the
  // page it is on in another language. A navigate form names a route too, and
  // takes no href: its :params are its inputs, and they are read at submit.
  if (el.hasAttribute("data-route") && el.localName !== "form") {
    const args = routeParams(el);
    // A param that bound to nothing is a destination that does not exist —
    // the row this link points at has no id yet. The href goes with it, the
    // way an empty URL attribute's does above, so the screen's own
    // `:not([href])` treatment is what the reader gets. A param the markup
    // never declared is a different thing and still raises: routeHref reads
    // undefined, and the link lint refused it at generate.
    const explicitLocale = (el.dataset.locale !== undefined && el.dataset.locale !== ctx.locale) || Boolean(ctx.cfg?.i18n && ctx.locale === ctx.cfg.i18n.default && (ctx.params?.locale === ctx.locale || (typeof location !== "undefined" && new URLSearchParams(location.search).has("lang"))));
    const href = routeHref(ctx.cfg, el.dataset.route, args, el.dataset.locale ?? ctx.locale, { explicitLocale, fragment: el.dataset.routeFragment });
    if (href === undefined) el.removeAttribute("href");
    else el.setAttribute("href", href);
    if (el.dataset.localeCurrent !== undefined) {
      const current = el.dataset.localeCurrent || "page";
      if (el.dataset.locale !== ctx.locale) el.removeAttribute("aria-current");
      else if (el.getAttribute("aria-current") !== current) el.setAttribute("aria-current", current);
    }
  }
}


function astNeedsRow(ast, params) {
  if (!Array.isArray(ast)) return false;
  for (const node of ast) {
    if (node.type === 1 || node.type === 5 || node.type === 6) {
      const varName = node.value;
      if (!params || !(varName in params)) return true;
      if (node.options) {
        for (const opt of Object.values(node.options)) {
          if (opt?.value && astNeedsRow(opt.value, params)) return true;
        }
      }
    }
  }
  return false;
}

function staticOrParam(template, ctx) {
  if (!template.includes("{")) return false;
  const exprs = [...template.matchAll(PLACEHOLDERS)].map((m) => m[1]);
  if (exprs.length === 0) return false;
  for (const e of exprs) {
    if (e.startsWith("param.") || e === SITE_URL) continue;
    if (e.startsWith("msg.")) {
      if (ctx?.messages) {
        const key = e.slice("msg.".length);
        const catalog = ctx.messages[ctx.locale] ?? ctx.messages[ctx.i18n?.default] ?? ctx.messages.default ?? Object.values(ctx.messages)[0];
        const val = catalog?.[key];
        if (astNeedsRow(val, ctx.params)) return false;
      }
      continue;
    }
    return false;
  }
  return true;
}

// opts.handlers: false skips handler loading (the storybook's fixture adapter —
// drag stays inert there). opts.units carries shell.yaml's vendored-unit
// declarations, which is what a data-hatch name resolves against. opts.routes
// and opts.i18n are the table every link's address is composed from, and
// opts.navigate is how a navigate form reaches the terminal's stack.
// Large folds leave their render to the store's next turn so queued input can run first.
const PROMPT_FOLD_MS = 4;

// Work in flight, by store, across every screen it serves: a document's slots
// share one store, and a flush of its wakes reaches all of their regions.
const inFlight = new WeakMap();

export async function interpretScreen(mount, appBase, route, store, params = {}, opts = {}) {
  const report = opts.report ?? logError;
  opts.signal?.throwIfAborted();
  const document = mount.ownerDocument;
  const screenOpts = opts;
  const breathe = opts.mountHostDom === false || opts.fixtures === true ? undefined : renderBudget();
  const setupTurn = async () => {
    let pause;
    while ((pause = breathe?.())) await withSignal(pause, opts.signal);
  };
  const hostDom = await hostDomScreen(route, appBase, opts.hostDom ?? {}, { ...opts, readAsset: url => screenFile(url, document) });
  const files = [new URL(route.files.html, appBase), new URL(route.files.css, appBase)];
  const [html, css] = await withSignal(Promise.all(files.map(url => screenFile(url, document))), opts.signal);
  const styleId = `screen-css-${route.screen}`;
  // A document the shell was served or kept for this address (document.js): its
  // screen is taken over where it stands rather than drawn again, so nothing
  // on show is replaced and nothing the reader has done to it is lost.
  const served = opts.served;
  if (opts.mountHostDom !== false) ensureHydrationStyle(document);
  ensureScrollReachProperty(document);
  const isMountVisible = () => !mount.hidden && (!mount.ownerDocument?.body || mount.ownerDocument.body.contains(mount));
  const isMountActive = () => !mount.inert && isMountVisible();
  await installStyle(document, styleId, css, isMountVisible);
  opts.signal?.throwIfAborted();

  // Subscriptions of the previously mounted screen would refresh dead DOM and
  // keep their poll keys hot — stop them before mounting the next one.
  for (const stop of mount._prontoStops ?? []) stop();
  const cleanups = [];
  mount._prontoStops = cleanups;
  cleanups.push(hostDom.stop);
  // One seat per data-on-mutation handler, screen-wide (see wireEvents).
  const outputs = opts.presentationOutputs ? presentationOutputs(opts.presentationOutputs) : undefined;
  const folds = new Map();
  const refreshes = new WeakMap();
  const work = new Set();
  const actions = new Set();
  const mutationWrites = new Set();
  // A fold reads its named reads afresh on every wake, and with nothing holding
  // their views between wakes each read was a new load whose rows woke the fold
  // again. They are held while the screen is on show, and answer locally.
  const namedHolds = new Map();
  const holdNamedRead = (read, readOpts) => {
    if (opts.mountUnits === false || held !== "shown") return;
    const { current: _current, ...view } = readOpts;
    const key = JSON.stringify([read.table, view]);
    if (!namedHolds.has(key)) namedHolds.set(key, store.subscribe(read.table, () => {}, view));
  };
  const releaseNamedReads = () => {
    for (const stop of namedHolds.values()) stop();
    namedHolds.clear();
  };
  screenOpts.registerMutationDrain?.(() => Promise.allSettled([...mutationWrites]));
  const derived = new Map();
  const dirty = new Set();
  let screenWakes = 0;
  let held = "shown";
  let documentAway = false;
  let documentEpoch = 0;
  let visitEpoch = 0;
  const mutationActive = () => !documentAway && held === "shown" && (screenOpts.mutationActive?.() ?? true);
  let failure;
  let settling = opts.settleInitial ? new Map() : undefined;
  const failed = (err) => {
    failure ??= err;
  };
  // This mount's present work, as __prontoBusy reports it (see `mounts`);
  // registered once its screen element exists.
  const share = { count: 0, shown: () => held === "shown", attached: () => false };
  const scrollFrames = new Set();
  const scheduleScrollFrame = (pendingMap, target, run) => {
    if (pendingMap.has(target)) return;
    share.count += 1;
    let active = true;
    const hasRaf = typeof globalThis.requestAnimationFrame === "function";
    let handle;
    const finish = () => {
      if (!active) return false;
      active = false;
      pendingMap.delete(target);
      scrollFrames.delete(entry);
      share.count -= 1;
      return true;
    };
    const clearScheduled = () => {
      if (hasRaf) globalThis.cancelAnimationFrame?.(handle);
      else clearTimeout(handle);
    };
    const cancel = () => {
      if (!finish()) return;
      clearScheduled();
    };
    const flush = () => {
      if (!finish()) return;
      clearScheduled();
      return run();
    };
    const entry = { cancel, flush };
    pendingMap.set(target, entry);
    scrollFrames.add(entry);
    handle = hasRaf
      ? globalThis.requestAnimationFrame(() => { if (finish()) run(); })
      : setTimeout(() => { if (finish()) run(); }, 0);
  };
  cleanups.push(() => {
    for (const entry of [...scrollFrames]) entry.cancel();
  });
  const track = (promise) => {
    share.count += 1;
    const done = () => {
      work.delete(tracked);
      inFlight.set(store, inFlight.get(store) - 1);
      share.count -= 1;
      if (!share.count) progress();
    };
    const tracked = promise.then((value) => {
      done();
      return value;
    }, (err) => {
      done();
      failed(err);
      throw err;
    });
    work.add(tracked);
    inFlight.set(store, (inFlight.get(store) ?? 0) + 1);
    return tracked;
  };
  const finite = (run) => {
    // A seat's finally can start another fold. Its lifecycle belongs to
    // readiness until the chain explicitly hands control to a future timer.
    let pause;
    const waiting = new Promise((resolve) => (pause = resolve));
    const running = run(pause);
    const action = track(Promise.race([running, waiting]).finally(() => {
      actions.delete(action);
    }));
    actions.add(action);
    action.catch(failed);
    return { finished: running, ready: action };
  };
  const settleActions = async () => {
    await Promise.all(regions.map((region) => region.actionsReady));
    if (failure !== undefined) throw failure;
    await Promise.all([...actions]);
    if (failure !== undefined) throw failure;
  };
  const checkSettlement = (region) => {
    if (settling === undefined) return;
    const passes = (settling.get(region) ?? 0) + 1;
    settling.set(region, passes);
    if (passes > 256) throw new ProgramError(`screen did not settle: ${region.dataset.live} exceeded 256 passes`);
  };
  const settle = async () => {
    if (settling !== undefined) throw new Error("screen settlement is already running");
    settling = new Map();
    try {
      for (let turns = 0;; turns++) {
        if (turns >= 256) throw new ProgramError("screen did not settle in 256 turns");
        if (failure !== undefined) throw failure;
        await withSignal(Promise.allSettled([...work]), opts.signal);
        // A completed fold can enqueue its next seat or a store wake after
        // the promise it wrote through answers. Drain those before declaring
        // the document complete, without waiting on the store's streams.
        await Promise.resolve();
        const beforeWakes = screenWakes;
        store.flushNotifications?.();
        const woke = screenWakes !== beforeWakes;
        const changed = [...dirty];
        dirty.clear();
        // A child can read an absent seed before its parent writes it. The
        // parent's fallback and stored row bind identically, so no ordinary
        // nested rebind wakes that auxiliary read.
        const readers = new Set(changed.flatMap((table) => [...(derived.get(table) ?? [])]));
        for (const refresh of readers) refresh([]);
        if (failure !== undefined) throw failure;
        if (work.size === 0 && !woke && dirty.size === 0) return;
      }
    } finally {
      settling = undefined;
    }
  };

  // The screen as its template states it, every {param.*} and {msg.*}
  // resolved: what a mount connects, and what a served screen is read against
  // and brought to when it is adopted.
  const prepare = (text) => {
    const root = parseMarkup(document, text).firstElementChild;
    if (/\bshortcut\b/i.test(text)) screenShortcuts(root);
    hostDom.prepare(root);
    resolveMachineReferences(root, screenOpts.chartBindings ?? {}, route.screen);
    localize(root);
    pendingForms(root);
    // A URL still carrying its placeholder is a URL the document would fetch
    // the instant this tree is connected — `src="{image_url}"` is a relative
    // path, and the request 404s before any row exists to bind. Stash the
    // template the way bindAttributes does and neutralise the attribute until
    // it resolves.
    for (const el of [root, ...rendererElements(root, "*")]) {
      for (const attr of [...(el.attributes ?? [])]) {
        if (!URL_ATTRS.has(attr.name) || !PLACEHOLDER.test(attr.value)) continue;
        (el._prontoAttrs ??= {})[attr.name] = attr.value;
        if (el.localName === "img" && attr.name === "src") el.setAttribute("src", BLANK_PIXEL);
        else el.removeAttribute(attr.name);
      }
    }
    return root;
  };

  let currentLocale = opts.locale ?? params.locale ?? opts.i18n?.default;
  // What a binding reads off the app rather than off its row: the route table
  // and the locales every link's address is composed from (routeHref).
  const cfg = { routes: opts.routes, i18n: opts.i18n, schema: opts.schema, keys: opts.keys, carriers: opts.carriers, prefix: opts.prefix, origin: opts.origin, endowments: opts.endowments };
  const createRow = (table, values = {}, mint = mintUuid) => {
    const fields = cfg.schema?.[table]?.fields;
    const primary = fields?.filter(f => f.pk) ?? [];
    if (primary.length > 1) return values;
    const key = primary[0]?.name ?? cfg.keys?.[table] ?? "id";
    const row = uuidCreateRow(fields, key, values, mint);
    return key === "id" && row.id === undefined ? { ...row, id: mint() } : row;
  };
  // Loaded below, before anything binds; the ctx carries the map so an adapter
  // is reached the way a message catalogue is, and every derived ctx keeps it.
  let adapters = null;
  let timeZone = opts.timeZone;
  const screenCtx = {
    params,
    inert: opts.fixtures === true,
    messages: opts.messages,
    i18n: opts.i18n,
    // Adapters receive one explicit zone throughout a render. Screens without
    // temporal bindings need not initialize the host's date formatter.
    get timeZone() {
      return timeZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
    },
    preferredLocales: opts.preferredLocales ?? (
      typeof globalThis.navigator !== "undefined"
        ? (globalThis.navigator.languages?.length
            ? [...globalThis.navigator.languages]
            : (globalThis.navigator.language ? [globalThis.navigator.language] : []))
        : []
    ),
    get adapters() {
      return adapters;
    },
    cfg,
    get locale() {
      return currentLocale;
    },
  };

  // {param.*}, {msg.*} and {.site.url} resolve anywhere under `root`; row-level locale
  // switches re-evaluate them in place without remounting the DOM. Each is
  // written only where it differs, so a served screen that already says it
  // keeps its text nodes, and the reader's selection in them.
  function* localizationElements(root) {
    if (insideHostDom(root)) return;
    yield root;
    if (ownsHostDomChildren(root)) return;
    if (root.hasAttribute("data-text-format")) return;
    for (let child = root.firstElementChild; child !== null; child = child.nextElementSibling) {
      yield* localizationElements(child);
    }
  }
  const localize = (root) => {
    root.dataset.locale = currentLocale;
    // A screen can be in a language the document is not: a row carrying its own
    // `locale` switches this one and leaves the rest of the page alone. The
    // document's dir is the chrome's; this one is the screen's, and without it
    // an Arabic match inside a Portuguese app lays out left-to-right.
    if (currentLocale !== undefined) root.dir = directionOf(currentLocale);
    for (const el of localizationElements(root)) {
      if (el.dataset?.text && staticOrParam(el.dataset.text, screenCtx)) {
        const text = interpolate(el.dataset.text, screenCtx);
        if (el.textContent !== text) el.textContent = text;
      }
      for (const attr of [...(el.attributes ?? [])]) {
        if (regionAttr(attr.name) || attr.name === "data-value") continue;
        const template = (el._prontoAttrs ?? {})[attr.name] ?? attr.value;
        if (staticOrParam(template, screenCtx)) {
          if (PLACEHOLDER.test(template)) {
            (el._prontoAttrs ??= {})[attr.name] = template;
          }
          const value = interpolate(template, screenCtx);
          if (attr.value !== value) el.setAttribute(attr.name, value);
        }
      }
    }
    // A link carries the locale of the page it is on, so a switch re-addresses
    // every one whose :params are already known. A row-bound link still holds
    // its placeholders here and is addressed when its region binds.
    for (const el of rendererElements(root, "[data-route]:not(form)")) {
      const routeArgs = routeParams(el);
      if (Object.values(routeArgs).some((v) => PLACEHOLDER.test(v))) continue;
      const explicitLocale = (el.dataset.locale !== undefined && el.dataset.locale !== currentLocale) || Boolean(cfg.i18n && currentLocale === cfg.i18n.default && (params?.locale === currentLocale || (typeof location !== "undefined" && new URLSearchParams(location.search).has("lang"))));
      const href = routeHref(cfg, el.dataset.route, routeArgs, el.dataset.locale ?? currentLocale, { explicitLocale, fragment: el.dataset.routeFragment });
      if (href === undefined) el.removeAttribute("href");
      else if (el.getAttribute("href") !== href) el.setAttribute("href", href);
      // Which option of a language switcher is the page the reader is already
      // on. It rides the address rather than the mount because it moves when
      // the address does, and this pass is what a switch re-runs. Only an
      // element NAMING a locale can be the current one: every other link is in
      // the reader's language already, so marking them all would say nothing.
      if (el.dataset.localeCurrent !== undefined) {
        const current = el.dataset.localeCurrent || "page";
        if (el.dataset.locale !== currentLocale) el.removeAttribute("aria-current");
        else if (el.getAttribute("aria-current") !== current) el.setAttribute("aria-current", current);
      }
    }
  };
  const applyLocale = (newLocale) => {
    currentLocale = newLocale;
    localize(screen);
  };

  if (breathe) {
    await setupTurn();
    opts.signal?.throwIfAborted();
  }
  const markup = prepare(html);
  if (breathe) {
    await setupTurn();
    opts.signal?.throwIfAborted();
  }
  const cas = templateHash(html);
  let links = skeletonRoutes(html);
  const screen = served?.screen ?? markup;
  if (served) hostDom.prepare(screen, { authored: false });
  share.attached = () => screen.isConnected !== false;
  mounts.add(share);
  pendingForms(screen);
  // Inert blocks people, but requestSubmit() also needs the readiness guard.
  const refuseUnreadySubmit = (event) => {
    const form = event.target;
    if (!form.matches?.("form[data-action]") || (form._prontoForm && !form.hasAttribute("data-form-pending"))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const error = new ProgramError("a form was submitted before it was ready");
    failed(error);
    throw error;
  };
  screen.addEventListener("submit", refuseUnreadySubmit, true);
  // Ahead of every listener that sends what a press asks.
  const copies = copyButtons({ screen, mint: mintUuid, after: time.after, held: MANUAL });
  cleanups.push(copies.stop);
  cleanups.push(pasteButtons({ screen, after: time.after, held: MANUAL }));
  cleanups.push(() => screen.removeEventListener("submit", refuseUnreadySubmit, true));

  const readyForm = (form) => {
    if (opts.forms === false || !form._prontoForm || !form.hasAttribute("data-form-pending") || form.closest("[data-exit]")) return;
    if (form._prontoWiring.region && !form._prontoWiring.region._prontoReadReady) return;
    if ([...rendererElements(form, "[data-live]")].some((region) => !region._prontoReadReady)) return;
    form.removeAttribute("inert");
    form.removeAttribute("aria-busy");
    form.removeAttribute("data-form-pending");
  };

  let base = screen.getAttribute("data-state") || route.states?.[0] || "populated";
  const setState = (s) => {
    screen.dataset.state = s;
  };
  setState(base);
  const populatedLists = new Set();
  const setListState = (region, count) => {
    if (count > 0) populatedLists.add(region);
    else populatedLists.delete(region);
    base = populatedLists.size > 0 ? "populated" : "empty";
    if (["loading", "empty", "populated"].includes(screen.dataset.state)) setState(base);
  };
  // The regions whose outage the screen says: a top region whose read failed,
  // a nested region whose first read did. Whichever reads again last puts the
  // state back, so a region nested two deep that recovers on its own pass
  // clears what it set, and a top region's pass does not clear what a nested
  // one still says.
  const outages = new Set();

  if (served === undefined) {
    // Connect only once the tree carries its state: screens style themselves
    // per `[data-state]`, so a screen mounted before this paints with every
    // state-scoped rule inert — every region visible at once, links wearing
    // the user-agent underline — for as long as the awaited loads below take.
    mount.replaceChildren(screen);

  } else {
    // The witness: the template the document was rendered from, which this
    // one is or is not. One it is not is morphed to this one first, and each
    // row its lists hold, stamped from an older item, is morphed to this
    // template's as its region adopts it.
    const current = served.cas === cas;
    if (!current) await morphScreen(screen, markup, { slots: true });
    adoptTree(markup, screen, { rows: current, presentation: screenOpts.rowPresentation });
    // The words are this catalogue's, whichever the document was drawn with.
    if (breathe) {
      await setupTurn();
      opts.signal?.throwIfAborted();
    }
    localize(screen);
  }

  if (breathe) {
    await setupTurn();
    opts.signal?.throwIfAborted();
  }

  // Keyed by the module's app-relative path, the one spelling every loader
  // and pronto's lint read.
  const endowmentsMap = cfg.endowments ?? {};
  if (opts.seeded) {
    if (store.waitSeed) store.waitSeed(opts.seeded);
    else if (opts.handlers === false) await opts.seeded;
  }
  const [handlers, loadedAdapters, renderers] = opts.handlers === false
    ? [new Map(), null, {}]
    : await withSignal(Promise.all([
      loadHandlers(markup, appBase, route, endowmentsMap, document),
      loadAdapters(markup, appBase, route, endowmentsMap, document),
      loadRenderers(markup, appBase, route, endowmentsMap, document),
      ...(store.waitSeed ? [] : [opts.seeded]),
    ]), opts.signal);
  opts.signal?.throwIfAborted();
  adapters = loadedAdapters;

  const units = opts.units ?? {};
  const resolveUnit = (name) => {
    const unit = units[name];
    if (unit === undefined) throw new Error(`no vendored unit for data-hatch="${name}"`);
    if (unit.ports === undefined) throw new Error(`vendored unit "${name}" declares no ports`);
    return unit;
  };
  // Every hatch name resolves before a region hydrates, item templates
  // included. Left to its mount, an undeclared unit would throw inside a
  // region's refresh, where the dead-gateway path catches it: the screen would
  // report a network error and retry a wiring mistake every two seconds.
  for (const scope of withTemplates(markup)) {
    for (const el of rendererElements(scope, "[data-hatch]")) resolveUnit(el.dataset.hatch);
  }
  // A kinetic child's actor, resolved as a hatch's unit is and for the same
  // reason. Its props are a row's, so it sits in a slot, never an item.
  const kinetics = opts.kinetic ?? {};
  const resolveKinetic = (el) => {
    const name = el.dataset.kinetic;
    const decl = kinetics[name];
    if (decl === undefined) throw new ProgramError(`no kinetic actor for data-kinetic="${name}"`);
    if (el.closest("template") !== null) throw new ProgramError(`data-kinetic="${name}" sits in an item template; a race takes one row`);
    if (el.closest("[data-live]") === null) throw new ProgramError(`data-kinetic="${name}" sits outside every [data-live]; its props and its events are a row's`);
    const unit = units[decl.presenter];
    if (unit === undefined) throw new ProgramError(`kinetic actor ${name} names presenter ${decl.presenter}, which no vendored unit declares`);
    return { name, decl, unit };
  };
  for (const scope of withTemplates(markup)) {
    for (const el of rendererElements(scope, "[data-kinetic]")) resolveKinetic(el);
  }

  // Named templates are screen-scoped, collected once here. A region inside a
  // named template may reference the very template it sits in — recursion,
  // terminating through data when a leaf's child read returns no rows.
  // Every data-template resolves before a region hydrates, for the same
  // reason every hatch name does: inside a refresh the dead-gateway path
  // would dress the wiring mistake as a network error and retry it forever.
  const templatesOf = (root) => {
    const named = new Map();
    for (const scope of withTemplates(root)) {
      for (const t of rendererElements(scope, "template[data-item][data-name]")) {
        const name = t.getAttribute("data-name");
        if (named.has(name)) throw new Error(`two templates declare data-name="${name}"`);
        named.set(name, t);
      }
    }
    for (const scope of withTemplates(root)) {
      for (const el of rendererElements(scope, "[data-template]")) {
        const name = el.getAttribute("data-template");
        if (!named.has(name)) throw new Error(`no template declares data-name="${name}"`);
      }
    }
    return named;
  };
  let namedTemplates = templatesOf(markup);
  // Drafts return after adoption checks the template's structure, before
  // a pending read lets the reader edit the replacement controls.
  let preserveMorph;
  const resolveTemplate = (name) => {
    const t = namedTemplates.get(name);
    if (t === undefined) throw new Error(`no template declares data-name="${name}"`);
    return t;
  };

  // data-hatch="<unit>" mounts a vendored unit here; data-prop-* carry its
  // props, already resolved against the row by bindAttributes, so a hatch in a
  // region re-synchronises with its row for free. This dispatcher never learns
  // what a unit is: it hands over the props it finds and mounts what the
  // app declared.
  function bindHatches(scope, ctx) {
    const targets = scope.matches?.("[data-hatch]") ? [scope] : [];
    targets.push(...rendererElements(scope, "[data-hatch]"));
    for (const el of targets) {
      if (!ownedBy(el, scope)) continue;
      // Same reason the fixture adapter keeps img src inert: a storyboard frame
      // would otherwise fetch every provider's embed, once per screen × state.
      if (ctx.inert) continue;
      const props = {};
      for (const [key, value] of Object.entries(el.dataset)) {
        if (key.startsWith("prop") && key.length > 4) props[key[4].toLowerCase() + key.slice(5)] = value;
      }
      // A caller that cannot give a unit its boundary says so rather than
      // being handed a fiction: the machine walker mounts screens in linkedom,
      // where neither a Worker nor a frame exists. The name still resolves
      // above, so an undeclared unit is still the wiring mistake it was; only
      // the mount is declined.
      if (opts.mountUnits === false) continue;
      if (el._prontoHatch === undefined) {
        const name = el.dataset.hatch;
        const unit = resolveUnit(name);
        // The ports, held at the mount, as ProgramErrors so the refresh's
        // outage guard rethrows them rather than retrying the markup. The
        // read port: the props are the nearest region's row, so that table is
        // what the unit is handed, and only a table its ports read may be; a
        // mount outside every region is fed no row. The raises port: a
        // data-on-* on the host is the chart listening for the unit's event,
        // and a name the unit does not raise would be listened for forever.
        const fed = el.closest("[data-live]")?.dataset.live;
        if (fed !== undefined && !unit.ports.reads.includes(fed)) {
          throw new ProgramError(`data-hatch="${name}" is fed the row of "${fed}", which its ports do not read`);
        }
        for (const key of Object.keys(el.dataset)) {
          if (!/^on[A-Z]/.test(key)) continue;
          const handled = key.slice(2).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).slice(1);
          if (!Object.hasOwn(unit.ports.raises, handled)) {
            throw new ProgramError(`data-hatch="${name}" handles "${handled}", which its ports do not raise`);
          }
        }
        el._prontoHatch = mountHatch(el, {
          unit,
          src: unit.self ? selfSrc(name) : unit.subdomain ? subdomainSrc(unit.subdomain, unit.src, appBase) : new URL(unit.src, appBase).href,
          store,
          // A unit's named event becomes a real DOM event on the mount, so the
          // ordinary data-on-* path carries it the rest of the way: bind
          // attaches the listener, bind builds the event, step runs the reduce
          // with the region's whole world. Nothing here reaches for a handler,
          // which is what makes the mount order-immune — bindHatches runs
          // before wireEvents in the list branch, and a message never arrives
          // in the same task as the mount.
          // Not bubbling: only a data-on-* on the hatch host itself means this
          // unit, and an ancestor region declaring the same name means its own
          // affordance.
          // A unit names its own event, so two things bound it. It must be a
          // name the host DECLARED, and it must not be one a reader can
          // produce — a host carrying both a data-hatch and a data-on-click
          // would otherwise let the unit forge a click the reduce cannot tell
          // from the hand's. Declaration alone is not that guarantee.
          onEvent: (event) => {
            // Every native gesture is an IDL handler property on the element;
            // a unit's own vocabulary is not, so this asks the DOM rather than
            // carrying a list that would go stale.
            if (`on${event.name}` in el) return;
            // Camel-cased the way the DOM cases it, or a hyphenated name
            // builds a key `dataset` does not hold and the event is dropped
            // where the wiring reads correct.
            const declared = `on${event.name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
            if (el.dataset[declared.replace(/^on(.)/, (_, c) => `on${c.toUpperCase()}`)] === undefined) return;
            el.dispatchEvent(new document.defaultView.CustomEvent(event.name, {
              bubbles: false,
              detail: event.detail,
            }));
          },
        });
        cleanups.push(() => el._prontoHatch.destroy());
      }
      el._prontoHatch.update(props);
    }
  }

  // Each kinetic mount's handle, which hears the screen put away and returned.
  const races = new Map();
  // The visit each region last bound a row in. A race returns once every region
  // around it has read in this one: its own row decides its props, and an outer
  // row which row that is. No region's return waits for a nested one's.
  const boundIn = new WeakMap();
  const returnRaces = () => {
    if (held !== "shown") return;
    for (const [el, race] of races) {
      if (!screen.contains(el)) continue;
      let around = el.closest("[data-live]");
      while (around && boundIn.get(around) === visitEpoch) around = around.parentElement.closest("[data-live]");
      if (!around) race.resume();
    }
  };
  // data-kinetic="<actor>" hosts the actor's race here (kinetic-mount.js),
  // fed the slot's data-prop-* as hatches are; a [data-kinetic-controls] of
  // the same name gets the host's own time-travel controls.
  function bindKinetics(scope, ctx) {
    for (const el of rendererElements(scope, "[data-kinetic]")) {
      if (!ownedBy(el, scope) || ctx.inert || opts.mountUnits === false) continue;
      const props = {};
      for (const [key, value] of Object.entries(el.dataset)) {
        if (key.startsWith("prop") && key.length > 4) props[key[4].toLowerCase() + key.slice(5)] = value;
      }
      if (el._prontoKinetic === undefined) {
        const { name, decl, unit } = resolveKinetic(el);
        // The race loads off the first paint's path: its graphs, its mappers
        // and its sound seat arrive with the mount. Props wait for it.
        const presenter = mountHatch(el, { unit, src: new URL(unit.src, appBase).href });
        let child = null;
        let pending = null;
        let stopped = false;
        let away = held !== "shown";
        const handle = {
          ready: import("./kinetic-mount.js").then(({ loadKinetic }) => loadKinetic(el, { name, decl, presenter, appBase, iceServers: opts.iceServers })).then((loaded) => {
            if (stopped) return loaded.destroy();
            child = loaded;
            if (away) child.suspend();
            if (pending !== null) child.update(pending);
            const controls = screen.querySelector(`[data-kinetic-controls="${name}"]`);
            if (controls !== null) cleanups.push(child.host.mountControls(controls));
          }),
          get host() {
            return child?.host;
          },
          whenDrawn: (target, signal) => child.whenDrawn(target, signal),
          whenTick: (target, signal) => child.whenTick(target, signal),
          get frames() {
            return child?.frames ?? 0;
          },
          get events() {
            return child?.events ?? [];
          },
          update(next) {
            if (child === null) pending = next;
            else child.update(next);
          },
          suspend() {
            away = true;
            child?.suspend();
          },
          resume() {
            away = false;
            child?.resume();
          },
          destroy() {
            stopped = true;
            if (child !== null) child.destroy();
            else presenter.destroy();
          },
        };
        el._prontoKinetic = handle;
        races.set(el, handle);
        cleanups.push(() => handle.destroy());
      }
      el._prontoKinetic.update(props);
    }
  }

  // APG's own set for moving through a list, and nothing else: a binding that
  // could name any key would be a handler with a keyboard attached.
  const ROVING_KEYS = new Set(["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"]);
  // The one modifier a walk through a list asks for, and APG asks for it by
  // name: in a grid, Home and End move within a row and CTRL+Home and Ctrl+End
  // move to the whole grid's ends. Closed at one, because a binding admitting
  // any modifier would be the handler with a keyboard the set above refuses —
  // and Meta is absent deliberately, since a chord a reader presses from
  // anywhere is not a binding on an element but an event source this terminal
  // does not have.
  const KEY_MODIFIER = "Ctrl+";
  /** A binding's key as the DOM spells it: the modifier, then APG's own name. */
  const keyOfEvent = (e) => `${e.ctrlKey ? KEY_MODIFIER : ""}${e.key}`;

  /** Whether one key of a bound map named a target that varies with the row.
   * The binder consumed the placeholders, so the question is asked of the
   * template it stashed rather than of the value now standing. */
  const interpolates = (el, attr, key) => {
    const template = el._prontoAttrs?.[attr];
    if (template === undefined) return false;
    const declared = JSON.parse(template)[key];
    return typeof declared === "string" && PLACEHOLDER.test(declared);
  };

  // data-key='{"<key>": "<form id>"}' submits a form on a key, the way a form
  // with no submit button submits on change. The id interpolates, so the map is
  // read at event time; the keys are literals, so they are checked once.
  /** Every key binding at or under `scope` that no deeper region owns,
   * named by id and wired once per element. */
  function wireKeysIn(scope) {
    wireKeysOn(scope);
    for (const el of rendererElements(scope, "[data-key]")) if (ownedBy(el, scope)) wireKeys(el);
  }
  /** The element's own bindings, and none of its descendants'. */
  function wireKeysOn(el) {
    if (el.dataset?.key !== undefined) wireKeys(el);
  }

  function wireKeys(el) {
    if (el._prontoKeys) return;
    let keys;
    try {
      keys = JSON.parse(el.dataset.key);
    } catch {
      throw new KeyBindingError(`data-key is not JSON: ${el.dataset.key}`);
    }
    if (keys === null || typeof keys !== "object" || Array.isArray(keys)) {
      throw new KeyBindingError(`data-key is ${el.dataset.key}, not an object of key to form id`);
    }
    for (const key of Object.keys(keys)) {
      const bare = key.startsWith(KEY_MODIFIER) ? key.slice(KEY_MODIFIER.length) : key;
      if (!ROVING_KEYS.has(bare)) {
        throw new KeyBindingError(
          `data-key names "${key}", which is not one of ${[...ROVING_KEYS].join(", ")}, ` +
            `nor one of those under "${KEY_MODIFIER}"`,
        );
      }
    }
    // Only after the declaration is known good: a listener attached to a
    // refused binding would swallow the key, and the flag would keep the
    // second pass from ever reporting it.
    el._prontoKeys = true;
    el.addEventListener("keydown", (e) => {
      const name = JSON.parse(el.dataset.key)[keyOfEvent(e)];
      if (name === undefined) return;
      const form = document.getElementById(name);
      // A miss means two different things, and only the declaration tells them
      // apart. A LITERAL id naming nothing is the markup naming a form that is
      // not there. An INTERPOLATED one is a set that is empty right now — a
      // filter matching no rows renders no forms — which is an ordinary state a
      // reader reaches by typing, not a broken program. The empty set keeps the
      // key uncancelled, so the arrow does what an arrow does when there is no
      // list to walk.
      if (form === null) {
        if (interpolates(el, "data-key", keyOfEvent(e))) return;
        throw new KeyBindingError(`data-key names "${name}", which is no element on the screen`);
      }
      // The tag, not a duck-type: the declaration names a form, and every
      // element answers requestSubmit in one runtime or another.
      if (form.localName !== "form") {
        throw new KeyBindingError(`data-key names "${name}", which is a <${form.localName}> and not a form`);
      }
      e.preventDefault();
      form.requestSubmit();
    });
  }

  function wireImageFile(form, picker) {
    const preview = form.querySelector("[data-file-preview]");
    const remove = form.querySelector("[data-file-remove]");
    const error = form.querySelector("[data-file-error]");
    let encoded = "";
    let revision = 0;
    function clear() {
      revision++;
      encoded = "";
      preview.removeAttribute("src");
      preview.hidden = true;
      remove.hidden = true;
      error.hidden = true;
      picker.setCustomValidity("");
    }
    picker.addEventListener("change", async () => {
      clear();
      const current = revision;
      const file = picker.files[0];
      if (!file) return;
      remove.hidden = false;
      picker.setCustomValidity(picker.dataset.pending);
      try {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 16 * 1024 * 1024) throw new Error("unsupported image");
        const bitmap = await createImageBitmap(file);
        let url;
        try {
          const canvas = form.ownerDocument.createElement("canvas");
          const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          url = canvas.toDataURL("image/jpeg", 0.86);
          if (url.length > 1048576) url = canvas.toDataURL("image/jpeg", 0.60);
          if (!url.startsWith("data:image/jpeg;base64,") || url.length > 1048576) throw new Error("encoded image too large");
        } finally { bitmap.close(); }
        if (current !== revision) return;
        encoded = url;
        preview.src = url;
        preview.hidden = false;
        picker.setCustomValidity("");
      } catch {
        if (current !== revision) return;
        error.hidden = false;
        picker.setCustomValidity(error.textContent);
      }
    });
    remove.addEventListener("click", () => {
      picker.value = "";
      clear();
      picker.dispatchEvent(new form.ownerDocument.defaultView.Event("input", { bubbles: true }));
      const trigger = [...form.querySelectorAll("button[data-file-choose]")].find(button => button.dataset.fileChoose === picker.name);
      (trigger ?? picker).focus();
    });
    form.addEventListener("reset", event => queueMicrotask(() => {
      if (event.defaultPrevented) return;
      clear();
      form.closest("[popover]")?.hidePopover();
    }));
    return () => encoded;
  }

  function wireInlineFiles(form, picker) {
    const list = form.querySelector("[data-file-list]");
    const doc = form.ownerDocument;
    let files = [];
    function render(error = "") {
      list.replaceChildren();
      for (const file of files) {
        const remove = doc.createElement("button");
        remove.type = "button";
        remove.textContent = file.name + " ×";
        remove.setAttribute("aria-label", "Remove " + file.name);
        remove.addEventListener("click", () => {
          files = files.filter(f => f !== file);
          render();
          picker.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
        });
        list.append(remove);
      }
      if (error) list.append(error);
    }
    function add(incoming) {
      const next = files.concat(incoming);
      if (next.length > 4 || next.some(f => !f.size || f.name.length > 160 || /[\x00-\x1f\x7f]/.test(f.name)) ||
        next.reduce((sum, f) => sum + f.size, 0) > 2097152) {
        render("Nothing added. Choose up to 4 nonempty files, 2 MiB total, with names up to 160 characters.");
        return;
      }
      files = next;
      render();
    }
    picker.addEventListener("change", () => {
      add([...picker.files]);
      picker.value = "";
    });
    form.addEventListener("dragover", e => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      form.dataset.dragging = "";
    });
    form.addEventListener("dragleave", e => {
      if (!form.contains(e.relatedTarget)) delete form.dataset.dragging;
    });
    form.addEventListener("drop", e => {
      delete form.dataset.dragging;
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      add([...e.dataTransfer.files]);
      picker.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
    });
    form.addEventListener("reset", e => queueMicrotask(() => {
      if (e.defaultPrevented) return;
      files = [];
      render();
    }));
    return async () => files.length ? JSON.stringify(await Promise.all(files.map(async file => ({
      name: file.name, data: new Uint8Array(await file.arrayBuffer()).toBase64(),
    })))) : "";
  }

  function wireForm(form, rowId, getCtx = () => ({ params, row: {} }), region) {
    // Once per form, and everything it acts on is read at the gesture: what
    // it declares, which a newer template may change, and the row and region
    // of whoever wired it last, which a region hydrated again in place is.
    form._prontoWiring = { rowId, getCtx, region };
    if (form._prontoForm) {
      if (!region) readyForm(form);
      return;
    }
    form._prontoForm = true;
    form.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
      const field = event.target;
      if (!field.matches('textarea[enterkeyhint="send"]') || field.form !== form || field.readOnly) return;
      const send = form.querySelector('button[type="submit"]');
      if (!send || !send.checkVisibility({ visibilityProperty: true })) return;
      event.preventDefault();
      if (!event.repeat && field.value.trim() && !form.hasAttribute("data-submitting")) send.click();
    });
    const wiring = () => form._prontoWiring;
    const inline = form.querySelector('input[type="file"][data-upload="inline"]');
    const inlineFiles = inline && wireInlineFiles(form, inline);
    const picker = form.querySelector("input[data-image-file]");
    const image = picker && wireImageFile(form, picker);
    for (const trigger of rendererElements(form, "button[data-file-choose]")) {
      const files = [...rendererElements(form, 'input[type="file"][name]')].filter(input =>
        input.getAttribute("name") === trigger.dataset.fileChoose && !input.hasAttribute("form") &&
        input.closest("form") === form && (input === picker || input.hasAttribute("data-upload"))
      );
      if (files.length !== 1 || !trigger.matches('button[type="button"]') || trigger.hasAttribute("form") || trigger.closest("form") !== form) {
        throw Error("data-file-choose must name an upload input in the same form");
      }
      const [file] = files;
      trigger.addEventListener("click", event => {
        if (event.isTrusted && !event.defaultPrevented && !file.disabled && file.form === form && trigger.form === form) file.click();
      });
    }
    // The shell owns validation so the storyboard's validation-error state is
    // observable; native tooltips would swallow the submit instead.
    form.noValidate = true;
    // Native reset reaches the form, not its descendant state machines.
    // Forward it after cancellation is decided so drafts reset with controls.
    form.addEventListener("reset", (event) => {
      queueMicrotask(() => {
        if (event.defaultPrevented) return;
        for (const region of rendererElements(form, "[data-machine]")) {
          region.dispatchEvent(new form.ownerDocument.defaultView.Event("reset"));
        }
      });
    });
    // Store resolution can lag the submit (acceptance window); a reset landing
    // then must not wipe input the user has typed since — rapid list entry
    // (add-line, capture) would lose every second entry.
    let edits = 0;
    const values = async () => {
      const ctx = wiring().getCtx();
      const entity = form.dataset.entity;
      const isTypedColumn = (name) => {
        const type = cfg.schema?.[entity]?.fields?.find((f) => f.name === name)?.type;
        return type !== undefined && type !== "string" && type !== "text";
      };
      const out = {};
      for (const input of rendererElements(form, "[name]")) {
        const adapter = adapterOf(input, screenCtx);
        if (input.type === "radio") {
          // A radio group shares one name; only the checked member speaks
          // (iterating all would leave the last radio's value).
          if (input.checked) out[input.name] = input.value === "" && isTypedColumn(input.name) ? null : input.value;
        } else if (input === picker) {
          if (image()) out[input.name] = image();
        } else if (input.hasAttribute("data-file-caption") && image?.() && !input.value.trim()) {
          out[input.name] = input.dataset.fileCaption;
        } else if (input.type === "checkbox") out[input.name] = input.checked;
        else if (SDK_VALUE_BINDINGS.get(input.localName) === "checked") out[input.name] = input.checked;
        else if (input === inline) {
          const payload = await inlineFiles();
          if (payload) out[input.name] = payload;
        } else if (input.type === "file" && input.dataset.upload !== undefined) {
          // The blob goes to the store's object bucket first; the mutation
          // carries only the resulting key under the input's name. An empty
          // optional file input contributes no value (required-ness was
          // already gated by checkValidity).
          const file = input.files?.[0];
          if (!file) continue;
          // The key is a URL path segment, and a name's suffix is the
          // reader's text ("logo.png (1)"): only a short alphanumeric
          // extension survives into it. The bytes carry their own type.
          // It names the bytes (mecha's content-addressed blobs), so an
          // effect may send them on: their SHA-256, then a fresh id, so two
          // readers' identical files are each one's own claim.
          const dot = file.name.lastIndexOf(".");
          const suffix = dot > 0 ? file.name.slice(dot) : "";
          const ext = /^\.[A-Za-z0-9]{1,12}$/.test(suffix) ? suffix.toLowerCase() : ".bin";
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
          const sha = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
          const key = `${sha}-${mintUuid().replaceAll("-", "")}${ext}`;
          await store.upload(key, file);
          out[input.name] = key;
        } else if (input.type === "hidden" && input.dataset.value !== undefined) {
          out[input.name] = resolveHidden(input.dataset.value, ctx);
        } else if (adapter !== undefined) {
          // Read at the gesture, from the control the reader just typed in:
          // the inputs are both in hand, so there is nothing to materialise
          // and nothing to wait for. The modules and the zone are the screen's
          // — a form's own ctx carries the row it writes, and nothing else.
          out[input.name] = input.value === "" ? null : adapter.parse(input.value, { zone: screenCtx.timeZone, locale: localeOf(screenCtx) });
        } else {
          const raw = input.value;
          const value = raw === null || raw === undefined ? null : typeof raw === "string" ? raw.trim() : raw;
          out[input.name] = value === "" && isTypedColumn(input.name) ? null : value;
        }
      }
      return out;
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const entity = form.dataset.entity;
      const action = form.dataset.action;
      const invalid = form.querySelector(".invalid");
      const copy = copies.of(e.submitter);
      if (!form.checkValidity()) {
        copy?.fail();
        invalid?.removeAttribute("hidden");
        setState("validation-error");
        return;
      }
      invalid?.setAttribute("hidden", "");
      // navigate forms carry no data-entity: the navigation is the whole
      // effect and its feedback — no store call, no success state. The
      // terminal owns the stack, so the move is made through it.
      if (action === "navigate") {
        if (screenOpts.navigate === undefined) {
          throw new ProgramError("a navigate form needs the terminal's navigation; this screen was mounted without it");
        }
        // A form whose route has no address yet submits to nowhere, which is
        // not an error: the same row that empties a link empties this.
        const explicitLocale = Boolean(cfg.i18n && currentLocale === cfg.i18n.default && typeof location !== "undefined" && new URLSearchParams(location.search).has("lang"));
        const target = routeHref(cfg, form.dataset.route, formParams(form), currentLocale, { explicitLocale });
        if (target !== undefined) screenOpts.navigate(target);
        return;
      }
      // The terminal's measurement hears the action's name and the fields it
      // declares, never their values.
      form.dispatchEvent(new form.ownerDocument.defaultView.CustomEvent("pronto:action", {
        bubbles: true,
        detail: { screen: route.screen, action, fields: [...new Set([...form.querySelectorAll("[name]")].map((input) => input.name))], params },
      }));
      setState("form-submit");
      // form-submit is a SCREEN state, so a rule keyed on it alone dims every
      // submit button in view — favouriting a piece flashed its author's
      // Follow arm. This marks the one form actually in flight.
      form.dataset.submitting = "";
      const editsAtSubmit = edits;
      const overlay = form.getAttribute("method")?.toLowerCase() === "dialog" ? form.closest(ROW_OVERLAYS) : null;
      const overlayRow = overlay?._prontoHolder?.row()?.id;
      const typedAtSubmit = overlay?._prontoEdits;
      // Closes as its reader would, and answers whether this save did.
      const closeOverlay = async () => await overlay._prontoHolder?.open(overlayRow) === true && overlay._prontoEdits === typedAtSubmit &&
        overlay.dispatchEvent(new form.ownerDocument.defaultView.CustomEvent("openchange", { cancelable: true, detail: { value: false, reason: "close-press" } }));
      let closing;
      const reopenOverlay = async () => {
        if (await closing && form.isConnected && await overlay._prontoHolder?.open(overlayRow) !== undefined) await overlay._prontoHolder.write(true);
      };
      // A store refusal (e.g. a trigger's RAISE) earns words, not just a
      // state: the submitting form's .store-error paragraph is revealed.
      // Passed into the store too, because a refusal can outrun the
      // acceptance window (store resolves optimistically first) — the late
      // rejection must still reach this form, not just the console.
      // A 4xx (the client's NonRetriableError) is the server rejecting the
      // write, so it gets the validation treatment — only user input clears
      // validation-error. It must NOT ride network-error: the region recovery
      // path resets network-error on the next successful refresh, and the
      // refusal's own rollback triggers exactly such a refresh, which would
      // clobber the state within milliseconds.
      const refused = (err) => {
        copy?.fail();
        report(err);
        if (closing) track(reopenOverlay()).catch(failed);
        // With a mutation reduce mounted on the form's region, the refusal is
        // the reduce's event (see wireEvents' deliver) — the reduce writes the
        // words as a row, so the .store-error side channel stays untouched.
        const deliver = wiring().region?._prontoRefusal;
        if (deliver) {
          const id = action === "create" || form.dataset.filter !== undefined ? undefined : wiring().rowId();
          deliver(entity, id, err);
          // The reduce owns the words; the submit state is still this form's
          // to hand back, or a refused submit dims the screen forever.
          if (screen.dataset.state === "form-submit") setState(base);
          return;
        }
        form.querySelector(".store-error")?.removeAttribute("hidden");
        setState(err?.name === "NonRetriableError" ? "validation-error" : "network-error");
      };
      track((async () => {
        try {
          // A form's create mints the key the store now requires of every write:
          // retries are only idempotent because the key travels with each attempt.
          if (action === "create") {
            const row = await values();
            const created = createRow(entity, row, copy && (() => copy.id));
            if (copy && !Object.values(created).includes(copy.id)) {
              throw new ProgramError(`data-copy-from="${copy.from}" needs the "${entity}" key to be the press's, and this form gives its row another`);
            }
            await store.add(entity, [created], refused);
          }
          // Write the row for this natural key, existing or not. The form says
          // what the row should be; whether that is an insert or an update is the
          // store's question, answered against the collection.
          else if (action === "upsert") await store.upsertBy(entity, await values(), refused);
          else if (action === "update") {
            const changes = await values();
            // A derived row can edit another entity by naming its id explicitly.
            const key = changes.id ?? wiring().rowId();
            delete changes.id;
            await store.patch(entity, [{ key, changes }], refused);
          }
          else if (action === "delete" && form.dataset.filter !== undefined) {
            // Filter-scoped bulk delete: the filter, not the row context,
            // names the rows (SPEC #Form.filter).
            await store.dropWhere(entity, interpolateFilter(form.dataset.filter, wiring().getCtx()), refused);
          } else if (action === "delete") await store.drop(entity, [wiring().rowId()], refused);
          else throw new Error(`unknown action: ${action}`);
          dirty.add(entity);
          // Only a create is reset, ready for the next row. Any other form's
          // controls already show the row the write stated, and a reset would put
          // each back to its markup's default — an input to its placeholder, a
          // select whose value was bound to its first option — until the row's
          // refresh binds them again. So is one that submits on change.
          if (edits === editsAtSubmit && action === "create" && !submitsOnChange(form)) form.reset();
          if (edits === editsAtSubmit && (action !== "create" || submitsOnChange(form))) {
            for (const control of rendererElements(form, "[name]")) control._prontoDirty = false;
          }
          if (overlayRow !== undefined) (closing = track(closeOverlay())).catch(failed);
          setState("success");
          // A late refusal can land inside the flash window; only an
          // undisturbed success may hand back to the base state.
          rest(600, { kind: "flash" }).then(() => {
            if (screen.dataset.state === "success") setState(base);
          });
        } catch (err) {
          refused(err);
        } finally {
          delete form.dataset.submitting;
          // A password is sent once and kept by no control, whatever the
          // answer: a secret field's value (pronto's #Field.secret), which the
          // store seals before it leaves (data-sync.js), among them.
          for (const input of rendererElements(form, "input[type=password]")) input.value = "";
          for (const pw of rendererElements(form, "ui-password-input")) {
            pw._prontoWriting = true;
            try {
              pw.value = "";
              pw.visible = false;
            } finally {
              pw._prontoWriting = false;
            }
          }
        }
      })());
    });
    const noteEdit = (event) => {
      if (event.target?._prontoWriting || event.detail?.reason === "reset") return;
      edits++;
      for (let el = form.closest(ROW_OVERLAYS); el; el = el.parentElement?.closest(ROW_OVERLAYS)) el._prontoEdits = (el._prontoEdits ?? 0) + 1;
      if (["validation-error", "network-error"].includes(screen.dataset.state)) {
        form.querySelector(".invalid")?.setAttribute("hidden", "");
        form.querySelector(".store-error")?.setAttribute("hidden", "");
        setState(base);
      }
    };
    form.addEventListener("input", noteEdit);
    form.addEventListener("valuechange", noteEdit);
    form.addEventListener("checkedchange", noteEdit);
    // A form with no submit button (the toggle checkbox) submits on change.
    form.addEventListener("change", () => {
      if (submitsOnChange(form)) form.requestSubmit();
    });
    if (!region) readyForm(form);
  }

  // Stage-4's only handler event source: DOM drags become {type:"move",
  // fromId, toId} against {items: [{id, position}]} read from the region's
  // current rows in DOM order; the handler's {updates: [{op, id, row}]} apply as
  // ordinary update mutations. Handler failures surface as network-error,
  // never as a crashed screen.
  function wireDrag(region, items, getRows, reduce, deliver, apply) {
    for (const item of items) {
      // Item nodes outlive a refresh, so each is wired once — re-wiring would
      // stack another listener pair on every render. The drag's origin lives
      // on the region for the same reason: it must outlive any one wiring
      // pass, since dragstart and drop land on different nodes.
      if (item._prontoDrag) continue;
      item._prontoDrag = true;
      item.draggable = true;
      item.addEventListener("dragstart", (e) => {
        region._prontoDragFrom = item.dataset.id;
        e.dataTransfer?.setData("text/plain", item.dataset.id); // Firefox refuses payloadless drags
        // A screen cannot see which item is in the air any other way. The drag
        // image is a SNAPSHOT — `:-webkit-drag` styles that and never matches
        // the element left behind in the document — so a screen that draws the
        // item somewhere else (a board whose pieces are a layer above its
        // squares) has no way to let go of it for the duration without this.
        item.setAttribute("data-dragging", "");
      });
      item.addEventListener("dragend", () => item.removeAttribute("data-dragging"));
      item.addEventListener("dragover", (e) => e.preventDefault());
      item.addEventListener("drop", async (e) => {
        e.preventDefault();
        const fromId = region._prontoDragFrom;
        const toId = item.dataset.id;
        if (!fromId || fromId === toId) return;
        try {
          const state = { items: getRows().map((r) => ({ id: r.id, position: r.position })) };
          const result = await reduceWithFlags(reduce, { context: state, event: { type: "move", fromId, toId } });
          if (held === "stopped") return;
          await apply(result.updates ?? [], deliver);
        } catch (err) {
          report(err);
          setState("network-error");
        }
      });
    }
  }

  async function reduceWithFlags(reduce, input) {
    Object.defineProperty(input.context, "flags", { enumerable: true, get: () => store.flagSnapshot?.(true)?.values ?? {} });
    let result;
    try { result = reduce(input); }
    catch (error) {
      if (!(error instanceof ClientFlagsPending)) throw error;
      await store.waitForFlags(screenOpts.signal);
      if (held === "stopped") return;
      result = reduce(input);
    }
    if (typeof result?.then === "function") throw new Error(`handler for "${input.event.type}" returned a promise; a reduce returns its updates`);
    return result;
  }

  // Any DOM event the app declared, reduced against the region's rows. Same
  // contract as the drag above: {type, id, items} in, {updates} out. The
  // handler never receives a node or an Event — it is evaluated in a
  // compartment with nothing endowed, so it could not use one, and it stays
  // testable with no DOM. A region-level event (a tick) carries no id.
  // A chart's lifetime ends: nothing queued is taken, its waits are
  // cancelled, its observers stopped, and what it began comes back to nobody.
  const endChart = (region, field) => {
    const chart = region[`_prontoMachine_${field}_chart`];
    if (chart !== undefined) {
      for (const item of chart.queue.splice(0)) {
        item.receipt?.finish("canceled", "Machine detached");
        item.release?.();
        item.resolve?.(false);
      }
      for (const receipt of chart.receipts ?? []) receipt.finish("canceled", "Machine lifetime ended");
      for (const cancel of chart.cancels.splice(0)) cancel();
      chart.command = undefined;
      chart.epoch += 1;
      chart.timers += 1;
      chart.standing = undefined;
    }
    region[`_prontoMachine_${field}_invokes`]?.stop();
  };

  // `pass` is the region's word to its fold: whether it is `gone`, which of its
  // runs is the latest (`run`), and what it does when what the fold reads is
  // `lost`, and when it is `answered`.
  function wireEvents(region, items, getRows, handlers, ctx, pass) {
    const gesture = (run) => {
      let release;
      const paused = new Promise((resolve) => { release = resolve; });
      const running = (region._prontoGesture ?? Promise.resolve()).then(() => run(release));
      const seat = Promise.race([running, paused]);
      region._prontoGesture = seat.then(() => undefined, () => undefined);
      track(seat).catch(failed);
      return running;
    };
    // {updates, then}. The command goes in the return, which is the whole of
    // how a reduce continues: evaluated in a compartment with nothing endowed
    // it can neither write nor wait, so it names the next event and the
    // terminal delivers it — after the writes, and after any delay it asked
    // for. Keeping the command a VALUE is what makes the chain recordable; a
    // promise would put the continuation on a stack nobody can serialise.
    //
    // An update may name its collection. A reduce over one region's rows
    // routinely concludes about their parent — closing a trick is an update to
    // the round the plays belong to. Omitted, it is the region's own, which is
    // the drag's case.
    // What else the reduce reads. The region's rows are its subject, but a
    // conclusion about them routinely needs the rest of the screen's world:
    // whether a card may be played is a fact about the table, not about the
    // hand holding it. Declared on the region, so what a compartment can see
    // stays something a reader can find in the markup, and whole collections
    // rather than a second filter language — a reduce is code and can narrow
    // what it was given.
    const reads = (region.dataset.reads ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    // data-read-<name>="table?fragment": an auxiliary read in the one grammar
    // — filter parts and order= — landing in context.rows under <name>. It goes
    // to query in the same (order, {filter, order}) shape a region's own read
    // carries, so a read some region already subscribes is served by that
    // region's maintained view. Placeholders resolve against the region's own
    // context — the rule data-filter follows — at each step, so a surviving
    // node's read tracks its current row. Bare data-reads names stay
    // whole-table reads keyed by table name.
    const named = [...region.attributes]
      .filter((a) => a.name.startsWith("data-read-"))
      .map((a) => ({ name: a.name.slice("data-read-".length), ...parseReadSpec(a.value) }));
    const sortByPk = (table, rows) => {
      if (!Array.isArray(rows) || rows.length <= 1) return rows;
      const fields = cfg.schema?.[table]?.fields ?? [];
      const pks = fields.filter((f) => f.pk).map((f) => f.name);
      const cols = pks.length > 0 ? pks : [cfg.keys?.[table] ?? "id"];
      const order = cols.map((col) => `${col}.asc`).join(",");
      return [...rows].sort(compareBy(order, store.orderOf?.(table)));
    };
    // A reduce acts on what it is given, once, and holds no subscription that
    // would correct a stale answer: its reads are current.
    const worldOf = async () => {
      const entries = await Promise.all([
        ...reads.map(async (table) => [table, sortByPk(table, await store.query(table, null, { current: true }))]),
        ...named.map(async (r) => {
          const opts = { current: true };
          if (r.filter !== undefined) opts.filter = interpolateFilter(r.filter, ctx);
          if (r.order !== undefined) opts.order = r.order;
          holdNamedRead(r, opts);
          const rows = await store.query(r.table, r.order ?? null, opts);
          return [r.name, r.order === undefined ? sortByPk(r.table, rows) : rows];
        }),
      ]);
      return Object.fromEntries(entries);
    };

    // Looked up as it is called, so a release's handler takes the region's next wake.
    const rowsName = region.dataset.onMutation;
    const mutationOutputs = parseMutationWrites(region.getAttribute("data-mutation-writes"));
    let rowsReduce = rowsName && handlers.get(rowsName);
    if (rowsReduce) {
      rowsReduce = lateReduce(handlers, rowsName);
    }
    // Assigned by the machine block below when the machine declares "refused";
    // a refusal is then the machine's onError before it is anything else.
    const machineRefused = [];
    const machineAck = [];

    // A refusal is an event, not a callback. A write settles twice — accepted
    // optimistically, then confirmed or withdrawn — so the withdrawal cannot
    // be a return value: the value is already on screen. With a mutation
    // reduce mounted it arrives there as {type: "refused", entity, id?, kind,
    // validation?} and the reduce renders it like any other conclusion;
    // without one the terminal's default applies, the same states a form's
    // refusal sets.
    // `kind` tells the server's no ("refused" — NonRetriableError, the
    // optimistic row already rolled back) from a transport or program failure
    // ("failed").
    // The validation that said no: the store seat stamps it on the error; the
    // server's travels in PostgREST's message, `validation <table>.<name>` —
    // matched unanchored, because that message sits inside a JSON body. Read
    // only on a refusal: a program error carrying a validation's name (its
    // module 404s, its predicate answers no boolean) shares the same prefix
    // and named nothing that said no.
    const validationOf = (err) =>
      // A table name is whatever the schema calls it, so only the validation
      // half of the pair is constrained; the table half stops at the dot.
      err?.validation ?? /validation ([^\s.]+)\.([a-z][a-z0-9-]*)/.exec(err?.message ?? "")?.[2];
    const refusal = (entity, id, err) => {
      const fired = { type: "refused", entity, kind: err?.name === "NonRetriableError" ? "refused" : "failed" };
      if (id !== undefined) fired.id = id;
      if (fired.kind === "refused") {
        const validation = validationOf(err);
        if (validation !== undefined) fired.validation = validation;
      }
      return fired;
    };
    const deliver = (entity, id, err) => {
      report(err);
      region._prontoOutbox?.withdraw(entity);
      const fired = refusal(entity, id, err);
      if (machineRefused.length > 0) {
        for (const hear of machineRefused) hear(fired);
        return;
      }
      if (rowsReduce) {
        step(rowsReduce, fired, 0).catch((e) => {
          report(e);
          setState("network-error");
        });
        return;
      }
      setState(fired.kind === "refused" ? "validation-error" : "network-error");
    };
    region._prontoRefusal = rowsReduce ? deliver : undefined;

    const STEPS = 8;
    // Every write a reduce states, in the order it stated them. The shapes and
    // what they mean are GUIDE.md's; what matters here is why they are
    // safe. A put states the row for a key derived from what the row
    // identifies — the same conclusion reached twice is the same row, which is
    // what lets a reduce be woken more than once. A delete is what makes
    // "recompute absolutely, write differentially" total: without it a fold can
    // grow its set and never shrink it.
    //
    // Consecutive updates of the same op against the same collection go down as
    // one call. Applied one at a time each costs the whole table, so a fold
    // stating a thousand rows would be quadratic in the table's size.
    const OPS = new Set(["put", "patch", "delete"]);
    const SHAPES = '{op: "put", id, row}, {op: "patch", id, row} or {op: "delete", id}';
    const opOf = (u) => {
      // Naming the op is what keeps a fold from saying one thing and meaning
      // another: a patch that happens to carry a row would be a put by
      // accident, and silence is how that ships.
      if (!OPS.has(u.op)) {
        throw new Error(`an update states op: ${[...OPS].join(" | ")}, not ${JSON.stringify(u.op)} — ${SHAPES}`);
      }
      if (u.ifTxid !== undefined && (u.op !== "patch" || typeof u.ifTxid !== "string" || !/^[1-9][0-9]*$/.test(u.ifTxid) || BigInt(u.ifTxid) > 9223372036854775807n)) throw new Error("ifTxid requires a patch and a positive int64 decimal string");
      if (u.id === undefined) throw new Error(`a ${u.op} names no id — ${SHAPES}`);
      if (u.op !== "delete" && u.row === undefined) throw new Error(`a ${u.op} carries no row — ${SHAPES}`);
      if (u.absent !== undefined && u.op !== "put") throw new Error(`absent columns fill a put's insert, not a ${u.op}`);
      return u.op;
    };
    /** Answers false when a refusal ended the batch, so a caller knows the
     * shared writes after it were never made: they concluded from a premise the
     * store has withdrawn. Answered rather than held, because a click and a drag
     * can be inside this at once and a flag between them is one they would
     * share. */
    const submitMutation = async (promise, active) => {
      if (!active) return await promise;
      mutationWrites.add(promise);
      try { return await promise; } finally { mutationWrites.delete(promise); }
    };
    // `applied` is told when the store holds the rows in its own collection,
    // before it has accepted them (see data-sync's write).
    const applyUpdates = async (updates, deliver, active, applied) => {
      // Every update is classified before any is written. A refusal mid-batch
      // is a fact about the world; a malformed update is the fold's own bug,
      // and finding it after half the batch has landed is worse than not
      // writing at all.
      const ops = updates.map(opOf);
      const entityOf = (u) => u.entity ?? region.dataset.live;
      // A tab's or a device's rows wait for no server: held behind a shared
      // write, they land up to its acceptance window late, over what the
      // person did since.
      const local = (u) => ["tab", "device"].includes(cfg.schema?.[entityOf(u)]?.durability);
      const order = updates.map((_, i) => i);
      const queue = [...order.filter((i) => local(updates[i])), ...order.filter((i) => !local(updates[i]))];
      let refusedAt = Infinity;
      let next = 0;
      while (next < queue.length) {
        if (active && !active()) return false;
        const at = queue[next++];
        if (at > refusedAt) continue;
        const u = updates[at];
        const entity = entityOf(u);
        const op = ops[at];
        const id = u.id;
        const run = [u];
        while (queue[next] === at + run.length && ops[queue[next]] === op && entityOf(updates[queue[next]]) === entity) run.push(updates[queue[next++]]);
        try {
          if (op === "put") {
            await submitMutation(store.write(entity, run.map((x) => ({ key: x.id, row: x.row, ...(x.absent === undefined ? {} : { absent: x.absent }) })), (err) => deliver(entity, id, err), applied), active);
          } else if (op === "delete") {
            await submitMutation(store.drop(entity, run.map((x) => x.id), (err) => deliver(entity, id, err), { reconcile: true }), active);
          } else {
            await submitMutation(store.patch(
              entity,
              run.map((x) => ({ key: x.id, changes: x.row, ...(x.ifTxid === undefined ? {} : { ifTxid: x.ifTxid }) })),
              (err) => deliver(entity, id, err),
            ), active);
          }
        } catch (err) {
          // A fast refusal (rejected inside the store's acceptance window) is
          // the same fact as a late one and takes the same path. Anything else
          // is the caller's to report.
          if (err?.name !== "NonRetriableError") throw err;
          deliver(entity, id, err);
          refusedAt = at;
          continue;
        }
        dirty.add(entity);
      }
      return refusedAt === Infinity;
    };

    // `acknowledge` hears each effect's acknowledgement; by default every
    // chart on the region that draws `sync_ack` does.
    const applyEffects = async (effects, deliver, active, acknowledge) => {
      for (const eff of effects) {
        if (active && !active()) return false;
        if (eff.op === "identity") {
          if (!screenOpts.identity) throw new Error("identity needs the terminal's authentication");
          let error;
          try {
            await screenOpts.identity(eff.stepup ?? { recovery: eff.recovery });
          } catch (failure) {
            if (![401, 403, 409].includes(failure?.status) && !["NotAllowedError", "AbortError"].includes(failure?.name)) throw failure;
            error = failure;
          }
          if (active && !active()) return false;
          const answer = { type: error ? "refused" : "identified", token: eff.token };
          if (acknowledge) acknowledge(answer);
          else for (const hear of machineAck) hear(answer);
          if (error) return false;
          continue;
        }
        const entity = eff.entity ?? region.dataset.live;
        const id = eff.values?.id;
        if (!["upsert", "create", "update", "delete"].includes(eff.op)) {
          throw new Error(`unknown effect op: ${eff.op}`);
        }
        const upsertFn = eff.op === "upsert" ? store.upsertBy ?? store.upsert : undefined;
        if (eff.op === "upsert" && typeof upsertFn !== "function") {
          throw new Error("store has no upsertBy or upsert");
        }
        const method = eff.op === "create" ? "add" : eff.op === "update" ? "patch" :
          eff.op === "delete" ? (eff.filter === undefined ? "drop" : "dropWhere") : undefined;
        if (method !== undefined && typeof store[method] !== "function") {
          throw new Error(`store has no ${method}`);
        }
        let refused = false;
        const wrappedRefused = (err) => {
          refused = true;
          deliver(entity, id, err);
        };
        try {
          const row = eff.op === "create" ? createRow(entity, eff.values) : eff.values;
          if (eff.op === "upsert") {
            await submitMutation(upsertFn.call(store, entity, eff.values, wrappedRefused), active);
          } else if (eff.op === "create") {
            await submitMutation(store.add(entity, [row], wrappedRefused), active);
          } else if (eff.op === "update") {
            await submitMutation(store.patch(entity, [{ key: id, changes: eff.values }], wrappedRefused), active);
          } else if (eff.op === "delete") {
            if (eff.filter !== undefined) {
              await submitMutation(store.dropWhere(entity, eff.filter, wrappedRefused), active);
            } else {
              await submitMutation(store.drop(entity, [id], wrappedRefused), active);
            }
          }
        } catch (err) {
          if (!refused) deliver(entity, id, err);
          return false;
        }
        if (refused) return false;
        dirty.add(entity);
        if (!active || active()) {
          const ackEvent = { type: "sync_ack", entity, token: eff.token };
          if (acknowledge !== undefined) acknowledge(ackEvent);
          else for (const hear of machineAck) hear(ackEvent);
        }
      }
      return true;
    };

    const step = async (reduce, event, depth, pause, seat, automatic = event.type === "mutation", world = undefined) => {
      if (held === "stopped") return;
      event = stamped(event);
      const next = await track((async () => {
        if (held === "stopped") return;
        checkSettlement(region);
        const rows = world ?? await worldOf();
        const items = getRows();
        if (automatic && !mutationActive()) return;
        if (event.type === "mutation" && seat) {
          event = { ...event, visit: seat.visitEpoch !== visitEpoch };
          seat.visitEpoch = visitEpoch;
        }
        const result = await reduceWithFlags(reduce, { context: { items, rows, params: { ...ctx.params }, locale: currentLocale, get timeZone() { return ctx.timeZone; }, ssr: opts.mountUnits === false }, event });
        if (held === "stopped") return;
        if (automatic || reduce === rowsReduce) assertMutationWrites(result, mutationOutputs, region.dataset.live);
        if (!await applyUpdates(result?.updates ?? [], deliver, automatic ? mutationActive : undefined)) return;
        if (result?.effects && result.effects.length > 0) {
          if (!await applyEffects(result.effects, deliver, automatic ? mutationActive : undefined)) return;
        }
        if (automatic && seat) {
          for (const update of [...(result?.updates ?? []), ...(result?.effects ?? [])]) {
            const entity = update.entity ?? region.dataset.live;
            if (entity === region.dataset.live || reads.includes(entity) || named.some((read) => read.table === entity)) seat.refresh = true;
          }
        }
        if (result?.then?.type && depth + 1 >= STEPS) {
          throw new Error(`handler chain did not settle in ${STEPS} steps at "${result.then.type}"`);
        }
        return result?.then;
      })());
      if (!next?.type) return;
      if (next.delay > 0) {
        pause?.();
        await rest(next.delay / TEMPO, { kind: "then", type: next.type });
        // What a delay hands to the future is no part of what the screen waits for: begun before
        // the screen is on show, settle would track its writes and keep the screen hidden.
        await screenOpts.presented;
      }
      const carried = { type: next.type };
      // A draw the reduce asked for. It has no randomness of its own — the
      // compartment endows nothing — so it says it wants one and is called
      // again with it, the same way it says it wants to wait. The terminal
      // owning the draw is also what lets a screen be replayed: with ?seed= it
      // draws from that instead, and the same run comes back.
      if (next.seed === true || next.uuid === true) {
        const actor = actorOf.get(reduce);
        if (actor === undefined) throw new Error(`a draw asked for by a reduce no name was registered for, at "${next.type}"`);
        if (next.seed === true) carried.seed = draw(actor);
        if (next.uuid === true) carried.uuid = mintUuid(actor);
      }
      if (next.with !== undefined) carried.with = next.with;
      if (carried.type === "intent:navigate") {
        if (held !== "shown") return;
        if (!screenOpts.navigate || typeof next.with?.route !== "string") throw new ProgramError("navigate intent needs a route and terminal navigation");
        const explicitLocale = Boolean(cfg.i18n && currentLocale === cfg.i18n.default && (params?.locale === currentLocale || new URLSearchParams(location.search).has("lang")));
        const href = routeHref(cfg, next.with.route, next.with.params ?? {}, currentLocale, { explicitLocale });
        if (href === undefined) throw new ProgramError(`navigate intent names no route: ${next.with.route}`);
        screenOpts.navigate(href, { replace: next.with.replace === true });
        return;
      }
      if (typeof carried.type === "string" && carried.type.startsWith("intent:")) {
        screen.dispatchEvent?.(new CustomEvent("pronto:intent", { detail: carried, bubbles: true }));
      }
      await step(reduce, carried, depth + 1, pause, seat, automatic);
    };

    const pendingScroll = new Map();
    const bind = (el, id) => {
      if (handlers.size === 0) return;
      for (const { event, name } of onAttrs(el)) {
        if (!handlers.get(name)) continue;
        if (outputs?.bind(el, event, name, (fired) => gesture((pause) => step(handlers.get(name), fired, 0, pause)))) continue;
        // Item nodes outlive a refresh, so each is wired once — re-wiring would
        // stack another listener on every render. The handler is the one the
        // element names when it fires, which a newer template may change.
        const once = `_prontoOn_${event}`;
        if (el[once]) continue;
        el[once] = true;
        const isScroll = SCROLL_EVENTS.has(event);
        const deliver = async (e, snapshot) => {
          const reduce = handlers.get(el.getAttribute(`data-on-${event}`));
          if (!reduce) return;
          const began = performance.now();
          try {
            const fired = { type: event };
            if (id !== undefined) fired.id = id;
            if (el.hasAttribute?.("command") || el.hasAttribute?.("data-command")) {
              fired.command = el.getAttribute("command") || el.getAttribute("data-command");
            }
            if (el.hasAttribute?.("commandfor") || el.hasAttribute?.("data-commandfor")) {
              fired.commandfor = el.getAttribute("commandfor") || el.getAttribute("data-commandfor");
            }
            if (isScroll) {
              if (el.id === "") {
                throw new ProgramError(`data-on-${event} requires an id on the scrolling element`);
              }
              fired.from = el.id;
              Object.assign(fired, snapshot ?? scrollIn(el));
            } else {
              // Which element fired, by the name it already has. A region binds
              // one handler and a screen has more than one affordance on it —
              // three answers to a raise are three buttons and one reduce — so
              // an event that says only that a click happened says too little.
              // The DOM id and not the class: the class is how a thing looks,
              // and a reduce that branched on it would be reading the styling.
              if (el.id !== "") fired.from = el.id;
              if (event === "click") {
                announceCommand(e, el);
                const press = copies.of(e.target?.closest?.("[data-copy-from]"))?.id;
                if (press !== undefined) fired.press = press;
              }
              if ((event === "input" || event === "change" || event === "keydown") && typeof el.value === "string") {
                fired.value = el.value;
              }
              if (event === "keydown" && typeof e?.key === "string") {
                fired.key = e.key;
                fired.modified = Boolean(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);
                for (const modifier of ["shiftKey", "altKey", "ctrlKey", "metaKey"]) fired[modifier] = Boolean(e[modifier]);
              }
              // Which animation ended, when one did. A screen runs more than one
              // clock — the terminal's own item arrivals among them — and they
              // all bubble to a region that declared this event, so a reduce
              // that means one of them has to be able to say which.
              // The field wears AnimationEvent's own property name.
              if (typeof e?.animationName === "string") fired.animationName = e.animationName;
              // What a unit answered. The only CustomEvent on this path is a
              // unit's named event, re-dispatched on its mount by bindHatches —
              // its detail was parsed against a fixed grammar and frozen at the
              // boundary, so what a reduce reads here is strings the terminal
              // built and never the unit's own object.
              if (e?.detail !== null && typeof e?.detail === "object") fired.detail = e.detail;
            }
            await gesture((pause) => step(reduce, fired, 0, pause));
            // Flush only a short, complete fold: another screen's half-applied
            // writes must not reach regions through this store-wide wake.
            if (inFlight.get(store) === 0 && performance.now() - began <= PROMPT_FOLD_MS) store.flushNotifications?.();
          } catch (err) {
            report(err);
            setState("network-error");
          }
        };
        if (!isScroll) {
          el.addEventListener(event, deliver);
        } else if (event === "scroll") {
          el.addEventListener(event, (e) => {
            if (e.target === el) scheduleScrollFrame(pendingScroll, el, () => deliver(e));
          }, { passive: true });
        } else {
          el.addEventListener(event, async (e) => {
            if (e.target !== el) return;
            const snapshot = scrollIn(el);
            const pending = pendingScroll.get(el);
            if (pending) await pending.flush();
            await deliver(e, snapshot);
          }, { passive: true });
        }
      }
    };
    // An app's own command is an action as a submitted form is (wireForm):
    // the terminal's measurement hears its name, without a custom command's
    // `--`, and no field rides along. A built-in invoker works the page's
    // furniture, and a submit button's action is its form's, announced by
    // the submit. A click is announced once, however many listeners hear it.
    function announceCommand(e, el) {
      const command = el.getAttribute?.("command") || el.getAttribute?.("data-command");
      if (!command || BUILTIN_COMMANDS.has(command) || submitsForm(el) || announcedClicks.has(e)) return;
      announcedClicks.add(e);
      el.dispatchEvent(new el.ownerDocument.defaultView.CustomEvent("pronto:action", {
        bubbles: true,
        detail: { screen: route.screen, action: command.replace(/^--/, ""), fields: [], params },
      }));
    }
    // A component opens and closes on its own, so its row follows it. Wired
    // ahead of any data-on-openchange, whose own writes then land after.
    const wireOpen = (root, id) => {
      const row = () => id === undefined ? getRows()[0] : getRows().find((row) => String(row.id) === id);
      for (const el of [root, ...rendererElements(root, "[data-bind-open]")]) {
        if (!el.hasAttribute("data-bind-open") || (el !== root && !ownedBy(el, root))) continue;
        const field = el.getAttribute("data-bind-open").slice(1, -1);
        holdOpen(el, {
          ctx,
          stands: () => row() !== undefined,
          row,
          // As the store has it, which the screen can trail, or as an open
          // data-empty-row does. Undefined when row `id` is gone or not shown.
          open: async (id) => {
            const [stored] = await store.query(region.dataset.live, null, { filter: `id=eq.${encodeURIComponent(id)}`, current: true });
            const shown = el._prontoHolder?.row();
            if (shown?.id !== id) return undefined;
            return stored ? Boolean(stored[field]) : (shown === region._prontoFallbackRow && shown[field]) || undefined;
          },
          // A paused screen reads its rows as it resumes.
          reread: () => { if (held === "shown") region._prontoReread(); },
          write: (value) => {
            const current = row();
            const stated = { id: current.id, row: { [field]: value } };
            // A slot still on its data-empty-row has no row to patch.
            const kept = applyUpdates([current === region._prontoFallbackRow
              ? { op: "put", ...stated, absent: current }
              : { op: "patch", ...stated }], deliver);
            track(kept).catch(failed);
            return kept;
          },
        });
      }
    };
    // Down the tree, not just at its root: an affordance is rarely the element
    // that declares the read. Inside an item it acts on that row and carries
    // its id; outside one it acts on what the region read. The walk stops at
    // the next [data-live], which binds its own.
    const bindTree = (root, id) => {
      // A stamped item wires by its template's plan: the owned elements that
      // declare a data-on-*, and the whole of whatever a renderer or a hatch
      // has written since (bindingPlan).
      const plan = root._prontoPlanned;
      root._prontoPlanned = undefined;
      if (handlers.size === 0) return;
      if (plan !== undefined) {
        for (let i = 0; i < plan.plan.length; i++) {
          const el = plan.els[i];
          if (plan.plan[i].event) bind(el, id);
          if (!plan.plan[i].open) continue;
          for (const inner of rendererElements(el, "*")) {
            if (ownedBy(inner, root)) bind(inner, id);
          }
        }
        return;
      }
      bind(root, id);
      for (const el of rendererElements(root, "*")) {
        if (!ownedBy(el, root)) continue;
        bind(el, id);
      }
    };
    // A slot's affordances are its own descendants, which persist, so the
    // whole tree is walked. A list's are its items, and only the ones not yet
    // wired are handed in: a surviving node was wired when it arrived and its
    // listeners outlive the refresh, so walking it again is a walk of the
    // whole list per write. Nothing else of a list's is left to bind — its
    // markup outside the items is swept on the first render.
    if (items === null) {
      wireOpen(region, undefined);
      bindTree(region, undefined);
    } else {
      bind(region, undefined);
      for (const item of items) {
        wireOpen(item, item.dataset.id);
        bindTree(item, item.dataset.id);
      }
    }

    // data-machine: the #Machine subset — machine.cue holds the vocabulary
    // and its doctrine — executed here without a compartment, because a
    // machine is data. Every transition lands as one stated row through the
    // region's outbox (see the chart below); leaves are called over the row-closed
    // world {items: [row]} (no rows key, so a reaching leaf fails on
    // undefined). `<type>@<dom-id>` narrows a transition to one affordance
    // with the bare type as its fallback, a state's transitions hide
    // root-level `on:` per exact key, and no transition for the current
    // (state, event) is a no-op, not an error.
    if (screenOpts.handlers !== false && screenOpts.mountUnits !== false && region.dataset.cortex !== undefined && region.dataset.machine !== undefined) {
      if (!region.dataset.cortex || !screenOpts.rowAttachments) throw new ProgramError(`region "${region.dataset.live}": data-cortex needs a row attachment family`);
      let declaration;
      try { declaration = JSON.parse(region.dataset.machine); }
      catch { throw new ProgramError(`region "${region.dataset.live}": data-machine is not JSON: ${region.dataset.machine}`); }
      try {
        screenOpts.rowAttachments.validate(region.dataset.cortex, route.screen, declaration);
      } catch (error) {
        throw new ProgramError(`region "${region.dataset.live}": ${error.message}`, { cause: error });
      }
    }
    const charts = (screenOpts.handlers === false || region.dataset.machine === undefined)
      ? []
      : declaredCharts(region.dataset.machine, region.dataset.live);
    // Each chart is mounted on its own, knowing nothing of its siblings. What
    // they share is the ROW, and the outbox its writes go out through, in the
    // order they were stated; everything a chart owns alone is keyed by its
    // field.
    if (screenOpts.handlers !== false && screenOpts.mountUnits !== false && region.dataset.cortex !== undefined && (!region.dataset.cortex || !screenOpts.rowAttachments)) {
      throw new ProgramError(`region "${region.dataset.live}": data-cortex needs a row attachment family`);
    }
    if (screenOpts.handlers !== false && screenOpts.mountUnits !== false && region.dataset.cortex !== undefined && !charts.length) {
      throw new ProgramError(`region "${region.dataset.live}": data-cortex needs a machine`);
    }
    // How the charts on this region write. A chart is one more writer to the
    // store, which is optimistic: a write stands in the tab's collection as
    // soon as it is judged, and is confirmed or withdrawn later. So a chart
    // keeps no copy of its writes: it reads its row from the store at each
    // turn (`_prontoAnswer`), and after stating a write it takes no turn
    // until the store holds it (`applying`), which is local and quick. The
    // arrow's effects follow their own write's acceptance and hold up nothing.
    if (charts.length > 0) region._prontoOutbox ??= (() => {
      const box = { charts: new Set(), io: undefined, applying: 0 };
      box.waiting = () => box.applying > 0;
      // A write or an effect that fails other than by the store's refusal is
      // a failure of the screen's, reported as any run's is.
      box.run = (work) => finite(work).finished.catch((err) => {
        report(err);
        setState("network-error");
      });
      box.wake = () => {
        for (const chart of box.charts) chart.send({ kind: "row" });
      };
      box.send = (c) => {
        const { applyUpdates, applyEffects, deliver } = box.io;
        const receipt = c.receipt;
        const runWrite = (work) => {
          if (!receipt) return box.run(work);
          const release = receipt.hold();
          box.run(async () => {
            try { await work(); }
            catch (err) { receipt?.finish("failed", err.message); throw err; }
            finally { release(); }
          });
        };
        // Nothing of a write outlives the screen or the lifetime of the chart
        // that stated it (a closed attachment, a detached region, another
        // row), nor the write itself: one the store withdraws, however late,
        // takes the effects not yet sent. What comes back is the chart's to
        // hear only in that lifetime.
        const going = () => held !== "stopped" && c.chart.epoch === c.epoch && !c.withdrawn;
        // A refusal or an acknowledgement is the issuing chart's event, in the
        // lifetime that issued it; a chart that draws no `refused` leaves a
        // refusal to the region, as any writer's.
        const acknowledge = (event) => {
          c.chart.send({ kind: "event", event, epoch: c.epoch, receipt: receipt?.active ? receipt : undefined });
        };
        const heard = (entity, id, err) => {
          if (held === "stopped" || c.chart.epoch !== c.epoch) return report(err);
          if (!c.chart.refuses) {
            receipt?.finish("failed", err.message);
            return deliver(entity, id, err);
          }
          report(err);
          box.wake();
          acknowledge(box.io.refusal(entity, id, err));
        };
        if (c.updates.length === 0) {
          if (c.effects.length > 0) runWrite(() => applyEffects(c.effects, heard, going, acknowledge));
          return;
        }
        const refused = (entity, id, err) => {
          c.withdrawn = true;
          heard(entity, id, err);
        };
        box.applying += 1;
        let applied = false;
        const apply = () => {
          if (applied) return;
          applied = true;
          box.applying -= 1;
          box.wake();
        };
        runWrite(async () => {
          let ok;
          try { ok = await applyUpdates(c.updates, refused, going, apply); } finally { apply(); }
          if (!ok && (!receipt?.completion || !c.chart.refuses)) receipt?.finish("failed", "Machine write was refused");
          if (ok && c.effects.length > 0) await applyEffects(c.effects, heard, going, acknowledge);
        });
      };
      // The store withdrew a write to this region's collection: the charts
      // read their rows again, in turn.
      box.withdraw = (entity) => {
        if (entity === region.dataset.live) box.wake();
      };
      return box;
    })();
    for (const machine of charts) {
      const mine = (what) => `_prontoMachine_${machine.field}_${what}`;
      const family = screenOpts.mountUnits === false ? undefined : region.dataset.cortex;
      let gate = region[mine("gate")];
      if (family !== undefined && !gate) {
        gate = region[mine("gate")] = { enabled: false, wake: () => {} };
        const unregister = screenOpts.rowAttachments.register(family, {
          start() { gate.enabled = true; gate.wake(); },
          stop() {
            gate.enabled = false;
            endChart(region, machine.field);
          },
        }, route.screen);
        cleanups.push(() => { unregister(); delete region[mine("gate")]; });
      }
      const enabled = () => !gate || (gate.enabled && mutationActive());
      // Naming a field outside the allowlist is an authoring error and throws.
      // An event that simply does not carry one is this transition declining —
      // a select firing an arrow written for a checkbox must not take the
      // screen down, and writing undefined would be a hole no later reader can
      // tell from a value the app meant.
      const NO_FIELD = Symbol("no field");
      const eventField = (event, field) => {
        if (!EVENT_FIELDS.has(field)) {
          throw new Error(`assign reads event.${field}, and an event carries ${[...EVENT_FIELDS].join(", ")}`);
        }
        return field in event ? event[field] : NO_FIELD;
      };

      const leafResult = (name, value) => {
        if (value && typeof value.then === "function") throw new Error(`machine leaf "${name}" returned a promise`);
        return value;
      };
      const leafVal = (v, world, event) => {
        if (typeof v === "string" && handlers.has(v)) return leafResult(v, handlers.get(v)({ context: world, event }));
        // The {type, params} object form (#Ref) is always a reference;
        // loading already threw at hydration for a name no module carries.
        if (v !== null && typeof v === "object") {
          if (v.type === "event") return eventField(event, v.params?.field);
          return leafResult(v.type, handlers.get(v.type)({ context: world, event }, v.params));
        }
        return v;
      };

      const resolveStateNode = (path) => {
        if (!path) return machine;
        if (machine.states[path]) return machine.states[path];
        const parts = path.split(".");
        let curr = machine.states[parts[0]];
        for (let i = 1; i < parts.length && curr; i++) {
          curr = curr.states?.[parts[i]];
        }
        return curr;
      };

      const resolveTarget = (target, currentState) => {
        if (target === undefined) return undefined;
        let resolved = target;
        if (target.startsWith(".")) {
          const sub = target.slice(1);
          if (currentState?.includes(".")) {
            const parent = currentState.slice(0, currentState.lastIndexOf("."));
            resolved = `${parent}.${sub}`;
          } else {
            resolved = sub;
          }
        } else if (!target.includes(".") && currentState?.includes(".")) {
          const parent = currentState.slice(0, currentState.lastIndexOf("."));
          const parentNode = resolveStateNode(parent);
          if (parentNode?.states?.[target]) {
            resolved = `${parent}.${target}`;
          }
        }
        let node = resolveStateNode(resolved);
        while (node?.initial && node?.states?.[node.initial]) {
          resolved = `${resolved}.${node.initial}`;
          node = node.states[node.initial];
        }
        return resolved;
      };

      const eventKeys = (event) => [
        ...(event.command ? [
          ...(event.from !== undefined ? [`command:${event.command}@${event.from}`] : []),
          `command:${event.command}`,
        ] : []),
        ...(event.from !== undefined ? [`${event.type}@${event.from}`, event.type] : [event.type]),
      ];

      const parseEffect = (eff, effectiveCtx, world, event) => {
        const values = {};
        for (const [k, v] of Object.entries(eff.values ?? {})) {
          let val;
          if (typeof v === "string") {
            if (v === "null" || v === "{null}") val = null;
            else if (v === "{now}") val = now();
            else if (v.startsWith("{") && v.endsWith("}")) {
              const expr = v.slice(1, -1);
              val = expr in effectiveCtx ? effectiveCtx[expr] : lookup(expr, effectiveCtx);
            } else if (PLACEHOLDERS.test(v)) {
              val = resolveHidden(v, effectiveCtx);
            } else {
              val = leafVal(v, world, event);
            }
          } else {
            val = leafVal(v, world, event);
          }
          if (val === NO_FIELD) return NO_FIELD;
          values[k] = val;
        }
        let token = eff.token;
        if (typeof token === "string") {
          if (token.startsWith("{") && token.endsWith("}")) {
            const expr = token.slice(1, -1);
            token = expr in effectiveCtx ? effectiveCtx[expr] : lookup(expr, effectiveCtx);
          } else if (PLACEHOLDERS.test(token)) {
            token = interpolate(token, effectiveCtx);
          }
        }
        let filter = eff.filter;
        if (typeof filter === "string") {
          filter = interpolateFilter(filter, effectiveCtx);
        }
        return {
          level: eff.level ?? 2,
          op: eff.op,
          ...(eff.stepup ? { stepup: eff.stepup } : {}),
          ...(eff.recovery ? { recovery: eff.recovery } : {}),
          entity: eff.entity ?? region.dataset.live,
          token,
          filter,
          values,
        };
      };

      const runAction = (act, patch, effectiveCtx, effects, world, event) => {
        let raised;
        if (act.assign) {
          for (const [col, v] of Object.entries(act.assign)) {
            const value = leafVal(v, world, event);
            if (value === NO_FIELD) return NO_FIELD;
            patch[col] = value;
            effectiveCtx[col] = value;
          }
        }
        const rawEffects = Array.isArray(act.effect)
          ? act.effect
          : (act.effect ? [act.effect] : []);
        for (const eff of rawEffects) {
          const parsed = parseEffect(eff, effectiveCtx, world, event);
          if (parsed === NO_FIELD) return NO_FIELD;
          effects.push(parsed);
        }
        if (act.raise !== undefined) raised = act.raise;
        return raised;
      };

      const engine = machineEngine(machine, {
        guard(ref, run) {
          const name = typeof ref === "string" ? ref : ref.type;
          const g = handlers.get(name);
          if (g === undefined) throw new Error(`machine guard "${name}" names no module`);
          const value = g({ context: { get flags() { return store.flagSnapshot?.(true)?.values ?? {}; }, items: [{ ...(run.effective ?? run.row), [machine.field]: run.guardState }] }, event: run.event }, typeof ref === "object" ? ref.params : undefined);
          if (value && typeof value.then === "function") throw new Error(`machine guard "${name}" returned a promise`);
          return value;
        },
        action(act, run) {
          if (run.preview) return;
          run.patch ??= {};
          run.effective ??= { ...run.row };
          run.effects ??= [];
          const raised = runAction(act, run.patch, run.effective, run.effects, { items: [run.row], get flags() { return store.flagSnapshot?.(true)?.values ?? {}; } }, run.event);
          if (raised === NO_FIELD) throw NO_FIELD;
          if (raised !== undefined) run.raised = raised;
        },
        trace(origin, key, index, target, run) {
          if (run.preview) return;
          globalThis.__prontoMachineTrace?.push({ region, field: machine.field, state: origin, key, index, to: target === undefined ? run.row[machine.field] : resolveTarget(target, run.guardState) });
        },
      });
      const fire = (row, event, keys = eventKeys(event), preview = false) => {
        event = stamped(event);
        const state = row[machine.field] || machine.initial;
        if (!resolveStateNode(state)) return undefined;
        try { return engine(row, event, keys, preview); }
        catch (error) { if (error === NO_FIELD) return undefined; throw error; }
      };
      // The chart: one per region and field, made once and kept across the
      // region's rewiring, the way an XState actor outlives what sends to it.
      // It takes one event at a time from its mailbox and runs it to
      // completion against the row the store holds (see `view`). A turn
      // awaits nothing: the row it states and the arrow's effects go out
      // through the region's outbox, and what comes back — an
      // acknowledgement, a refusal, the store's next row — is an event in the
      // mailbox like a gesture or a timer. What each wiring adds is only the
      // code a turn runs.
      //   epoch     its lifetime, ended by a closed attachment, a detached
      //             region or another row: what was begun in an earlier one
      //             (an effect, an observer's delivery) is not acted on
      //   gone      the region is detached, until it is wired again on show
      //   receiver  the key of the row it stands for
      //   standing  the state the chart last entered, by an arrow or by
      //             finding the row moved there; a row standing elsewhere is
      //             an entry like any other
      //   timers    the generation of its timers: entering a state bumps it
      //             and cancels the waits armed under the older one
      //   handed    during a delivery's turn, the snapshot delivered, for an
      //             observer of the same source the turn restarts
      //   heard     each source's last snapshot and how often it was said
      //             with nothing else happening to the chart: no other event,
      //             no move it met, no `always` a refresh selected
      const chart = region[mine("chart")] ??= { queue: [], pumping: false, epoch: 0, gone: false, receiver: undefined, standing: undefined, timers: 0, cancels: [], handed: undefined, heard: new Map() };
      // A chart writes its row and reads it back at once from the tab: a
      // region the tab can never answer has no row a chart can stand in.
      if (typeof store.answer !== "function") {
        throw new ProgramError(`region "${region.dataset.live}": a chart reads its row from the store at each turn, and this store does not answer a read at once (answer)`);
      }
      if (region._prontoAnswers === false) {
        throw new ProgramError(`region "${region.dataset.live}": a chart stands in a row the tab holds, and this region's read is answered by the server (a table read only from the server, or a read the server computes); render that list without a chart, and nest in each item a region of the row itself (data-filter="id=eq.{id}") holding the chart`);
      }
      const outbox = region._prontoOutbox;
      outbox.charts.add(chart);
      // Wired on show the region's handle has it; wired while the screen is
      // away, it waits for the screen to come back.
      chart.gone = !mutationActive();
      outbox.io = { applyUpdates, applyEffects, deliver, refusal };
      const key = cfg.keys?.[region.dataset.live] ?? "id";

      // The row the store holds, as the region's own read selects it. Until
      // the store can answer it there is no row, and the chart waits for the
      // region's next wake.
      const view = () => region._prontoAnswer()?.[0];

      const REPEATS = 8;
      const send = (item) => {
        item.release = item.receipt?.hold();
        chart.queue.push(item);
        chart.pump();
      };
      chart.send = send;
      chart.pump = () => {
        if (chart.pumping) return;
        chart.pumping = true;
        try {
          while (chart.queue.length > 0) {
            if (held === "stopped" || chart.gone) {
              for (const item of chart.queue.splice(0)) {
                item.receipt?.finish("canceled", "Machine detached");
                item.release?.();
                item.resolve?.(false);
              }
              return;
            }
            // The row in hand does not show the store's latest write yet.
            if (outbox.waiting()) return;
            const item = chart.queue.shift();
            try {
              if (!enabled() || (item.epoch !== undefined && item.epoch !== chart.epoch)) {
                item.receipt?.finish("canceled", "Machine lifetime ended");
                item.resolve?.(false);
                continue;
              }
              turn(item);
            } catch (err) {
              item.receipt?.finish("failed", err.message);
              item.resolve?.(false);
              failed(err);
              report(err);
              setState("network-error");
            } finally { item.release?.(); }
          }
        } finally { chart.pumping = false; }
      };

      // Leaves the state it was in for `state`: its waits are cancelled, the
      // new state's are armed. Observers follow the state in `observe`.
      const leave = () => {
        chart.timers += 1;
        for (const cancel of chart.cancels.splice(0)) cancel();
        chart.standing = undefined;
      };
      const enter = (state, row, receipt) => {
        leave();
        chart.standing = state;
        arm(state, chart.timers, row, receipt);
      };

      // A row in hand standing where the chart did not put it was moved by
      // somebody else, and the chart has entered that state, wherever it
      // first meets the row: its timers are armed and its observers started
      // before anything is asked of it. An empty or missing column stands in
      // the initial state, as the engine reads it; another row, or none, ends
      // the chart's lifetime.
      const meet = (row) => {
        if (row?.[key] !== chart.receiver) {
          endChart(region, machine.field);
          chart.receiver = row?.[key];
        }
        if (row === undefined) return false;
        const current = resolveTarget(row[machine.field] || machine.initial);
        if (!resolveStateNode(current)) {
          if (chart.standing !== undefined) {
            chart.command?.finish("canceled", "Machine state was replaced");
            leave();
            region[mine("invokes")]?.stop();
          }
          return false;
        }
        if (current !== chart.standing) {
          chart.command?.finish("canceled", "Machine state was replaced");
          chart.heard.clear();
          enter(current, row);
        }
        observe();
        return true;
      };

      // One event, run to completion. Nothing here awaits.
      const take = (event, keys, how = {}) => {
        event = stamped(event);
        const row = view();
        if (!meet(row)) return false;
        // What another row's turn began is spent once this turn meets the row
        // that replaced it; a timer whose turn met another entry is spent.
        if (how.epoch !== undefined && how.epoch !== chart.epoch) return false;
        if (how.generation !== undefined && how.generation !== chart.timers) return false;
        checkSettlement(region);
        const result = fire(row, event, keys);
        if (!result?.taken) return false;
        const receipt = how.receipt;
        if (receipt && !receipt.completion && (result.effects?.length || result.enter.some(path => {
          const node = resolveStateNode(path);
          return node?.after || node?.invoke;
        }))) throw new ProgramError(event.type + ' starts deferred work and needs a completion mapping');
        if (chart.command?.active && chart.command !== receipt && result.enter.length) {
          chart.command.finish("canceled", "Another transition superseded the command");
        }
        if (receipt && how.initial) {
          (chart.receipts ??= new Set()).add(receipt);
          if (receipt.completion) chart.command = receipt;
          receipt.result.then(() => {
            chart.receipts.delete(receipt);
            if (chart.command === receipt) chart.command = undefined;
          });
        }
        const patch = result.patch ?? {};
        let stated, absent;
        if (result.state !== row[machine.field] || Object.keys(patch).length > 0 || result.enter.length > 0) {
          const fromFallback = row === region._prontoFallbackRow;
          stated = { [key]: row[key], ...(fromFallback && !result.targeted ? {} : { [machine.field]: result.state }), ...patch };
          if (fromFallback) absent = row;
        }
        if (stated !== undefined || result.effects?.length) issue(row[key], stated, absent, result.effects ?? [], receipt);
        try {
          // The source whose delivery this is has said what it says to any
          // observer of it the turn restarts.
          const stopped = region[mine("invokes")]?.exit(result.exit) ?? [];
          if (how.delivery && stopped.includes(how.delivery.src)) chart.handed = how.delivery;
          if (result.enter.length) enter(result.state, stated === undefined ? row : { ...row, ...stated }, receipt);
          observe();
        } finally { chart.handed = undefined; }
        // A raised event is the chart's next, before anything else in its mailbox.
        if (result.raised !== undefined) {
          const depth = (how.depth ?? 0) + 1;
          if (depth >= STEPS) throw new Error(`handler chain did not settle in ${STEPS} steps at "${result.raised}"`);
          const raised = { type: result.raised, at: event.at };
          chart.queue.unshift({ kind: "raise", event: raised, keys: eventKeys(raised), depth, automatic: how.automatic, epoch: chart.epoch, receipt, release: receipt?.hold() });
        }
        receipt?.reached(result.state);
        return true;
      };

      // The store's rows, read: the chart meets them, then asks its `always`
      // arrows, since a column somebody else wrote is what selects one.
      const adopt = () => {
        const row = view();
        if (!meet(row)) return;
        if (resolveStateNode(chart.standing)?.always !== undefined && fire(row, { type: "always" }, ["always"], true)?.taken === true) {
          chart.heard.clear();
          take({ type: "always" }, ["always"]);
        }
      };

      const turn = (item) => {
        if (item.receipt && !item.receipt.active && !item.initial) item.receipt = undefined;
        if (item.automatic && !mutationActive()) { item.resolve?.(false); return; }
        if (item.kind === "row") return adopt();
        if (item.kind === "delivery") {
          // The chart meets the row before what the source says. Should
          // meeting it take an `always` arrow, the event waits for that write.
          adopt();
          if (outbox.waiting()) {
            const release = item.receipt?.hold();
            chart.queue.unshift({...item, release});
            return;
          }
          const row = view();
          if (!row || !item.attached(row)) return item.resolve(false);
          // What a hand-over cannot settle — two sources restarting each
          // other, an identity a delivery itself moves — ends here, by name:
          // one snapshot said too often with nothing else happening.
          const source = JSON.stringify([item.src, item.snapshot.key]);
          const last = chart.heard.get(source);
          const times = last && last.revision === String(item.snapshot.revision) && last.value === item.snapshot.value ? last.times + 1 : 1;
          if (times > REPEATS) {
            item.resolve(false);
            throw new ProgramError(`observation "${item.src}" told ${region.dataset.live}.${machine.field} "${item.event.type}" ${REPEATS} times with its source unchanged and nothing else happening: the chart restarts the observation by what it says`);
          }
          chart.heard.set(source, { revision: String(item.snapshot.revision), value: item.snapshot.value, times });
          take(item.event, eventKeys(item.event), { receipt: item.receipt, delivery: { src: item.src, snapshot: item.snapshot }, automatic: true, epoch: item.epoch });
          item.resolve(true);
          return;
        }
        // Anything but an observation's delivery, and what it raises, is news
        // its repeats are measured from.
        if (item.kind !== "raise") chart.heard.clear();
        if (item.initial && item.receiver !== view()?.[key]) {
          item.receipt.finish("canceled", "Command target row changed");
          return;
        }
        if (item.initial && chart.command?.active) {
          item.receipt.finish("declined", "Machine already has a pending command");
          return;
        }
        const taken = item.kind === "timer"
          ? take({ type: `after:${item.key}` }, [`after:${item.key}`], { generation: item.generation, receipt: item.receipt })
          : take(item.event, item.keys ?? eventKeys(item.event), item);
        if (!taken && item.initial) item.receipt.finish("declined", "No enabled transition for " + item.event.type);
        if (!taken && item.receipt && ["sync_ack", "refused", "identified"].includes(item.event?.type)) {
          item.receipt.finish("failed", "Machine did not handle " + item.event.type);
        }
      };

      // The row and the arrow's effects, out in the order the chart stated
      // them. A write the store refuses takes its effects with it, as the
      // premise they concluded from is withdrawn.
      const issue = (id, stated, absent, effects, receipt) => {
        const updates = stated === undefined ? [] : [{ op: "put", id, row: stated, ...(absent === undefined ? {} : { absent }) }];
        outbox.send({ chart, epoch: chart.epoch, updates, effects, receipt });
      };

      const observe = () => {
        if (!enabled() || !mutationActive() || screenOpts.mountUnits === false || chart.standing === undefined) return;
        const actors = region[mine("invokes")] ??= invokedActors(machine, screenOpts.actors ?? {}, (binding, spec) => {
          if (binding.via !== "observe") throw new ProgramError(`unsupported invoked actor adapter ${binding.via}`);
          const receipt = chart.command?.active ? chart.command : undefined;
          const stopWaiting = receipt?.expectContinuation();
          const actor = observeActor(binding, {
            store, readRow: () => region[mine("chart")].view(), track,
            failed: (error) => { receipt?.finish("failed", error.message); failed(error); setState("network-error"); },
            told: () => {
              const handed = region[mine("chart")].handed;
              return handed?.src === spec.src ? handed.snapshot : undefined;
            },
            send: (event, attached, snapshot) => new Promise((resolve) => {
              const current = region[mine("chart")];
              current.send({ kind: "delivery", event, attached, snapshot, src: spec.src, epoch: current.epoch, resolve, automatic: true, receipt: receipt?.active ? receipt : undefined });
            }),
          });
          return {update: actor.update, stop() { try { actor.stop(); } finally { stopWaiting?.(); } }};
        });
        // The state the chart stands in, which a turn has moved before the
        // store shows its write.
        actors.sync(chart.standing);
      };

      // `after` is the relocated invoke: armed on state entry, cancelled on
      // exit, re-armed by a re-entering target, performed by the terminal's
      // clock. A wait already firing when its state was left finds the
      // chart's generation moved on, and so the duplicate-chain hazard is
      // inexpressible here.
      const arm = (stateName, generation, row, receipt) => {
        const node = resolveStateNode(stateName);
        const spec = node?.after ?? machine.states[stateName]?.after;
        if (spec === undefined) return;
        for (const [key, t] of Object.entries(spec)) {
          const world = { items: row === undefined ? [] : [row], get flags() { return store.flagSnapshot?.(true)?.values ?? {}; } };
          const ms = /^\d+$/.test(key) ? Number(key) : handlers.get(key)?.({ context: world, event: stamped({ type: "after" }) });
          if (typeof ms !== "number") {
            throw new Error(`machine after "${key}" is neither milliseconds nor a module returning them`);
          }
          const list = machineCandidates(t).map((c, index) => ({ c, key: `after:${key}`, index, origin: stateName }));
          // Periodic when every arrow the timer can take lands back in the
          // state that armed it and raises nothing: a metronome re-arms
          // forever, and a driver waiting for the queue to empty would wait
          // for it forever. A raise can carry the machine out of the state,
          // so an arrow that raises never counts as one that stays.
          const label = {
            kind: "after",
            key,
            table: region.dataset.live,
            field: machine.field,
            state: stateName,
            periodic: list.length > 0 && list.every(({ c }) => resolveTarget(c.target, stateName) === stateName && c.raise === undefined),
          };
          const stopWaiting = receipt?.expectContinuation();
          (async () => {
            await rest(ms / TEMPO, label, cancel => chart.cancels.push(() => { cancel(); stopWaiting?.(); }));
            const current = region[mine("chart")];
            if (current.timers !== generation) return;
            current.send({ kind: "timer", key, generation, receipt: receipt?.active ? receipt : undefined });
          })().catch((err) => {
            receipt?.finish("failed", err.message);
            report(err);
            setState("network-error");
          }).finally(stopWaiting);
        }
      };
      chart.view = view;

      const SYNTHESIZED_EVENTS = new Set(["refused", "sync_ack"]);
      const shape = machineShape(machine);
      const pendingMachineScroll = new Map();
      for (const type of shape.handled) {
        // Synthesized by the terminal, never dispatched by the DOM.
        if (SYNTHESIZED_EVENTS.has(type)) continue;
        const once = mine(`on:${type}`);
        if (region[once]) continue;
        region[once] = true;
        const isScroll = SCROLL_EVENTS.has(type);
        const hasUnnarrowedScroll = isScroll && shape.arrows.some((a) => a.key === type);
        region.addEventListener(type, (e) => {
          if (isScroll) {
            try {
              if (!enabled()) return;
              const target = e.target;
              if (!target || target.nodeType !== 1 || !region.contains(target)) return;
              if (!target.id) {
                if (hasUnnarrowedScroll) {
                  throw new ProgramError(`${type} target inside machine region must carry its own id`);
                }
                return;
              }
              const deliverMachineScroll = () => {
                try {
                  if (!enabled()) return;
                  const fired = stamped({ type, from: target.id, ...scrollIn(target) });
                  const current = region[mine("chart")];
                  current.send({ kind: "event", event: fired, keys: eventKeys(fired) });
                } catch (err) {
                  report(err);
                  setState("network-error");
                }
              };
              if (type === "scroll") {
                scheduleScrollFrame(pendingMachineScroll, target, deliverMachineScroll);
              } else {
                pendingMachineScroll.get(target)?.flush();
                deliverMachineScroll();
              }
            } catch (err) {
              report(err);
              setState("network-error");
            }
            return;
          }
          const initial = type.startsWith("command-") && e.target === region && e.commandResult === null;
          const receipt = initial ? commandReceipt(e.detail?.completion) : undefined;
          if (receipt) e.commandResult = receipt.result;
          try {
            if (!enabled()) {
              receipt?.finish("declined", "Machine is inactive");
              return;
            }
            // Stamped once, so a preview deciding the default and the turn
            // taking the arrow read the same instant.
            const fired = stamped({ type });
            if (type === "click") {
              const invoker = e.target?.closest?.("[command], [data-command]");
              if (invoker && region.contains(invoker)) announceCommand(e, invoker);
            }
            const src = e.target?.closest?.("[id]");
            if (src && src.id !== "" && region.contains(src)) fired.from = src.id;
            // The affordance, not whatever child the pointer landed on: a
            // <button><span>Go</span></button> delivers the span, and every
            // input declares `checked` and `valueAsNumber` whatever its type —
            // so admitting a field by presence would write false or NaN into
            // the row and call it the reader's answer.
            const ctl = e.target?.closest?.("input, select, textarea, button") ?? e.target;
            if (typeof ctl?.value === "string") fired.value = ctl.value;
            if (ctl?.type === "checkbox" || ctl?.type === "radio") fired.checked = ctl.checked === true;
            if (typeof ctl?.valueAsNumber === "number" && !Number.isNaN(ctl.valueAsNumber)) {
              fired.valueAsNumber = ctl.valueAsNumber;
            }
            if (typeof e.key === "string") {
              fired.key = e.key;
              fired.modified = Boolean(e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);
              for (const modifier of ["shiftKey", "altKey", "ctrlKey", "metaKey"]) fired[modifier] = Boolean(e[modifier]);
            }
            // Only where the chart reads it (fragment.js POINTER_FIELDS).
            if (shape.pointer) Object.assign(fired, pointerIn(e, src ?? ctl));
            // The ARROW declares the gesture, not the type: one narrowed to an
            // affordance declares it there, and cancelling elsewhere in the
            // region would take the UA's menu from a reader this app has
            // nothing to offer. Resolved synchronously — preventDefault cannot
            // survive an await.
            // A keydown joins them by its KEY rather than its type: scrolling
            // the page while the tabstop moves inside a group is a default
            // incoherent to keep, where a chart answering a printable key is a
            // reader typing and the browser's job stands. The set is the one
            // data-key already admits.
            const current = region[mine("chart")];
            if (DISPLACING_EVENTS.has(type) || (type === "keydown" && ROVING_KEYS.has(e.key))) {
              const row = current.view();
              if (row !== undefined && current.fire(row, fired, eventKeys(fired), true)?.taken === true) {
                e.preventDefault();
              }
            }
            if (receipt && current.command?.active) {
              receipt.finish("declined", "Machine already has a pending command");
              return;
            }
            current.send({ kind: "event", event: fired, keys: eventKeys(fired), receipt, initial, ...(initial ? {receiver:current.view()?.[key], epoch:current.epoch} : {}) });
          } catch (err) {
            receipt?.finish("failed", err.message);
            report(err);
            setState("network-error");
          }
        }, isScroll ? { capture: true, passive: true } : undefined);
      }
      if (shape.handled.includes("refused")) {
        machineRefused.push((fired) => send({ kind: "event", event: fired, keys: eventKeys(fired) }));
        // A machine that draws the refused arrow is a mounted consumer of the
        // event whether or not a mutation reduce shares the region, so a
        // form's refusal must route here rather than to the .store-error
        // default.
        region._prontoRefusal = deliver;
      }
      if (shape.handled.includes("sync_ack")) {
        machineAck.push((fired) => send({ kind: "event", event: fired, keys: eventKeys(fired) }));
      }
      chart.fire = fire;
      chart.refuses = shape.handled.includes("refused");
      // The store has answered with the region's rows: the chart reads them
      // as an event of its own, in turn.
      const wake = () => {
        if (!enabled()) return;
        send({ kind: "row" });
      };
      if (gate) gate.wake = wake;
      wake();
    }

    // A mutation landed on this region's collection, and the terminal knows it
    // because it is the one that rendered it — so it says so, rather than
    // leaving an app to recover the fact by watching the DOM and reading rows
    // back out of attributes it may not even carry. `mutation` is the store's
    // word, which is mecha's word throughout, and never MutationObserver's: no
    // DOM change fires this.
    //
    // The seat makes self-waking a fixpoint rather than a spiral: a reduce
    // that writes its own collection wakes itself, finds itself running, and
    // is re-run once. A reduce that never settles is caught by the chain
    // bound in step().
    //
    // A mutation arriving while the reduce runs is remembered, not dropped.
    // Dropping it is only harmless for a reduce whose writes land somewhere
    // it does not itself read; one that concludes about its own collection
    // wakes itself, finds the flag up, and would sleep with its own last
    // write unanswered — a hand that stops halfway through a rodada. Waking
    // again terminates for the reason the flag does: a reduce that writes
    // nothing produces no mutation, so a settled one is not re-entered. A run
    // that fails may have woken itself, so its region gets one more at most
    // until the next mutation.
    //
    // Each region sharing the seat has its own rows, so each that woke is run.
    // A run whose read was lost is its region's to repeat.
    if (rowsReduce) {
      // Keyed by the handler AND its declared world: regions sharing both are
      // one seat — two concurrent runs would each conclude from a world
      // missing the other's writes — while a region declaring different reads
      // concludes from a different world, and a coalesced re-run replaying
      // another region's closures would hand it rows it never declared.
      // NUL-joined because no authored attribute value can carry one.
      const seatKey = [
        region.dataset.onMutation,
        ...reads,
        ...named
          .map((r) => JSON.stringify([
            r.name, r.table, r.order ?? null,
            r.filter === undefined ? null : interpolateFilter(r.filter, ctx),
          ]))
          .sort(),
      ].join("\u0000");
      const seat = folds.get(seatKey) ?? { running: false, woken: new Map(), failed: new Map() };
      folds.set(seatKey, seat);
      const mutEvent = region.id ? { type: "mutation", from: region.id } : { type: "mutation" };
      const wake = () => {
        if (held === "stopped") return;
        seat.running = true;
        seat.refresh = false;
        let rejected = false;
        const epoch = documentEpoch;
        // A row that moved to another read is folded under another seat.
        const run = ++pass.run;
        const superseded = () => pass.gone() || run !== pass.run;
        return finite((pause) => worldOf()
          .then((world) => {
            if (superseded()) return;
            pass.answered();
            return step(rowsReduce, mutEvent, 0, pause, seat, true, world);
          }, (err) => {
            if (!(err instanceof Unanswered) || screenOpts.settleInitial) throw err;
            // Leaving the document drops its reads, and returning folds again.
            if (epoch === documentEpoch && !superseded()) pass.lost(err);
          })
          .catch((err) => {
            rejected = true;
            failed(err);
            report(err);
            setState("network-error");
          })
          .finally(async () => {
            try {
              if (!rejected && seat.refresh && held !== "stopped") {
                store.flushNotifications?.();
                await refreshes.get(region);
              }
            } finally {
              seat.running = false;
            }
            if (rejected) seat.failed.set(pass, (seat.failed.get(pass) ?? 0) + 1);
            else seat.failed.clear();
            // The return to the screen wakes every region.
            if (held !== "shown" || documentAway) return seat.woken.clear();
            for (const [woke, run] of seat.woken) {
              seat.woken.delete(woke);
              if (!woke.gone() && (seat.failed.get(woke) ?? 0) < 2) return run();
            }
          })).ready;
      };
      if (seat.running) seat.woken.set(pass, wake);
      else {
        seat.failed.clear();
        wake();
      }
    }
    return { deliver, apply: applyUpdates };
  }

  // drawn: the document already shows this region, so it stays on screen while
  // it is read. Any other is hidden until then, its markup being unbound.
  const ensureOwnReady = (el, drawn) => {
    if (!el._prontoOwnReady) {
      el._prontoOwnReady = new Promise((r) => {
        el._prontoOwnResolve = r;
      });
    }
    if (!drawn && screenOpts.fixtures !== true && !el._prontoOwnDone) {
      el.setAttribute("data-hydrating", "");
    }
  };
  const markChildRegionsHydrating = (root, parentRegion) => {
    for (const child of rendererElements(root, "[data-live]")) {
      if (child.parentElement.closest("[data-live]") === parentRegion) {
        ensureOwnReady(child, false);
      }
    }
  };
  let resolveHeadFlushed;
  const headFlushed = screenOpts.onHeadReady
    ? new Promise((r) => {
        resolveHeadFlushed = r;
      })
    : null;

  // top: only top-level regions drive the screen state machine; nested regions
  // (inside a parent's template item) bind silently.
  function hydrateRegion(region, ctx, top, drawn) {
    if (insideHostDom(region, true)) throw new ProgramError("cannot hydrate a host-owned subtree");
    boundIn.delete(region);
    ensureOwnReady(region, drawn);
    let resolveActions;
    const actionsReady = new Promise((resolve) => { resolveActions = resolve; });
    const finishActions = () => resolveActions();
    if (!region.dataset.onMutation && !region.dataset.machine) finishActions();
    const finishOwn = () => {
      region._prontoOwnDone = true;
      if (region.hasAttribute("data-hydrating")) region.removeAttribute("data-hydrating");
      region._prontoOwnResolve?.();
    };
    const table = region.dataset.live;
    // data-template references a named template instead of containing one; a
    // region carrying both would leave its own templates silently unused.
    const ref = region.dataset.template;

    // A region holds any number of item templates, each optionally narrowed by
    // a data-when fragment (the one filter grammar, matched against the row
    // itself); one with no data-when admits every row.
    // The templates are the markup's, not the render's, and a render replaces
    // this element's children — so they are read once and kept. An empty set
    // read back off the DOM is how a SLOT is spelled.
    // A template is the region's whose nearest region it is: a slot holding
    // lists of its own (an editor's choices, its goals) is still a slot.
    const own = (region._prontoItemTemplates ??= [...rendererElements(region, "template[data-item]")]
      .filter((t) => t.parentElement.closest("[data-live]") === region));
    if (ref !== undefined && own.length > 0) {
      throw new ProgramError(`region "${table}" has both data-template and its own item templates`);
    }
    // Read again when a newer template reaches the running screen (retemplate).
    const compile = (own) => (ref !== undefined ? [resolveTemplate(ref)] : own).map((el) => {
      // An item is the template's first element child, and only that: a second
      // one is not rendered, not bound and not reported, so the region quietly
      // draws half of what the markup says it draws.
      if (el.content.children.length !== 1) {
        throw new ProgramError(
          `region "${table}" has a template with ${el.content.children.length} elements; an item is exactly one`,
        );
      }
      const root = el.content.firstElementChild;
      el._prontoHasForms = formsIn(root).length > 0;
      el._prontoHasHatches = Boolean(root.matches?.("[data-hatch]") || root.querySelector("[data-hatch]") !== null);
      el._prontoHasNested = root.querySelector("[data-live]") !== null;
      el._prontoHasKeys = Boolean(root.matches?.("[data-key]") || root.querySelector("[data-key]") !== null);
      el._prontoPlan = bindingPlan(root);
      const when = el.getAttribute("data-when");
      if (when === null) return { el, admits: null };
      // A data-when is matched against the row itself, so its values are
      // literals — the closed grammar exhaustiveness lint can enumerate. A
      // placeholder here would compare rows against the brace text and admit
      // nothing, silently.
      if (PLACEHOLDER.test(when)) {
        throw new ProgramError(`region "${table}": data-when="${when}" carries a placeholder; data-when values are literals`);
      }
      const admits = parseFilter(when);
      if (admits === null) {
        throw new ProgramError(`region "${table}": data-when="${when}" is outside the translatable fragment subset`);
      }
      return { el, admits };
    });
    let templates = compile(own);
    // First match in document order wins. A row no template admits is a broken
    // invariant — exhaustiveness is lint's job, and the runtime holds no
    // fallback shape.
    const templateFor = (row) => {
      const t = templates.find(({ admits }) => admits === null || admits.every((p) => p(row)));
      if (t === undefined) {
        throw new KindAdmissionError(`region "${table}": no template admits row ${JSON.stringify(row.id)}`);
      }
      return t.el;
    };
    const projection = region.dataset.project === undefined
      ? []
      : parseProjection(region.dataset.project, table);
    if (projection.length > 0 && templates.length === 0) {
      throw new ProjectionError(
        `region "${table}" is a slot and declares data-project; a projection states facts about a set of rows`,
      );
    }
    const displayOrder = region.dataset.displayOrder === undefined ? [] : parseDisplayOrder(region.dataset.displayOrder, table);
    if (region.dataset.displayOrder !== undefined && templates.length === 0) {
      throw new OrderError(`region "${table}" is a slot and declares data-display-order`);
    }
    // data-exit-motion="none": this list's rows leave in the pass that loses
    // them, with no exit motion.
    const exitMotion = region.getAttribute("data-exit-motion");
    if (exitMotion !== null && exitMotion !== "none") {
      throw new ProgramError(`region "${table}": data-exit-motion="${exitMotion}"; the one value is "none"`);
    }
    if (exitMotion !== null && templates.length === 0) {
      throw new ProgramError(`region "${table}" is a slot and declares data-exit-motion; a slot has no rows to leave`);
    }
    const exits = exitMotion === null;
    const opts = {};
    if (region.dataset.filter) {
      opts.filter = fromEnclosing(() => interpolateFilter(region.dataset.filter, ctx), table, "data-filter");
    }
    if (region.dataset.select) opts.select = region.dataset.select;
    // One read per row, which a trip each would flood the server with. A list of them with nothing
    // to say while empty fills in behind the screen, whose reader waited on all of them to see any.
    if (screenOpts.mountUnits !== false && region.parentElement?.closest("[data-id]")) {
      opts.perRow = true;
      if (region.dataset.empty === undefined && region.querySelector(":scope > template[data-item]") !== null) opts.fillsIn = true;
    }
    // Carried in opts as well as passed to query, because the store keys a
    // maintained view on the whole read — order included — and subscribe is
    // handed nothing but opts.
    const order = region.dataset.order === undefined ? undefined : parseOrder(region.dataset.order, table);
    if (region.dataset.order) opts.order = orderOf(order, ctx, table);
    if (templates.length === 0) opts.singleton = true;
    const dependencies = new Set([
      ...(region.dataset.reads ?? "").split(",").map((table) => table.trim()).filter(Boolean),
      ...[...region.attributes].filter((attr) => attr.name.startsWith("data-read-"))
        .map((attr) => parseReadSpec(attr.value).table),
    ]);
    if (dependencies.size) opts.reads = [...dependencies];
    // The machine is the writer of the initial fact: without data-empty-row a
    // singleton machine region binds a row synthesized from the filter's
    // equalities — facts about any row this region can ever show — plus
    // {field: initial}. The pk must be pinned or the first transition's put
    // has no key to write: a precondition, not a fallback.
    const mounted = region.dataset.machine === undefined
      ? []
      : declaredCharts(region.dataset.machine, table);
    let fallbackRow;
    if (region.dataset.emptyRow) {
      // Resolved against the enclosing row, as the filter is: a draft nested in
      // the row it edits starts from that row. A value that is one whole
      // placeholder keeps the column's type and its null.
      fallbackRow = fromEnclosing(() => Object.fromEntries(
        Object.entries(declared(region.dataset.emptyRow, table, "data-empty-row")).map(([k, v]) => [k,
          typeof v !== "string" ? v
          : WHOLE_PLACEHOLDER.test(v) ? lookup(v.slice(1, -1), ctx) ?? null
          : PLACEHOLDER.test(v) ? interpolate(v, ctx) : v]),
      ), table, "data-empty-row");
    }
    else if (mounted.length > 0 && templates.length === 0) {
      const spec = parseFilterSpec(opts.filter ?? "") ?? [];
      const eqs = Object.fromEntries(spec.filter((s) => s.op === "eq").map((s) => [s.col, s.value]));
      if (eqs.id === undefined) {
        throw new ProgramError(
          `machine region "${table}" has no data-empty-row and its filter pins no id=eq.; the machine's first write would have no key`,
        );
      }
      // Schema defaults are literal values; expression defaults are performed
      // by the store. Filter facts and each chart's initial state own their
      // columns over the defaults, including parallel charts' disjoint fields.
      fallbackRow = {
        ...Object.fromEntries((cfg.schema?.[table]?.fields ?? [])
          .filter((f) => Object.hasOwn(f, "default")).map((f) => [f.name, f.default])),
        ...eqs,
      };
      for (const chart of mounted) {
        let initialVal = chart.initial;
        let node = chart.states?.[initialVal];
        while (node?.initial && node?.states?.[node.initial]) {
          initialVal = `${initialVal}.${node.initial}`;
          node = node.states[node.initial];
        }
        fallbackRow[chart.field] = initialVal;
      }
    }
    // A chart's first write from the fallback states the fallback's columns
    // where the row is still absent (see `absent` in wireEvents).
    region._prontoFallbackRow = fallbackRow;
    // Which row the region stands for: a list's first; a slot's one row, or
    // its fallback where it has none. A slot matching more than one stands
    // for none (the render refuses it).
    const shownRow = (rows) => templates.length > 0 ? rows[0] : rows.length > 1 ? undefined : rows[0] ?? fallbackRow;
    // The region's read answered at once from what the tab holds, as a
    // chart's turn reads it (see `view` in wireEvents); undefined where the
    // store cannot answer without a trip. And whether it ever can.
    region._prontoAnswer = () => {
      const rows = store.answer?.(table, opts.order, opts);
      if (rows === undefined) return undefined;
      const shown = shownRow(rows);
      return shown === undefined ? [] : [shown];
    };
    region._prontoAnswers = store.answers?.(table, opts);
    let currentRow;
    // The slot's one ctx, mutated in place across refreshes. bind() wires each
    // listener once, and the step/worldOf closures it captures read this
    // object — a fresh ctx per refresh would pin every named read and hidden
    // value to the first row the slot ever bound.
    const slotCtx = {
      params: ctx.params,
      enclosing: enclosingOf(ctx),
      inert: ctx.inert,
      messages: ctx.messages,
      i18n: ctx.i18n,
      cfg: ctx.cfg,
      get timeZone() { return ctx.timeZone; },
      preferredLocales: ctx.preferredLocales,
      adapters: ctx.adapters,
      // The entity a bound column belongs to, for the formats that resolve a
      // declaration rather than render the value as it stands.
      table,
      get locale() {
        return ctx.locale ?? currentLocale;
      },
      row: undefined,
    };
    // A named template may reference itself, so nesting depth is data-driven
    // and its floor is a leaf whose child read returns no rows. Cyclic data
    // removes the floor: the same (template, row) pair hydrating inside itself
    // re-derives an identical subtree forever. The repeat is caught as the
    // cycle closes, before the descent floods the store.
    const chainInto = (tmpl, row) => {
      const link = `${table}:${String(row.id)}`;
      if ((ctx.chain ?? []).some((c) => c.tmpl === tmpl && c.link === link)) {
        throw new TemplateCycleError(
          `region "${table}": row ${JSON.stringify(row.id)} recurses into its own shape — the data cycles`,
        );
      }
      return [...(ctx.chain ?? []), { tmpl, link }];
    };
    /**
     * The rows as they are bound. `currentRows` keeps the stored ones: a
     * machine reads its row off those, and a derived column reaching a
     * transition would widen what a chart is decidable from.
     *
     * `eq`'s value resolves against this region's own ctx, which is the
     * enclosing row mutated in place — so the answer follows the parameter
     * without the node being rebuilt.
     */
    const projected = (rows) => {
      if (projection.length === 0 && displayOrder.length === 0) return rows;
      const merge = (row, derived) => ctx.inert === true
        ? new Proxy(row, { get: (t, f) => (Object.hasOwn(derived, f) ? derived[f] : t[f]) })
        : { ...row, ...derived };
      for (const row of rows) for (const p of projection) {
        if (ctx.inert !== true && p.name in row) {
          throw new ProjectionError(`region "${table}": data-project "${p.name}" is already a column of row ${JSON.stringify(row.id)}`);
        }
      }
      const dates = projection.filter((p) => p.kind === "date");
      if (dates.length > 0) rows = rows.map((row) => {
        const derived = {};
        for (const p of dates) {
          for (const column of p.columns) {
            if (!(column in row)) throw new ProjectionError(`region "${table}": data-project "${p.name}" reads {${column}}, not in row [${Object.keys(row)}]`);
          }
          const value = p.columns.map((column) => row[column]).find((value) => value != null && String(value).trim() !== "");
          derived[p.name] = localDate(value, ctx);
        }
        return merge(row, derived);
      });
      rows = displayRows(rows, displayOrder, table);
      const answers = projection.filter((p) => p.kind !== "date").map((p) => {
        if (p.kind !== "eq" && p.kind !== "at") return p;
        try {
          return { ...p, want: interpolate(p.value, ctx) };
        } catch (err) {
          // lookup's own error, which is a plain one: a clause naming a column
          // the enclosing row lacks is the same program error as one naming a
          // column its own rows lack, and has to reach a reader the same way.
          throw new ProjectionError(`region "${table}": data-project "${p.name}" — ${err.message}`);
        }
      });
      // A lane is the run of rows a neighbour clause walks, in the filter and
      // order the region already declares: the whole set unpartitioned, or the
      // rows sharing this row's own value in the partition column. Built once
      // per column named, so a partitioned projection stays one pass.
      const lanes = new Map();
      const laneOf = (col) => {
        let built = lanes.get(col);
        if (built !== undefined) return built;
        const runs = new Map();
        const at = new Array(rows.length);
        rows.forEach((row, i) => {
          // Unlike `eq`, a row that cannot be placed makes every OTHER row's
          // answer wrong too — the lane it belongs to is short by one — so
          // there is no pending carve-out to make here.
          if (col !== undefined && !(col in row)) {
            throw new ProjectionError(
              `region "${table}": data-project partitions by {${col}}, not in row [${Object.keys(row)}]`,
            );
          }
          const key = col === undefined ? "" : String(row[col]);
          let run = runs.get(key);
          if (run === undefined) runs.set(key, run = []);
          at[i] = run.length;
          run.push(i);
        });
        built = { runs, at };
        lanes.set(col, built);
        return built;
      };
      const lane = (p, row, i) => {
        const { runs, at } = laneOf(p.by);
        const run = runs.get(p.by === undefined ? "" : String(row[p.by]));
        const j = at[i];
        // An end names itself: wrapping is the pattern's decision and APG
        // makes it differently per pattern, so the projection declines it.
        if (p.kind === "next") return rows[run[Math.min(j + 1, run.length - 1)]].id;
        if (p.kind === "prev") return rows[run[Math.max(j - 1, 0)]].id;
        if (p.kind === "first") return rows[run[0]].id;
        return rows[run[run.length - 1]].id;
      };
      return rows.map((row, i) => {
        const derived = {};
        for (const p of answers) {
          if (p.kind === "index") derived[p.name] = i + 1;
          else if (p.kind === "count") derived[p.name] = rows.length;
          else if (p.kind === "at") derived[p.name] = String(i) === p.want ? "true" : "false";
          else if (p.kind === "changed") {
            for (const column of p.columns) {
              if (!(column in row)) {
                throw new ProjectionError(`region "${table}": data-project "${p.name}" reads {${column}}, not in row [${Object.keys(row)}]`);
              }
            }
            derived[p.name] = i === 0 || p.columns.some((column) => !Object.is(row[column], rows[i - 1][column])) ? "true" : "false";
          }
          else if (LANE_KINDS.has(p.kind)) derived[p.name] = lane(p, row, i);
          else if (p.kind === "eq") derived[p.name] = eqAnswer(row, p, table);
          // A kind parseProjection admits and this does not answer would
          // otherwise take whichever arm sits last, silently.
          else throw new ProjectionError(`region "${table}": no answer for clause kind "${p.kind}"`);
        }
        // A fixture row owns no keys, so a spread of one keeps nothing of it.
        return merge(row, derived);
      });
    };

    const dragging = templates.some(({ el }) => el.content.querySelector("[data-drag-handle]") !== null);


    // Item nodes persist across refreshes, keyed by row id. A surviving node
    // keeps its listeners, its focus, its scroll position and any transition
    // it is mid-way through, and only its bindings are patched — rebuilding
    // the list instead costs all four, and leaves no node alive long enough
    // for an enter or exit animation to play on.
    const live = new Map();
    // Rows playing their exit, still in the list.
    let exiting = 0;
    let currentRows = [];
    // The first paint is not an arrival: animating every row in on load reads
    // as the page still assembling itself, and delays the moment it looks
    // ready. Only rows that arrive afterwards play.
    let first = true;

    // Regions nested inside an item, excluding any that sit under a deeper
    // one — those belong to that region's own pass.
    // Scoped to the item: closest() would walk past it to the enclosing
    // region, and an attached node always has one — so every nested region
    // looked like someone else's and syncNested below re-hydrated nothing.
    const nestedOf = (node) =>
      [...rendererElements(node, "[data-live]")].filter((el) => ownedBy(el.parentElement, node));

    // A nested region's READ interpolates its parent's row, and is resolved
    // once at hydration. The node survives a refresh, so a read that no longer
    // matches the row it renders has to force a re-hydration, or the nested
    // region silently keeps querying the value its node was born with.
    //
    // Both halves of the read count. A closed order map moves with its key
    // exactly as a filter moves with its value, and the store keys a maintained
    // view on the whole read — so an order left out of this comparison is a
    // sortable header that writes its column and never re-reads.
    const syncNested = (entry) => {
      const present = nestedOf(entry.node);
      // One a newer template took out stops with it.
      for (const [el, held] of entry.nested) {
        if (present.includes(el)) continue;
        held.h.stop();
        entry.nested.delete(el);
      }
      return Promise.all(present.map(async (el) => {
        let pause;
        while ((pause = breathe?.())) {
          await pause;
          if (stopped) return;
        }
        const want = el.dataset.filter
          ? fromEnclosing(() => interpolateFilter(el.dataset.filter, entry.ctx), el.dataset.live, "data-filter")
          : undefined;
        const wantOrder = el.dataset.order === undefined
          ? undefined
          : orderOf(parseOrder(el.dataset.order, el.dataset.live), entry.ctx, el.dataset.live);
        // What this row says to the nested region other than its read: a
        // projection's parameter, an aria-activedescendant, a data-key naming
        // the form of whichever row is active. All of it moves without the
        // read moving, and nothing else re-binds it — the child subscribes to
        // its own table, which a write to THIS row never wakes. Re-rendering
        // keeps the nodes, and with them the reader's focus and selection.
        const held = entry.nested.get(el);
        if (held !== undefined && held.filter === want && held.order === wantOrder) {
          const bound = held.h.binds ? nestedBindings(el, entry.ctx) : "";
          // A restate reaches every nested region: a fold reading the route's
          // params, or a text binding one, moves with no read or binding of
          // its element moving, and a retarget restates the top regions alone.
          if (held.bound !== bound || restating) {
            held.bound = bound;
            return held.h.restate();
          }
          return;
        }
        held?.h.stop();
        const h = hydrateRegion(el, entry.ctx, false, entry.drawn);
        entry.nested.set(el, {
          h,
          filter: want,
          order: wantOrder,
          bound: h.binds ? nestedBindings(el, entry.ctx) : "",
        });
        return h.ready;
      }));
    };

    // The nested regions of a row, or of the slot, whose markup a newer
    // template has just brought on (`pairs`, each against its counterpart):
    // one still reading what it read takes the newer markup, and any other
    // stands as a fresh copy of the markup it now has, for the pass after to
    // hydrate as it would a stamp's. One the template took out is syncNested's.
    const retemplateNested = (nested, pairs, ready) => {
      for (const [el, from] of pairs) {
        const held = nested.get(el);
        if (held !== undefined && !moved(held.h, from)) {
          ready.push(held.h.retemplate(from));
          continue;
        }
        held?.h.stop();
        nested.delete(el);
        el.replaceWith(twin(from));
      }
    };

    // Stamps entry.node from tmpl and wires the forms the clone carries. The
    // wired closures read entry.ctx, which is mutated in place across
    // refreshes: a form on a surviving node must see the current row, not the
    // one its node was born with. The node itself counts: an item whose whole
    // markup is one form — a row of per-label file buttons, a per-row action —
    // is not inside itself, and querySelectorAll alone would leave it unwired,
    // clicking into silence.
    let standing = null;
    const stamp = (entry, tmpl) => {
      entry.presentation?.dispose();
      entry.presentation = undefined;
      // A row already drawn under this key — a served document's, or one
      // written into the markup — is the row's node from here on, and the
      // binding below brings it to the row as it is now. One an older template
      // drew is first morphed to this one's item (adoptTree). One map for the
      // pass: scanning the children per row kept a served list of thousands of
      // rows on the main thread for half a second, with the page looking ready.
      let node = null;
      if (first) {
        standing ??= new Map([...region.children].reverse().map((child) => [child.dataset?.id, child]));
        node = standing.get(String(entry.ctx.row.id)) ?? null;
      }
      entry.drawn = drawn && node !== null;
      // Adoption validates template paths except inside hatch-owned DOM.
      const canPlan = node === null || !tmpl._prontoHasHatches;
      if (node) {
        const item = tmpl.content.firstElementChild;
        if (region._prontoStale) {
          const fresh = twin(item);
          retainHostDomAttributes(node, fresh);
          morphTree(node, fresh, { slots: true });
        }
        adoptTree(item, node, { rows: !region._prontoStale, presentation: screenOpts.rowPresentation });
      } else {
        node = twin(tmpl.content.firstElementChild);
        node.dataset.id = entry.ctx.row.id;
      }
      // An id containing a placeholder needs the walk's data-id binding.
      if (canPlan && tmpl._prontoPlan !== undefined && !PLACEHOLDER.test(node.dataset.id)) {
        node._prontoPlanned = planned(tmpl._prontoPlan, node);
      }
      if (tmpl._prontoHasForms) {
        for (const form of formsIn(node)) {
          if (ownedBy(form, node)) wireForm(form, () => node.dataset.id, () => entry.ctx, region);
        }
      }
      entry.node = node;
      entry.tmpl = tmpl;
      // Set once the node's keys and affordances are attached. A pass that
      // throws mid-way — a row missing a column the item binds — leaves it
      // unset, so the pass that succeeds wires what the first did not reach
      // rather than taking the node for done.
      entry.wired = false;
    };

    const eachNested = (fn) => {
      for (const entry of live.values()) for (const n of entry.nested.values()) fn(n.h);
    };

    const dropAll = () => {
      eachNested((h) => h.stop());
      for (const entry of live.values()) entry.presentation?.dispose();
      live.clear();
    };

    // Set by stop(), and read after EVERY await that precedes a paint: the
    // store read and the nested mounts. A stopped handle's element is not gone,
    // because syncNested replaces a nested region's handle IN PLACE when the
    // enclosing row moves its read, so work still in flight from the outgoing
    // handle lands in the element the incoming one now owns — and lands second.
    let stopped = false;

    // Whether the pass in flight is still waiting on the store's answer, so
    // that a failure is told apart as the read's rather than the render's.
    let reading = false;
    const refresh = async (changes) => {
      const renderPass = new Map();
      const visit = visitEpoch;
      standing = null;
      reading = true;
      if (first && mounted.some(chart => {
        const shape = machineShape(chart);
        return shape.refs.length || [...shape.assignStrings].some(name => handlers.has(name));
      })) await store.waitForFlags?.(screenOpts.signal);
      const stored = await store.query(table, opts.order, opts);
      reading = false;
      if (stopped) return;
      let pause;
      while ((pause = breathe?.())) {
        await pause;
        if (stopped) return;
      }
      // A tab's own table with nothing in it has not been derived yet, which
      // says nothing of the rows a served document drew from the server's: the
      // adoption wiped them, and a deck's title blinked out for a second. A
      // per-row list standing in empty while its subset loads holds its served
      // items the same way until the load settles. A slot over a tab row a fold
      // states holds what it served too, until the fold has stated it; one with
      // a data-empty-row has its row already, and binds it.
      const underived = async () => cfg.schema?.[table]?.durability === "tab" && (await store.query(table, null, {})).length === 0;
      if (first && served !== undefined && stored.length === 0 &&
          (templates.length > 0
            ? [...region.children].some((child) => child.dataset.id !== undefined) && (stored.fillsIn === true || await underived())
            : region.children.length > 0 && region.dataset.emptyRow === undefined && await underived())) {
        if (stopped) return;
        finishOwn();
        return;
      }
      currentRows = stored;
      const rows = projected(stored);
      // Which rows this pass has to reconsider. null means all of them: a
      // first paint, a retry after an outage, or any wake the store could not
      // attribute to a delta.
      //
      // The delta names rows, never positions, so order below is still read
      // off the maintained array — 13 moves cost 0.1ms at 20 rows and have
      // never appeared in a profile.
      let dirty = null;
      if (Array.isArray(changes)) {
        dirty = new Set();
        for (const c of changes) {
          const id = c.value?.id ?? c.previousValue?.id;
          // A change we cannot attribute to a row makes the whole pass
          // unattributed; a wrong skip renders stale, which is the one
          // outcome worth spending a re-bind to avoid.
          if (id === undefined) {
            dirty = null;
            break;
          }
          dirty.add(String(id));
        }
      }
      // A derived column is a function of the whole set (index, count) or of a
      // value from outside the row (eq), so a row the delta never named can
      // still be showing a stale answer. Delta reconsideration is what that
      // costs, and on a long collection it is every row per pass.
      if (projection.length > 0) dirty = null;
      if (templates.length > 0) {
        {
          const toSync = [];
          const order = [];
          // The nodes not yet wired, which are the ones with anything left
          // to attach.
          const fresh = [];
          const seen = new Set();
          let arriving = 0;
          for (const row of rows) if (!live.has(String(row.id))) arriving += 1;
          const motion = isMountActive();
          const entering = motion && !first && arriving <= GESTURE;
          for (const row of rows) {
            let pause;
            while ((pause = breathe?.())) {
              await pause;
              if (stopped) return;
            }
            const key = String(row.id);
            seen.add(key);
            let entry = live.get(key);
            const arrived = entry === undefined;
            if (arrived) {
              const tmpl = templateFor(row);
              entry = {
                ctx: {
                  params: ctx.params,
                  enclosing: enclosingOf(ctx),
                  inert: ctx.inert,
                  messages: ctx.messages,
                  i18n: ctx.i18n,
                  cfg: ctx.cfg,
                  get timeZone() { return ctx.timeZone; },
                  preferredLocales: ctx.preferredLocales,
                  adapters: ctx.adapters,
                  table,
                  get locale() {
                    return ctx.locale ?? currentLocale;
                  },
                  row,
                  chain: chainInto(tmpl, row),
                },
                nested: new Map(),
              };
              stamp(entry, tmpl);
              live.set(key, entry);
              // Stamped before the node is in the document, so its arriving
              // style is the first one the browser ever computes for it.
              if (entering) playEnter(entry.node);
            } else {
              entry.ctx.row = row;
            }
            // An operator does not run when its input has not changed. A row
            // the delta did not name is already rendered from exactly this
            // value, so re-binding it would rebuild a body the reader may be
            // mid-selection in, and re-hydrate nested regions whose filters
            // cannot have moved.
            // A node not yet wired is bound whatever the delta says: its
            // first pass may have thrown before reaching it.
            if (arrived || dirty === null || dirty.has(key) || !entry.wired) {
              // A surviving row whose matched template changed re-stamps from
              // the new one: the old node's nested regions and hatches are
              // released exactly as the departed-row sweep releases them, and
              // DOM-private state (focus, selection, unsent text) goes with
              // the node — a kind flip is a shape change, not a patch.
              if (!arrived) {
                const tmpl = templateFor(row);
                if (tmpl !== entry.tmpl) {
                  entry.ctx.chain = chainInto(tmpl, row);
                  for (const n of entry.nested.values()) n.h.stop();
                  entry.nested.clear();
                  for (const el of hatchesIn(entry.node)) el._prontoHatch?.destroy();
                  const old = entry.node;
                  stamp(entry, tmpl);
                  if (old.isConnected) old.replaceWith(entry.node);
                }
              }
              // decision-offline-note-path: rows whose write is still
              // unconfirmed wear the pending badge. Deleted rather than set to
              // undefined — the DOMStringMap setter stringifies, so the badge
              // would stick on the literal "undefined" and never clear.
              if (row.$hasPendingWrites === true) entry.node.dataset.pending = "true";
              else if (entry.node.hasAttribute("data-pending")) delete entry.node.dataset.pending;
              // A node's first bind follows its template's plan; any later
              // one walks, since by then the row's markup is its own.
              const plan = entry.node._prontoPlanned;
              if (plan?.unbound) {
                plan.unbound = false;
                bindPlanned(entry.node, plan, entry.ctx, renderers, renderPass);
              } else {
                bindAttributes(entry.node, entry.ctx);
                bindTexts(entry.node, entry.ctx, renderers, renderPass);
              }
              if (screenOpts.rowPresentation) {
                if (!entry.presentation) {
                  const output = outputs?.mount(entry.node, row.id);
                  const presentation = screenOpts.rowPresentation.create(entry.node, table, output?.emit);
                  if (presentation) entry.presentation = {
                    admit: (value) => presentation.admit(value),
                    dispose() {
                      output?.revoke();
                      presentation.dispose();
                    },
                  };
                  else output?.revoke();
                }
                entry.presentation?.admit(row);
              }
              if (entry.tmpl._prontoHasHatches) bindHatches(entry.node, entry.ctx);
              if (entry.tmpl._prontoHasNested || entry.nested.size > 0) toSync.push(entry);
              if (!entry.wired) fresh.push(entry);
            }
            order.push(entry.node);
          }
          const departing = [];
          for (const [key, entry] of live) {
            if (!seen.has(key)) departing.push([key, entry]);
          }
          // A gesture's rows play their exit, unless the region's rows leave
          // without motion.
          const leaving = motion && exits && departing.length <= GESTURE;
          // Everything going and nothing mid-exit is the list emptied in one
          // call: taking ten thousand rows out one at a time costs twice what
          // taking them out together does.
          const wholesale = !leaving && order.length === 0 && exiting === 0;
          const release = (node) => {
            // A hatch holds a page-level message listener; the node going
            // away is what releases it.
            for (const el of hatchesIn(node)) el._prontoHatch?.destroy();
            if (!wholesale) node.remove();
          };
          for (const [key, entry] of departing) {
            entry.presentation?.dispose();
            for (const n of entry.nested.values()) n.h.stop();
            // A row on its way out stays in the list until its animation ends.
            // A thousand of them have no animation worth waiting for.
            if (leaving) {
              exiting += 1;
              playExit(entry.node, () => {
                exiting -= 1;
                release(entry.node);
              });
            } else release(entry.node);
            live.delete(key);
          }
          const placeListNodes = () => {
            if (wholesale) region.replaceChildren();
            else {
              const keep = new Set(order);
              for (const child of [...region.childNodes]) {
                if (keep.has(child) || child.dataset?.exit !== undefined) continue;
                child.remove();
              }
            }
            // Rows already in place at either end are left alone. Of the rest,
            // the longest run already in order stays, and every other row
            // moves.
            const skipExits = (child, step) => {
              while (child && child.dataset?.exit !== undefined) child = child[step];
              return child;
            };
            let start = 0;
            let head = skipExits(region.firstElementChild, "nextElementSibling");
            while (start < order.length && head === order[start]) {
              start += 1;
              head = skipExits(head.nextElementSibling, "nextElementSibling");
            }
            let end = order.length;
            let tail = skipExits(region.lastElementChild, "previousElementSibling");
            while (end > start && tail === order[end - 1]) {
              end -= 1;
              tail = skipExits(tail.previousElementSibling, "previousElementSibling");
            }
            const middle = order.slice(start, end);
            const at = new Map();
            let index = 0;
            for (let child = head; child && child !== order[end]; child = child.nextElementSibling) {
              if (child.dataset?.exit === undefined) at.set(child, index++);
            }
            const steady = steadyNodes(middle, at);
            // In order, each before the next row that stays, so rows arriving
            // into an empty list are appended as they come.
            const after = order[end] ?? null;
            let stays = 0;
            for (let k = 0; k < middle.length; k++) {
              const node = middle[k];
              if (steady.has(node)) continue;
              if (stays <= k) {
                stays = k + 1;
                while (stays < middle.length && !steady.has(middle[stays])) stays += 1;
              }
              const next = stays < middle.length ? middle[stays] : after;
              if (HAS_MOVE_BEFORE && node.isConnected) region.moveBefore(node, next);
              else region.insertBefore(node, next);
            }
            emptyNote(region, order.length === 0 ? region.dataset.empty : undefined, ctx, templates[0]?.el);
            const select = region.closest("select");
            if (select?._prontoBound !== undefined) {
              select.value = select._prontoBound;
              if (select.value === select._prontoBound) select._prontoBound = undefined;
            }
            fromEnclosing(() => bindElementAttributes(region, ctx), table, "own element");
            answerSettles();
          };
          const wireListNodes = () => {
            wireKeysOn(region);
            const nodes = fresh.map((f) => f.node);
            for (const f of fresh) if (f.tmpl._prontoHasKeys) wireKeysIn(f.node);
            const { deliver, apply } = wireEvents(region, nodes, () => currentRows, handlers, ctx, foldPass);
            const dragName = region.dataset.handler;
            if (handlers.has(dragName) && dragging) {
              wireDrag(region, nodes, () => currentRows, lateReduce(handlers, dragName), deliver, apply);
            }
            for (const f of fresh) f.wired = true;
            first = false;
            finishActions();
          };
          const progressive = first && screenOpts.fixtures !== true;
          if (progressive) {
            const stamped = toSync.filter((entry) => !entry.drawn);
            // A row's nested regions bind after it is in the document, which
            // fetches what it loads: what they have yet to bind waits.
            for (const entry of stamped) for (const child of rendererElements(entry.node, "[data-live]")) holdUnboundLoads(child);
            placeListNodes();
            for (const entry of stamped) markChildRegionsHydrating(entry.node, region);
            if (top) setListState(region, rows.length);
            finishOwn();
            if (screenOpts.onHeadReady && toSync.length > 0) {
              if (top && headFlushed) await headFlushed;
              else await Promise.resolve();
              if (stopped) return;
            }
          }
          await Promise.all(toSync.map(async (entry) => {
            let pause;
            while ((pause = breathe?.())) {
              await pause;
              if (stopped) return;
            }
            await syncNested(entry);
          }));
          if (stopped) return;
          if (!progressive) {
            placeListNodes();
            finishOwn();
          }
          wireListNodes();
        }
        if (top) setListState(region, rows.length);
      } else {
        // Singleton region: the row must exist (seed doctrine), except where
        // data-empty-row supplies the fallback for pipeline sinks whose row
        // only appears after the first source event.
        if (rows.length > 1) {
          // Its charts stand for no row now, and stop what they ran for one.
          region._prontoOutbox?.wake();
          throw new SlotCardinalityError(
            `slot region "${table}" (filter ${JSON.stringify(opts.filter ?? "")}) matched ${rows.length} rows; a slot binds at most one`,
          );
        }
        const row = shownRow(rows);
        currentRow = row;
        if (row === undefined) {
          // Vanished singleton (row deleted or its visibility revoked
          // mid-visit): the screen's "gone" state owns the frame. The output
          // goes with the input — leaving the last row's values standing is
          // how a deleted subject kept rendering itself under the notice
          // saying it was gone.
          //
          // Only an ABSENT attribute is refused below: the empty string is a
          // declaration that the region shows nothing, which a probe whose whole
          // output is its presence has no other way to state.
          //
          // `undeclaredSlot` refuses the same markup at generate, so an app
          // that was built cannot arrive here. What can is markup that never
          // went through one — a fixture, a harness, a screen served from
          // somewhere else — and the interpreter's contract is its own.
          if (top) {
            base = route.states?.includes("gone") ? "gone" : "empty";
            setState(base);
          }
          else if (region.dataset.empty === undefined) {
            throw new ProgramError(
              `slot region "${table}" (filter ${
                JSON.stringify(opts.filter ?? "")
              }) has no row and declares no empty treatment; a nested region has no screen state to say so with — give it data-empty, empty to mean it shows nothing, or a data-empty-row to bind instead`,
            );
          }
          clearBindings(region);
          unfolded = false;
          // The lists it held go with the row: left running, they would go on
          // painting the last row's children under the note.
          dropAll();
          emptyNote(region, region.dataset.empty, slotCtx);
          finishOwn();
          region._prontoReadReady = true;
          const parentForm = region.closest("form[data-action]");
          if (parentForm && parentForm._prontoWiring?.region !== region) readyForm(parentForm);
          return;
        }
        emptyNote(region, undefined);
        // A row arriving ends the screen's wait or its absence; a list beside
        // it still owns `empty`.
        if (top && ["loading", "gone"].includes(screen.dataset.state)) {
          base = "populated";
          setState(base);
        }
        if (
          !screenOpts.fixtures &&
          row !== fallbackRow &&
          typeof row.locale === "string" &&
          !params.locale &&
          row.locale !== currentLocale
        ) {
          // The shell fetches a catalogue when a language is first read, and a
          // row is the one reader it cannot see coming.
          if (screenOpts.messages && !(row.locale in screenOpts.messages)) {
            await screenOpts.ensureMessages?.(row.locale);
            if (stopped) return;
          }
          if (screenOpts.messages ? row.locale in screenOpts.messages : true) applyLocale(row.locale);
        }
        slotCtx.row = row;
        // A singleton has affordances too, and its one row is what they act
        // on: the reduce is handed it the way a list's is handed its rows.
        wireEvents(region, null, () => (currentRow === undefined ? [] : [currentRow]), handlers, slotCtx, foldPass);
        finishActions();
        bindAttributes(region, slotCtx);
        wireKeysIn(region);
        bindTexts(region, slotCtx, renderers, renderPass);
        // The lists a slot holds — an editor's choices, its goals — are
        // hydrated from its row as an item's are from its own. Its own
        // hydrating mark comes off before its units mount, so a presenter
        // measures the screen's boxes rather than `[data-hydrating] > *`'s
        // `display: none`.
        let slot = live.get(SLOT);
        if (slot === undefined) live.set(SLOT, slot = { node: region, ctx: slotCtx, drawn, nested: new Map() });
        if (first && !drawn && screenOpts.fixtures !== true) {
          markChildRegionsHydrating(region, region);
          finishOwn();
        }
        bindHatches(region, slotCtx);
        bindKinetics(region, slotCtx);
        if (first && !drawn && screenOpts.fixtures !== true) {
          if (screenOpts.onHeadReady && region.querySelector("[data-live]") !== null) {
            if (top && headFlushed) await headFlushed;
            else await Promise.resolve();
            if (stopped) return;
          }
        }
        await syncNested(slot);
        if (stopped) return;
        first = false;
        finishOwn();
      }
      region._prontoReadReady = true;
      boundIn.set(region, visit);
      returnRaces();
      for (const form of formsIn(region)) {
        if (form._prontoWiring?.region === region) readyForm(form);
      }
      const parentForm = region.closest("form[data-action]");
      if (parentForm) readyForm(parentForm);
    };
    let retryTimer;
    let retryMs = 2000;
    // Refreshes are serialized, and a wake arriving during one is coalesced
    // into a single follow-up. They share the keyed item map and the region's
    // children, so two overlapping passes can interleave: the older one's
    // departed-row sweep deletes an entry the newer one just created, and the
    // pass after that treats a surviving row as an arrival. The subscription's
    // own coalescing only debounces scheduling — it does not wait for the
    // refresh it scheduled.
    //
    // The follow-up carries the union of what the coalesced wakes named. The
    // first wake's delta alone would leave the rows a later one named bound to
    // values the pass never read; a wake naming nothing widens the follow-up
    // to everything.
    let running = false;
    let queued = false;
    let queuedChanges;
    const refreshSerially = async (changes, begin) => {
      if (running) {
        if (!queued) queuedChanges = changes;
        else if (queuedChanges !== undefined && changes !== undefined) queuedChanges = [...queuedChanges, ...changes];
        else queuedChanges = undefined;
        queued = true;
        return false;
      }
      // Counted by the tracked pass that calls it, queued passes included.
      running = true;
      try {
        do {
          queued = false;
          begin();
          checkSettlement(region);
          await refresh(changes);
          // Before a queued pass, which may take the answer's row away.
          if (!stopped) copies.drawn(region);
          if (queued) {
            await new Promise(resolve => setTimeout(resolve, 0));
            if (stopped) break;
          }
          // After the turn, in which a wake may still queue rows of its own.
          changes = queuedChanges;
          queuedChanges = undefined;
        } while (queued);
      } finally {
        running = false;
      }
      return true;
    };
    // A dead gateway must degrade, never crash: a failed read leaves the
    // region's DOM (and every form in it) standing, flips the screen to
    // network-error, and re-probes on a capped backoff until the store answers
    // again.
    //
    // The change set rides through to refresh. Every other caller — the first
    // paint, resume, the outage retry — passes nothing, which reconsiders
    // every row.
    // A pass that threw bound nothing it was handed, and the wake that clears
    // its retry carries only its own rows. The pass after a failure is a full
    // one whatever it was handed, or the rows the failed delta named stay
    // bound to values no pass read.
    let stale = false;
    // A nested region's first attempt, which is what its `ready` answers: the
    // enclosing row awaits it before it is painted, so a wake queued behind
    // the first read does not count it painted. A pass that ran settles it,
    // and so does one that failed: a read that never answers cannot hold the
    // row, its list or the screen, and the region says its outage until it
    // reads again (`outages`), so the screen says populated only once what it
    // shows is on it. Settled by the region's stop too, since a region gone
    // paints nothing more. A top region's `ready` is its first attempt.
    let paint;
    const painted = top ? undefined : new Promise((resolve, reject) => (paint = { resolve, reject }));
    let shown = false;
    // A top region's pass clears any network-error no region still says; a
    // nested region's clears only one it said.
    const recovered = (clears) => {
      const said = outages.delete(guarded);
      if ((clears || said) && outages.size === 0 && screen.dataset.state === "network-error") setState(base);
    };
    const readAgain = () => {
      clearTimeout(retryTimer);
      // Away or paused, the return is what reads again.
      if (documentAway || held !== "shown") return;
      retryTimer = setTimeout(guarded, retryMs);
    };
    // The region stands as it was drawn, and is read again on the backoff.
    const lost = (err, says) => {
      report(err);
      if (says) {
        outages.add(guarded);
        setState("network-error");
      }
      readAgain();
      retryMs = Math.min(retryMs * 2, 15000);
    };
    const answered = () => {
      if (stale || unfolded) return;
      clearTimeout(retryTimer);
      retryMs = 2000;
      recovered(top);
    };
    // What the region's fold reads is read for the region: lost, it is the
    // region's outage until a pass folds over it, whatever its rows answer.
    // The rows are not held for it.
    let unfolded = false;
    const foldPass = {
      run: 0,
      // A slot with no row has nothing to fold.
      gone: () => stopped || (templates.length === 0 && currentRow === undefined),
      lost(err) {
        unfolded = true;
        lost(err, true);
      },
      answered() {
        if (!unfolded) return;
        // The shell is leaving this screen, or failing to: nothing folds yet.
        if (!mutationActive()) return readAgain();
        unfolded = false;
        answered();
      },
    };
    let restating = false;
    const guarded = (changes) => {
      if (work.size === 0) breathe?.reset();
      const wasRunning = running;
      const pass = track((async () => {
        if (stopped || documentAway) return;
        let epoch = documentEpoch;
        clearTimeout(retryTimer);
        try {
          const ran = await refreshSerially(stale ? undefined : changes, () => { epoch = documentEpoch; });
          if (stopped) return;
          if (epoch !== documentEpoch && documentAway) {
            finishOwn();
            paint?.resolve();
            return;
          }
          stale = false;
          if (ran) {
            shown = true;
            paint?.resolve();
            answered();
          }
        } catch (err) {
          if (stopped) return;
          if (epoch !== documentEpoch) {
            stale = true;
            finishOwn();
            paint?.resolve();
            if (!documentAway && held === "shown") return guarded();
            return;
          }
          // A read lost in transit is read again below; a document is rendered once.
          if (err instanceof ProgramError || !reading || screenOpts.settleInitial) failed(err);
          stale = true;
          if (err instanceof ProgramError) {
            paint?.reject(err);
            throw err;
          }
          lost(err, top || (reading && !shown));
          finishOwn();
          paint?.resolve();
        }
      })());
      if (!wasRunning) refreshes.set(region, pass);
      return pass;
    };
    for (const dependency of dependencies) {
      const readers = derived.get(dependency) ?? new Set();
      readers.add(guarded);
      derived.set(dependency, readers);
    }
    const onWake = (changes) => {
      screenWakes++;
      return guarded(changes);
    };
    const subOpts = {
      ...opts,
      onError(err) {
        failed(err);
        report(err);
        setState("network-error");
        paint?.reject(err);
      },
    };
    let unsub = store.subscribe(table, onWake, subOpts);
    const detach = () => {
      clearTimeout(retryTimer);
      // An armed machine timer dies with the subscriptions — a wait expiring
      // on a torn-down region must not write into the live store — and a
      // chart standing nowhere is what lets resume's refresh re-arm the state.
      for (const chart of mounted) {
        endChart(region, chart.field);
        const held = region[`_prontoMachine_${chart.field}_chart`];
        if (held !== undefined) held.gone = true;
      }
      unsub?.();
      unsub = null;
    };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      if (top) populatedLists.delete(region);
      for (const dependency of dependencies) derived.get(dependency).delete(guarded);
      detach();
      dropAll();
      finishOwn();
      finishActions();
      paint?.resolve();
      recovered(false);
    };
    cleanups.push(stop);
    // A slot's forms act on its one row: wired as it hydrates, and as a newer
    // template brings more (retemplate).
    const wireSlotForms = () => {
      for (const form of rendererElements(region, "form[data-action]")) {
        if (!ownedBy(form, region)) continue;
        wireForm(form, () => currentRow.id, () => ({ params: ctx.params, row: currentRow }), region);
      }
    };
    if (templates.length === 0) {
      wireSlotForms();
      for (const el of rendererElements(region, "[data-bind-open]")) {
        if (ownedBy(el, region)) holdOpen(el, undefined);
      }
    }
    region._prontoReread = () => guarded();
    const attempt = guarded();
    attempt.then(finishActions, finishActions);
    // A nested region's ProgramError reaches its enclosing row through
    // `painted`, which rejects with it.
    if (!top) attempt.catch(() => {});
    // Cached controls route against local rows before revalidation finishes.
    const resumeRouting = () => {
      if (stopped) return;
      for (const machine of mounted) {
        const chart = region[`_prontoMachine_${machine.field}_chart`];
        if (chart) chart.gone = !mutationActive();
      }
      eachNested((h) => h.resumeRouting());
    };
    return {
      actionsReady,
      // The read it was hydrated with (moved).
      read: readOf(region),
      // Whether this region binds its own element from the row it hangs under
      // — the same condition that guards the call, and not re-derivable from
      // the DOM afterwards, since a first render sweeps the template away.
      binds: templates.length > 0,
      ready: top ? attempt : painted,
      // A re-render on the same rows, for a parent whose projection parameter
      // moved. Not resume(): the subscription is already standing.
      restate: () => {
        restating = true;
        return guarded().finally(() => { restating = false; });
      },
      // A newer template for the screen on show, `from` its counterpart of this
      // region, reading what it read (handle.morph). A list takes its items
      // from it and morphs each row it holds to its item in place, so a row
      // drawn before, or one stamped from now on, is the newer item's. A slot
      // morphs its own markup to the newer one. Either way the regions under
      // it follow (retemplateNested), and the pass after binds what changed,
      // wires what arrived and hydrates what was added, ending where a mount
      // of the newer template would.
      retemplate: async (from) => {
        const ready = [];
        if (templates.length === 0) {
          await morphScreen(region, from);
          const pairs = new Map();
          adoptTree(from, region, { rows: true, live: true, pairs, enter: true, presentation: screenOpts.rowPresentation });
          retemplateNested(live.get(SLOT)?.nested ?? new Map(), pairs, ready);
          wireSlotForms();
          preserveMorph?.();
          await Promise.all(ready);
          return guarded();
        }
        if (ref === undefined) {
          region._prontoItemTemplates = [...rendererElements(from, "template[data-item]")]
            .filter((t) => t.parentElement.closest("[data-live]") === from);
        }
        templates = compile(region._prontoItemTemplates);
        for (const entry of live.values()) {
          const tmpl = templateFor(entry.ctx.row);
          const item = tmpl.content.firstElementChild;
          const node = entry.node;
          morphTree(node, item.cloneNode(true), { slots: false });
          // The node is the newer item's shape now, which the plan it was
          // stamped with does not describe.
          node._prontoPlanned = undefined;
          const pairs = new Map();
          adoptTree(item, node, { rows: true, live: true, pairs, presentation: screenOpts.rowPresentation });
          entry.tmpl = tmpl;
          entry.ctx.chain = chainInto(tmpl, entry.ctx.row);
          retemplateNested(entry.nested, pairs, ready);
          for (const form of formsIn(node)) {
            if (ownedBy(form, node)) wireForm(form, () => node.dataset.id, () => entry.ctx, region);
          }
          // Keys and affordances attach once per element, so wiring the row
          // again reaches only what the newer item added.
          entry.wired = false;
        }
        preserveMorph?.();
        await Promise.all(ready);
        return guarded();
      },
      // The region's half of the leave/return contract in shell.js.
      pause: () => {
        detach();
        eachNested((h) => h.pause());
      },
      resumeRouting,
      resume: () => {
        resumeRouting();
        unsub ??= store.subscribe(table, onWake, subOpts);
        eachNested((h) => h.resume());
        return guarded();
      },
      stop,
    };
  }

  opts.signal?.throwIfAborted();
  const regions = [];
  const pending = [];
  for (const region of rendererElements(screen, "[data-live]")) {
    if (region.parentElement.closest("[data-live]")) continue;
    const h = hydrateRegion(region, screenCtx, true, served !== undefined);
    h.el = region;
    regions.push(h);
    pending.push(h.ready);
  }
  // What the screen wires outside every region, at its mount and again for a
  // newer template (each element once).
  const wireScreen = () => {
    // Screen chrome outside every region — a combobox's input sits beside the
    // listbox it drives, not inside it. Regions wire their own as they render.
    wireKeysIn(screen);

    // A hatch outside every region has no row to resynchronise against; its
    // props are whatever the screen-level {param.x} pass already resolved.
    for (const el of rendererElements(screen, "[data-hatch]")) {
      if (!el.closest("template") && !el.closest("[data-live]")) {
        // And no reduce either: wireEvents runs per region, so out here the
        // listener would never be attached and the unit's answers would go
        // nowhere, silently. A hatch whose event has to reach a handler lives
        // inside a region — the same class of wiring mistake as naming a unit no
        // app declared, and refused in the same place.
        if (onAttrs(el).length > 0) {
          throw new Error(`data-hatch="${el.dataset.hatch}" declares data-on-* outside every [data-live]`);
        }
        bindHatches(el, screenCtx);
      }
    }

    for (const form of rendererElements(screen, "form[data-action]")) {
      if (!form.closest("template") && !form.dataset.id && !form.closest("[data-live]")) {
        // A screen-level update/delete form addresses its row through its own
        // hidden id field (the {param.x} grammar) — the trash-note form sits
        // outside every region by design. Only a form with neither a region
        // nor a hidden id truly has no row context.
        const idField = form.querySelector('input[type="hidden"][name="id"]');
        wireForm(form, () => {
          if (idField?.dataset.value !== undefined) return resolveHidden(idField.dataset.value, { params });
          throw new Error("screen-level form has no row context");
        });
      }
    }
  };
  wireScreen();

  if (opts.onHeadReady) {
    track((async () => {
      if (opts.headLeads !== false) await Promise.all(regions.map((r) => r.el._prontoOwnReady));
      setTimeout(resolveHeadFlushed, 0);
      await opts.onHeadReady(screen, cas, settleActions);
    })()).catch((err) => {
      resolveHeadFlushed?.();
      failed(err);
    });
  }

  // The terminal owns the navigation stack, so it needs more than a teardown:
  // a screen it is holding for a back press is paused, not stopped. A morph
  // waiting on the newer template's modules meets either when it resumes.
  const stopScreen = () => {
    if (held === "stopped") return;
    held = "stopped";
    mounts.delete(share);
    if (share.count) progress();
    releaseNamedReads();
    const errors = [];
    for (const stop of [...regions.map(r => () => r.stop()), ...cleanups.splice(0)]) {
      try { stop(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "screen cleanup failed");
  };
  const abortScreen = () => stopScreen();
  opts.signal?.addEventListener("abort", abortScreen, { once: true });
  cleanups.push(() => opts.signal?.removeEventListener("abort", abortScreen));
  let screenBindings;
  const releaseScreenBindings = () => {
    screenBindings?.abort();
    screenBindings = undefined;
  };
  cleanups.push(releaseScreenBindings);
  const isShown = () => held === "shown" && !documentAway && isMountActive();
  const mountScreenBindings = () => {
    try {
      hostDom.start(screen, { messages: opts.messages, params, store, time: hostDomTime, templateBinding });
      if (opts.mountHostDom === false || !isShown() || screenBindings) return;
      screenBindings = new AbortController();
      const {signal} = screenBindings;
      if (route.commands && opts.handlers !== false) {
        bindCommands(screen, {root: screen, signal}, route.commands, nativeButtonCommand);
      }
      bindScreenShortcuts(screen, isShown, signal);
    }
    catch (error) {
      try { stopScreen(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], "screen mount failed"); }
      throw error;
    }
  };
  let hydrated = false;
  // Browser history can suspend the document while its reads are still in flight.
  const leaveDocument = (event) => {
    releaseScreenBindings();
    documentAway = true;
    documentEpoch += 1;
    if (!event.persisted) return stopScreen();
    for (const region of regions) region.pause();
  };
  const returnDocument = () => {
    if (!documentAway || held === "stopped") return;
    documentAway = false;
    if (held === "shown") track(Promise.all(regions.map((region) => region.resume())).then(() => {
      if (hydrated && !documentAway && held === "shown" && isMountActive()) mountScreenBindings();
    })).catch(failed);
  };
  globalThis.addEventListener("pagehide", leaveDocument);
  globalThis.addEventListener("pageshow", returnDocument);
  cleanups.push(() => {
    globalThis.removeEventListener("pagehide", leaveDocument);
    globalThis.removeEventListener("pageshow", returnDocument);
  });

  try { await withSignal(Promise.all(pending), opts.signal); opts.signal?.throwIfAborted(); }
  catch (error) {
    try { stopScreen(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], "screen mount failed"); }
    throw error;
  }
  settling = undefined;
  hydrated = true;
  if (regions.length === 0) {
    screen.dataset.state = route.states?.[0] ?? "populated";
  }

  if (!documentAway && held !== "stopped" && isMountActive()) mountScreenBindings();
  // A newer template for the screen on show (the service worker's
  // revalidation): its skeleton is brought to it in place, then each region
  // (retemplate). A region it adds, or whose read it changes, is hydrated
  // where it stands, as the mount would have, and one it drops is stopped.
  const morph = async (newHtml) => {
    const next = prepare(newHtml);
    // Everything the mount refuses or loads before anything hydrates, before
    // the running screen or anything it reads by name is touched: a template
    // that cannot be taken leaves the screen as it was.
    for (const scope of withTemplates(next)) {
      for (const el of rendererElements(scope, "[data-hatch]")) resolveUnit(el.dataset.hatch);
    }
    const named = templatesOf(next);
    const modules = opts.handlers === false ? null : {
      handlers: await loadHandlers(next, appBase, route, endowmentsMap, document),
      adapters: await loadAdapters(next, appBase, route, endowmentsMap, document),
      renderers: await loadRenderers(next, appBase, route, endowmentsMap, document),
    };
    namedTemplates = named;
    links = skeletonRoutes(newHtml);
    if (modules !== null) {
      for (const [name, module] of modules.handlers) handlers.set(name, module);
      adapters = modules.adapters;
      Object.assign(renderers, modules.renderers);
    }
    releaseScreenBindings();
    hostDom.stop();
    await morphScreen(screen, next);
    if (held === "stopped") return;
    const pairs = new Map();
    adoptTree(next, screen, { rows: true, live: true, pairs, presentation: screenOpts.rowPresentation });
    localize(screen);
    // Every list re-binds its rows, but a template moving on changes no row.
    const [state, standing] = [screen.dataset.state, base];
    const ready = [];
    for (const r of [...regions]) {
      const from = pairs.get(r.el);
      if (from !== undefined && !moved(r, from)) {
        ready.push(r.retemplate(from));
        pairs.delete(r.el);
        continue;
      }
      r.stop();
      regions.splice(regions.indexOf(r), 1);
    }
    for (const [el, from] of pairs) {
      const fresh = twin(from);
      el.replaceWith(fresh);
      const h = hydrateRegion(fresh, screenCtx, true, false);
      h.el = fresh;
      regions.push(h);
      ready.push(h.ready);
    }
    wireScreen();
    preserveMorph?.();
    await Promise.all(ready);
    base = standing;
    setState(state);
    // What it hydrated subscribed as it did, held or not.
    if (held === "paused") for (const r of regions) r.pause();
    if (held === "shown" && isMountActive()) mountScreenBindings();
  };
  // One at a time, in the order they arrive: each waits on the modules its
  // template names, and a later one landing first would be morphed back.
  let morphing = Promise.resolve();
  return {
    settle,
    present: mountScreenBindings,
    updateStyle: async (css) => {
      await installStyle(document, styleId, css, isMountVisible);
    },
    // A release's handlers, by pathname. A chain already running ends on the one it began on.
    updateHandlers: async (paths) => {
      const moved = [...handlers.keys()].flatMap((name) => {
        const file = route.files.handlers?.find((p) => p.split("/").pop() === `${name}.js`);
        return file !== undefined && paths.includes(new URL(file, appBase).pathname) ? [[name, file]] : [];
      });
      const taken = await Promise.all(moved.map(async ([name, file]) => [name, await loadModule(appBase, file, "handler", endowmentsMap, document)]));
      for (const [name, module] of taken) {
        actorOf.set(module, name);
        handlers.set(name, module);
      }
    },
    // Which template this screen was drawn from (templateHash).
    cas,
    get links() {
      return links;
    },
    retarget: async (nextParams) => {
      for (const key of Object.keys(params)) delete params[key];
      Object.assign(params, nextParams);
      localize(screen);
      await Promise.all(regions.map((region) => region.restate()));
    },
    pause: ({ preservePresentation = false } = {}) => {
      releaseScreenBindings();
      if (!preservePresentation) hostDom.stop();
      if (held !== "shown") return;
      held = "paused";
      if (share.count) progress();
      for (const r of regions) r.pause();
      for (const race of races.values()) race.suspend();
      releaseNamedReads();
      return Promise.allSettled([...mutationWrites]);
    },
    resume: async ({ onInteractionReady } = {}) => {
      if (held !== "paused") {
        if (held === "shown") onInteractionReady?.();
        return;
      }
      held = "shown";
      const epoch = ++visitEpoch;
      for (const region of regions) region.resumeRouting();
      onInteractionReady?.();
      if (held !== "shown" || visitEpoch !== epoch) return;
      await Promise.all(regions.map((r) => r.resume()));
      if (held === "shown" && visitEpoch === epoch && isMountActive()) mountScreenBindings();
    },
    stop: stopScreen,
    // Its words written again, in the catalogues as they now stand.
    localize: () => localize(screen),
    morph: (newHtml, { preserve } = {}) => {
      const turn = morphing.then(async () => {
        preserveMorph = preserve;
        try { await morph(newHtml); }
        finally { preserveMorph = undefined; }
      });
      morphing = turn.then(() => {}, () => {});
      return turn;
    },
  };
}

/** The hash of a screen's template text: what a document says it was rendered
 * from (`pronto-cas`, document.js), and what a shell holding the template it
 * fetched recomputes to know whether the screen on show is that template's.
 * Synchronous and dependency-free, so a renderer and a page compute it alike;
 * it witnesses which text, and guards nothing. */
export function templateHash(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

/** A region whose children are rows: it states item templates, or names one. */
function listRegion(el) {
  if (!el.hasAttribute("data-live")) return false;
  if (el.hasAttribute("data-template")) return true;
  return [...rendererElements(el, "template[data-item]")].some((t) => t.parentElement.closest("[data-live]") === el);
}

/**
 * Takes `to` over as the render of `from`, the same template prepared
 * (interpretScreen's prepare). A served screen is its template's tree with
 * every binding resolved and every list's rows where its item templates stood.
 * What a render holds only in memory —
 * a placeholder attribute's template, a list's item templates — is read off
 * the template and set on the node it became. A served tree that is not that
 * render is refused, not half adopted.
 *
 * `rows`: whether the rows a list holds were stamped from this template's
 * items, or must be morphed to them as they are adopted. `live`: `to`
 * is a screen already running, whose regions own everything under them; each
 * region met is set in `pairs` against its counterpart in `from`. `enter`:
 * `to` is a region taking its own markup over, which it owns down to the
 * regions under it.
 */
function adoptTree(from, to, { rows, live = false, pairs, enter = false, presentation }) {
  if (from.localName !== to.localName) {
    throw new ProgramError(`the served screen has <${to.localName}> where its template has <${from.localName}>`);
  }
  const stash = { ...from._prontoAttrs };
  for (const { name, value } of [...from.attributes]) {
    if (!regionAttr(name) && PLACEHOLDER.test(value)) stash[name] ??= value;
  }
  if (Object.keys(stash).length > 0) to._prontoAttrs = stash;
  else delete to._prontoAttrs;
  // Names a field instead of showing one, so the element states it as written.
  if (stash["data-bind-open"] === undefined) to.removeAttribute("data-bind-open");
  else to.setAttribute("data-bind-open", stash["data-bind-open"]);
  // Typed into before the shell arrived: an edit its binding must not
  // overwrite, as one typed after is. A running control's value is its
  // binding's, set apart from the attribute, and says nothing of the reader.
  if (
    !live && stash["data-value"] !== undefined && (to.localName === "input" || to.localName === "textarea") &&
    !["checkbox", "radio", "hidden"].includes(to.type) &&
    to.value !== (to.localName === "textarea" ? to.textContent : to.getAttribute("value") ?? "")
  ) {
    guardEdits(to);
    to._prontoDirty = true;
  }
  copyHostDomOwnership(from, to);
  if (ownsHostDomChildren(from) || from.localName === "template" || from.hasAttribute("data-hatch") || from.hasAttribute("data-text") || presentation?.owns?.(from)) return;
  if (from.hasAttribute("data-live") && !enter) {
    if (live) {
      pairs?.set(to, from);
      return;
    }
    if (listRegion(from)) {
      to._prontoItemTemplates = [...rendererElements(from, "template[data-item]")]
        .filter((t) => t.parentElement.closest("[data-live]") === from);
      if (!rows) to._prontoStale = true;
      return;
    }
  }
  const theirs = [...to.children];
  let at = 0;
  for (const child of [...from.children]) {
    const counterpart = theirs[at++];
    if (counterpart === undefined) {
      throw new ProgramError(`the served screen lacks the <${child.localName}> its template states under <${from.localName}>`);
    }
    adoptTree(child, counterpart, { rows, live, pairs, presentation });
  }
  if (at === theirs.length) return;
  // A slot whose row is gone draws its note after its markup (emptyNote), and
  // the slot's first pass takes it down or keeps it.
  if (from.hasAttribute("data-live") && at === theirs.length - 1) {
    to._prontoEmpty = theirs[at];
    return;
  }
  throw new ProgramError(`the served screen has ${theirs.length - at} element(s) under <${from.localName}> its template does not state`);
}

/**
 * Brings `live` to `markup` in place with morphlex: nodes that match are kept,
 * with the reader's focus, selection and unsent input in them
 * (preserveChanges). A list's rows are the store's and a hatch's frame its
 * unit's, so neither is entered, and a slot is entered only when `slots` says
 * so — on a served screen, whose slots nothing has bound yet; a running slot
 * wired its markup when it hydrated. What a binding shows — a bound text, a
 * bound attribute — stays as it is until the binding writes it: the markup
 * says only `{column}` there, while a region's own attributes are its read
 * and the markup's to state. The state is the screen's own, never the
 * template's.
 */
export async function morphScreen(live, markup, { slots = false } = {}) {
  if (!live || live.nodeType !== 1) throw new Error("morphScreen: the live screen is missing");
  if (!markup || markup.nodeType !== 1) throw new Error("morphScreen: the markup has no root element");
  morphlex ??= await import("./vendor/morphlex.js");
  const target = markup.cloneNode(true);
  // A URL prepare() took off until its row binds goes back on as the template
  // it was, so the hook below sees a binding rather than an attribute the
  // template dropped.
  const restore = (from, to) => {
    copyHostDomOwnership(from, to);
    for (const [name, template] of Object.entries(from._prontoAttrs ?? {})) {
      const held = from.getAttribute(name);
      if (held === null || (name === "src" && held === BLANK_PIXEL)) to.setAttribute(name, template);
    }
    for (let i = 0; i < from.children.length; i++) restore(from.children[i], to.children[i]);
  };
  restore(markup, target);
  retainHostDomAttributes(live, target);
  const scroll = [live, ...live.querySelectorAll('*')].filter(ownsHostDomScroll)
    .map(element => ({element, top: element.scrollTop, left: element.scrollLeft}));
  morphTree(live, target, { slots, modal: hasActiveHostDomModal(live) });
  for (const {element, top, left} of scroll) if (live.contains(element)) {
    element.scrollTop = top;
    element.scrollLeft = left;
  }
}

// Loaded by the first morph: a screen whose template has not moved on never
// asks for it. A row is morphed only after its screen was (adoptTree).
let morphlex = null;

/** morphScreen's walk over a target it may consume. */
function morphTree(live, target, { slots, modal = false }) {
  // Prepared templates guard new forms; an existing ready form only takes
  // authored attributes. An authored inert form carries no pending marker.
  const preserveReadiness = (from, to) => {
    if (!from._prontoForm || from.hasAttribute("data-form-pending") || !to.hasAttribute("data-form-pending")) return;
    to.removeAttribute("data-form-pending");
    to.removeAttribute("inert");
    to.removeAttribute("aria-busy");
  };
  if (modal) retainHostDomDocumentAttributes(live, target);
  copyHostDomOwnership(target, live);
  preserveReadiness(live, target);
  // The state is the screen's and the key the row's, never the template's.
  const own = (name) => name === "data-state" || name === "data-id";
  // A region's attributes are its read, which no binding writes over, so they
  // are the template's to state with their placeholders.
  for (const { name, value } of [...target.attributes]) {
    if (own(name) || (PLACEHOLDER.test(value) && !regionAttr(name))) continue;
    if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  }
  // What data-image-src bound is no template's to state, so its absence there says nothing.
  // The template decides: one moving to a plain src takes the srcset away with it.
  const imageBinding = (name) => name === "src" || name === "srcset";
  for (const { name } of [...live.attributes]) {
    if (own(name) || target.hasAttribute(name) || preservesHostDomAttribute(live, name)) continue;
    if (!(imageBinding(name) && target.hasAttribute("data-image-src"))) live.removeAttribute(name);
  }
  const imageTemplated = new WeakSet();
  const halted = new WeakSet();
  morphlex.morphInner(live, target, {
    preserveChanges: true,
    beforeNodeVisited: (from, to) => {
      if (modal) retainHostDomDocumentAttributes(from, to);
      copyHostDomOwnership(to, from);
      preserveReadiness(from, to);
      if (to.nodeType === 1 && to.hasAttribute("data-image-src")) imageTemplated.add(from);
      if (to.nodeType === 1 && to.hasAttribute("data-live") && (!slots || listRegion(to))) halted.add(from);
      return true;
    },
    beforeChildrenVisited: (from) =>
      from.nodeType !== 1 || !(ownsHostDomChildren(from) || halted.has(from) || from.hasAttribute("data-hatch") || from.hasAttribute("data-text")),
    beforeAttributeUpdated: (el, name, value) =>
      value === null ? !preservesHostDomAttribute(el, name) && !(imageBinding(name) && imageTemplated.has(el)) : !PLACEHOLDER.test(value) || regionAttr(name),
  });
}

/** A copy of a prepared tree, carrying what prepare() holds only in memory:
 * the template of each attribute it took off. */
function twin(from) {
  const to = from.cloneNode(true);
  const carry = (a, b) => {
    copyHostDomOwnership(a, b);
    if (a._prontoAttrs !== undefined) b._prontoAttrs = { ...a._prontoAttrs };
    if (a.localName === "template" && a.children.length === 0 && a.content && b.content) {
      for (let i = 0; i < a.content.children.length; i++) carry(a.content.children[i], b.content.children[i]);
    }
    for (let i = 0; i < a.children.length; i++) carry(a.children[i], b.children[i]);
  };
  carry(from, to);
  return to;
}
