// omnishell machine walk: every arrow of every emitted chart fires, and the
// interpreter agrees with XState about where each one lands.
//
//   omnishell check machines <appDir>
//   omnishell check machines --self-test
//
// The app supplies nothing but its emitted tree: each route's markup is scanned
// for machine regions and every one is handed to the path walker (test/walker.ts
// owns what a walk is). An arrow that never fires, a field that leaves its
// states, or a step XState lands elsewhere on is the walker's error, and that
// sentence is the finding.
//
// One mount per REGION, because the held clock belongs to the whole mount and
// a sibling's timer would otherwise come due under a walk that is not its own.
// What this does NOT isolate is the store: siblings reading one row still see
// each other's writes, and a chart whose `after` moves a row a neighbour is
// reading is covered by none of it.
//
// A chart the markup states outright is walked, or reported when the mounted
// screen does not carry it. A chart whose filter interpolates is stamped per
// row: the first instance is walked against the row of the item it sits in,
// and its twins are that chart over other rows. One that is its item's root
// sits in no item, so no row fills it, and it is reported rather than walked.
// A route binding `:param` takes each value from a seeded row of the
// collection the markup filters by it, so the screen hydrates; a chart reading
// through a param no seed answers binds no row, and is reported rather than
// walked.
//
// Findings print as {severity, path, message} JSON (SPEC.md lint format);
// exit 1 when any is more than advisory. A passing run then says on stderr
// what it covered: a line per chart with the arrows fired out of those it
// declares, and one for the run.

import { machineRegions, resolveMachineMarkup, paramPlans, screenAccess } from "./interpreter/lint.ts";

import { optionalSegment } from "./interpreter/fragment.js";
import { ABSENT, binding, fillFilter, machineShape, PLACEHOLDER, PLACEHOLDERS, SCROLL_EVENTS } from "./interpreter/fragment.js";
import { seedQuery, selectWithFields } from "./test/seed-query.ts";
import { cssRules, hasSurfaceRules, mergeSheets, routeSheet, unstyledWidgets, type VRoot } from "./test/visibility.ts";
import { walkMachine, type WalkHarness } from "./test/walker.ts";
import type { Machine } from "./test/canonical.ts";
import {
  appActors,
  appShell,
  appChartBindings,
  appCluster,
  appCollections,
  appFiles,
  appEndowments,
  appI18n,
  appMessages,
  appRoutes,
  appRoute,
  appSeed,
  appUnits,
  appHostDom,
  boxOf,
  scrollOf,
  type Cluster,
  type El,
  type I18n,
  type Mounted,
  mountScreen,
  mountApp,
  resetScreenWorld,
  type Route,
  type Row,
  type Unit,
  type Catalogs,
} from "./test/screen-harness.ts";

type Finding = { severity: string; path: string; message: string; coverage?: "unchecked" };

/** Whether a run's findings fail the verb. A chart this rung cannot reach is a
 * fact about the checker, not about the app, and an app carrying one has no
 * way to make it walkable — so it is reported and costs nothing.
 * check-visual bands the same way. */
export const fails = (findings: Finding[]) => findings.some((f) => f.severity !== "advisory");

// Nothing in a chart is random and nothing renders a wall-clock instant, so
// the two knobs only have to be fixed. They are the file's, not a screen's:
// screen.js reads both once, at module evaluation.
const SEED = 20260901;
const EPOCH = "2026-09-01T00:00:00.000Z";

/** What a walk reached of one chart: the arrows it declares, the ones that
 * fired, and the ones nothing here selects, each lot under the reason its
 * advisory gives. A chart whose walk threw has none — its finding is the report. */
export type Coverage = { path: string; where: string; declared: number; fired: number; unchecked: { arrows: number; why: string; ids: string[] }[] };

const UNDRIVEN = "observation sources are not driven";
const SHADOWED = "an earlier sibling admits their event";
const STAMPED = "stamped per row of an enclosing region";
const BLIND = "reads through a route param no seeded row answers";
const SUNK = "an enclosing region the seed leaves empty";

const edgeIds = (arrows: { state: string; key: string; index: number }[]) =>
  arrows.map(({ state, key, index }) => JSON.stringify([state, key, index]));

/** A chart nothing here walks, as coverage: every arrow it declares is unchecked. */
const unwalked = (path: string, table: string, filter: string | undefined, machine: Machine, why: string): Coverage => {
  const ids = edgeIds(machineShape(machine).arrows);
  const declared = ids.length;
  return { path, where: `${table}[${filter ?? "*"}].${machine.field}`, declared, fired: 0, unchecked: [{ arrows: declared, why, ids }] };
};

/** What a passing run says it covered, a line per chart and one for the run:
 * findings are empty for a chart that fired everything and for an app that
 * mounted nothing, and only the counts separate the two. */
export function coverageLines(charts: Coverage[], findings: Finding[]): string[] {
  const left = (c: Coverage) => c.unchecked.reduce((n, u) => n + u.arrows, 0);
  const sum = (count: (c: Coverage) => number) => charts.reduce((n, c) => n + count(c), 0);
  const unchecked = sum(left);
  return [
    ...charts.map((c) =>
      `check-machines: ${c.path} ${c.where} ${c.fired}/${c.declared} arrow(s) fired${
        c.unchecked.length === 0 ? "" : `; ${c.unchecked.map((u) => `${u.arrows} unchecked (${u.why})`).join(", ")}`
      }`
    ),
    `check-machines: ${charts.length} chart(s), ${sum((c) => c.fired)}/${sum((c) => c.declared)} arrow(s) fired${
      unchecked === 0 ? "" : `, ${unchecked} unchecked`
    }; ${findings.length} finding(s).`,
  ];
}

const said = (err: unknown) => err instanceof Error ? err.message : String(err);

/**
 * One region's walk, as findings. `where` names the region within its screen —
 * a screen carries several, and an arrow reported without it names a chart the
 * reader still has to find.
 */
export async function walkFindings(
  path: string,
  where: string,
  machine: Machine,
  harness: WalkHarness,
  opts: { owner?: unknown; sourceEvent?: (key: string) => boolean } = {},
): Promise<{ findings: Finding[]; coverage?: Coverage }> {
  try {
    const walk = await walkMachine(machine, harness, opts);
    const findings: Finding[] = [];
    const unchecked = [
      { arrows: walk.shadowed.length, why: SHADOWED, ids: edgeIds(walk.shadowed) },
      { arrows: walk.unchecked.length, why: UNDRIVEN, ids: edgeIds(walk.unchecked) },
    ].filter((u) => u.arrows > 0);
    const coverage: Coverage = {
      path,
      where,
      declared: walk.arrows.length,
      fired: walk.arrows.length - walk.shadowed.length - walk.unchecked.length,
      unchecked,
    };
    // Advisory, not an error: the arrows are drawn and a reader reaches them by
    // typing further. What the walk reports is its own reach.
    if (walk.shadowed.length > 0) {
      findings.push({
        severity: "advisory",
        path,
        message: `${where}: ${walk.shadowed.length} arrow(s) an earlier sibling admits the event of, ` +
          `so nothing here selects them: ${
            walk.shadowed.map((a) => `${a.state} --${a.key}[${a.index}]-->`).join(", ")
          }`,
      });
    }
    if (walk.unchecked.length) findings.push({
      severity: "advisory", path, coverage: "unchecked",
      message: `${where}: ${UNDRIVEN}; events sharing their names are treated as source-driven; ${walk.unchecked.length} arrow(s) remain unchecked: ${walk.unchecked.map((a) => `${a.state} --${a.key}[${a.index}]-->`).join(", ")}`,
    });
    return { findings, coverage };
  } catch (err) {
    const findings: Finding[] = [{ severity: "error", path, message: `${where}: ${said(err)}` }];
    const sources = (machineShape(machine).arrows as { key: string }[]).filter((arrow) => opts.sourceEvent?.(arrow.key));
    if (sources.length) findings.push({ severity: "advisory", path, coverage: "unchecked",
      message: `${where}: ${UNDRIVEN}; events sharing their names are treated as source-driven; source coverage is unchecked` });
    return { findings };
  }
}

/** What a region reads and writes through, off the element the interpreter
 * mounted: the collection, and the filter that is the whole of an instance's
 * identity where a screen carries siblings on one collection. */
function readsOf(region: El) {
  const table = region.getAttribute("data-live");
  if (table === null) throw new Error("a machine region with no data-live");
  return { table, filter: region.getAttribute("data-filter") ?? undefined, select: region.getAttribute("data-select") ?? undefined };
}

/** A `[data-machine]` match carrying no `data-machine` is the DOM disagreeing
 * with itself. */
function declaredOn(el: El): string {
  const declared = el.getAttribute("data-machine");
  if (declared === null) throw new Error("[data-machine] matched an element that carries none");
  return declared;
}

/** The charts one element runs: a list is several, and each is walked on its
 * own, because what a walk covers is a chart's arrows and not an element's. */
const chartsOn = (el: El): string[] => chartsIn(declaredOn(el));

/** The same, off the attribute's text: what the markup scan holds for a chart
 * no mount carries. */
function chartsIn(declared: string): string[] {
  const parsed: unknown = JSON.parse(declared);
  const raw = Array.isArray(parsed) ? parsed : [parsed];
  const charts: unknown[] = [];
  for (const chart of raw) {
    if (chart && typeof chart === "object" && (chart as Record<string, unknown>).type === "parallel") {
      const p = chart as Record<string, unknown>;
      const states = (p.states ?? {}) as Record<string, Record<string, unknown>>;
      for (const [regionName, regionNode] of Object.entries(states)) {
        charts.push({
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
      charts.push(chart);
    }
  }
  return charts.map((c) => JSON.stringify(c));
}

/** Bind route parameters in a chart description the way the mounted screen
 * does. The authored scan sees placeholders in the source; the mounted DOM
 * may already carry their resolved values. */
function bindMachineParams(chart: string, params: Record<string, string>): string {
  const bind = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(PARAM, (whole, name: string) => params[name] ?? whole);
    }
    if (Array.isArray(value)) return value.map(bind);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, bind(child)]));
    }
    return value;
  };
  return JSON.stringify(bind(JSON.parse(chart)));
}

/** What pairs a mounted chart with the region the markup states: everything it
 * reads through, and the chart itself. Resolve parameter placeholders on both
 * sides so a route-bound value does not make an authored chart look missing. */
function machineKey(table: string, filter: string | undefined, chart: string, params: Record<string, string>) {
  return `${table}\u0000${filled(filter ?? "", params) ?? ""}\u0000${bindMachineParams(chart, params)}`;
}

const keyOf = (el: El, chart: string, params: Record<string, string>) => {
  const { table, filter } = readsOf(el);
  return machineKey(table, filter, chart, params);
};

/** The route params a filter names, substituted the way the interpreter
 * substitutes them (screen.js `interpolateFilter`). The attribute keeps its
 * placeholders — they are resolved per read — so anything pairing a filter
 * with a row resolves them too, and encodes as it does: `parseFilter` splits
 * on `&` and decodes, so a raw value carrying one leaves the grammar. */
const filled = (filter: string | undefined, params: Record<string, string>) =>
  filter?.replace(PARAM, (_whole, name: string) => {
    const v = params[name];
    // resolveParams answers every param the route binds, and screen.js refuses
    // a placeholder naming one it does not: no value here means the two
    // disagree about the route.
    if (v === undefined) throw new Error(`no value for {param.${name}}`);
    return encodeURIComponent(v);
  });
const PARAM = /\{param\.([\w-]+)\}/g;

/** The box every walked affordance is given. Square and even, so the midpoint
 * is exactly half of each side and a pointer-reading assign writes a value a
 * finding can quote. */
const WALK_BOX = { left: 0, top: 0, width: 100, height: 100 };

// The event leaves the terminal reads off the control rather than off the event
// (interpreter/screen.js): a walk that put these on the event would fire an
// arrow the guard then judged against an empty control.
const CONTROL_FIELDS = new Set(["value", "checked", "valueAsNumber"]);

/** The walker's harness over one mounted region. The field is read off the
 * store rather than the DOM: the row IS the state, and a binding that had not
 * landed yet would read as an arrow that never fired. */
function harnessFor(m: Mounted, region: El, machine: Machine, params: Record<string, string>, tables: Record<string, Row[]>, cluster: Cluster, bound?: string, production = false): WalkHarness {
  const { table } = readsOf(region);
  const filter = bound ?? filled(readsOf(region).filter, params);
  const columns = new Set((cluster.schema?.[table]?.fields ?? []).map((field) => field.name));
  return {
    fire: async (type, from, init) => {
      if (type === "refused") {
        const error = new Error("machine walk refusal");
        error.name = "NonRetriableError";
        m.refuse(region, table, error);
        return;
      }
      const isScroll = SCROLL_EVENTS.has(type);
      const el = from === undefined
        ? (isScroll
          ? (region.getAttribute("id") ? region : region.querySelectorAll("[id]")[0] ?? region)
          : (production && type.startsWith("composition") ? region.querySelectorAll("input,textarea")[0] ?? region : region))
        : m.one(`[id="${from}"]`);
      if (isScroll) {
        const scrollTop = typeof init?.scrollY === "number"
          ? init.scrollY
          : init?.atEnd === true
          ? 1000
          : init?.atStart === true
          ? 0
          : 500;
        const scrollLeft = typeof init?.scrollX === "number" ? init.scrollX : 0;
        scrollOf(el, {
          clientHeight: 100,
          scrollHeight: 1100,
          clientWidth: 100,
          scrollWidth: 1100,
          scrollTop,
          scrollLeft,
        });
        m.fire(el, type, { bubbles: false });
        if (type === "scroll") await m.quiet();
        return;
      }
      // The synthetic event carries every leaf a real one could. An assign
      // reading a field the event does not have declines the whole transition —
      // deliberately, so a select firing an arrow written for a checkbox writes
      // nothing — and a declined arrow is indistinguishable here from one that
      // cannot fire at all. A control's own leaves come off the element; the
      // pointer's need a box, which this walk has no layout to measure.
      boxOf(el, WALK_BOX);
      // Which is why the control's leaves are put on the CONTROL: the terminal
      // reads them off the element it fired from and never off the event, so an
      // arrow guarded on what has been typed is only drivable by typing it.
      const carried: Record<string, unknown> = {};
      for (const [field, leaf] of Object.entries(init ?? {})) {
        if (CONTROL_FIELDS.has(field)) m.set(el, field, leaf);
        else carried[field] = leaf;
      }
      m.fire(el, type, { clientX: WALK_BOX.width / 2, clientY: WALK_BOX.height / 2, ...carried });
    },
    wait: async (ms) => {
      m.advance(ms);
      await m.quiet();
    },
    write: async (columns) => {
      const row = seedQuery(
        Object.fromEntries(Object.keys(tables).map((t) => [t, m.rows(t)])),
        cluster, table, { filter, select: readsOf(region).select },
      )[0] ?? (region as unknown as { _prontoFallbackRow?: Row })._prontoFallbackRow;
      if (row === undefined) throw new Error(`walk: no row of "${table}" to write on`);
      await m.store.put(table, production ? { [cluster.keys?.[table] ?? "id"]: row[cluster.keys?.[table] ?? "id"], ...columns } : { ...row, ...columns });
      await m.quiet();
      return Object.fromEntries(Object.keys(columns).map((column) => [column, row[column]]));
    },
    column: (name) => columns.has(name),
    field: () => machine.field === undefined ? undefined : seedQuery(
      Object.fromEntries(Object.keys(tables).map((t) => [t, m.rows(t)])),
      cluster, table, { filter, select: readsOf(region).select },
    )[0]?.[machine.field],
  };
}

/** No row carries this, so a region filtered by it binds nothing while the
 * screen around it still hydrates. Filter-safe: the grammar takes it as an
 * ordinary value. */
const UNRESOLVED = "__unresolved__";

function componentExploration(m: Mounted, region: El, declarations: Record<string, any>): (() => Promise<void>) | undefined {
  const spec = Object.values(declarations).find(spec => spec.state.table === readsOf(region).table);
  if (!spec) return undefined;
  return async () => {
    const fire = async (el: El, type: string, init: Record<string, unknown> = {}) => { m.fire(el, type, init); await m.quiet(); };
    const within = (selector: string) => { const el = region.querySelectorAll(selector)[0]; if (!el) throw new Error(`component walk has no ${selector}`); return el as El; };
    const key = (el: El, key: string, shiftKey = false) => fire(el, "keydown", { key, shiftKey, altKey: false, ctrlKey: false, metaKey: false });
    await m.store.upsertBy(spec.output.table, { id: spec.output.id, [spec.output.field]: spec.kind === "combobox" ? "" : [] });
    await m.quiet();
    if (spec.kind === "combobox") {
      const input = within('[role="combobox"]');
      m.set(input, "value", ""); await fire(input, "input");
      await key(input, "ArrowDown"); await key(input, "Enter");
      m.set(input, "value", ""); await fire(input, "input");
      await key(input, "ArrowDown"); await key(input, "Enter");
      m.set(input, "value", ""); await fire(input, "input");
      await m.store.upsertBy(spec.output.table, { id: spec.output.id, [spec.output.field]: "" }); await m.quiet();
      await fire(within('[role="option"][aria-disabled="false"]'), "click");
      m.set(input, "value", ""); await fire(input, "input");
      await fire(within('[role="option"][aria-disabled="false"]'), "click");
      m.set(input, "value", ""); await fire(input, "input");
      await key(input, "ArrowDown");
    } else {
      const list = within('[role="listbox"]');
      await key(list, "Home"); await key(list, "End", true); await key(list, "End", true);
      await key(list, " ");
      await fire(within('[role="option"][aria-disabled="false"]'), "click");
      await key(list, "Home");
    }
    const active = m.rows(spec.state.table).find(row => row.id === spec.state.id)?.active;
    const option = m.rows(spec.options.table).find(row => row.id === active);
    if (option) {
      await m.store.remove(spec.options.table, option.id); await m.quiet();
      await m.store.create(spec.options.table, option); await m.quiet();
    }
    if (spec.kind === "combobox") await fire(region, "outside");
  };
}

/** A value for every `:param` the route binds. A seeded row of the collection
 * the markup filters by it answers where there is one; every other param takes
 * UNRESOLVED, because `lookup` refuses a param it was not given anywhere on
 * the screen and one missing value would cost the whole screen its mount. */
function resolveParams(
  route: Route,
  html: string,
  tables: Record<string, Row[]>,
  cluster: Cluster,
): Record<string, string> {
  const { path } = route;
  if (path === undefined) throw new Error(`shell.json route "${route.screen}" states no path`);
  const { plans, unplanned } = paramPlans([{ path }], { [path]: html });
  const params: Record<string, string> = {};
  // The walk is of the bare address: an optional `:name?` is blank there, and
  // its other values are the same screen reached by the strip.
  for (const seg of path.split("/")) if (optionalSegment(seg)) params[seg.slice(1, -1)] = "";
  for (const hole of unplanned) params[hole.param] = UNRESOLVED;
  for (const plan of plans) params[plan.param] = UNRESOLVED;
  const groups = new Map<string, typeof plans>();
  for (const plan of plans) {
    const key = JSON.stringify([plan.table, plan.select, plan.filter]);
    groups.set(key, [...(groups.get(key) ?? []), plan]);
  }
  const reads = [...groups.values()].map((group) => {
    const plan = group[0];
    // Validate every complete read, including one blocked by another param.
    seedQuery(tables, cluster, plan.table, { select: plan.select, filter: filled(plan.filter, params) });
    const own = new Set(group.map((p) => p.param));
    const dependencies = [...new Set([...plan.filter.matchAll(PARAM)].map((m) => m[1]))].filter((p) => !own.has(p));
    const rows = group.some((p) => p.op !== "eq") ? [] : seedQuery(tables, cluster, plan.table, {
      select: selectWithFields(plan.select, group.map((p) => p.column)),
      filter: plan.filter.split("&").filter((clause) => !clause.match(PARAM)).join("&"),
    });
    const candidates = rows.flatMap((row) => {
      const values = group.map((p) => [p.param,
        p.column.split(".").reduce<unknown>((r, col) => (r as Row | null)?.[col], row),
      ] as const);
      if (values.some(([, v]) => v === undefined || v === null || v === "")) return [];
      return [Object.fromEntries(values.map(([p, v]) => [p, String(v)]))];
    });
    return { plan, group, dependencies, candidates };
  });
  const pending = new Set(reads.map((_read, i) => i));
  const owners = new Map(reads.flatMap((read, i) => read.group.map((p) => [p.param, i] as const)));
  const answered = (i: number, bound: Record<string, string>) => {
    const { plan } = reads[i];
    return seedQuery(tables, cluster, plan.table, { select: plan.select, filter: filled(plan.filter, bound) }).length > 0;
  };
  for (;;) {
    let progress = false;
    for (const i of pending) {
      const read = reads[i];
      if (read.dependencies.some((p) => params[p] === UNRESOLVED)) continue;
      const candidate = read.candidates.find((values) => answered(i, { ...params, ...values }));
      if (candidate === undefined) continue;
      Object.assign(params, candidate);
      pending.delete(i);
      progress = true;
    }
    if (progress) continue;
    // A seeded cycle cannot be ordered. Refuse it rather than reporting its
    // charts as unreachable merely because this resolver cannot bind them.
    const checked = new Set<number>();
    const checkCycle = (i: number, path: number[]) => {
      if (reads[i].candidates.length === 0 || checked.has(i)) return;
      if (path.includes(i)) {
        const names = path.slice(path.indexOf(i)).flatMap((n) => reads[n].group.map((p) => p.param));
        throw new Error(`unsupported route parameter dependency cycle: ${names.join(", ")}`);
      }
      for (const p of reads[i].dependencies) {
        const owner = owners.get(p);
        if (params[p] === UNRESOLVED && owner !== undefined && pending.has(owner)) checkCycle(owner, [...path, i]);
      }
      checked.add(i);
    };
    for (const i of pending) checkCycle(i, []);
    break;
  }
  return params;
}

/** A filter stamped per row of an enclosing region: the row it reads is the
 * parent's, which nothing at this rung holds. A route param is not that — it
 * has a value here, even when that value is the one no row carries. */
const rowStamped = (filter: string | undefined) =>
  PLACEHOLDER.test((filter ?? "").replace(PARAM, ""));

/** The filter a row-stamped chart reads through, filled the way the
 * interpreter fills it: from the row of the nearest list item ABOVE the
 * region (screen.js stamps `data-id` on an item's root and hands the region
 * inside it that row) and the route's params. Undefined when nothing binds
 * it — a region that IS its item's root is under no item, and reads its
 * placeholder as written. */
function stampedFilter(m: Mounted, region: El, filter: string, params: Record<string, string>): string | undefined {
  type Up = El & { readonly parentElement: Up | null };
  let item = (region as Up).parentElement;
  while (item !== null && !item.hasAttribute("data-id")) item = item.parentElement;
  let list = item?.parentElement ?? null;
  while (list !== null && !list.hasAttribute("data-live")) list = list.parentElement;
  if (item === null || list === null) return undefined;
  const id = item.getAttribute("data-id");
  const row = m.rows(list.getAttribute("data-live")!).find((r) => String(r.id) === id);
  if (row === undefined) return undefined;
  let open = false;
  const bound = fillFilter(filter, (expr: string) => {
    try {
      const value = binding(expr, row, params);
      if (value === ABSENT || value === undefined) open = true;
      return value === ABSENT ? undefined : value;
    } catch {
      open = true;
      return undefined;
    }
  });
  return open ? undefined : bound;
}

/** A filter to check before any row fills it: a value reads as "0", and a
 * placeholder standing for a logic tree's whole condition stays, which
 * seedQuery reads as one it cannot know. */
const unfilled = (filter: string | undefined) =>
  filter?.replace(PLACEHOLDERS, (whole, _expr, at: number, text: string) =>
    /[(,]/.test(text[at - 1]) && /[,)]/.test(text[at + whole.length]) ? whole : "0");

/** Whether a row-stamped chart is stamped under no row at all: every chain
 * of regions that stamps it is read off the seed level by level, outermost
 * first, each level's filter filled the way the interpreter fills it from a
 * row of the level outside it and the route's params. A chart no region
 * stamps is not this — nothing mounts it, which is the markup's to answer.
 *
 * Anything that leaves a level's rows unknown leaves the question open, and
 * open is not empty: a placeholder whose row lies outside every enclosing
 * region, a column the seed row does not carry, a param the route does not
 * bind. Unsupported queries fail rather than being mistaken for empty seed. */
function stampedUnderNothing(
  enclosing: { table: string; filter?: string; select?: string }[][],
  tables: Record<string, Row[]>,
  params: Record<string, string>,
  cluster: Cluster,
): boolean {
  if (enclosing.length === 0) return false;
  return enclosing.every((chain) => {
    let parents: (Row | undefined)[] = [undefined];
    for (const { table, filter, select } of [...chain].reverse()) {
      seedQuery(tables, cluster, table, { filter: unfilled(filter), select });
      const rows: Row[] = [];
      for (const parent of parents) {
        let open = false;
        const stamped = fillFilter(filter ?? "", (expr: string) => {
          if (parent === undefined && !expr.startsWith("param.")) open = true;
          if (expr.startsWith("param.") && !(expr.slice("param.".length) in params)) open = true;
          const value = open ? undefined : binding(expr, parent, params);
          if (value === ABSENT) open = true;
          return value;
        });
        if (open) return false;
        rows.push(...seedQuery(tables, cluster, table, { filter: stamped, select }));
      }
      parents = rows;
    }
    return parents.length === 0;
  });
}

/** `walked` is the charts the walk actually DROVE — not the ones the markup
 * authors, and not the ones it reported as unreachable. An app floors on this:
 * a chart turned advisory is authored and undriven, and an authored-count floor
 * cannot tell those apart. */
type ScreenWorld = {
  tables?: Record<string, Row[]>;
  hiddenKeys?: Cluster["hiddenKeys"];
  created?: (screen: string, table: string, row: Row, ignored: boolean) => void;
};

type Walked = { findings: Finding[]; abandoned: boolean; walked: number; authored: number; charts: Coverage[] };

type ObserveBinding = { via?: string; event?: string; suffix?: boolean; missing?: string; field?: string };

function observationEvents(machine: Machine, actors: Record<string, ObserveBinding>): (key: string) => boolean {
  const bindings: ObserveBinding[] = [];
  const visit = (node: { invoke?: unknown; states?: Record<string, unknown> }) => {
    const invoked = Array.isArray(node.invoke) ? node.invoke : node.invoke ? [node.invoke] : [];
    for (const value of invoked) {
      const src = (value as { src?: unknown })?.src;
      const binding = typeof src === "string" ? actors[src] : undefined;
      if (binding?.via === "observe") bindings.push(binding);
    }
    for (const child of Object.values(node.states ?? {})) visit(child as typeof node);
  };
  visit(machine);
  return (key) => bindings.some((binding) => key === binding.missing ||
    (binding.field !== undefined && binding.event !== undefined &&
      (binding.suffix === false ? key === binding.event : key.startsWith(binding.event))));
}

/** Every machine on one route, each walked against a mount of its own. */
async function walkScreen(
  appDir: URL,
  route: Route,
  tables: Record<string, Row[]>,
  cluster: Cluster,
  files: Record<string, string>,
  units: Record<string, Unit>,
  messages: Catalogs = {},
  routes: Route[] = [],
  i18n?: I18n,
  endowments?: Record<string, string[]>,
  actors: Record<string, ObserveBinding> = {},
  created?: ScreenWorld["created"],
): Promise<Walked> {
  const hostDom = await appHostDom(appDir);
  const shell = await appShell(appDir);
  const interactions = shell.interactions as Record<string, any> | undefined;
  const production = interactions && Object.keys(interactions).length > 0 ? shell : undefined;
  const html = route.files.html;
  const chartBindings = await appChartBindings(appDir);
  const markup = resolveMachineMarkup(await Deno.readTextFile(new URL(html, appDir)), chartBindings, route.screen);
  const authored = machineRegions(markup);
  if (authored.length === 0) return { findings: [], abandoned: false, walked: 0, authored: 0, charts: [] };

  const findings: Finding[] = [];
  const charts: Coverage[] = [];
  const params = resolveParams(route, markup, tables, cluster);

  // A chart in an item template is authored once and mounts once per row, so
  // the mounted list is the authority for what runs, and the scan is paired to
  // it by what a region reads.
  const mounted: string[] = [];
  // Set once the first mount has enumerated: until then `mounted` is empty
  // because nothing looked, not because the screen carries nothing.
  let enumerated = false;
  let abandoned = false;
  // Walked, or reported as unwalkable: what the floor below counts is that no
  // chart the mount carried went by in silence.
  let accounted = 0;
  let walked = 0;
  // A chart in an item template mounts once per row, and every instance is
  // the same chart over a different row: the first is walked, and the rest
  // are accounted for by it rather than mounted again.
  const twins = new Set<number>();
  let i = 0;
  do {
    if (twins.has(i)) {
      accounted++;
      i++;
      continue;
    }
    let m: Mounted | undefined;
    try {
      m = await mountScreen({
        route,
        productionStore: production,
        files,
        tables,
        params,
        seed: SEED,
        epoch: EPOCH,
        cluster,
        schema: cluster.schema,
        // The names a data-hatch may carry, so a declared unit resolves and an
        // undeclared one is still the wiring mistake it was — and no mount,
        // because a unit renders nothing and declares no machine, and linkedom
        // has neither of the boundaries one could be given.
        units,
        mountUnits: false,
        hostDom,
        mountHostDom: false,
        messages,
        // The table a data-route link on the screen composes its href from.
        routes,
        i18n,
        endowments,
        cortex: { actors: chartBindings },
      });
      // Quiet, not settled: the clock must not move before the walk arms its
      // trace, or a state whose way out is `after: 0` has already taken it and
      // the arrow is missing from a chart that works.
      await m.quiet();
      // One entry per (element, chart): an element running two charts is two
      // walks, and the floor below counts charts.
      const els = m.all("[data-machine]").flatMap((el) => chartsOn(el).map((chart) => ({ el, chart })));
      if (i === 0) {
        mounted.push(...els.map(({ el, chart }) => keyOf(el, chart, params)));
        mounted.forEach((key, n) => {
          if (rowStamped(readsOf(els[n].el).filter) && mounted.indexOf(key) < n) twins.add(n);
        });
        enumerated = true;
        if (files[route.files.css] !== undefined && files[route.files.html] !== undefined) {
          const sharedSheets = (route.files.shared ?? [])
            .filter((sh) => sh.endsWith(".css") && files[sh] !== undefined)
            .map((sh) => cssRules(files[sh]));
          const screenSheet = mergeSheets(...sharedSheets, routeSheet(route, files));
          if (hasSurfaceRules(screenSheet)) {
            const seenUnstyled = new Set<string>();
            for (const w of unstyledWidgets(m.mount as unknown as VRoot, screenSheet)) {
              const desc = `<${w.localName}${w.getAttribute("id") ? `#${w.getAttribute("id")}` : ""}${
                w.getAttribute("class") ? `.${w.getAttribute("class")!.trim().split(/\s+/).join(".")}` : ""
              }>`;
              if (!seenUnstyled.has(desc)) {
                seenUnstyled.add(desc);
                findings.push({
                  severity: "error",
                  path: html,
                  message: `unstyled native widget ${desc}`,
                });
              }
            }
          }
        }
      }
      if (i < els.length) {
        const { el, chart } = els[i];
        const machine = JSON.parse(chart) as Machine;
        const { table, filter } = readsOf(el);
        // A binding is interpolated at read time, so the attribute still holds
        // the placeholder: what this chart reads through is the param it names
        // and the value that param resolved to.
        const blind = [...(filter ?? "").matchAll(PARAM)].some((m) => params[m[1]] === UNRESOLVED);
        // A row-stamped chart reads the row its template was stamped under:
        // the item it sits in carries that row, and its filter is filled from
        // it as the interpreter fills it. Under no item, nothing binds it.
        const stamped = rowStamped(filter);
        const bound = stamped ? stampedFilter(m, el, filter!, params) : undefined;
        if (blind || (stamped && bound === undefined)) {
          findings.push({
            severity: "advisory",
            path: html,
            message: stamped
              ? `a chart on "${table}" is stamped per row of an enclosing region but sits in no ` +
                `item whose row fills its filter (a chart that is its item's root reads its ` +
                `placeholder as written; nest it one level inside), so nothing here walks it`
              : `a chart on "${table}" reads through a route param no seeded row answers, ` +
                `so nothing here walks it`,
          });
          charts.push(unwalked(html, table, filter, machine, stamped ? STAMPED : BLIND));
          accounted++;
        } else {
          const result = await walkFindings(
              html,
              `${table}[${filter ?? "*"}].${machine.field}`,
              machine,
              { ...harnessFor(m, el, machine, params, tables, cluster, bound, !!production), ...(production ? { explore: componentExploration(m, el, interactions!) } : {}) },
              { owner: el, sourceEvent: observationEvents(machine, actors) },
            );
          if (created) {
            for (const call of m.store.calls) {
              if (call.op === "create" && call.row) created(route.screen, call.table, call.row, !!call.ignored);
            }
          }
          findings.push(...result.findings);
          if (result.coverage !== undefined) charts.push(result.coverage);
          accounted++;
          if (!result.findings.some((finding) => finding.coverage === "unchecked")) walked++;
        }
      }
    } catch (err) {
      findings.push({ severity: "error", path: html, message: `region ${i + 1}: ${said(err)}` });
      // interpretScreen hands back its handle only once every region is
      // hydrated, so a mount that threw leaves subscriptions and timers on the
      // process-wide clock with nothing able to stop them.
      if (m === undefined) abandoned = true;
    } finally {
      try {
        await m?.stop();
      } catch (err) {
        // screen.js holds one clock for the process, and `stop` drains it
        // before it detaches this mount's traps. A stop that threw leaves both
        // armed for every screen after this one.
        findings.push({ severity: "error", path: html, message: `region ${i + 1}: ${said(err)}` });
        abandoned = true;
      }
    }
    if (abandoned) return { findings, abandoned, walked, authored: authored.length, charts };
    i++;
  } while (i < mounted.length);

  // Reached only when the mount stood up and reading it did not: a mount that
  // threw returned above, with the run.
  if (!enumerated) {
    findings.push({
      severity: "error",
      path: html,
      message: `the screen's charts could not be read off the mount, so none of its ` +
        `${authored.length} chart(s) is walked`,
    });
    return { findings, abandoned: false, walked, authored: authored.length, charts };
  }

  // The floor within one screen. Nothing else notices a region the loop
  // enumerated and then skipped.
  if (accounted < mounted.length) {
    findings.push({
      severity: "error",
      path: html,
      message: `the mounted screen carries ${mounted.length} chart(s) and ${accounted} were ` +
        `walked or reported: the rest went by unmentioned`,
    });
  }
  // Every chart the markup states is one the screen mounted. A stamped region
  // pairs like any other: its placeholder survives into the mounted attribute,
  // so what it STATES is byte-identical on both sides even though what it
  // reads is not.
  const ran = new Set(mounted);
  for (const region of authored) {
    if (ran.has(machineKey(region.table, region.filter, region.machine, params))) continue;
    // A chart inside a row template cannot mount when an enclosing read has no
    // matching seed row. This also covers route-bound parent regions: their
    // real params arrive from navigation, while this offline walk has only the
    // app's seed to answer them. A genuinely absent chart under a populated
    // parent still reaches the error below.
    if (stampedUnderNothing(region.enclosing, tables, params, cluster)) {
      findings.push({
        severity: "advisory",
        path: html,
        message: rowStamped(region.filter)
          ? `a chart on "${region.table}" is stamped per row of an enclosing region the seed ` +
            `leaves empty, so nothing here walks it`
          : `a chart on "${region.table}" is inside an enclosing region the seed leaves empty, ` +
            `so nothing here walks it`,
      });
      for (const chart of chartsIn(region.machine)) {
        charts.push(unwalked(html, region.table, region.filter, JSON.parse(chart) as Machine, SUNK));
      }
      continue;
    }
    findings.push({
      severity: "error",
      path: html,
      message: `the markup states a chart on "${region.table}"` +
        `${region.filter === undefined ? "" : ` filtered ${region.filter}`} that the mounted screen ` +
        `does not carry, so nothing here walks it`,
    });
  }
  return { findings, abandoned, walked, authored: authored.length, charts };
}

export async function boundedScreenEvents(appDir: URL) {
  const { parseHTML } = await import("npm:linkedom@0.18.15");
  const bindings = await appChartBindings(appDir);
  const cluster = await appCluster(appDir);
  const seed = await appSeed(appDir);
  const tables = Object.fromEntries((await appCollections(appDir)).map((t) => [t, seed[t] ?? []]));
  const found = [];
  for (const route of await appRoutes(appDir)) {
    const html = resolveMachineMarkup(
      await Deno.readTextFile(new URL(route.files.html, appDir)),
      bindings,
      route.screen,
    );
    const { document } = parseHTML(html);
    for (const control of document.querySelectorAll("input[id][maxlength],textarea[id][maxlength]")) {
      const region = control.closest("[data-live][data-machine]");
      const raw = control.getAttribute("maxlength")!;
      if (!/^\d+$/.test(raw)) continue;
      const length = Number(raw);
      if (!region || !Number.isSafeInteger(length) || length < 1 || length > 4096) continue;
      if (
        control.localName === "input" &&
        !["text", "search", "url", "tel", "email", "password"].includes(
          (control.getAttribute("type") ?? "text").toLowerCase(),
        )
      ) continue;
      const params = resolveParams(route, html, tables, cluster);
      for (const encoded of chartsIn(region.getAttribute("data-machine")!)) {
        const chart: Machine = JSON.parse(encoded);
        if (!chart.field) continue;
        const phases = Object.entries(chart.states).flatMap(([phase, state]) =>
          Object.keys({ ...chart.on, ...state.on }).filter((key) =>
            key === "input@" + control.id || key === "change@" + control.id
          ).map((event) => ({ phase, event }))
        );
        if (!phases.length) continue;
        found.push({
          machine: region.getAttribute("data-live") + "." + chart.field,
          screen: {
            name: route.screen,
            region: "[id=" + JSON.stringify(control.id) + "]",
            control: true,
            field: chart.field,
            params,
          },
          phases,
          length,
          states: Object.keys(chart.states),
          bindable: !Object.values(params).includes(UNRESOLVED),
        });
      }
    }
  }
  return found;
}

type GuardScreen = { name: string; region: string; field: string; params?: Record<string, string>; control?: boolean };

export async function openGuardScreen(appDir: URL, screen: GuardScreen) {
	const session = await mountGuardScreen(appDir, screen, false);
	if (!session) throw Error("guard chart has no bound row");
	return session;
}

export function probeGuardScreen(appDir: URL, screen: GuardScreen) {
	return mountGuardScreen(appDir, screen, true);
}

async function mountGuardScreen(appDir: URL, screen: GuardScreen, probe: boolean) {
	const params = screen.params ?? {};
	const cluster = await appCluster(appDir);
	const seeded = await appSeed(appDir);
	const tables = Object.fromEntries((await appCollections(appDir)).map((t) => [t, seeded[t] ?? []]));
	const m = await mountApp({
		appDir,
		screen: screen.name,
		params,
		tables,
		seed: SEED,
		epoch: EPOCH,
		mountUnits: false,
		mountHostDom: false,
	});
	try {
		await m.quiet();
		if (probe && !m.all(screen.region).length) { await m.stop(); return null; }
		const anchor = m.one(screen.region);
		const region = screen.control ? (anchor as El & {closest(selector: string): El | null}).closest("[data-live][data-machine]") : anchor;
		if (!region) throw Error("bounded input has no mounted machine");
		const charts = chartsOn(region).map((s) => JSON.parse(s) as Machine).filter((c) =>
			c.field === screen.field
		);
		if (charts.length !== 1) throw Error(`expected one mounted chart for ${screen.region}.${screen.field}`);
		const { table, filter, select } = readsOf(region);
		const bound = rowStamped(filter) ? stampedFilter(m, region, filter!, params) : filled(filter, params);
		if (rowStamped(filter) && bound === undefined) {
			if (probe) { await m.stop(); return null; }
			throw Error("guard chart has no bound row");
		}
		const harness = harnessFor(m, region, charts[0], params, tables, cluster, bound);
		const boundRow = () => {
			const rows = seedQuery(
				Object.fromEntries(Object.keys(tables).map((t) => [t, m.rows(t)])),
				cluster,
				table,
				{ filter: bound, select },
			);
			const row = rows[0] ?? (region as unknown as { _prontoFallbackRow?: Row })._prontoFallbackRow;
			if (rows.length > 1) throw Error("guard chart selects multiple rows");
			return row;
		};
		if (probe && !boundRow()) { await m.stop(); return null; }
		const observe = async () => {
			const row = boundRow();
			if (!row || typeof row[screen.field] !== "string") {
				throw Error("guard chart needs one bound machine row");
			}
			return { phase: row[screen.field] as string, state: structuredClone(row), timers: [] };
		};
		const route = await appRoute(appDir, screen.name);
		const files = await appFiles(appDir, route);
		const bytes = new TextEncoder().encode(
			JSON.stringify([charts[0], Object.entries(files).sort(([a], [b]) => a.localeCompare(b))]),
		);
		const code = Array.from(
			new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
			(b) => b.toString(16).padStart(2, "0"),
		).join("");
		return {
			observe,
			code,
			close: () => m.stop(),
			async step(input: { kind: string; event: string; payload?: Record<string, unknown> }) {
				if (input.kind !== "event") throw Error("screen guard prefix requires DOM events");
				const [type, from] = input.event.split("@");
				const trace: { region: El; field: string; state: string; key: string; index: number; to: string }[] =
					[];
				const globals = globalThis as Record<string, unknown>;
				const previous = globals.__prontoMachineTrace;
				globals.__prontoMachineTrace = trace;
				try {
					await harness.fire(type, from, input.payload);
					await m.quiet();
				} finally {
					if (previous === undefined) delete globals.__prontoMachineTrace;
					else globals.__prontoMachineTrace = previous;
				}
				const branches = trace.filter((t) => t.region === region && t.field === screen.field)
					.map(({ state, key, index, to }) => ({ state, key, index, from: state, to }));
				return {
					kind: branches.length ? "accepted" : "rejected",
					trace: branches,
					observation: await observe(),
				};
			},
		};
	} catch (error) {
		await m.stop();
		throw error;
	}
}

export async function renderList(appDir: URL, screen: string, selector: string, rows: Record<string, Row[]>) {
  return (await renderLists(appDir, screen, [selector], rows))[0];
}

function listBindings(html: string, table: string, explicit?: (string | null)[]) {
  const roots: string[] = [];
  const { reads } = screenAccess(html, (live, tag) => {
    if (live === table) roots.push(`${tag}[data-live="${live}"] > [data-id]`);
  });
  if ((!explicit || explicit.includes(null)) &&
    (!roots.length || new Set(roots).size !== roots.length || (explicit && explicit.length !== roots.length))) {
    throw Error(`Declare explicit regions for ${table}: no unique list roots`);
  }
  return { reads: [...new Set(reads.flatMap(r => [r.table, ...(r.embeds ?? [])]))], regions: explicit?.map((s, i) => s ?? roots[i]) ?? roots };
}

export async function snapshotBindings(appDir: URL, screen: string, table: string, regions?: (string | null)[]) {
  const route = await appRoute(appDir, screen);
  const html = await Deno.readTextFile(new URL(route.files.html, appDir));
  const markup = resolveMachineMarkup(html, await appChartBindings(appDir), screen);
  const plan = listBindings(markup, table, regions);
  const local = (await appShell(appDir)).local ?? {};
  return { ...plan, reads: plan.reads.filter(t => !Object.hasOwn(local, t)) };
}

export async function renderLists(appDir: URL, screen: string, selectors: string[], rows: Record<string, Row[]>, projected = false) {
  const empty = projected ? Object.keys((await appShell(appDir)).local ?? {}) : await appCollections(appDir);
  const seed = await appSeed(appDir);
  const tables = { ...Object.fromEntries(empty.map(t => [t, seed[t] ?? []])), ...rows };
  const route = await appRoute(appDir, screen);
  const params = resolveParams(route, (await appFiles(appDir, route))[route.files.html], tables, await appCluster(appDir));
  const m = await mountApp({
    appDir, screen, tables, params, seed: SEED, epoch: EPOCH, mountUnits: false, mountHostDom: false,
  });
  try {
    await m.quiet();
    return selectors.map(selector => m.all(selector).map(el => [el.getAttribute("data-record-id") ?? el.getAttribute("data-id"), el.textContent]));
  } finally {
    await m.stop();
  }
}

export async function checkApp(appDir: URL, world: ScreenWorld = {}): Promise<Walked> {
  if (world.created) resetScreenWorld();
  const seeded = { ...await appSeed(appDir), ...world.tables };
  // The seed states a later world than empty, so it wins over the placeholder.
  const tables: Record<string, Row[]> = Object.fromEntries(
    (await appCollections(appDir)).map((t) => [t, seeded[t] ?? []]),
  );
  // shell.yaml cannot change mid-run, and a mount per region would re-read and
  // re-parse it for every one.
  const cluster = { ...await appCluster(appDir), hiddenKeys: world.hiddenKeys };
  const units = await appUnits(appDir);
  const messages = await appMessages(appDir);
  const routes = await appRoutes(appDir);
  const i18n = await appI18n(appDir);
  const endowments = await appEndowments(appDir);
  const actors = await appActors(appDir);
  const findings: Finding[] = [];
  const charts: Coverage[] = [];
  let walked = 0;
  let authored = 0;
  for (const route of routes) {
    let one: Walked;
    try {
      const files = await appFiles(appDir, route);
      for (const [loc, content] of Object.entries(messages)) {
        files[`messages/${loc}.json`] = JSON.stringify(content);
      }
      one = await walkScreen(appDir, route, tables, cluster, files, units, messages, routes, i18n, endowments, actors, world.created);
    } catch (err) {
      findings.push({ severity: "error", path: route.files.html, message: said(err) });
      continue;
    }
    findings.push(...one.findings);
    charts.push(...one.charts);
    walked += one.walked;
    authored += one.authored;
    if (one.abandoned) {
      findings.push({
        severity: "error",
        path: route.files.html,
        message: "the waits this screen left armed are the run's, so no later screen is walked",
      });
      break;
    }
  }
  // An app that states charts and drives none is the check reporting nothing
  // while covering nothing: every chart turned advisory, or the enumeration
  // stopped. Silence there is indistinguishable from an app with no charts,
  // which is the one shape this check is silent about on purpose.
  if (authored > 0 && walked === 0) {
    findings.push({
      severity: "error",
      path: "shell/screens",
      message: `${authored} chart(s) are stated across this app's screens and none was walked`,
    });
  }
  return { findings, walked, abandoned: false, authored, charts };
}

/**
 * The checker driven against charts whose behaviour is known, through a
 * reducer standing in for the interpreter: the walk plans and the differ
 * replays exactly as they do against a mount, so what is proven here is that a
 * chart the driver honours reports nothing and one it does not reports the
 * arrow by name.
 */
function reducerHarness(machine: Machine, opts: { refuse?: string; stray?: boolean } = {}): WalkHarness {
  let at = machine.initial ?? Object.keys(machine.states)[0] ?? "";
  const candidates = (value: unknown) =>
    typeof value === "string" ? [{ target: value }] : (Array.isArray(value) ? value : [value]);
  const step = (key: string) => {
    const value = key === "always" ? machine.states[at]?.always : machine.states[at]?.on?.[key] ??
      machine.states[at]?.after?.[key.slice("after:".length)] ?? machine.on?.[key];
    if (value === undefined) return;
    if (key === opts.refuse) return;
    const [c] = candidates(value) as { target?: string }[];
    const to = opts.stray === true ? "nowhere" : c.target ?? at;
    (globalThis as Record<string, unknown> & { __prontoMachineTrace?: unknown[] })
      .__prontoMachineTrace?.push({ state: at, key, index: 0, to });
    at = to;
  };
  return {
    fire: async (type) => step(type),
    write: async () => step("always"),
    // The chart's own delays are the only ones a state can be waiting on, so
    // one wait is one due timer.
    wait: async () => {
      const due = Object.keys(machine.states[at]?.after ?? {})[0];
      if (due !== undefined) step(`after:${due}`);
    },
    field: () => at,
  };
}

/**
 * Two charts sharing one trace, the way two regions of a screen do. `mine`
 * drives its own machine and stamps its own region; `theirs` stamps a sibling's
 * and takes an arrow `mine` refuses — so a walk that counted the whole trace
 * would call `mine`'s chart covered on an arrow that never fired.
 */
function sharedTraceHarness(
  machine: Machine,
  mine: object,
  theirs: object,
  refused: string,
): WalkHarness {
  let at = machine.initial ?? Object.keys(machine.states)[0] ?? "";
  const push = (region: object, state: string, key: string, to: string) =>
    (globalThis as Record<string, unknown> & { __prontoMachineTrace?: unknown[] })
      .__prontoMachineTrace?.push({ region, state, key, index: 0, to });
  return {
    fire: async (key: string) => {
      const value = machine.states[at]?.on?.[key];
      if (value === undefined) return;
      const to = typeof value === "string" ? value : ((value as { target?: string })?.target ?? at);
      if (key === refused) {
        push(theirs, at, key, to);
        return;
      }
      push(mine, at, key, to);
      at = to;
    },
    wait: async () => {},
    field: () => at,
  };
}

/**
 * A driver that takes each arrow the chart draws but records it landing back
 * where it started. The field agrees with the machine at every step and every
 * arrow is covered, so nothing but the differential can notice.
 */
function misreportingHarness(machine: Machine): WalkHarness {
  let at = machine.initial ?? Object.keys(machine.states)[0] ?? "";
  return {
    fire: async (key: string) => {
      const value = machine.states[at]?.on?.[key];
      if (value === undefined) return;
      const to = typeof value === "string" ? value : ((value as { target?: string })?.target ?? at);
      (globalThis as Record<string, unknown> & { __prontoMachineTrace?: unknown[] })
        .__prontoMachineTrace?.push({ state: at, key, index: 0, to: at });
      at = to;
    },
    wait: async () => {},
    field: () => at,
  };
}

/**
 * The self-test's failures, as sentences; empty is a pass. Returned rather
 * than printed: a mount can leave `console` in a state a later write does not
 * survive, so what reports is the caller, on a stream it owns.
 */
export async function selfTest(): Promise<{ failures: string[] }> {
  const toggle: Machine = {
    field: "state",
    initial: "off",
    states: { off: { on: { click: "on" } }, on: { on: { click: "off" } } },
  };
  const beat: Machine = {
    field: "state",
    initial: "idle",
    states: { idle: { on: { start: "running" } }, running: { after: { "3000": "idle" } } },
  };
  // An end only a read can see: a fold writes the column, and the chart's arrow reads it.
  const ended: Machine = {
    field: "state",
    initial: "idle",
    states: {
      idle: { on: { start: "running" } },
      running: { always: [{ guard: { type: "row-is", params: { ended: "done" } }, target: "done" }] },
      done: { on: { again: "idle" } },
    },
  };
  const unreached: Machine = {
    field: "state",
    initial: "idle",
    states: { idle: { on: { start: "running" } }, running: {}, done: { on: { again: "idle" } } },
  };
  const cases: { name: string; machine: Machine; opts?: { refuse?: string; stray?: boolean }; expect: string[] }[] = [
    { name: "a chart the driver honours is silent", machine: toggle, expect: [] },
    { name: "an always arrow is driven by the row its guard names, and XState agrees", machine: ended, expect: [] },
    { name: "a state no arrow enters starves its arrows", machine: unreached, expect: ["done --again[0]-->"] },
    // The arrow is named, not merely counted: a walk that said only "1 arrow"
    // would leave the reader to guess which of a chart's dozens.
    {
      name: "an arrow the driver never takes is reported by name",
      machine: toggle,
      opts: { refuse: "click" },
      expect: ["off --click[0]-->"],
    },
    // An `after` is a wait the harness owns, so a chart whose only path out of
    // a state is a timer is walkable at all.
    { name: "a timer arrow walks", machine: beat, expect: [] },
    {
      name: "a field outside the chart's states is the walk's error, not a finding about arrows",
      machine: toggle,
      opts: { stray: true },
      expect: ["left its states"],
    },
  ];
  const failures: string[] = [];
  const page = '<ul data-live="post" data-reads="user"><template data-item><i data-live="reply"></i></template></ul>';
  const more = '<span data-live="post" data-filter="limit=1"></span>';
  const plan = listBindings(page + more, "post");
  if (plan.reads.join() !== "post,user,reply" || plan.regions.join() !== 'ul[data-live="post"] > [data-id],span[data-live="post"] > [data-id]') {
    failures.push("snapshot lost a nested read or confused regions");
  }
  const marked = listBindings(page + more, "post", [null, "[data-next]"]);
  if (marked.regions.join() !== plan.regions[0] + ",[data-next]") failures.push("snapshot lost an explicit marker");
  try {
    listBindings(page + page, "post");
    failures.push("snapshot accepted ambiguous list roots");
  } catch (error) {
    if (!(error instanceof Error && error.message.includes("no unique list roots"))) throw error;
  }
  for (const c of cases) {
    const { findings: got } = await walkFindings("t.html", "demo[id=eq.x].state", c.machine, reducerHarness(c.machine, c.opts));
    const ok = got.length === c.expect.length &&
      c.expect.every((want, i) => got[i].message.includes(want));
    if (!ok) {
      failures.push(`${c.name}: ${JSON.stringify(got.map((f) => f.message))}`);
    }
  }

  // The owner: what one mount per region cannot do on its own. Two charts share
  // a screen's one trace, so an arrow is the walk's only if the region that
  // wrote it is the region being walked.
  const mineRegion = { region: "mine" };
  const theirsRegion = { region: "theirs" };
  const owned: { name: string; owner?: unknown; expect: string[] }[] = [
    {
      name: "a sibling's arrow is not this walk's coverage",
      owner: mineRegion,
      expect: ["off --click[0]-->"],
    },
    // Without an owner every entry counts, which is the whole of the defect:
    // the sibling's `off --click-->` is taken for this chart's, so the arrow
    // that really never fired goes unnamed and a different one is reported.
    {
      name: "unowned, the sibling's arrow is miscounted as this chart's",
      owner: undefined,
      expect: ["on --click[0]-->"],
    },
  ];
  for (const c of owned) {
    const { findings: got } = await walkFindings(
      "t.html",
      "demo[id=eq.x].state",
      toggle,
      sharedTraceHarness(toggle, mineRegion, theirsRegion, "click"),
      { owner: c.owner },
    );
    const ok = got.length === c.expect.length && c.expect.every((w, i) => got[i].message.includes(w));
    if (!ok) {
      failures.push(`${c.name}: ${JSON.stringify(got.map((f) => f.message))}`);
    }
  }

  // The differential, reached the way a walk reaches it. Every case above
  // drives an interpreter that agrees with XState, so none of them notices the
  // comparison being skipped or handed the wrong trace.
  const { findings: misreported } = await walkFindings(
    "t.html",
    "demo[id=eq.x].state",
    toggle,
    misreportingHarness(toggle),
  );
  if (misreported.length !== 1 || !misreported[0].message.includes("differ")) {
    failures.push(`a step recorded landing elsewhere than XState puts it: ${JSON.stringify(misreported.map((f) => f.message))}`);
  }

  // An owner over a trace nobody stamped attributes nothing; the walk must say
  // so rather than report every arrow as one the chart never took.
  const { findings: unstamped } = await walkFindings(
    "t.html",
    "demo[id=eq.x].state",
    toggle,
    reducerHarness(toggle),
    { owner: mineRegion },
  );
  if (unstamped.length !== 1 || !unstamped[0].message.includes("a trace entry carries no region")) {
    failures.push(`an owner over an unstamped trace: ${JSON.stringify(unstamped.map((f) => f.message))}`);
  }

  // A param two regions name: the `eq` is answerable by echoing a row and the
  // `lt` is not, so the plan must be the `eq` however the markup ordered them.
  const ordered = paramPlans([{ path: "/older/:when" }], {
    "/older/:when": `<div data-live="post" data-filter="rank=lt.{param.when}"></div>` +
      `<div data-live="post" data-filter="id=eq.{param.when}"></div>`,
  });
  if (ordered.plans[0]?.op !== "eq") {
    failures.push(`a param named by both a lt and an eq planned as ${JSON.stringify(ordered.plans)}`);
  }

  // Authored markup keeps route placeholders, while the mounted side may hold
  // their concrete values. Pairing resolves both filter and machine strings.
  const params = { id: "team 7" };
  const authoredKey = machineKey(
    "archive_page",
    "id=eq.team-{param.id}",
    `{"on":{"click":{"assign":{"owner_id":"{param.id}"}}}}`,
    params,
  );
  const mountedKey = machineKey(
    "archive_page",
    "id=eq.team-team%207",
    `{"on":{"click":{"assign":{"owner_id":"team 7"}}}}`,
    params,
  );
  const otherChartKey = machineKey(
    "archive_page",
    "id=eq.team-team%207",
    `{"on":{"click":{"assign":{"owner_id":"team 7","other":true}}}}`,
    params,
  );
  if (authoredKey !== mountedKey || authoredKey === otherChartKey) {
    failures.push("parameter-bound chart keys did not normalize symmetrically");
  }

  // The orchestration, against a fixture app carrying one screen per branch:
  // everything above this drives walkFindings alone, and every path that reads
  // a screen off disk, resolves a route param, pairs the scan to the mount or
  // decides a chart is uncoverable lives in walkScreen and checkApp.
  const fixture = new URL("./test/fixtures/machines/", import.meta.url);
  const run = await checkApp(fixture);
  const got = run.findings.map((f) => `${f.path.split("/").pop()}: ${f.message}`);
  const want = [
    // `plain`, `resolved` and `siblings` report nothing: a sound chart, a
    // param the seed answers, and two charts on one screen whose arrival
    // `after` lands in its own chart and not its neighbour's.
    'unresolved.html: a chart on "bare" reads through a route param no seeded row answers',
    'ghost.html: the markup states a chart on "toggle" filtered id=eq.parked that the mounted screen',
    'ranged.html: a chart on "item" reads through a route param no seeded row answers',
    'stray.html: oddity[id=eq.{param.slug}].state: walk: the machine\'s field left its states: "nowhere"',
    'stuck.html: toggle[id=eq.the].state: "[id="nobody"]" names 0 elements, not one',
    // The item's root: once, for both rows, since both are the one chart.
    // `cells` reports nothing: the same chart one level inside its item is
    // walked against the first row (checked below).
    'stamped.html: a chart on "stamped" is stamped per row of an enclosing region but sits in no item',
    'sunk.html: a chart on "stamped" is stamped per row of an enclosing region the seed leaves empty',
    // Stamped too, but under a region the seed fills: its not mounting is the
    // markup's, so it is no advisory.
    'stranded.html: the markup states a chart on "stamped" filtered id=eq.{id} that the mounted screen',
    // A relationship filter without a selected, declared join is a query
    // error even when its chart sits in a template the mount never stamps.
    'served.html: filter relationship "author" is not selected on stamped',
    // Stamped through data-template: the template's own place in the markup
    // is under no region, and reading that as its enclosure turned the empty
    // sink stamping it into an error.
    'named.html: a chart on "stamped" is stamped per row of an enclosing region the seed leaves empty',
    // Its region's filter descends into the enclosing row, as the
    // interpreter's lookup does; a private reading that took only bare
    // column names left this open and called it the markup's error.
    'dotted.html: a chart on "stamped" is stamped per row of an enclosing region the seed leaves empty',
    // A named template is also its nearest region's own template, so the
    // root list stamps it; counting only its data-template referrers left
    // the recursive one stamped by nothing and called it the markup's error.
    'tree.html: a chart on "nodes" is stamped per row of an enclosing region the seed leaves empty',
    // A param the route does not bind leaves its level open. Bound as one, it
    // threw past the walk and the route's findings were that throw.
    'unbound.html: the markup states a chart on "stamped" filtered id=eq.{id} that the mounted screen',
    'refuses.html: region 1: machine region "toggle" has no data-empty-row',
    'refuses.html: the waits this screen left armed are the run\'s, so no later screen is walked',
  ];
  const orchestrated = got.length === want.length && want.every((w, i) => got[i].startsWith(w));
  if (!orchestrated) {
    failures.push(`the fixture app's findings: ${JSON.stringify(got, null, 2)}`);
  }
  const cells = run.charts.filter((c) => c.path.endsWith("cells.html"));
  if (cells.length !== 1 || cells[0].fired !== 2 || cells[0].declared !== 2) {
    failures.push(`a chart nested in its item is walked once, every arrow: ${JSON.stringify(cells)}`);
  }
  // Both arrows into a state with no way out: the walk puts the row back.
  const sealed = run.charts.filter((c) => c.path.endsWith("sealed.html"));
  if (sealed.length !== 1 || sealed[0].fired !== 2 || sealed[0].declared !== 2) {
    failures.push(`every arrow into a state with no way out: ${JSON.stringify(sealed)}`);
  }

  // A chart this rung cannot reach is advisory and must not fail an app's test
  // verb; everything else is the app's own defect and must.
  const gate: [Finding[], boolean][] = [
    [[], false],
    [[{ severity: "advisory", path: "t", message: "m" }], false],
    [[{ severity: "error", path: "t", message: "m" }], true],
    [[{ severity: "advisory", path: "t", message: "m" }, { severity: "error", path: "t", message: "m" }], true],
  ];
  for (const [given, want] of gate) {
    if (fails(given) !== want) failures.push(`the verb gate on ${JSON.stringify(given.map((f) => f.severity))}`);
  }
  const banded = run.findings;
  // What the rung cannot reach, named by what it cannot bind — not by the tail
  // they share with "the mounted screen does not carry", which is the app's.
  const reach = banded.filter((f: Finding) =>
    f.message.includes("reads through a route param") || f.message.includes("is stamped per row")
  );
  const wrong = [
    ...reach.filter((f: Finding) => f.severity !== "advisory"),
    ...banded.filter((f: Finding) => !reach.includes(f) && f.severity !== "error"),
  ];
  if (reach.length === 0 || wrong.length > 0) {
    failures.push(`severity banding: ${JSON.stringify(banded.map((f: Finding) => [f.severity, f.message.slice(0, 48)]))}`);
  }

  return { failures };
}

// What the `check machines` leaf of the command line is: runtime/cli.ts
// resolves the permissions this needs and hands over what followed the
// subcommand.
export async function run(args: string[]): Promise<void> {
  // A mount that stalls — a rejection the DOM swallowed, a permission the
  // interpreter needed and did not have — drains the event loop with nothing
  // reported, and Deno exits 0 on an empty loop. So the run is failed until it
  // has said what it found.
  Deno.exitCode = 1;
  if (args[0] === "--self-test") {
    const { failures } = await selfTest();
    const say = (line: string) => Deno.stderr.writeSync(new TextEncoder().encode(`${line}\n`));
    for (const f of failures) say(`FAIL ${f}`);
    say(failures.length === 0 ? "check-machines self-test: passed" : `check-machines self-test: ${failures.length} failed`);
    Deno.exit(failures.length === 0 ? 0 : 1);
  }
  const appDir = args[0];
  if (appDir === undefined) {
    console.error("usage: check-machines.ts <appDir> | --self-test");
    Deno.exit(1);
  }
  const { findings, charts } = await checkApp(new URL(`${appDir.replace(/\/*$/, "")}/`, `file://${Deno.cwd()}/`));
  console.log(JSON.stringify(findings, null, 2));
  if (fails(findings)) return;
  for (const line of coverageLines(charts, findings)) console.error(line);
  Deno.exitCode = 0;
}

if (import.meta.main) await run(Deno.args);
