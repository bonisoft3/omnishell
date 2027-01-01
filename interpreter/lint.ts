import { PASTED_TYPES } from "./action-binding.js";
import { referencedChart } from "./row-attachments.js";
// The terminal's markup rules: what a screen's data-* vocabulary may say,
// stated beside the vocabulary itself (fragment.js) so the plugin that
// publishes the grammar also publishes its rules. pronto's derive.ts
// orchestrates these per app; the terminal's own tests exercise them here —
// nothing in this file touches the filesystem or an app.

import {
  embedDeps,
  parseMutationWrites,
  machineCandidates,
  machineShape,
  parseEmbeds,
  parseFilterSpec,
  parseLimit,
  parseOrder,
  parseReadSpec,
  parseSelect,
  PLACEHOLDER,
  PLACEHOLDERS,
  SITE_URL,
  routeOf, optionalSegment } from "./fragment.js";

type Unique = { name: string; cols: string[]; where?: string };
export type Entity = {
  table: string;
  durability: string;
  fields: {
    name: string;
    type: string;
    pk?: boolean;
    unique?: boolean;
    default?: string | number | boolean | null;
    defaulted?: boolean;
  }[];
  uniques?: Unique[];
  access?: { mode: string; owner?: string; shared?: unknown };
};
type Spec = { col: string; op: string; value?: string }[] | null;

const STYLE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const SCRIPT = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
// One preprocessing for every reader: commented-out markup renders nothing,
// and a script body is program text the HTML parser never turns into
// elements, so a scanner that still saw either would derive reads, vet
// machines, count items, or claim slots for tags the DOM never mounts — and
// the readers would disagree with each other about what the screen says. An
// app-owned script holding a markup-shaped string is ordinary.
const strip = (html: string) => html.replace(SCRIPT, "").replace(STYLE, "").replace(COMMENT, "");
// Both authored quoting styles, matching what the DOM parser hands the
// interpreter — a single-quoted attribute must not be visible to one checker
// and invisible to another.
const ATTR = /\s(data-[a-z][a-z0-9_-]*)=(?:"([^"]*)"|'([^']*)')/g;

const decode = (v: string) =>
  v.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export function resolveMachineMarkup(html: string, bindings: Record<string, unknown> = {}, screen = ""): string {
  return html.replace(new RegExp(`${COMMENT.source}|${SCRIPT.source}|${STYLE.source}|${ANY_TAG.source}`, "gi"), (tag, closing, _name, attrText) => {
    if (closing === undefined || closing) return tag;
    const attrs = attrMap(attrText);
    if (!attrs.has("data-machine-ref")) return tag;
    if (!attrs.has("data-live")) throw new Error("data-machine-ref on a tag with no data-live");
    if (attrs.has("data-machine")) throw new Error("data-machine-ref and data-machine cannot share a region");
    const chart = referencedChart(bindings, attrs.get("data-cortex"), attrs.get("data-machine-ref"), screen);
    const json = JSON.stringify(chart).replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return tag.replace(QATTR("data-machine-ref"), () => ` data-machine='${json}'`);
  });
}

/** Tables read, handler modules bound, and filter fragments authored by one
 * screen's markup. A filter's table is the tag's own anchor: `data-live` on a
 * region, `data-entity` on a delete form. */
export function scanScreen(
  html: string,
): { tables: string[]; handlers: string[]; adapters: string[]; filters: { table: string; filter: string }[] } {
  const tables = new Set<string>();
  const handlers = new Set<string>();
  // An adapter is a Jessie module like a reduce, and a different ROLE: it ends
  // in a map of pure functions rather than one function, and the cage it loads
  // in is endowed. Kept apart here so every reader downstream — the loader, the
  // load check, the battery — asks about it in the role it actually has.
  const adapters = new Set<string>();
  const filters: { table: string; filter: string }[] = [];
  for (const [, closing, , attrText] of strip(html).matchAll(ANY_TAG)) {
    if (closing === "/") continue;
    const attrs = attrMap(attrText);
    for (const [name, value] of attrs) {
      if (name === "data-live") tables.add(value);
      else if (name === "data-reads") {
        for (const t of value.split(",")) if (t.trim() !== "") tables.add(t.trim());
      } else if (name.startsWith("data-read-")) {
        // A named read: its table joins the screen's set, its filter part is
        // anchored to that table for R2 exactly as a data-filter is.
        const read = parseReadSpec(value);
        tables.add(read.table);
        if (read.filter !== undefined) filters.push({ table: read.table, filter: read.filter });
      } else if (binds(name)) handlers.add(value);
      else if (name === "data-value-adapter") adapters.add(value);
    }
    const filter = attrs.get("data-filter");
    if (filter !== undefined) {
      const table = attrs.get("data-live") ?? attrs.get("data-entity");
      if (table === undefined) throw new Error(`data-filter="${filter}" on a tag with no data-live or data-entity`);
      filters.push({ table, filter });
    }
  }
  return { tables: [...tables].sort(), handlers: [...handlers].sort(), adapters: [...adapters].sort(), filters };
}

/** One read a screen's markup makes, as pronto's #Read states it: the
 * filter's clauses without their values, the tables its select embeds, and
 * the columns of every order it can be in. */
export type ScreenRead = {
  table: string;
  /** data-live (a region's own read), data-reads (a whole table a reduce
   * reads) or data-read-<name> (a reduce's named read). */
  kind: "live" | "reads" | "named";
  /** Inside an enclosing data-live region, so its placeholders resolve against
   * that region's row. */
  nested: boolean;
  /** The lists stamping it, as indices into the screen's reads: each region
   * whose item template it is inside, each naming that template, and the lists
   * stamping those in turn. It reads once per row of each; empty, it reads
   * once, as a slot binds one row. */
  lists: number[];
  route: "server" | "snapshot" | "whole" | "view";
  /** Absent where the server computes the filter. */
  clauses?: { col: string; op: string }[];
  embeds?: string[];
  limit?: number;
  orders: string[];
};

/** A write a screen's markup states: a form, a chart's effect, or a reduce,
 * recorded as op `reduce` on its region's table. A reduce is code bound to an
 * event (data-on-<event>, a drag's data-handler): its updates put, patch and
 * delete, and its effects upsert and delete by filter, on whatever tables its
 * module names, which are not the markup's to say. */
export type ScreenWrite = { table: string; op: string; filter?: string };

/** One named control of a form: the table the form writes, the column the
 * control submits, and the native constraints the browser refuses on before
 * any rule's message shows. Numeric bounds are read off number and range
 * controls alone; a date's min is a date. */
export type ScreenControl = {
  table: string;
  name: string;
  type: string;
  required: boolean;
  minlength?: number;
  maxlength?: number;
  min?: number;
  max?: number;
  step?: number | "any";
};

const CONTROLS = new Map([
  ["input", "input"],
  ["textarea", "textarea"],
  ["select", "select"],
  ["ui-select", "select"],
  ["ui-combobox", "select"],
  ["ui-date-picker", "date"],
  ["ui-slider", "range"],
  ["ui-password-input", "password"],
  ["ui-otp-input", "text"],
]);
// Every attribute of a control, not the data- ones alone: `name`, `type` and
// the native constraints carry no prefix, and a boolean one has no value.
const EVERY_ATTR = /\s([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
function everyAttr(attrText: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, key, dq, sq, bare] of attrText.matchAll(EVERY_ATTR)) out.set(key.toLowerCase(), decode(dq ?? sq ?? bare ?? ""));
  return out;
}
function controlOf(table: string, tag: string, attrs: Map<string, string>): ScreenControl {
  const name = attrs.get("name") as string;
  const type = tag === "input" ? (attrs.get("type") ?? "text").toLowerCase() : tag;
  const num = (k: string): number | undefined => {
    const v = attrs.get(k);
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error(`<${tag} name="${name}"> states ${k}="${v}", not a number`);
    return n;
  };
  const control: ScreenControl = { table, name, type, required: attrs.has("required") };
  for (const k of ["minlength", "maxlength"] as const) {
    const n = num(k);
    if (n !== undefined) control[k] = n;
  }
  if (type === "number" || type === "range") {
    for (const k of ["min", "max"] as const) {
      const n = num(k);
      if (n !== undefined) control[k] = n;
    }
    const step = attrs.get("step");
    if (step !== undefined) control.step = step === "any" ? "any" : num("step") as number;
  }
  return control;
}

/** Whether an attribute binds a reduce: a data-on-<event>, data-on-mutation
 * among them, or a data-handler, which a region's drag calls. */
const binds = (name: string) => name === "data-handler" || name.startsWith("data-on-");

/** A read as #Read states it, routed by the function the store routes it by. */
function readOf(
  table: string,
  kind: ScreenRead["kind"],
  nested: boolean,
  lists: number[],
  filter: string | undefined,
  select: string | undefined,
  orders: string[],
): ScreenRead {
  const spec = parseFilterSpec(filter ?? "") as Spec;
  const embeds = parseSelect(select) as { table: string }[] | null;
  const limit = parseLimit(filter) as number | undefined;
  return {
    table,
    kind,
    nested,
    lists,
    route: routeOf(spec, embeds, limit),
    ...(spec === null ? {} : { clauses: spec.map(({ col, op }) => ({ col, op })) }),
    embeds: embedDeps(select, table),
    ...(limit === undefined ? {} : { limit }),
    orders: [...new Set(orders.flatMap((o) => o.split(",").filter(Boolean).map((k) => k.split(".")[0])))],
  };
}

/** Every order a data-order can be in: the literal, or each a closed map
 * names. */
function ordersOf(spec: string | undefined, table: string): string[] {
  if (spec === undefined) return [];
  const order = parseOrder(spec, table);
  return order.literal !== undefined ? [order.literal] : Object.values(order.of as Record<string, string>);
}

/** Every read and write one screen's markup states, in document order; a
 * reduce in a named template is recorded last, on each region that stamps it. */
export function screenAccess(html: string, onLive?: (table: string, tag: string) => void): { reads: ScreenRead[]; writes: ScreenWrite[]; controls: ScreenControl[] } {
  const reads: ScreenRead[] = [];
  const writes: ScreenWrite[] = [];
  const controls: ScreenControl[] = [];
  const reduced = new Set<string>();
  const reduce = (table: string) => {
    if (reduced.has(table)) return;
    reduced.add(table);
    writes.push({ table, op: "reduce" });
  };
  // A named item template is stamped by each region naming it in
  // data-template and by the region holding it, as machineRegions reads it.
  const referrers = new Map<string, string[]>();
  const refer = (name: string, table: string) => referrers.set(name, [...referrers.get(name) ?? [], table]);
  const stamped: string[] = [];
  // The same, as the reads of the lists stamping each item template, filled
  // once every region naming one has been read.
  const stampers = new Map<string, number[]>();
  const stampersOf = (name: string) => stampers.get(name) ?? stampers.set(name, []).get(name) as number[];
  const stamps: { lists: number[]; templates: number[][] }[] = [];
  type Open = { tag: string; live?: string; read?: number; named?: string; stampers?: number[]; form?: string };
  walkTags<Open>(html, (tag, attrText, stack) => {
    const attrs = attrMap(attrText);
    const live = attrs.get("data-live");
    const enclosing = stack.findLast((f) => f.live !== undefined)?.live;
    const templates = stack.flatMap((f) => f.stampers === undefined ? [] : [f.stampers]);
    // A named template outside every region is stamped by the lists naming it.
    const nested = enclosing !== undefined || templates.length > 0;
    const stamp = () => {
      const lists: number[] = [];
      stamps.push({ lists, templates });
      return lists;
    };
    let read: number | undefined;
    // The region a reduce here is wired in, or the named template whose
    // stampers wire it.
    const near = stack.findLast((f) => f.live !== undefined || f.named !== undefined);
    if (live !== undefined) {
      onLive?.(live, tag);
      read = reads.length;
      reads.push(readOf(live, "live", nested, stamp(), attrs.get("data-filter"), attrs.get("data-select"), ordersOf(attrs.get("data-order"), live)));
      const template = attrs.get("data-template");
      if (template !== undefined) {
        refer(template, live);
        stampersOf(template).push(read);
      }
    }
    const outputs = parseMutationWrites(attrs.get("data-mutation-writes"));
    if (outputs !== null && (!attrs.has("data-on-mutation") || live === undefined)) throw new Error("data-mutation-writes requires a data-live region with data-on-mutation");
    for (const table of outputs ?? []) reduce(table);
    if ([...attrs.keys()].some(binds)) {
      if (live !== undefined || near?.live !== undefined) reduce(live ?? near?.live as string);
      else if (near?.named !== undefined) stamped.push(near.named);
    }
    for (const t of (attrs.get("data-reads") ?? "").split(",")) {
      if (t.trim() !== "") reads.push(readOf(t.trim(), "reads", nested, stamp(), undefined, undefined, []));
    }
    for (const [name, value] of attrs) {
      if (!name.startsWith("data-read-")) continue;
      const spec = parseReadSpec(value);
      reads.push(readOf(spec.table, "named", nested, stamp(), spec.filter, undefined, spec.order === undefined ? [] : [spec.order]));
    }
    const action = attrs.get("data-action");
    const entity = attrs.get("data-entity");
    const form = tag === "form" && action !== undefined && entity !== undefined ? entity : undefined;
    if (form !== undefined) {
      writes.push({ table: form, op: action as string, ...(attrs.has("data-filter") ? { filter: attrs.get("data-filter") } : {}) });
    }
    const within = stack.findLast((f) => f.form !== undefined)?.form;
    if (within !== undefined && CONTROLS.has(tag)) {
      const every = everyAttr(attrText);
      if (every.has("name")) controls.push(controlOf(within, CONTROLS.get(tag)!, every));
    }
    if (tag !== "template" || !attrsOf(attrText).has("data-item")) return { tag, live, read, form };
    const named = attrs.get("data-name");
    const holder = stack.findLast((f) => f.tag === "template" || f.live !== undefined);
    const held = holder?.read === undefined ? [] : [holder.read];
    if (named !== undefined && holder?.live !== undefined) refer(named, enclosing as string);
    if (named === undefined) return { tag, live, read, stampers: held };
    stampersOf(named).push(...held);
    return { tag, live, read, named, stampers: stampersOf(named) };
  });
  for (const name of stamped) for (const table of referrers.get(name) ?? []) reduce(table);
  // stamps[i] is reads[i]'s. A list stamped by another stamps a read once per
  // row of both, whether its template is nested in the outer one's or named.
  const direct = stamps.map(({ templates }) => templates.flat());
  const closure = (i: number, seen: Set<number>): Set<number> => {
    for (const j of direct[i]) if (!seen.has(j)) closure(j, seen.add(j));
    return seen;
  };
  stamps.forEach(({ lists }, i) => lists.push(...[...closure(i, new Set())].sort((a, b) => a - b)));
  return { reads, writes, controls };
}

/**
 * R2: the columns a filter names that are not fields of its table's entity.
 *
 * The one filter grammar decides what counts as a column: a `limit` or an
 * `offset` pages the rows, and a fragment the parser calls server-computed (an
 * embed path, fts) names nothing this rule may judge — the server resolves
 * those against its own schema.
 */
export function unknownColumns(filter: string, fields: string[]): string[] {
  const spec: Spec = parseFilterSpec(filter);
  if (spec === null) return [];
  return [...new Set(spec.filter((p) => p.op !== "offset").map((p) => p.col).filter((c) => !fields.includes(c)))];
}

/** One tag's valued data-* attributes by name, either quoting style,
 * entities decoded. */
export const attrMap = (attrText: string): Map<string, string> =>
  new Map([...` ${attrText}`.matchAll(ATTR)].map(([, name, dq, sq]): [string, string] => [name, decode(dq ?? sq)]));

const QATTR = (name: string) => new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`);

/** One tag's attributes as the DOM parser hands them to the interpreter:
 * either quoting style, entities decoded, and `has` for the valueless
 * spelling (`data-item`), whose `(?:[\s=]|$)` tail is what stops it matching
 * a longer name that starts the same way. */
const attrsOf = (attrText: string) => ({
  attr: (name: string): string | undefined => {
    const a = QATTR(name).exec(` ${attrText}`);
    return a ? decode(a[1] ?? a[2]) : undefined;
  },
  has: (name: string): boolean => new RegExp(`\\s${name}(?:[\\s=]|$)`).test(` ${attrText}`),
});

/** A route hole and the region read that fills it; `filter` is the region's whole
 * data-filter, since whether the store answers it locally is decided over all of
 * its clauses. */
export type ParamPlan = { route: string; param: string; table: string; column: string; op: string; filter: string; select?: string };

/**
 * Where each `:param` gets a real value, read off the SCREEN MARKUP.
 *
 * The markup is the only statement of it: a region names its table in
 * `data-live` and its predicate in `data-filter`, and pronto's derive pass
 * carries neither into the program on purpose, so shell.yaml has no `reads:`
 * to consult.
 *
 * A param is named by ONE route's markup, so a plan is scoped to that route: an
 * `:id` is a category on one screen and an expense on another, and a plan keyed
 * by the name alone fills the second route with the first route's value, which
 * matches no row.
 *
 * A param with no plan is a coverage hole exactly like one whose plan fails to
 * resolve — the route wearing it goes unchecked — so it comes back as
 * `unplanned` rather than being dropped.
 *
 * Only tags declaring BOTH attributes count: `data-text="{param.month}"`
 * states where a param is printed, which nothing can be resolved from.
 */
export function paramPlans(
  routes: { path: string; screen?: string }[],
  markup: Record<string, string>,
): { plans: ParamPlan[]; unplanned: { route: string; param: string }[] } {
  const plans = new Map<string, ParamPlan>();
  const wanted = new Map<string, { route: string; param: string }>();
  for (const route of routes) {
    for (const seg of route.path.split("/")) {
      // An optional segment's values are its entries', never a row's.
      if (!seg.startsWith(":") || seg.endsWith("?")) continue;
      const param = seg.slice(1);
      const key = `${route.path} ${param}`;
      wanted.set(key, { route: route.path, param });
      const re = new RegExp(`([\\w.]+)=([a-z]+(?:\\([^)]*\\))?)\\.(?:\\*\\{param\\.${param}\\}\\*|\\{param\\.${param}\\})(?=&|$)`);
      const consider = (found: ParamPlan) => {
        const held = plans.get(key);
        if (held === undefined || (held.op !== "eq" && found.op === "eq")) plans.set(key, found);
      };
      for (const [, closing, , attrText] of strip(markup[route.path] ?? "").matchAll(ANY_TAG)) {
        if (closing === "/") continue;
        const attrs = attrMap(attrText);
        const table = attrs.get("data-live");
        const filter = attrs.get("data-filter");
        if (table !== undefined && filter !== undefined) {
          // e.g. `slug=eq.{param.slug}`, `created_at=lt.{param.when}`,
          // `article_tag.tag=eq.{param.name}`, `search=plfts(simple).{param.q}`
          // The placeholder must BE the value, not part of one: a composite like
          // `bucket=eq.{param.month}:{id}` names the param without yielding
          // anything a route can be filled with, and without the terminator the
          // winner is whichever region is declared first.
          const m = filter.match(re);
          if (m) {
            // An `eq` plan is the only one a reader can answer by echoing a row's
            // value, so it wins over one the markup happened to declare first.
            const select = attrs.get("data-select");
            consider({ route: route.path, param, table, column: m[1], op: m[2], filter, ...(select === undefined ? {} : { select }) });
            if (plans.get(key)?.op === "eq") break;
          }
        }
        for (const [name, value] of attrs) {
          if (!name.startsWith("data-read-")) continue;
          const read = parseReadSpec(value);
          if (read.filter === undefined) continue;
          const m = read.filter.match(re);
          if (!m) continue;
          consider({ route: route.path, param, table: read.table, column: m[1], op: m[2], filter: read.filter });
          if (plans.get(key)?.op === "eq") break;
        }
        if (plans.get(key)?.op === "eq") break;
      }
      if (!plans.has(key) && route.screen) {
        type Frame = { tag: string; table?: string; filter?: string };
        walkTags<Frame>(markup[route.path] ?? "", (tag, attrText, stack) => {
          const attrs = attrMap(attrText);
          const table = attrs.get("data-live");
          const filter = attrs.get("data-filter");
          const enclosing = stack.findLast((frame) => frame.table !== undefined);
          const column = attrs.get(`data-param-${param}`)?.match(/^\{([\w]+)\}$/)?.[1];
          if (tag === "a" && attrs.get("data-route") === route.screen && column && enclosing?.table && enclosing.filter !== undefined) {
            const others = route.path.split("/").filter((part) => part.startsWith(":") && !part.endsWith("?") && part.slice(1) !== param).map((part) => part.slice(1));
            const bound = others.every((other) => {
              const field = attrs.get(`data-param-${other}`)?.match(/^\{([\w]+)\}$/)?.[1];
              return field !== undefined && enclosing.filter!.split("&").includes(`${field}=eq.{param.${other}}`);
            });
            if (bound) consider({ route: route.path, param, table: enclosing.table, column, op: "eq", filter: `${enclosing.filter}&${column}=eq.{param.${param}}` });
          }
          return { tag, table, filter };
        });
      }
    }
  }
  return {
    plans: [...plans.values()],
    unplanned: [...wanted].filter(([key]) => !plans.has(key)).map(([, hole]) => hole)
      .sort((a, b) => `${a.route} ${a.param}`.localeCompare(`${b.route} ${b.param}`)),
  };
}

export type MachineRegion = {
  table: string;
  machine: string;
  /** Every chart on this region, this one included: the group a row-sharing
   * rule is about. */
  parallel: string[];
  emptyRow?: string;
  filter?: string;
  /** Every chain of regions it is stamped under, each innermost first: what
   * a row-stamped filter is stamped from. A named template contributes one
   * chain per region that references it by data-template and one for the
   * region whose own content holds it, and none when no region does either. */
  enclosing: Enclosing[][];
};

type Enclosing = { table: string; filter?: string; select?: string };

/** Every data-machine region in one screen's markup, with the attributes its
 * validity depends on. Single-quoted values are the norm here — a machine is
 * JSON, whose own quotes are double. A machine is read from `region.dataset`
 * and from nowhere else, so a data-machine off a region binds nothing: a
 * precondition, not a shape this rule may guess at. */
export function machineRegions(html: string): MachineRegion[] {
  const out: MachineRegion[] = [];
  // `named` is a template[data-item][data-name]: a chain stops there and goes
  // on through each region that stamps it, which `referrers` holds.
  type Open = { tag: string; table?: string; filter?: string; select?: string; named?: string };
  // The lexical regions up to the nearest named template, and that template.
  const reach = (stack: Open[]): { chain: Enclosing[]; via?: string } => {
    const chain: Enclosing[] = [];
    for (let i = stack.length - 1; i >= 0; i--) {
      const { table, filter, select, named } = stack[i];
      if (named !== undefined) return { chain, via: named };
      if (table !== undefined) chain.push({ table, filter, ...(select === undefined ? {} : { select }) });
    }
    return { chain };
  };
  const referrers = new Map<string, { chain: Enclosing[]; via?: string }[]>();
  const refer = (name: string, entry: { chain: Enclosing[]; via?: string }) => {
    const entries = referrers.get(name);
    if (entries === undefined) referrers.set(name, [entry]);
    else entries.push(entry);
  };
  // Whether the nearest region holds the open tag in its own content: a
  // template between them keeps it out of the region's querySelector.
  const lexical = (stack: Open[]): boolean => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].tag === "template") return false;
      if (stack[i].table !== undefined) return true;
    }
    return false;
  };
  const found: { region: Omit<MachineRegion, "enclosing">; chain: Enclosing[]; via?: string }[] = [];
  walkTags<Open>(html, (tag, attrText, stack) => {
    const { attr, has } = attrsOf(attrText);
    const { chain, via } = reach(stack);
    const ref = attr("data-template");
    if (ref !== undefined && attr("data-live") !== undefined) {
      refer(ref, { chain: [{ table: attr("data-live") as string, filter: attr("data-filter"), ...(attr("data-select") === undefined ? {} : { select: attr("data-select") }) }, ...chain], via });
    }
    const named = tag === "template" && has("data-item") ? attr("data-name") : undefined;
    // hydrateRegion takes every item template whose nearest region it is,
    // named or not, so that region stamps it too.
    if (named !== undefined && lexical(stack)) refer(named, { chain, via });
    const frame = { tag, table: attr("data-live"), filter: attr("data-filter"), select: attr("data-select"), named };
    const machine = attr("data-machine");
    if (machine === undefined) return frame;
    const table = attr("data-live");
    if (table === undefined) throw new Error(`data-machine on a tag with no data-live`);
    // A list is several charts on one region, and every rule below is a
    // chart's — so the list becomes entries, each carrying the siblings it
    // shares a row with for the one rule that is the GROUP's.
    let parsed: unknown;
    try {
      parsed = JSON.parse(machine);
    } catch {
      throw new Error(`data-machine is not JSON`);
    }
    const raw = Array.isArray(parsed) ? parsed : [parsed];
    const parallelCharts: unknown[] = [];
    for (const chart of raw) {
      if (chart && typeof chart === "object" && (chart as Record<string, unknown>).type === "parallel") {
        const p = chart as Record<string, unknown>;
        if ("context" in p) throw new Error("chart context is not supported; declare the entity's field defaults");
        const states = (p.states ?? {}) as Record<string, Record<string, unknown>>;
        for (const [regionName, regionNode] of Object.entries(states)) {
          if ("context" in regionNode) throw new Error("chart context is not supported; declare the entity's field defaults");
          parallelCharts.push({
            field: regionNode.field ?? regionName,
            initial: regionNode.initial,
            on: { ...(p.on as object), ...(regionNode.on as object) },
            states: regionNode.states ?? {},
            after: regionNode.after,
            always: regionNode.always,
            onDone: regionNode.onDone,
            entry: regionNode.entry,
            exit: regionNode.exit,
          });
        }
      } else {
        parallelCharts.push(chart);
      }
    }
    const parallel = parallelCharts.map((c) => JSON.stringify(c));
    for (const one of parallel) {
      found.push({
        region: { table, machine: one, parallel, emptyRow: attr("data-empty-row"), filter: attr("data-filter") },
        chain,
        via,
      });
    }
    return frame;
  });
  // A template stamped inside itself is stamped first under whatever stamps
  // the outermost copy, so a chain revisiting a name adds no way in.
  const chains = (chain: Enclosing[], via: string | undefined, seen: string[]): Enclosing[][] =>
    via === undefined ? [chain] : seen.includes(via) ? [] : (referrers.get(via) ?? []).flatMap((r) =>
      chains(r.chain, r.via, [...seen, via]).map((outer) => [...chain, ...outer])
    );
  for (const { region, chain, via } of found) out.push({ ...region, enclosing: chains(chain, via, []) });
  return out;
}

/** The reason parallel charts on one region are not disjoint, or null.
 *
 * They share a row, which is the point — one write, several charts' columns —
 * and it is also the whole hazard: a column two charts write has two writers
 * and no arbiter, so which value survives is which chart stepped last. The
 * field counts as a written column, because it is. */
export function parallelLint(charts: Machine[]): string | null {
  const owner = new Map<string, string>();
  for (const chart of charts) {
    if (chart.field === undefined) continue;
    const cols = [chart.field, ...machineWrites(chart, undefined).map((w) => w.col)].filter(
      (c): c is string => typeof c === "string",
    );
    for (const col of cols) {
      const held = owner.get(col);
      if (held !== undefined && held !== chart.field) {
        return `the charts over "${held}" and "${chart.field}" both write "${col}" — parallel charts share the ` +
          `row and hold disjoint columns, or which value survives is which chart stepped last`;
      }
      owner.set(col, chart.field);
    }
  }
  return null;
}

const ANY_TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "source", "track", "wbr",
]);
// The end tags HTML lets a following sibling stand in for. Every stack walker
// below models them, because a stack that did not would put `<li>a<li>b` in
// one frame while the DOM the interpreter queries and stamps from has two.
const CLOSED_BY: Record<string, string[]> = {
  li: ["li"],
  p: ["p"],
  tr: ["tr", "td", "th"],
  td: ["td", "th"],
  th: ["td", "th"],
  dt: ["dt", "dd"],
  dd: ["dt", "dd"],
  option: ["option"],
  thead: ["thead", "tbody", "tfoot"],
  tbody: ["thead", "tbody", "tfoot"],
  tfoot: ["thead", "tbody", "tfoot"],
};

/** The open frames a start tag closes on its own, innermost first. */
function implied<T extends { tag: string }>(stack: T[], tag: string): T[] {
  const closes = CLOSED_BY[tag];
  if (closes === undefined) return [];
  const out: T[] = [];
  while (stack.length > 0 && closes.includes(stack[stack.length - 1].tag)) out.push(stack.pop() as T);
  return out;
}

/** Each start tag of a screen's markup, in document order, with the frames of
 * the elements open around it as the DOM nests them. `visit` returns the
 * tag's own frame, pushed unless the element is void or self-closed;
 * `closed` is handed each frame as its element ends, the document's end
 * included. */
function walkTags<F extends { tag: string }>(
  html: string,
  visit: (tag: string, attrText: string, stack: F[]) => F,
  closed: (frame: F) => void = () => {},
): void {
  const stack: F[] = [];
  for (const [, closing, rawTag, attrText] of strip(html).matchAll(ANY_TAG)) {
    const tag = rawTag.toLowerCase();
    if (closing === "/") {
      const at = stack.findLastIndex((f) => f.tag === tag);
      if (at >= 0) for (const frame of stack.splice(at)) closed(frame);
      continue;
    }
    for (const frame of implied(stack, tag)) closed(frame);
    const frame = visit(tag, attrText, stack);
    if (VOID.has(tag) || /\/\s*$/.test(attrText)) closed(frame);
    else stack.push(frame);
  }
  for (const frame of stack) closed(frame);
}

export type Slot = {
  table: string;
  filter?: string;
  select?: string;
  /** Authored inside an item template, so the interpreter hydrates it from an
   * enclosing region's row — `syncNested` is its only non-top caller — and no
   * screen state stands for it. */
  nested: boolean;
  /** Whether the region states what it renders with no row: `data-empty`'s
   * copy, or a row to bind instead — `data-empty-row`, or the one a machine
   * synthesizes from its initial. */
  declares: boolean;
};

/** Every slot — a `data-live` region with no `template[data-item]` where the
 * interpreter's querySelector would see one — with the filter its cardinality
 * depends on and what it says about holding no row. Template content is a
 * boundary exactly as it is in the DOM: an item template marks only the
 * regions between it and its nearest enclosing template, because a deeper
 * template lives in content the outer region's querySelector cannot reach. A
 * region referencing a named template (`data-template`) is a list — the shape
 * lives elsewhere in the screen. */
export function slotRegions(html: string): Slot[] {
  const out: Slot[] = [];
  type Open = { tag: string; item: boolean; slot?: Slot; list?: boolean };
  walkTags<Open>(html, (tag, attrText, stack) => {
    const { attr, has } = attrsOf(attrText);
    const item = tag === "template" && has("data-item");
    if (item) {
      for (let i = stack.length - 1; i >= 0 && stack[i].tag !== "template"; i--) {
        if (stack[i].slot !== undefined) stack[i].list = true;
      }
    }
    const table = attr("data-live");
    const open: Open = { tag, item };
    if (table !== undefined) {
      open.slot = {
        table,
        filter: attr("data-filter"),
        nested: stack.some((o) => o.item),
        // A valueless `data-empty` is the empty string in the dataset the
        // interpreter reads, so presence is what counts, not a value.
        declares: has("data-empty") || has("data-empty-row") || has("data-machine"),
      };
      const select = attr("data-select");
      if (select !== undefined) open.slot.select = select;
      open.list = attr("data-template") !== undefined;
    }
    return open;
  }, ({ slot, list }) => {
    if (slot !== undefined && list !== true) out.push(slot);
  });
  return out;
}

/** The reason a slot would render nothing without saying so, or null. Only a
 * nested one owes the declaration: a top-level slot moves the screen to `gone`
 * or `empty`, and either is a frame the reader can see. */
export function undeclaredSlot(slot: Slot): string | null {
  if (!slot.nested || slot.declares) return null;
  return "is nested and declares no empty treatment: give it data-empty, empty to mean it shows nothing, " +
    "or a data-empty-row to bind instead";
}

export type FormatBinding = {
  /** Verbatim data-text-format: a built-in, or an app renderer's basename. */
  format: string;
  /** One {placeholder} of the element's data-text, as authored. */
  expr: string;
  /** The region whose row the element binds — its own data-live, or the
   * nearest enclosing one. Absent where the element sits under none. */
  table?: string;
};

/** Every formatted binding on a screen, one per placeholder. Template content
 * is no boundary here: an item template's markup binds a row of the region
 * holding it, which is the table the stack already carries. */
export function formatBindings(html: string): FormatBinding[] {
  const out: FormatBinding[] = [];
  walkTags<{ tag: string; table?: string }>(html, (tag, attrText, stack) => {
    const { attr } = attrsOf(attrText);
    const own = attr("data-live");
    const format = attr("data-text-format");
    const text = attr("data-text");
    if (format !== undefined && text !== undefined) {
      // Its own region first, when it is one: the interpreter binds a region's
      // own data-text in that region's context, not its parent's (bindTexts is
      // handed the region as its scope and matches it).
      const table = own ?? stack.findLast((f) => f.table !== undefined)?.table;
      for (const [, expr] of text.matchAll(PLACEHOLDERS)) out.push({ format, expr, table });
    }
    return { tag, table: own };
  });
  return out;
}

/** Why a formatted binding cannot resolve what it renders, or null.
 *
 * `number` is held only to numeric columns when the schema declares one — a
 * derived column (`data-project`'s index, count, lanes) is a number the schema
 * never mentions, and refusing it would be a rule about the wrong layer.
 * `datetime`, `date`, `date-medium`, `time`, `language`, `plain`, and app
 * renderers (such as `money`) resolve no `#Field` constraint here. */
export function formatLint(b: FormatBinding, entity: Entity | undefined): string | null {
  if (b.format !== "number") return null;
  const column = /^\w+$/.test(b.expr) ? entity?.fields.find((f) => f.name === b.expr) : undefined;
  if (column === undefined || ["int", "bigint", "int32", "int64", "double", "decimal"].includes(column.type)) return null;
  return `data-text-format="number" reads {${b.expr}}, which is ${column.type} on "${b.table}"`;
}

export type KindedRegion = { table: string; whens: (string | undefined)[]; projects?: string[] };

/** Every region's item-template data-when list, in document order — only
 * regions owning at least one item template appear; undefined is a default
 * template. Ownership follows the interpreter's nearest enclosing region,
 * stopping at template content boundaries. */
export function kindedRegions(html: string): KindedRegion[] {
  const out: KindedRegion[] = [];
  type Open = { tag: string; region?: KindedRegion };
  const stack: Open[] = [];
  // A region referencing a named template owns that template's data-when at
  // runtime; the reference resolves after the pass, once every data-name has
  // been seen. A dangling name is the interpreter's own hydrate error.
  const named = new Map<string, string | undefined>();
  const refs: { table: string; ref: string }[] = [];
  const emit = (r?: KindedRegion) => {
    if (r !== undefined && r.whens.length > 0) out.push(r);
  };
  for (const m of strip(html).matchAll(ANY_TAG)) {
    const [, closing, rawTag, attrText] = m;
    const tag = rawTag.toLowerCase();
    if (closing === "/") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        for (const { region } of stack.splice(i)) emit(region);
        break;
      }
      continue;
    }
    const { attr, has } = attrsOf(attrText);
    for (const { region } of implied(stack, tag)) emit(region);
    if (tag === "template" && has("data-item")) {
      const when = attr("data-when");
      const name = attr("data-name");
      if (name !== undefined) named.set(name, when);
      for (let i = stack.length - 1; i >= 0 && stack[i].tag !== "template"; i--) {
        if (stack[i].region !== undefined) {
          stack[i].region!.whens.push(when);
          break;
        }
      }
    }
    const table = attr("data-live");
    const ref = attr("data-template");
    const project = attr("data-project");
    const open: Open = { tag };
    if (table !== undefined) {
      if (ref !== undefined) refs.push({ table, ref });
      else {
        let projects: string[] | undefined;
        if (project !== undefined) {
          try {
            const parsed = JSON.parse(project);
            if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
              projects = Object.keys(parsed);
            }
          } catch {}
        }
        open.region = projects ? { table, whens: [], projects } : { table, whens: [] };
      }
    }
    if (VOID.has(tag) || /\/\s*$/.test(attrText)) {
      emit(open.region);
      continue;
    }
    stack.push(open);
  }
  for (const { region } of stack) emit(region);
  for (const { table, ref } of refs) {
    if (named.has(ref)) out.push({ table, whens: [named.get(ref)] });
  }
  return out;
}

/** The reasons a screen's item templates are unstampable: an item is exactly
 * one element, because stamping clones `content.firstElementChild` and the
 * interpreter refuses any other arity at hydrate. Only `template[data-item]`
 * is ever stamped — a template without it is invisible end to end — and a
 * named template goes through the same clone, so one predicate covers both.
 * Element children only: the emitter's indentation is text, and text is not
 * an item. */
export function templateArity(html: string): string[] {
  const out: string[] = [];
  type Item = { name?: string; when?: string; live?: string; children: string[] };
  type Open = { tag: string; live?: string; item?: Item };
  const stack: Open[] = [];
  const emit = (item?: Item) => {
    if (item === undefined || item.children.length === 1) return;
    // Every discriminator the screen offers, so three bad templates on one
    // screen are three distinguishable findings: a screen may hold many, and
    // an anonymous one has no other name.
    const which = `template[data-item]` +
      (item.name === undefined ? "" : `[data-name="${item.name}"]`) +
      (item.when === undefined ? "" : `[data-when="${item.when}"]`) +
      (item.live === undefined ? "" : ` in [data-live="${item.live}"]`);
    out.push(
      item.children.length === 0
        ? `${which} holds no element; an item is exactly one — give the template a single root element`
        : `${which} holds ${item.children.length} elements (${item.children.join(", ")}); ` +
          `an item is exactly one — wrap them in a single element`,
    );
  };
  for (const m of strip(html).matchAll(ANY_TAG)) {
    const [, closing, rawTag, attrText] = m;
    const tag = rawTag.toLowerCase();
    if (closing === "/") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        for (const frame of stack.splice(i)) emit(frame.item);
        break;
      }
      continue;
    }
    const { attr, has } = attrsOf(attrText);
    for (const frame of implied(stack, tag)) emit(frame.item);
    stack[stack.length - 1]?.item?.children.push(tag);
    const open: Open = { tag, live: attr("data-live") ?? stack[stack.length - 1]?.live };
    if (tag === "template" && has("data-item")) {
      open.item = { name: attr("data-name"), when: attr("data-when"), live: open.live, children: [] };
    }
    if (VOID.has(tag) || /\/\s*$/.test(attrText)) {
      emit(open.item);
      continue;
    }
    stack.push(open);
  }
  for (const frame of stack) emit(frame.item);
  return out;
}

// A gesture reaches the interpreter through exactly three seams, and every
// one of them is a property of the control's ancestor-or-self chain: the form
// it submits, the region whose bindTree walks it, or the region whose machine
// listens for the event. Nothing else in a screen is a control's contract, so
// a control covered by none of the three is theatre.
const CONTROL_INPUT = new Set(["submit", "button", "reset", "image"]);
const SUBMIT_INPUT = new Set(["submit", "image"]);
const ON_ATTR = /\sdata-on-[a-z][a-z-]*=/;

/** The dom ids a region's machine keys its clicks by, or null when some click
 * key carries none — an unkeyed `click` answers every control under the
 * region. The interpreter tries `click@<id>` before `click`, where the id is
 * the pressed element's nearest ancestor-or-self carrying one, so a machine
 * keyed only by ids drops a click sent from anywhere else. An empty set is a
 * machine that answers no click at all.
 *
 * Whether the attribute is a well-formed machine is machineLint's finding, and
 * a caller must take that finding before asking this rule anything. */
const clickIds = (machine: string | undefined): Set<string> | null => {
  if (machine === undefined) return new Set();
  const parsed: unknown = JSON.parse(machine);
  // Every chart the region runs: a control is witnessed by any of them, so a
  // rule reading only the first would call a header wired to nothing while its
  // sibling chart answers the click.
  const charts = (Array.isArray(parsed) ? parsed : [parsed]) as {
    on?: Record<string, unknown>;
    states?: Record<string, { on?: Record<string, unknown> }>;
  }[];
  const ids = new Set<string>();
  let unkeyed = false;
  for (const on of charts.flatMap((m) => [m.on ?? {}, ...Object.values(m.states ?? {}).map((s) => s.on ?? {})])) {
    for (const key of Object.keys(on)) {
      const [type, id] = key.split("@");
      if (type !== "click") continue;
      if (id === undefined) unkeyed = true;
      else ids.add(id);
    }
  }
  return unkeyed ? null : ids;
};

const label = (tag: string, attr: (name: string) => string | undefined) => {
  const id = attr("id");
  const cls = attr("class");
  if (id !== undefined) return `<${tag} id="${id}">`;
  if (cls !== undefined) return `<${tag} class="${cls}">`;
  return `<${tag}>`;
};

/** The reasons a screen's controls are theatre: a button (or a button-shaped
 * input) that no seam reaches. Cover is ancestor-or-self — a region, a form,
 * and a machine host can all be the control itself. A `<summary>`, a
 * `<select>`, a bare checkbox and a native invoker (`popovertarget`,
 * `commandfor`) are the platform's own affordances and reach the interpreter
 * through nothing, so none of them is a control this rule judges. */
export function unwitnessedControls(html: string, selectedHostDom: Set<string> = new Set(), commandSources: Set<string> = new Set()): string[] {
  const out: string[] = [];
  type Cover = {
    live: boolean;
    on: boolean;
    click: boolean;
    ids: Set<string>;
    form: boolean;
    id?: string;
  };
  type Own = { submits: boolean };
  const NONE: Cover = { live: false, on: false, click: false, ids: new Set(), form: false };
  const merge = (a: Cover, b: Cover): Cover => ({
    live: a.live || b.live,
    on: a.on || b.on,
    click: a.click || b.click,
    ids: new Set([...a.ids, ...b.ids]),
    form: a.form || b.form,
    id: a.id ?? b.id,
  });
  const reached = (c: Cover, own: Own) =>
    (c.form && own.submits) || (c.live && c.on) || c.click ||
    (c.id !== undefined && c.ids.has(c.id));
  // A named item template is stamped into whichever regions reference it by
  // data-template, and those may come later in the screen — so a control
  // inside one waits for the whole pass and is then judged against the cover
  // its stampers hand it.
  const stampers = new Map<string, Cover>();
  // HTML lets a submit control name its form by id from anywhere on the page,
  // and the submit still fires on that form — the dialog and sticky-footer
  // shape. The named form may come later in the screen, so the judgement waits.
  const actionForms = new Set<string>();
  const imageForms = new Set<Cover>();
  const uploads = new Map<Cover, string[]>();
  const choosers: { form: Cover; name: string }[] = [];
  const removeButtons: { form: Cover; why: string }[] = [];
  const deferred: { names: string[]; cover: Cover; own: Own; why: string; attached?: string }[] = [];
  const stack: { tag: string; cover: Cover; names: string[] }[] = [];
  for (const m of strip(html).matchAll(ANY_TAG)) {
    const [, closing, rawTag, attrText] = m;
    const tag = rawTag.toLowerCase();
    if (closing === "/") {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        stack.splice(i);
        break;
      }
      continue;
    }
    const { attr, has } = attrsOf(attrText);
    implied(stack, tag);
    const top = stack[stack.length - 1];
    const outer = top === undefined ? NONE : top.cover;
    const live = attr("data-live") !== undefined;
    const keyed = live ? clickIds(attr("data-machine")) : new Set<string>();
    const cover: Cover = {
      live: outer.live || live,
      // bindTree starts AT the region and walks down, so a data-on-* binds a
      // control only from the region itself or from something inside it. One
      // above the region binds nothing, and loadHandlers still resolves the
      // module, so the screen is silent at hydrate and dead under the finger —
      // the shipped truco bug's exact shape.
      on: (outer.live ? outer.on : false) || ON_ATTR.test(` ${attrText}`),
      click: outer.click || keyed === null,
      ids: keyed === null || keyed.size === 0 ? outer.ids : new Set([...outer.ids, ...keyed]),
      form: outer.form || (tag === "form" && attr("data-action") !== undefined),
      id: attr("id") ?? outer.id,
    };
    if (tag === "form" && attr("data-action") !== undefined && attr("id") !== undefined) {
      actionForms.add(attr("id") as string);
    }
    const names = tag === "template" && has("data-item") && attr("data-name") !== undefined
      ? [...(top?.names ?? []), attr("data-name") as string]
      : top?.names ?? [];
    if (live && attr("data-template") !== undefined) {
      const ref = attr("data-template") as string;
      stampers.set(ref, merge(stampers.get(ref) ?? NONE, cover));
    }
    const type = attr("type")?.toLowerCase();
    // A control that opens a surface or drives terminal auth is wired by naming
    // it: `commandfor`, `popovertarget`, `data-auth-action`, or `data-auth-provider`.
    // So is one that copies text it already carries, or pastes into its form.
    const invoker = has("data-copy") || has("data-paste") || has("data-file-choose") || has("popovertarget") || attr("commandfor") !== undefined || has("data-auth-action") || has("data-auth-provider");
    const form = stack.findLast(el => el.tag === "form")?.cover;
    if (form?.form && tag === "input" && type === "file" && has("data-image-file")) imageForms.add(form);
    if (form?.form && tag === "input" && type === "file" && attr("name") && !has("form") && (has("data-image-file") || has("data-upload"))) {
      uploads.set(form, [...uploads.get(form) ?? [], attr("name")!]);
    }
    if (has("data-file-choose")) {
      if (!form?.form || tag !== "button" || type !== "button" || !attr("data-file-choose") || has("form")) {
        out.push("data-file-choose needs a type=button in an action form and a file input name");
      } else choosers.push({ form, name: attr("data-file-choose")! });
    }
    const control = tag === "button" || (tag === "input" && type !== undefined && CONTROL_INPUT.has(type));
    const hostModal = attr("data-host-modal");
    if (has("data-host-modal") && (!hostModal || !selectedHostDom.has(hostModal))) {
      out.push(`${label(tag, attr)} data-host-modal must name a declared hatch selected on this screen's routes`);
    }
    const hostDom = attr("data-host-dom");
    if (has("data-host-dom") && (!control || !hostDom || !selectedHostDom.has(hostDom))) {
      out.push(`${label(tag, attr)} data-host-dom must name a declared hatch selected on this screen's routes, on the control itself`);
    }
    if (!invoker && control && !commandSources.has(attr("id") ?? "") && !(hostDom && selectedHostDom.has(hostDom))) {
      // A button's default type is submit; type="button" and type="reset"
      // reach no submit listener however deep in a form they sit.
      const own: Own = {
        submits: tag === "button" ? type === undefined || type === "submit" : SUBMIT_INPUT.has(type as string),
      };
      const why = `${label(tag, attr)} is wired to nothing: no data-on-* inside a [data-live] region, ` +
        `no form[data-action] it can submit, and no enclosing region whose machine answers its click`;
      const attached = attr("form");
      if (form?.form && tag === "button" && type === "button" && has("data-file-remove")) {
        removeButtons.push({ form, why });
      } else if (names.length > 0 || attached !== undefined) {
        deferred.push({ names, cover, own, why, attached });
      } else if (!reached(cover, own)) out.push(why);
    }
    if (VOID.has(tag) || /\/\s*$/.test(attrText)) continue;
    stack.push({ tag, cover, names });
  }
  for (const { form, name } of choosers) {
    if (uploads.get(form)?.filter(field => field === name).length !== 1) out.push(`data-file-choose must name one upload input in the same form: ${name}`);
  }
  for (const { form, why } of removeButtons) if (!imageForms.has(form)) out.push(why);
  for (const { names, cover, own, why, attached } of deferred) {
    if (attached !== undefined && own.submits && actionForms.has(attached)) continue;
    if (!reached(names.reduce((c, n) => merge(c, stampers.get(n) ?? NONE), cover), own)) out.push(why);
  }
  return out;
}

/** A scroller whose scroll or scrollend is heard must carry its own id so
 * `from` identifies that scroller rather than an ancestor it shares with a
 * sibling. */
export function scrollLint(html: string): string[] {
  const out: string[] = [];
  walkTags<{ tag: string; repeated: boolean }>(html, (tag, attrText, stack) => {
    const { attr, has } = attrsOf(attrText);
    const id = attr("id");
    // The component assigns a repeated combobox's content its id, where none may be authored.
    const repeated = has("data-sdk-repeated") || stack.some((frame) => frame.repeated);
    for (const name of ["data-on-scroll", "data-on-scrollend"]) {
      if (has(name) && !id && !(repeated && tag === "ui-combobox-content")) {
        out.push(`${label(tag, attr)} declares ${name} without an id; a heard scroller must carry its own id`);
      }
    }
    return { tag, repeated };
  });
  return out;
}

/** What a copy button names has to be there to copy: an answer is an element of
 * the region the button names, carrying the text beside the press it answers. */
export function copyLint(html: string): string[] {
  const out: string[] = [];
  const answering = new Set<string>();
  const named = new Set<string>();
  const stampers = new Map<string, string>();
  const asked: { from: string; who: string }[] = [];
  walkTags<{ tag: string; region?: string; template?: string; creates?: boolean; clicks?: boolean }>(html, (tag, attrText, stack) => {
    const { attr, has } = attrsOf(attrText);
    const who = label(tag, attr);
    const region = has("data-live") ? attr("id") : stack.at(-1)?.region;
    // A region's rows are its own, whatever template it stands in.
    const template = has("data-live") ? undefined : tag === "template" ? attr("data-name") : stack.at(-1)?.template;
    const creates = tag === "form" ? attr("data-action") === "create" : stack.at(-1)?.creates;
    const clicks = has("data-on-click") || stack.at(-1)?.clicks;
    const stamped = has("data-live") ? attr("data-template") : undefined;
    if (region && stamped) stampers.set(region, stamped);
    if (has("data-copy-answer")) {
      if (!has("data-copy")) out.push(`${who} declares data-copy-answer without the data-copy it answers with`);
      if (region) answering.add(region);
      if (template) named.add(template);
    } else if (has("data-copy") && tag !== "button") {
      out.push(`${who} declares data-copy, which only a <button> or a data-copy-answer carries`);
    }
    if (has("data-copy-from")) {
      if (tag !== "button" || has("data-copy")) out.push(`${who} declares data-copy-from, which needs a <button> with no data-copy of its own`);
      const submits = (creates || has("form")) && (attr("type") ?? "submit") === "submit";
      if (!submits && !clicks) out.push(`${who} declares data-copy-from, but neither a create form nor a data-on-click takes its press to the server`);
      asked.push({ from: attr("data-copy-from") ?? "", who });
    }
    return { tag, region, template, creates, clicks };
  });
  for (const { from, who } of asked) {
    if (!answering.has(from) && !named.has(stampers.get(from) ?? "")) out.push(`${who} data-copy-from="${from}" names no [data-live] region of this screen holding a data-copy-answer`);
  }
  return out;
}

/** What a paste button fills has to be there: one text field of its own form,
 * by name. Its press is the paste's alone, which may outlast the click. */
export function pasteLint(html: string): string[] {
  const out: string[] = [];
  type Form = { action: boolean; fields: { name?: string; minlength: boolean }[] };
  const asked: { form: Form; field: string; who: string }[] = [];
  walkTags<{ tag: string; form?: Form }>(html, (tag, attrText, stack) => {
    const { attr, has } = attrsOf(attrText);
    const who = label(tag, attr);
    const form = tag === "form" ? { action: has("data-action"), fields: [] } : stack.at(-1)?.form;
    const typed = tag === "textarea" || (tag === "input" && PASTED_TYPES.has(attr("type")?.toLowerCase() ?? "text"));
    if (typed && form && !has("form")) form.fields.push({ name: attr("name"), minlength: has("minlength") });
    if (has("data-paste")) {
      const type = attr("type")?.toLowerCase() ?? "submit";
      if (tag !== "button" || !form || has("form") || (type !== "submit" && type !== "button")) {
        out.push(`${who} declares data-paste, which needs a submit or type="button" <button> inside the form whose field it fills`);
      } else if (type === "submit" && !form.action) {
        out.push(`${who} submits what it pastes, which needs a form[data-action]: the browser would put the clipboard's text in the address`);
      } else if (["data-copy", "data-copy-from", "data-on-click", "data-file-choose", "commandfor", "popovertarget"].some(has)) {
        out.push(`${who} declares data-paste beside another meaning of its press; a press does one thing`);
      } else asked.push({ form, field: attr("data-paste") ?? "", who });
    } else if (has("data-paste-empty")) {
      out.push(`${who} declares data-paste-empty without the data-paste it is a condition of`);
    }
    return { tag, form };
  });
  for (const { form, field, who } of asked) {
    const named = form.fields.filter(({ name }) => name === field);
    if (field === "" || named.length !== 1) {
      out.push(`${who} data-paste="${field}" names no text field of its form, or more than one`);
    } else if (named[0].minlength) {
      out.push(`${who} data-paste="${field}" fills a field with minlength, which no browser holds a pasted value to; use pattern`);
    }
  }
  return out;
}

/** One `data-hatch` mount: the unit it names, the table of the nearest
 * region — whose row its `data-prop-*` are read off, and so what the unit is
 * handed — the tables that region reads, and the events its own `data-on-*`
 * handle. The mount is read where it stands; a mount in an item template is
 * one mount per row of the same region. */
export type HatchSite = { unit: string; table?: string; reads: string[]; handles: string[]; props: string[] };

export function hatchSites(html: string): HatchSite[] {
  const out: HatchSite[] = [];
  type Open = { tag: string; table?: string; reads?: string[] };
  walkTags<Open>(html, (tag, attrText, stack) => {
    const attrs = attrMap(attrText);
    const live = attrs.get("data-live");
    const frame: Open = { tag, table: live };
    if (live !== undefined) {
      const reads = [live, ...(attrs.get("data-reads") ?? "").split(",").map((t) => t.trim()).filter(Boolean)];
      for (const [name, value] of attrs) if (name.startsWith("data-read-")) reads.push(parseReadSpec(value).table);
      frame.reads = [...new Set(reads)];
    }
    const unit = attrs.get("data-hatch");
    if (unit !== undefined) {
      const region = live !== undefined ? frame : stack.findLast((f) => f.table !== undefined);
      out.push({
        unit,
        table: region?.table,
        reads: region?.reads ?? [],
        handles: [...attrs.keys()].filter((k) => k.startsWith("data-on-")).map((k) => k.slice("data-on-".length)),
        props: [...attrs.keys()].filter((k) => k.startsWith("data-prop-")).map((k) => k.slice("data-prop-".length)),
      });
    }
    return frame;
  });
  return out;
}

/** A payload's shape, mecha's #Shape: what a raised event's detail is rebuilt
 * from at the seat. */
export type Shape =
  | { type: "string"; maxLength: number; values?: string[] }
  | { type: "integer"; min: number; max: number }
  | { type: "boolean" }
  | { type: "array"; maxItems: number; items: Shape }
  | { type: "object"; fields: Record<string, Shape> };

/** A vendored unit as shell.yaml `units:` declares it to the terminal. */
export type UnitPorts = { ports: { reads: string[]; raises: Record<string, Shape> }; memo?: { table: string; key: string[]; columns: string[] } };

/** The reasons one screen's mounts disagree with their units' ports: a unit
 * nobody declared, a mount fed a region's row the unit does not read, a
 * mount handling an event the unit does not raise; and with a memo, a mount
 * binding no `data-prop-` for a key field, or sitting in a region that does
 * not read the memo's table, so the chart hearing the answer could not see
 * the row. The interpreter refuses the unit, the read and the raise at the
 * mount (screen.js bindHatches) and a question missing a key at the seat; the
 * memo's region is this lint's alone, since a mount knows its region's table
 * and not what else the region reads. */
export function hatchLint(sites: HatchSite[], units: Record<string, UnitPorts>): string[] {
  const out: string[] = [];
  for (const s of sites) {
    const unit = units[s.unit];
    if (unit === undefined) {
      out.push(`data-hatch="${s.unit}" names no unit in shell.json`);
      continue;
    }
    if (s.table !== undefined && !unit.ports.reads.includes(s.table)) {
      out.push(`data-hatch="${s.unit}" is fed the row of "${s.table}", which its ports do not read (reads: ${unit.ports.reads.join(", ") || "nothing"})`);
    }
    for (const ev of s.handles) {
      if (!Object.hasOwn(unit.ports.raises, ev)) out.push(`data-hatch="${s.unit}" handles "${ev}", which its ports do not raise (raises: ${Object.keys(unit.ports.raises).join(", ") || "nothing"})`);
    }
    if (unit.memo === undefined) continue;
    for (const k of unit.memo.key) {
      if (!s.props.includes(k)) out.push(`data-hatch="${s.unit}" binds no data-prop-${k}, a key of its memo`);
    }
    if (!s.reads.includes(unit.memo.table)) {
      out.push(`data-hatch="${s.unit}" sits in a region that does not read "${unit.memo.table}", its memo (reads: ${s.reads.join(", ") || "nothing"})`);
    }
  }
  return out;
}

/** Over every screen's mounts: a raise no mount handles is an event the app
 * declared and nothing hears — a port wired to nothing. */
export function unhandledRaises(sites: HatchSite[], units: Record<string, UnitPorts>): string[] {
  const out: string[] = [];
  for (const [name, unit] of Object.entries(units)) {
    for (const ev of Object.keys(unit.ports.raises)) {
      if (!sites.some((s) => s.unit === name && s.handles.includes(ev))) {
        out.push(`unit "${name}" raises "${ev}", which no data-hatch mount handles`);
      }
    }
  }
  return out;
}

/** The value set a column admits, or null where it admits an open set. The
 * constraint language it is read out of is the program's, not the markup's,
 * so the reader is handed in: pronto derives it from the parsed cel, the
 * tests here state it outright. Values compare as the strings a data-when
 * carries — an int enum's members stringify. */
export type EnumOf = (col: string) => string[] | null;

/** Per-kind template lint: the reason a region's data-when set is unsound, or
 * null. Every data-when must be in the translatable fragment subset and name
 * fields of the entity; every equality on an enum-carrying field must name a
 * declarable value; and for each such discriminant field, every enum value
 * must be admitted by some template unless a default (no data-when) template
 * exists — the interpreter errors on a row no template admits. */
export function kindLint(whens: (string | undefined)[], e: Entity, enumOf: EnumOf, projects?: string[]): string | null {
  const eqs: { col: string; value: string }[] = [];
  for (const w of whens) {
    if (w === undefined) continue;
    // Matched against the row itself, never interpolated (the interpreter's
    // data-when contract), so a placeholder is a dead predicate.
    if (PLACEHOLDER.test(w)) {
      return `data-when="${w}" carries a placeholder; data-when values are literals matched against the row`;
    }
    const spec: Spec = parseFilterSpec(w);
    if (spec === null) return `data-when="${w}" is outside the translatable fragment subset`;
    for (const p of spec) {
      const f = e.fields.find((f) => f.name === p.col);
      if (f === undefined && !projects?.includes(p.col)) return `data-when="${w}" names "${p.col}" — not a field of "${e.table}"`;
      if (p.op !== "eq") continue;
      if (f !== undefined) {
        const kinds = enumOf(p.col);
        if (kinds !== null && !kinds.includes(p.value as string)) {
          return `data-when="${w}": "${p.value}" is not a declarable ${p.col} (${kinds.join(", ")})`;
        }
      }
      eqs.push({ col: p.col, value: p.value as string });
    }
  }
  if (whens.includes(undefined)) return null;
  for (const col of new Set(eqs.map((q) => q.col))) {
    const field = e.fields.find((f) => f.name === col);
    // An optimistic insert carries only the submitted fields, so a
    // DB-defaulted discriminant is absent until the synced row arrives — and
    // an eq admits no row missing its column. Only a default template can
    // render the pending row (decision-offline-note-path).
    if (field?.defaulted === true) {
      return `"${col}" is DB-defaulted, so a pending row may lack it and no template would admit it; ` +
        `declare a default template`;
    }
    const kinds = enumOf(col);
    if (kinds === null) continue;
    const admitted = new Set(eqs.filter((q) => q.col === col).map((q) => q.value));
    const missing = kinds.filter((k) => !admitted.has(k));
    if (missing.length > 0) {
      return `no template admits ${col} ${missing.map((k) => `"${k}"`).join(", ")}, and no default template exists`;
    }
  }
  return null;
}

const ANY_ATTR = /\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)=(?:"([^"]*)"|'([^']*)')/g;
// Braces around a comparison: what an author writes for "this field equals
// that value", which PLACEHOLDER does not match, so the binder would leave it
// in the attribute as written.
const COMPARISON = /\{\s*([\w.]+)\s*(?:===?|!==?|<=?|>=?)\s*['"]?([^{}'"]*?)['"]?\s*\}/;
// JSON declarations, whose braces are objects rather than bindings.
const DECLARATIONS = new Set(["data-machine", "data-project", "data-empty-row", "data-order"]);

export function flagBindings(html: string): string[] {
  const fields = new Set<string>();
  walkTags<{ tag: string; table?: string }>(html, (tag, attrText, stack) => {
    const { attr } = attrsOf(attrText);
    const table = attr("data-live") ?? stack.findLast((frame) => frame.table !== undefined)?.table;
    if (table === "flags") {
      if (attr("data-live") === "flags") {
        for (const col of (attr("data-select") ?? "").split(",").map(c => c.trim())) if (col && col !== "*") fields.add(col);
        for (const col of new URLSearchParams(decode(attr("data-filter") ?? "")).keys()) {
          if (col !== "limit" && col !== "offset") fields.add(col);
        }
      }
      for (const [, name, dq, sq] of ` ${attrText}`.matchAll(ANY_ATTR)) {
        if (DECLARATIONS.has(name)) continue;
        for (const [, expr] of decode(dq ?? sq).matchAll(PLACEHOLDERS)) {
          if (!expr.startsWith("param.") && !expr.startsWith("msg.") && expr !== SITE_URL) fields.add(expr);
        }
      }
    }
    return { tag, table };
  });
  return [...fields].sort();
}

/** Every attribute that wraps a comparison in braces, as a refusal naming the
 * spelling that answers it: a binding interpolates a column and never
 * evaluates, so the comparison is a derived column (data-project). */
export function comparisonBindings(html: string): string[] {
  const out: string[] = [];
  for (const [, closing, , attrText] of strip(html).matchAll(ANY_TAG)) {
    if (closing === "/") continue;
    for (const [, name, dq, sq] of ` ${attrText}`.matchAll(ANY_ATTR)) {
      if (DECLARATIONS.has(name)) continue;
      const value = decode(dq ?? sq);
      const m = COMPARISON.exec(value);
      if (m === null) continue;
      out.push(`${name}="${value}" is an expression, and a binding names a column without evaluating: ` +
        `derive the answer on the region, data-project='{"<name>":{"eq":["${m[1]}","${m[2]}"]}}', ` +
        `and bind ${name}="{<name>}" (REFERENCE.md#derived-columns)`);
    }
  }
  return out;
}

/** The slot cardinality witness: the reason a slot's read can never see two
 * rows, or the failure to say so. Ungrouped root aggregates witness a single
 * result even when their input is empty. Otherwise the witness is any pk,
 * unique field, or declared unique whose columns the filter pins with `eq`. A partial unique
 * (`where:`) counts only when the slot's filter states every constraint of
 * its predicate — only then is every visible row inside the domain the
 * uniqueness holds over.
 *
 * Returns null when witnessed, else the message naming what the filter pins
 * and what nothing covers. */
export function unwitnessedSlot(filter: string | undefined, e: Entity, select?: string): string | null {
  const selection = parseEmbeds(select);
  // The parser separates root columns from embeds but preserves column text.
  // A scalar alongside an aggregate groups its input; neither embeds nor
  // a row limit prove the result's cardinality.
  const aggregate = /^(?:[A-Za-z_]\w*:)?(?:count\(\)|[A-Za-z_]\w*(?:->>?(?:[A-Za-z_]\w*|-?\d+))*\.(?:count|sum|avg|max|min)\(\))(?:::[A-Za-z_]\w*)?$/;
  if (selection !== null && selection.embeds.length === 0 && selection.cols.length > 0 &&
      selection.cols.every((column: string) => aggregate.test(column))) return null;
  const spec: Spec = parseFilterSpec(filter ?? "");
  const pinned = new Set((spec ?? []).filter((p) => p.op === "eq").map((p) => p.col));
  const stated = (p: { col: string; op: string; value?: string }) =>
    (spec ?? []).some((q) => q.col === p.col && q.op === p.op && q.value === p.value);
  const witnesses: string[][] = [
    ...e.fields.filter((f) => f.pk || f.unique).map((f) => [f.name]),
    ...(e.uniques ?? [])
      .filter((u) => {
        if (u.where === undefined) return true;
        const w = parseFilterSpec(u.where);
        return w !== null && w.every(stated);
      })
      .map((u) => u.cols),
  ];
  if (witnesses.some((w) => w.length > 0 && w.every((c) => pinned.has(c)))) return null;
  const pinnedText = pinned.size === 0 ? "nothing" : [...pinned].sort().join(", ");
  return `pins ${pinnedText}; no pk, unique field, or declared unique of "${e.table}" is covered`;
}

// A #Machine transition candidate's whole key set; machine.cue's close() is
// the authority (cue vet runs at generate) — this mirror is what lets the
// rule report structure findings from the same pass that checks references,
// unit-testable with no cue spawn.
const TRANSITION_KEYS = new Set(["guard", "target", "assign", "effect", "raise", "actions", "reenter"]);
const ACTION_KEYS = new Set(["assign", "effect", "raise"]);
const REF_KEYS = new Set(["type", "params"]);
const EFFECT_KEYS = new Set(["op", "entity", "token", "filter", "values"]);
const EFFECT_OPS = new Set(["create", "update", "delete", "upsert"]);
/** What can be claimed of a write is the durability of the row it lands on
 * (machine.cue #DurabilityEffectLevel): a chart states no level of its own. */
export const DURABILITY_EFFECT_LEVEL: Record<string, string> = {
  tab: "ephemeral",
  device: "ephemeral",
  offline: "compensable",
  live: "compensable",
  server: "replicated",
};
/** Where a chart's writes land: the region's table for an effect naming no
 * entity, and the durability of any table the emitted schema declares. */
export type ObservationBinding = { via: string; table: string; field?: string; suffix?: boolean; match: Record<string, string>; require?: string[] };
export type Reach = { table: string; durabilityOf: (table: string) => string | undefined; actors?: Record<string, ObservationBinding>; columnsOf?: (table: string) => string[] | undefined };

/** The reason an object in a value position is not a well-formed {type,
 * params} reference (XState's spelling), or null. Strings and literals are not this rule's —
 * only the object form, whose params must be data (literals). */
const badRef = (r: unknown): string | null => {
  if (typeof r !== "object" || r === null) return null;
  const o = r as Record<string, unknown>;
  const unknown = Object.keys(o).filter((k) => !REF_KEYS.has(k));
  if (unknown.length > 0 || typeof o.type !== "string") {
    return `reference ${JSON.stringify(r)} is not {type, params?}`;
  }
  for (const pv of Object.values((o.params ?? {}) as Record<string, unknown>)) {
    if (typeof pv !== "string" && typeof pv !== "number" && typeof pv !== "boolean") {
      return `params of "${o.type}" carry a non-literal value — params are data`;
    }
  }
  return null;
};

const lintActions = (actions: unknown): string | null => {
  if (actions === undefined) return null;
  const list = Array.isArray(actions) ? actions : [actions];
  for (const act of list) {
    if (typeof act !== "object" || act === null) return `action ${JSON.stringify(act)} is not an object`;
    const unknown = Object.keys(act).filter((k) => !ACTION_KEYS.has(k));
    if (unknown.length > 0) {
      return `action carries ${unknown.map((k) => `"${k}"`).join(", ")} — outside the #Action subset`;
    }
    const a = act as { assign?: Record<string, unknown>; effect?: unknown; raise?: unknown };
    for (const r of Object.values(a.assign ?? {})) {
      const why = badRef(r);
      if (why !== null) return why;
    }
    if (a.effect !== undefined) {
      const effects = Array.isArray(a.effect) ? a.effect : [a.effect];
      for (const eff of effects) {
        if (typeof eff !== "object" || eff === null) return `effect ${JSON.stringify(eff)} is not an object`;
        const effUnknown = Object.keys(eff).filter((k) => !EFFECT_KEYS.has(k));
        if (effUnknown.length > 0) {
          return `effect carries ${effUnknown.map((k) => `"${k}"`).join(", ")} — outside the #Effect subset`;
        }
        const e = eff as { op?: unknown; values?: Record<string, unknown> };
        if (typeof e.op !== "string" || !EFFECT_OPS.has(e.op)) {
          return `effect op ${JSON.stringify(e.op)} is not in ${[...EFFECT_OPS].join(" | ")}`;
        }
        for (const r of Object.values(e.values ?? {})) {
          const why = badRef(r);
          if (why !== null) return why;
        }
      }
    }
  }
  return null;
};

type StateNode = {
  field?: string;
  type?: string;
  initial?: string;
  on?: Record<string, unknown>;
  onDone?: unknown;
  always?: unknown;
  after?: Record<string, unknown>;
  entry?: unknown;
  exit?: unknown;
  invoke?: unknown;
  states?: Record<string, StateNode>;
};

type Machine = {
  field?: string;
  type?: string;
  initial?: string;
  on?: Record<string, unknown>;
  onDone?: unknown;
  always?: unknown;
  after?: Record<string, unknown>;
  entry?: unknown;
  exit?: unknown;
  invoke?: unknown;
  states: Record<string, StateNode>;
};

function collectValues(state: StateNode): unknown[] {
  const vals: unknown[] = [
    ...Object.values(state.on ?? {}),
    ...Object.values(state.after ?? {}),
  ];
  if (state.always !== undefined) vals.push(state.always);
  if (state.onDone !== undefined) vals.push(state.onDone);
  if (state.states) {
    for (const sub of Object.values(state.states)) {
      vals.push(...collectValues(sub));
    }
  }
  return vals;
}

function collectStateActions(state: StateNode): unknown[] {
  const acts: unknown[] = [];
  if (state.entry !== undefined) acts.push(state.entry);
  if (state.exit !== undefined) acts.push(state.exit);
  if (state.states) {
    for (const sub of Object.values(state.states)) {
      acts.push(...collectStateActions(sub));
    }
  }
  return acts;
}

/** Machine lint: the reason a data-machine's leaves or cascade are unsound,
 * or null. References (guards, non-numeric after keys) must name modules in
 * `available`; every raised type must be handled by some state or root `on:`
 * (the cascade stays drawable); the entity owns the row defaults; and a
 * write whose row the server may refuse
 * (a compensable effect, read off the entity's durability through `reach`)
 * is drawn in a chart that hears `refused`, since one deaf to the no has a
 * zombie state by construction. */
export function machineLint(machine: Machine, available: Set<string>, reach: Reach): string | null {
  const contextIn = (node: object): boolean => "context" in node ||
    Object.values((node as {states?: Record<string, object>}).states ?? {}).some(contextIn);
  if (contextIn(machine)) return "chart context is not supported; declare the entity's field defaults";
  const values: unknown[] = [
    ...Object.values(machine.on ?? {}),
    ...Object.values(machine.states ?? {}).flatMap(collectValues),
  ];
  if (machine.onDone !== undefined) values.push(machine.onDone);
  for (const v of values) {
    for (const c of machineCandidates(v)) {
      if (typeof c !== "object" || c === null) return `transition ${JSON.stringify(c)} is neither a target nor a candidate`;
      const unknown = Object.keys(c).filter((k) => !TRANSITION_KEYS.has(k));
      if (unknown.length > 0) {
        return `transition carries ${unknown.map((k) => `"${k}"`).join(", ")} — outside the #Machine subset`;
      }
      if ("reenter" in c && typeof c.reenter !== "boolean") return "reenter must be boolean";
      const cand = c as { guard?: unknown; assign?: Record<string, unknown>; effect?: unknown; actions?: unknown };
      for (const r of [cand.guard, ...Object.values(cand.assign ?? {})]) {
        const why = badRef(r);
        if (why !== null) return why;
      }
      if (cand.actions !== undefined) {
        const why = lintActions(cand.actions);
        if (why !== null) return why;
      }
      if (cand.effect !== undefined) {
        const effects = Array.isArray(cand.effect) ? cand.effect : [cand.effect];
        for (const eff of effects) {
          if (typeof eff !== "object" || eff === null) return `effect ${JSON.stringify(eff)} is not an object`;
          const effUnknown = Object.keys(eff).filter((k) => !EFFECT_KEYS.has(k));
          if (effUnknown.length > 0) {
            return `effect carries ${effUnknown.map((k) => `"${k}"`).join(", ")} — outside the #Effect subset`;
          }
          const e = eff as { op?: unknown; values?: Record<string, unknown> };
          if (typeof e.op !== "string" || !EFFECT_OPS.has(e.op)) {
            return `effect op ${JSON.stringify(e.op)} is not in ${[...EFFECT_OPS].join(" | ")}`;
          }
          for (const r of Object.values(e.values ?? {})) {
            const why = badRef(r);
            if (why !== null) return why;
          }
        }
      }
    }
  }
  for (const act of Object.values(machine.states ?? {}).flatMap(collectStateActions)) {
    const why = lintActions(act);
    if (why !== null) return why;
  }
  const shape = machineShape(machine) as ReturnType<typeof machineShape> & { effects?: { entity?: string }[] };
  for (const { state, spec } of shape.invokes) {
    if (spec === null || typeof spec !== "object" || typeof spec.src !== "string" ||
        (spec.id !== undefined && typeof spec.id !== "string") || Object.keys(spec).some((key) => !["id", "src"].includes(key))) {
      return `invoke in "${state || "root"}" supports only named src and id`;
    }
    if (reach.actors !== undefined) {
      const binding = reach.actors[spec.src];
      if (!binding) return `invoke names undeclared actor "${spec.src}"`;
      if (binding.via !== "observe") return `invoke actor "${spec.src}" uses unsupported adapter "${binding.via}"`;
      if (binding.suffix !== undefined && typeof binding.suffix !== "boolean") return `invoke actor "${spec.src}" suffix must be a boolean`;
      const source = reach.columnsOf?.(binding.table);
      const target = reach.columnsOf?.(reach.table);
      if (reach.columnsOf && !source) return `invoke actor "${spec.src}" reads undeclared table "${binding.table}"`;
      for (const field of [...Object.keys(binding.match), ...(binding.field ? [binding.field] : [])]) {
        if (source && !source.includes(field)) return `invoke actor "${spec.src}" reads undeclared field "${binding.table}.${field}"`;
      }
      for (const field of [...Object.values(binding.match), ...(binding.require ?? [])]) {
        if (target && !target.includes(field)) return `invoke actor "${spec.src}" binds undeclared field "${reach.table}.${field}"`;
      }
    }
  }
  for (const eff of shape.effects ?? []) {
    const table = eff.entity ?? reach.table;
    const durability = reach.durabilityOf(table);
    if (durability === undefined) return `effect on "${table}", which the emitted schema does not declare`;
    if (DURABILITY_EFFECT_LEVEL[durability] === "compensable" && !shape.handled.includes("refused")) {
      return `effect on "${table}" is compensable (${durability}) and the chart draws no "refused" arrow: a chart deaf to the no has a zombie state`;
    }
  }
  const dangling = shape.refs.filter((r) => !available.has(r));
  if (dangling.length > 0) {
    return `${dangling.map((r) => `"${r}"`).join(", ")} name no module under shell/handlers/`;
  }
  const unraisable = shape.raises.filter((r) => !shape.handled.includes(r));
  if (unraisable.length > 0) {
    return `raise ${unraisable.map((r) => `"${r}"`).join(", ")} is handled by no state or root on: — the cascade has an undrawn arrow`;
  }
  return null;
}

export type Write = { col: string; value: string | number | boolean };
const WHOLE_PLACEHOLDER = new RegExp(`^${PLACEHOLDER.source}$`);

/** Every literal a machine region persists into a column: the machine's
 * initial, its assign literals, and the data-empty-row — a transition
 * concluding from the synthesized fallback row restates that row verbatim, so
 * its values are written, not merely bound. A `{type, params}` assign is a
 * module's return, which nothing declares a type for; it carries no literal
 * and this rule may not judge it. */
export function machineWrites(machine: Machine, emptyRow?: string): Write[] {
  const out: Write[] = [];
  const push = (col: string, value: unknown) => {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out.push({ col, value });
    }
  };
  if (emptyRow !== undefined) {
    for (const [k, v] of Object.entries(JSON.parse(emptyRow) as Record<string, unknown>)) {
      // Whole placeholders retain their enclosing value's type in screen.js.
      if (typeof v === "string" && WHOLE_PLACEHOLDER.test(v)) continue;
      push(k, v);
    }
  }
  const values: unknown[] = [
    ...Object.values(machine.on ?? {}),
    ...Object.values(machine.states ?? {}).flatMap(collectValues),
  ];
  if (machine.field !== undefined && machine.initial !== undefined) {
    push(machine.field, machine.initial);
  }
  for (const v of values) {
    for (const c of machineCandidates(v)) {
      const assign = (c as { assign?: Record<string, unknown> }).assign ?? {};
      for (const [k, av] of Object.entries(assign)) push(k, av);
      const target = (c as { target?: unknown }).target;
      if (target !== undefined && machine.field !== undefined) push(machine.field, target);
    }
  }
  for (const act of Object.values(machine.states ?? {}).flatMap(collectStateActions)) {
    const list = Array.isArray(act) ? act : [act];
    for (const a of list) {
      if (typeof a === "object" && a !== null) {
        const assign = (a as { assign?: Record<string, unknown> }).assign ?? {};
        for (const [k, av] of Object.entries(assign)) push(k, av);
      }
    }
  }
  return out;
}

// A tab or device row is built by a local factory and read back from it, so
// the JS value a writer spelled is the value every later reader compares
// against. The rule is scoped to those two durabilities; what a crud, live or
// offline row settles to is the server's answer and not a fact about the markup.
const BROWSER_TIERS = new Set(["tab", "device"]);
// The types whose one value has two JS spellings — a number and its decimal
// string, a boolean and "true"/"false". Every other type has exactly one, so
// a non-string written into it is not a second spelling but a second type.
const TWO_SPELLINGS = new Set(["int", "bigint", "int32", "double", "bool"]);

/** Column-spelling consistency over the writes a screen's markup declares:
 * the reason a browser-owned entity's regions write one column in more than one
 * JS spelling, or write a non-string into a column whose type has only the
 * string spelling, or null. This rule judges spelling and nothing else — it
 * never asks whether a value is in the column's range.
 *
 * Comparisons downstream are strict — a machine's expectState, a maintained
 * view's `is.` predicate, an app fold's guard — so a column spelled two ways
 * disowns half its own rows with no error anywhere. */
export function writeLint(writes: Write[], e: Entity): string | null {
  if (!BROWSER_TIERS.has(e.durability)) return null;
  for (const col of new Set(writes.map((w) => w.col))) {
    const field = e.fields.find((f) => f.name === col);
    if (field === undefined) return `a machine region writes "${col}" — not a field of "${e.table}"`;
    const values = writes.filter((w) => w.col === col).map((w) => w.value);
    const tier = `"${e.durability}" entity`;
    const spellings = new Set(values.map((v) => typeof v));
    if (spellings.size > 1) {
      const shown = [...new Set(values.map((v) => JSON.stringify(v)))].join(", ");
      return `"${col}" is written in ${spellings.size} spellings (${shown}), and a ${tier} passes through ` +
        `no Postgres to reconcile them — a strict compare against any one of them disowns the rows ` +
        `carrying the others; spell every write of a column the same way`;
    }
    if (TWO_SPELLINGS.has(field.type)) continue;
    const bad = values.find((v) => typeof v !== "string");
    if (bad === undefined) continue;
    return `"${col}" is ${field.type}, and a machine region writes ${JSON.stringify(bad)} — ` +
      `a ${tier} passes through no Postgres to coerce it; write it as a string`;
  }
  return null;
}

/** A field's behaviour, as pronto's schema projects it (#Field.outputOnly,
 * #Field.immutable, in Google AIP-203's words). */
export type BehaviorField = { name: string; outputOnly?: boolean; immutable?: boolean; machine?: boolean };

/** A client write a chart states: the table and column, whether it lands as a
 * row's creation or as a change of a row that stands, and what in the chart
 * says it. */
type ChartWrite = { table: string; col: string; update: boolean; by: string };

/** Every column a chart writes, literal or not: what its own row is created
 * with (the data-empty-row, the initial), what moves it (a target, an
 * assign), and what its effects write to their tables. */
function chartWrites(machine: Machine, table: string, emptyRow?: string): ChartWrite[] {
  const out: ChartWrite[] = [];
  if (emptyRow !== undefined) {
    for (const col of Object.keys(JSON.parse(emptyRow) as Record<string, unknown>)) {
      out.push({ table, col, update: false, by: "its data-empty-row states it" });
    }
  }
  if (machine.field !== undefined && machine.initial !== undefined) {
    out.push({ table, col: machine.field, update: false, by: "a new row starts in its initial" });
  }
  const actions = (acts: unknown) => {
    for (const a of acts === undefined ? [] : Array.isArray(acts) ? acts : [acts]) {
      if (typeof a !== "object" || a === null) continue;
      const { assign, effect } = a as { assign?: Record<string, unknown>; effect?: unknown };
      for (const col of Object.keys(assign ?? {})) out.push({ table, col, update: true, by: "an assign writes it" });
      for (const eff of effect === undefined ? [] : Array.isArray(effect) ? effect : [effect]) {
        const { op, entity, values } = eff as { op?: string; entity?: string; values?: Record<string, unknown> };
        for (const col of Object.keys(values ?? {})) {
          out.push({ table: entity ?? table, col, update: op === "update", by: `an effect's ${op} writes it` });
        }
      }
    }
  };
  const transitions = (value: unknown) => {
    for (const c of machineCandidates(value)) {
      if (typeof c !== "object" || c === null) continue;
      const t = c as { target?: unknown; assign?: unknown; effect?: unknown; actions?: unknown };
      if (t.target !== undefined && machine.field !== undefined) {
        out.push({ table, col: machine.field, update: true, by: "a transition moves it" });
      }
      actions({ assign: t.assign, effect: t.effect });
      actions(t.actions);
    }
  };
  const node = (n: StateNode | Machine) => {
    for (const v of [...Object.values(n.on ?? {}), ...Object.values(n.after ?? {}), n.always, n.onDone]) {
      if (v !== undefined) transitions(v);
    }
    actions(n.entry);
    actions(n.exit);
    for (const sub of Object.values(n.states ?? {})) node(sub);
  };
  node(machine);
  return out;
}

/** What a chart writes that the field's behaviour does not admit of a
 * client, one sentence per column: an output-only field is the server's to
 * set, so no chart writes it, and an immutable one is set when its row is
 * created, so no chart changes a row's. `fieldsOf` answers a table's fields,
 * or undefined for a table the schema does not declare, which is another
 * rule's to report. A row machine's own assign (pronto's state.mecha.rows)
 * runs in the database, and is not a chart's. */
export function behaviorLint(
  machine: Machine,
  table: string,
  emptyRow: string | undefined,
  fieldsOf: (table: string) => BehaviorField[] | undefined,
): string[] {
  const out = new Set<string>();
  for (const w of chartWrites(machine, table, emptyRow)) {
    const field = fieldsOf(w.table)?.find((f) => f.name === w.col);
    if (field?.outputOnly) {
      out.add(`"${w.table}.${w.col}" is outputOnly, and ${w.by}: the server sets it, and clears a value a client sends`);
    } else if (field?.immutable && w.update) {
      out.add(`"${w.table}.${w.col}" is immutable, and ${w.by}: it is set when its row is created and never changed`);
    }
  }
  return [...out];
}

/** A route as the link rule needs it: the screen a link names it by, and the
 * pattern its `:param` holes are read off. */
export type LinkRoute = { screen: string; path: string };

/** The `:param` holes of a pattern, in order; a trailing `:name?` is a hole a
 * link may leave empty, and `required` leaves it out. */
const holesOf = (pattern: string, { required = false } = {}): string[] =>
  pattern.split("/").filter((s) => s.startsWith(":") && !(required && optionalSegment(s))).map((s) => s.replace(/^:|\?$/g, ""));

/**
 * An internal link says which ROUTE it goes to, never which path.
 *
 * A path written by hand is one spelling of a URL that now has one per locale,
 * so `href="/regras"` sends a Spanish reader to the Portuguese document, and
 * `href="#/regras"` names an address the server never sees at all. The
 * vocabulary is `data-route` naming a route's screen plus one
 * `data-param-<name>` per hole; the binder composes the href from the route
 * table and the page's active locale.
 *
 * An in-page fragment (`href="#top"`), an external URL — absolute or
 * protocol-relative, whose `//host` is another origin rather than a path of
 * this one — `mailto:` and `tel:`, and enabled non-route origin endpoints in
 * `serverRoutes` / `serverPrefixes` (such as `/blobs/` when blobs are enabled)
 * stay legal unless an app route declares that exact path.
 *
 * Only the FIRST segment of a pattern is translated, so the authored pattern
 * answers for the holes in every locale and this rule needs no catalogue.
 */
export function linkLint(
  html: string,
  routes: LinkRoute[],
  serverRoutes: ReadonlySet<string> = new Set(),
  serverPrefixes: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const byScreen = new Map(routes.map((r) => [r.screen, r]));
  const stripped = strip(html);
  for (const match of stripped.matchAll(ANY_TAG)) {
    const [whole, closing, tag, attrText] = match;
    if (closing === "/") continue;
    const { attr } = attrsOf(attrText);
    const href = attr("href");
    // One leading slash is a path of this origin; two are an authority, so
    // "//cdn.example.test/x" is somebody else's site written without a scheme.
    const allowedServerPath = serverRoutes.has(href ?? "") || serverPrefixes.some((p) => (href ?? "").startsWith(p));
    if (href !== undefined && ((href.startsWith("/") && !href.startsWith("//")) || href.startsWith("#/")) &&
      (!allowedServerPath || routes.some((r) => r.path === href))) {
      out.push(
        `<${tag.toLowerCase()} href="${href}"> writes an internal path by hand: a route has one address per ` +
          `locale, so name it with data-route and let the binder compose the href`,
      );
    }
    const screen = attr("data-route");
    if (screen === undefined) continue;
    // A row names the route — a navigation rail whose items are rows. Which
    // route it will be is not decidable here, and neither are its holes;
    // routeHref refuses a name no route answers when the region binds.
    if (PLACEHOLDER.test(screen)) continue;
    const route = byScreen.get(screen);
    if (route === undefined) {
      out.push(`data-route="${screen}" names no route in shell.json`);
      continue;
    }
    const holes = holesOf(route.path, { required: true });
    const named = holesOf(route.path);
    const given = new Set<string>();
    for (const [, name] of ` ${attrText}`.matchAll(ATTR)) {
      if (name.startsWith("data-param-")) given.add(name.slice("data-param-".length));
    }
    // A navigate form fills the route's holes from its named controls at submit.
    if (tag.toLowerCase() === "form" && attr("data-action") === "navigate") {
      const start = match.index! + whole.length;
      const end = stripped.indexOf("</form", start);
      for (const m of stripped.slice(start, end < 0 ? undefined : end).matchAll(/<(?:input|select|textarea)\b[^>]*\sname=(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) given.add(m[1] ?? m[2] ?? m[3]);
    }
    for (const hole of holes) {
      if (!given.has(hole)) out.push(`data-route="${screen}" fills no :${hole} of "${route.path}"`);
    }
    for (const name of given) {
      if (named.includes(name)) continue;
      out.push(`data-param-${name} on data-route="${screen}" names no :param of "${route.path}"`);
    }
  }
  return out;
}

/**
 * A link conversion's links (shell.yaml's `conversions.links`, conversions.js):
 * each names a declared conversion and leaves for another site in a new tab,
 * since a page that navigates away takes its tag frame down with the
 * conversion it was handed. Returns the names the markup used, for the
 * app-wide rule that every declared conversion has a link.
 */
export function conversionLinkLint(html: string, links: readonly string[]): { findings: string[]; named: string[] } {
  const findings: string[] = [];
  const named: string[] = [];
  for (const [, closing, tag, attrText] of strip(html).matchAll(ANY_TAG)) {
    if (closing === "/") continue;
    const { attr } = attrsOf(attrText);
    const name = attr("data-conversion");
    if (name === undefined) continue;
    named.push(name);
    if (tag.toLowerCase() !== "a") {
      findings.push(`<${tag.toLowerCase()} data-conversion="${name}"> is not a link: a link conversion is a click on <a href>`);
      continue;
    }
    if (!links.includes(name)) findings.push(`data-conversion="${name}" names no link conversion in meta.ads.buy.google.conversions.links`);
    if (!/^https:\/\//.test(attr("href") ?? "")) findings.push(`<a data-conversion="${name}"> leaves for no https:// address: a link conversion is a click to another site`);
    if (attr("target") !== "_blank") findings.push(`<a data-conversion="${name}"> opens in this tab, whose tag frame goes before it can send the conversion: add target="_blank"`);
  }
  return { findings, named };
}
