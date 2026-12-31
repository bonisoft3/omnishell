// omnishell jessie battery: every handler and validation module an app declares
// survives the inputs its own schema admits.
//
//   omnishell check battery <appDir>
//   omnishell check battery --self-test
//
// The rung above check-handlers: that one asks whether a module LOADS in the
// cage its role runs in, and stops there because nothing supplies it a state
// or an event. This one supplies both, hundreds of times over, drawn from the
// value domains the emitted shell.yaml states per column — so a handler that
// loads and then throws on the second row is a finding here and nowhere else.
//
// Three properties, held over every input:
//
//   confinement   the module runs in the compartment production runs it in
//                 (interpreter/jessie.js), endowed with its declared grants and meter
//   termination   every loop head and function entry spends a step of a fixed
//                 budget, so a module that does not finish is stopped by a
//                 counter rather than by CI's wall clock. The steps are spent
//                 where the rewrite put them: the meter reaches the module as
//                 an endowment it cannot write, and a module that binds the
//                 meter's name is refused and reported here. What the budget
//                 counts is the module's OWN steps — one call into a frozen
//                 intrinsic is a single step whatever it costs, so a module
//                 can still buy wall-clock time it never spends fuel for
//   purity        the state and the event are deep-frozen before the call and
//                 the call is made twice, so a module that mutates what it was
//                 handed, or answers differently to the same input, says so
//
// Termination covers a module's top level as well as its completion value,
// which is the reach check-handlers' accepted hazard names as beyond loading
// alone. That check evaluates unbounded; the rewrite is here for it to borrow.
//
// The inputs are drawn, never accepted-and-discarded. shell.yaml's `schema:`
// carries each column's type, the closed set its constraint admits (`enum`)
// and what an open one still admits (`bounds`) — a range, a length, a pattern
// — and arbitrary.ts builds a generator per column out of that. A domain named
// in those terms is one the terminal can obey without parsing the program's
// constraint language, which it does not speak.
//
// The run is seeded, so two runs over one tree draw the same inputs: a gate
// that answered differently on the same source would grade nothing, and a
// counter-example nobody can replay is not a defect report.
//
// Findings print as {severity, path, message} JSON (SPEC.md lint format);
// exit 1 when any finding above the advisory band is reported.

import fc from "npm:fast-check@4.11.0";
import { batterySeed, generatedFuel, handlerDraws } from "./test/generated-fuel.ts";
import { machineInputs, machineWitnesses } from "./machine-battery-inputs.ts";
import { celEnv, isCelError, parse as parseCel, plan as planCel } from "npm:@bufbuild/cel@0.5.0";
import { sharedInputs, type PropertyFor } from "./battery-inputs.ts";
import { buildEndowments, ensureSes, evaluateCaged, SAFE_ENDOWMENTS } from "./interpreter/jessie.js";
import { type BehaviorField, machineRegions, resolveMachineMarkup, scanScreen } from "./interpreter/lint.ts";
import { machineCandidates, RESERVED_LEAVES } from "./interpreter/fragment.js";
import {
  arbitraryHandlerInput,
  arbitraryRow,
  arbitraryValidationInput,
  type EntityDef,
  type FieldDef,
  selfTest as arbitrarySelfTest,
} from "./arbitrary.ts";
import { fuelMeter, instrument, METER, selfTest as instrumentSelfTest } from "./instrument.ts";
import { exerciseFold, type FoldPipeline } from "./fold-laws.ts";
import { loadShell } from "./load-shell.ts";
import { exerciseMutation, mutationSeats, tablesRead, writesElsewhere } from "./mutation-laws.ts";

type Finding = { severity: string; path: string; message: string };
type BatteryInput = { state: unknown; event: unknown };

export type HandlerExample = {
  state: Record<string, unknown>;
  event: Record<string, unknown>;
  params?: Record<string, unknown>;
  expect?: string;
  throws?: string;
};

export type HandlerContract = {
  reads?: string[];
  writes?: string[];
  requires?: string;
  ensures?: Record<string, string>;
  examples?: HandlerExample[];
};

type CelJson = null | boolean | number | string | CelJson[] | { [key: string]: CelJson };
const CEL_ENV = celEnv();
const isPlainRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function celJson(value: unknown): CelJson {
  if (value === undefined || value === null || typeof value === "boolean" || typeof value === "string") return value ?? null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(celJson);
  if (typeof value === "object") {
    const out: { [key: string]: CelJson } = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = celJson(v);
    }
    return out;
  }
  return String(value);
}

function compileCel(expr: string, label: string): (bindings: Record<string, CelJson>) => boolean {
  const evaluate = planCel(CEL_ENV, parseCel(expr));
  return (bindings) => {
    const out = evaluate(bindings);
    if (isCelError(out)) throw new Error(`${label}: ${out.message}`);
    if (typeof out !== "boolean") throw new Error(`${label}: expected boolean, got ${typeof out}`);
    return out;
  };
}

const PROXY_SKIP = new Set(["toJSON", "constructor", "then", "valueOf", "toString", "inspect", "__proto__"]);
function guardRows(rows: Record<string, unknown>, allowed: Set<string>): Record<string, unknown> {
  return new Proxy(rows, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && !PROXY_SKIP.has(prop) && !allowed.has(prop)) {
        throw new Error(`handler read undeclared table "${prop}"`);
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function applyUpdates(
  beforeRows: Record<string, Record<string, unknown>[]>,
  defaultTable: string | undefined,
  value: unknown,
): Record<string, Record<string, unknown>[]> {
  const after = structuredClone(beforeRows);
  if (!isPlainRecord(value) || !Array.isArray(value.updates)) return after;
  for (const update of value.updates) {
    if (!isPlainRecord(update) || typeof update.op !== "string") continue;
    const entity = typeof update.entity === "string" ? update.entity : defaultTable;
    if (entity === undefined) continue;
    const list = after[entity] ?? (after[entity] = []);
    const id = update.id;
    const index = list.findIndex((row) => row.id === id);
    if (update.op === "delete") {
      if (index === -1) throw new Error(`delete targets missing row "${entity}.${String(id)}"`);
      list.splice(index, 1);
    } else if (update.op === "patch") {
      if (index === -1) throw new Error(`patch targets missing row "${entity}.${String(id)}"`);
      list[index] = { ...list[index], ...(isPlainRecord(update.row) ? update.row : {}) };
    } else if (update.op === "put") {
      const base = index === -1
        ? (isPlainRecord(update.absent) ? update.absent : {})
        : list[index];
      const next = { ...base, ...(isPlainRecord(update.row) ? update.row : {}), ...(id === undefined ? {} : { id }) };
      if (index === -1) list.push(next);
      else list[index] = next;
    } else if (update.op === "insert") {
      list.push({ ...(isPlainRecord(update.row) ? update.row : {}), ...(id === undefined ? {} : { id }) });
    }
  }
  return after;
}

function checkWritesFrame(
  value: unknown,
  table: string | undefined,
  fieldsOf: (table: string) => Column[] | undefined,
  allowed: readonly string[],
): void {
  const allowsCol = (at: string, col: string) =>
    allowed.includes("*") || allowed.includes(`${at}.*`) || allowed.includes(at) || allowed.includes(`${at}.${col}`) ||
    (at === table && allowed.includes(col));
  for (const { at, col } of columnsWritten(value, table, fieldsOf)) {
    if (!allowsCol(at, col)) throw new Error(`handler wrote undeclared target "${at}.${col}"`);
  }
  if (isPlainRecord(value) && Array.isArray(value.updates)) {
    for (const update of value.updates) {
      if (!isPlainRecord(update) || update.op !== "delete") continue;
      const at = typeof update.entity === "string" ? update.entity : table;
      if (at !== undefined && !allowed.includes("*") && !allowed.includes(`${at}.*`) && !allowed.includes(at)) {
        throw new Error(`handler deleted undeclared table "${at}"`);
      }
    }
  }
}

/** Whether a run's findings fail the verb. Nothing this check reports is a
 * fact about the checker — a module either survives the inputs its own schema
 * admits or does not — so every finding here is an error. The band is stated
 * anyway, because the verb gate is the loop's vocabulary and not this file's
 * to redefine. check-handlers and check-markup band the same way. */
export const fails = (findings: Finding[]) => findings.some((f) => f.severity !== "advisory");

const said = (err: unknown) => err instanceof Error ? err.message : String(err);

export type BatteryOptions = {
  numRuns?: number;
  fuelLimit?: number;
  witnessLimit?: number;
  seed?: number;
};

const RUNS = 100;
// The budget answers "did this finish", not "was it quick": it has to clear the
// costliest wake a module in this corpus legitimately makes, or the check calls
// a correct module non-terminating. The dearest measured is a chess referee
// naming every legal move of the position it stands on and asking mate of each
// that gives check — a hundred and sixty thousand steps in a position with nine
// queens on the board, and half a million again over the boards its column's
// type admits. What the budget exists to catch spends it in milliseconds either
// way, so the headroom costs the gate nothing it was ever holding.
//
// That dearest figure is the worst of four hundred draws and not a bound: what
// keeps a correct module's verdict repeatable is the seed below, not the
// margin above it, so widening the draw is a measurement before it is a config.
const FUEL = 1_000_000;
const SEED = 0;

/** One module's run: what was exercised and how far it got. `maxFuel` is the
 * costliest single call, which is the number a budget is judged against. */
export type Exercised = {
  path: string;
  role: "handler" | "validation" | "fold";
  table?: string;
  leaf?: boolean;
  delay?: boolean;
  params?: Record<string, unknown>;
  runs: number;
  compared?: number;
  admittedCalls?: number;
  witnessesTried?: number;
  witnessBudgetExhausted?: boolean;
  event?: string;
  maxFuel: number;
  error?: string;
  /** What the module did that the verb does not refuse but a reader should
   * weigh, each said once. */
  advice?: string[];
};

/** Where a screen calls a module from: the region whose rows it is handed, and
 * the literals stated beside the reference. A chart states its own region and
 * its own literals; a reduce bound to a gesture (data-handler, data-on-*)
 * states neither, because which region encloses the element is a fact about
 * the tree and not about the attribute. */
export type GuardRef = { type: string; params?: Record<string, unknown> };
export type CallSite = { table?: string; leaf?: boolean; delay?: boolean; params?: Record<string, unknown>; filter?: string; event?: string; origins?: string[]; guards?: { ref: GuardRef; accepts: boolean }[] };

const sameSite = (a: CallSite, b: CallSite) =>
  JSON.stringify(a) === JSON.stringify(b);

/** What a screen's charts say about a column, keyed `table.col`: `moved` is
 * the field a chart's arrows move, `read` a column a guard's params name — an
 * intent column a fold writes and a chart takes. */
export type ChartConcerns = { moved: Set<string>; read: Set<string> };

type ChartVisitor = {
  site: (name: string, site: CallSite) => void;
  moved: (table: string, col: string) => void;
  read: (table: string, col: string) => void;
};

/** One pass over a screen's charts for both readers: the modules each chart
 * names, with the region and literals of each reference, and the columns it
 * moves or reads. */
function scanCharts(html: string, on: ChartVisitor) {
  const origins = [...html.matchAll(/\sid=(?:"([^"]*)"|'([^']*)')/g)].map((match) => match[1] ?? match[2]);
  for (const region of machineRegions(html)) {
    // machineRegions refuses what is not JSON, so a chart reaching here parses.
    const chart = JSON.parse(region.machine);
    const table = region.table;
    const base = { table, leaf: true, ...(region.filter ? { filter: region.filter } : {}), ...(origins.length ? { origins } : {}) };
    let domain: Partial<CallSite> = {};
    const values = (fields: Record<string, unknown>) => {
      for (const value of Object.values(fields)) {
        if (typeof value === "string") on.site(value, { ...base, ...domain });
        else if (value !== null && typeof value === "object" && "type" in value &&
          typeof value.type === "string" && !RESERVED_LEAVES.has(value.type)) {
          on.site(value.type, { ...base, ...domain, params: (value as { params?: Record<string, unknown> }).params });
        }
      }
    };
    // deno-lint-ignore no-explicit-any
    const actions = (value: any) => {
      for (const action of Array.isArray(value) ? value : value ? [value] : []) {
        values(action.assign ?? {});
        for (const effect of Array.isArray(action.effect) ? action.effect : action.effect ? [action.effect] : []) {
          values(effect.values ?? {});
        }
      }
    };
    const walk = (value: unknown, event?: string) => {
      const previous: { ref: GuardRef; accepts: boolean }[] = [];
      // deno-lint-ignore no-explicit-any
      for (const candidate of machineCandidates(value) as any[]) {
        domain = { event, guards: [...previous] };
        const guard = candidate.guard;
        if (typeof guard === "string") on.site(guard, { ...base, ...domain });
        else if (guard !== null && typeof guard === "object") {
          on.site(guard.type, { ...base, ...domain, params: guard.params });
          for (const col of Object.keys(guard.params ?? {})) on.read(table, col);
        }
        const ref = typeof guard === "string" ? { type: guard } : guard;
        domain = { event, guards: ref ? [...previous, { ref, accepts: true }] : [...previous] };
        actions(candidate);
        actions(candidate.actions);
        if (ref) previous.push({ ref, accepts: false });
        else break;
      }
    };
    // deno-lint-ignore no-explicit-any
    const state = (node: any) => {
      for (const [event, value] of Object.entries(node.on ?? {})) walk(value, event);
      if (node.always !== undefined) walk(node.always);
      if (node.onDone !== undefined) walk(node.onDone);
      for (const [delay, value] of Object.entries(node.after ?? {})) {
        if (!/^\d+$/.test(delay)) on.site(delay, { table, delay: true });
        walk(value);
      }
      domain = {};
      actions(node.entry);
      actions(node.exit);
      for (const child of Object.values(node.states ?? {})) state(child);
    };
    // A parallel chart's regions each move a field of their own.
    // deno-lint-ignore no-explicit-any
    const fields = chart.type === "parallel" ? Object.values(chart.states ?? {}).map((region: any) => region?.field) : [chart.field];
    for (const field of fields) if (typeof field === "string") on.moved(table, field);
    state(chart);
  }
}

/**
 * The call sites one screen's markup states, by the basename it names each
 * module with — which is how every reference in the markup resolves. One
 * module is called from as many places as the screen names it, and a leaf's
 * third argument comes from the reference and not from the module, so each
 * distinct set of literals is its own run.
 *
 * An assign's string value is the dual position: a module reference where the
 * name is one the app declares, a literal otherwise. It is taken as a
 * reference here and resolved by the caller, which is the only place that
 * knows which names are declared.
 */
export function callSites(html: string): Map<string, CallSite[]> {
  const sites = new Map<string, CallSite[]>();
  const take = (name: string, site: CallSite) => {
    const held = sites.get(name) ?? [];
    if (!held.some((s) => sameSite(s, site))) held.push(site);
    sites.set(name, held);
  };
  for (const name of scanScreen(html).handlers) take(name, {});
  scanCharts(html, { site: take, moved: () => {}, read: () => {} });
  return sites;
}

export function chartConcerns(html: string): ChartConcerns {
  const concerns: ChartConcerns = { moved: new Set(), read: new Set() };
  scanCharts(html, { site: () => {}, moved: (t, c) => concerns.moved.add(`${t}.${c}`), read: (t, c) => concerns.read.add(`${t}.${c}`) });
  return concerns;
}

export function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== "object") return obj;
  Object.freeze(obj);
  for (const val of Object.values(obj as Record<string, unknown>)) {
    if (val !== null && typeof val === "object" && !Object.isFrozen(val)) {
      deepFreeze(val);
    }
  }
  return obj;
}

/** The shape a module of this role must answer in, or the sentence saying it
 * did not. Asked of a value the module returned, so `null` is a pass. */
type Shape = (value: unknown) => string | null;

const handlerShape: Shape = (value) => {
  if (typeof value !== "object" || value === null || !("updates" in value)) return null;
  const updates = (value as { updates?: unknown }).updates;
  if (!Array.isArray(updates)) return "updates is not a list";
  for (const u of updates) {
    if (typeof u !== "object" || u === null) return `an update is ${JSON.stringify(u)}, not an object`;
    const op = (u as { op?: unknown }).op;
    if (typeof op !== "string" || !["put", "patch", "delete", "insert"].includes(op)) {
      return `an update's op is ${JSON.stringify(op)}, not put, patch, delete or insert`;
    }
  }
  return null;
};

/** A column as the emitted schema states it: its AIP-203 behaviour, whether a
 * mecha row machine moves it, and the closed set it admits. */
type Column = BehaviorField & { enum?: string[] };

/** What the app's charts say about one column: `moved` by a terminal or mecha
 * chart, `read` by a guard, or nothing. */
type Concern = (table: string, col: string) => "moved" | "read" | undefined;

/** A handler's writes, held to their fields' behaviour (pronto's
 * #Field.outputOnly and #Field.immutable, AIP-203's words): neither an update
 * it returns nor an effect writes an output-only column, which the server sets
 * and clears of a client's value, and neither a patch nor an update effect
 * changes an immutable one, which is set when its row is created. A put and
 * an upsert state their row whether or not it stands, so restating the value
 * it holds is theirs to do. A write names its table, or writes the region's.
 *
 * The field a chart moves, terminal or mecha, is moved by its arrows alone,
 * whatever its type. The handler a local cortex actor runs is endowed with
 * `Statechart` and IS the chart, so its moves are the arrows. */
const behavedShape = (table: string | undefined, fieldsOf: (table: string) => Column[] | undefined, concernOf: Concern, chart: boolean): Shape => (value) => {
  for (const { w, a, at, col, field } of columnsWritten(value, table, fieldsOf)) {
    if (field?.outputOnly) return `${a} ${w.op} writes "${at}.${col}", which is outputOnly: the server sets it, and clears a value a client sends`;
    if (field?.immutable && w.changes) return `${a} ${w.op} writes "${at}.${col}", which is immutable: it is set when its row is created and never changed`;
    if (!chart && w.changes && (field?.machine || concernOf(at, col) === "moved")) {
      return `${a} ${w.op} writes "${at}.${col}", the field of a chart: only its arrows move it`;
    }
  }
  return null;
};

/** A change to a closed set no chart moves or reads: a phase moved by patches
 * is a state machine `check machines` cannot walk, and a closed set a guard
 * reads is the intent column a fold writes for the chart to take. Advice and
 * not a refusal, because a closed set is also how a value is spelled — a
 * language, a size — and which of the two a column is, only its author
 * knows. */
const unchartedShape = (table: string | undefined, fieldsOf: (table: string) => Column[] | undefined, concernOf: Concern, chart: boolean): Shape => (value) => {
  if (chart) return null;
  for (const { w, a, at, col, field } of columnsWritten(value, table, fieldsOf)) {
    if (field?.enum !== undefined && w.changes && !field.machine && concernOf(at, col) === undefined) {
      return `${a} ${w.op} writes "${at}.${col}", a closed set no chart moves or reads: a phase moved this way is a state machine check machines cannot walk; make it a data-machine's field, or an intent column a chart's guard reads`;
    }
  }
  return null;
};

/** Every column a handler's result writes, with the write that names it and
 * the schema's field for it. A write names its table, or writes the region's. */
function columnsWritten(value: unknown, table: string | undefined, fieldsOf: (table: string) => Column[] | undefined) {
  type Write = { op: string; changes: boolean; at?: string; columns: unknown };
  const out: { w: Write; a: string; at: string; col: string; field: Column | undefined }[] = [];
  if (typeof value !== "object" || value === null) return out;
  type Written = { op: string; entity?: string; columns?: unknown };
  const { updates, effects } = value as { updates?: unknown; effects?: unknown };
  const updatesList = Array.isArray(updates) ? updates as (Written & { row?: unknown; absent?: unknown })[] : [];
  const writes: Write[] = [
    ...updatesList.flatMap((u) => [
      { op: u.op, changes: u.op === "patch", at: u.entity, columns: u.row },
      ...(u.op === "put" && isPlainRecord(u.absent)
        ? [{ op: u.op, changes: false, at: u.entity, columns: u.absent }]
        : []),
    ]),
    ...(Array.isArray(effects) ? effects as (Written & { values?: unknown })[] : []).map((e) => ({ op: `${e.op} effect`, changes: e.op === "update", at: e.entity, columns: e.values })),
  ];
  for (const w of writes) {
    const a = /^[aeiou]/.test(w.op) ? "an" : "a";
    const at = w.at ?? table;
    if (at === undefined || typeof w.columns !== "object" || w.columns === null) continue;
    for (const col of Object.keys(w.columns)) out.push({ w, a, at, col, field: fieldsOf(at)?.find((f) => f.name === col) });
  }
  return out;
}

const validationShape: Shape = (value) => typeof value === "boolean" ? null : `returned ${typeof value}, not a boolean`;

/**
 * One module, exercised. The rewrite is about THIS module — source the
 * instrumenter cannot read is that module's defect — so it is reported as a
 * result and the run goes on to the next one. Building the compartment is
 * not: a cage that cannot be built is a fact about the environment, true of
 * every module, and it propagates.
 */
export async function exercise(
  path: string,
  role: "handler" | "validation",
  source: string,
  inputs: fc.Arbitrary<{ state: unknown; event: unknown }>,
  site: CallSite = {},
  options: BatteryOptions & {
    guardSources?: ReadonlyMap<string, { source: string; endowments: string[] }>;
    witnesses?: Iterable<BatteryInput>;
  } = {},
  propertyFor: PropertyFor<BatteryInput> = (predicate) => fc.property(inputs, predicate),
  endowments: string[] = [],
  fieldsOf: (table: string) => Column[] | undefined = () => undefined,
  concernOf: Concern = () => undefined,
  contract?: HandlerContract,
  schemaTables: readonly string[] = [],
  runExamples = true,
): Promise<Exercised> {
  const runs = options.numRuns ?? RUNS;
  const meter = fuelMeter(options.fuelLimit ?? FUEL);
  const chart = endowments.includes("Statechart");
  const behaved = behavedShape(site.table, fieldsOf, concernOf, chart);
  const uncharted = unchartedShape(site.table, fieldsOf, concernOf, chart);
  const shape: Shape = role === "handler" ? (value) => handlerShape(value) ?? behaved(value) : validationShape;
  let admittedCalls = 0;
  let witnessesTried = 0;
  let witnessBudgetExhausted = false;
  const advice = new Set<string>();
  const result = (maxFuel: number, error?: string): Exercised => ({
    path,
    role,
    table: site.table,
    leaf: site.leaf,
    delay: site.delay,
    params: site.params,
    runs,
    ...(site.event ? { event: site.event } : {}),
    ...(site.guards?.length ? { admittedCalls, witnessesTried, witnessBudgetExhausted } : {}),
    maxFuel,
    error,
    ...(advice.size === 0 ? {} : { advice: [...advice] }),
  });
  // Frozen like the state and the event, and for the same reason: the
  // literals belong to the screen that stated them, and a module that writes
  // one has written into the next reader's chart.
  const params = site.params === undefined ? undefined : deepFreeze(structuredClone(site.params));

  let requiresFn: ((b: Record<string, CelJson>) => boolean) | undefined;
  const ensuresFns: [string, (b: Record<string, CelJson>) => boolean][] = [];
  const compiledExamples: {
    index: number;
    sample: BatteryInput;
    expect?: (b: Record<string, CelJson>) => boolean;
    throws?: string;
    params?: Record<string, unknown>;
  }[] = [];
  if (contract) {
    try {
      if (contract.requires !== undefined) requiresFn = compileCel(contract.requires, "requires");
      for (const [name, expr] of Object.entries(contract.ensures ?? {})) {
        ensuresFns.push([name, compileCel(expr, `ensures "${name}"`)]);
      }
      if (runExamples) {
        for (const [index, ex] of (contract.examples ?? []).entries()) {
          const rawRows = isPlainRecord(ex.state.rows) ? ex.state.rows : {};
          const fullRows: Record<string, unknown[]> = {};
          for (const t of schemaTables) fullRows[t] = Array.isArray(rawRows[t]) ? rawRows[t] as unknown[] : [];
          for (const [t, list] of Object.entries(rawRows)) {
            if (Array.isArray(list)) fullRows[t] = list;
          }
          const normState = {
            items: Array.isArray(ex.state.items) ? ex.state.items : (site.table ? fullRows[site.table] ?? [] : []),
            ...ex.state,
            rows: fullRows,
          };
          compiledExamples.push({
            index,
            sample: { state: normState, event: ex.event },
            ...(ex.expect === undefined ? {} : { expect: compileCel(ex.expect, `example[${index}].expect`) }),
            ...(ex.throws === undefined ? {} : { throws: ex.throws }),
            ...(ex.params === undefined ? {} : { params: deepFreeze(structuredClone(ex.params)) }),
          });
        }
      }
    } catch (err) {
      return result(0, said(err));
    }
  }
  const allowedReads = contract?.reads ? new Set(contract.reads) : undefined;

  let target: (...args: unknown[]) => unknown;
  const guards: { call: (...args: unknown[]) => unknown; params: unknown; accepts: boolean }[] = [];
  try {
    await ensureSes();
    const granted = [...new Set(endowments)];
    const undeclared = Object.fromEntries(Object.keys(SAFE_ENDOWMENTS).filter((name) => !granted.includes(name)).map((name) => [name, `${role}: ${name} is not endowed; declare it among the module's endowments`]));
    for (const { ref, accepts } of site.guards ?? []) {
      const held = options.guardSources?.get(ref.type);
      if (!held) throw new Error(`guard ${ref.type} has no declared module`);
      const call = await evaluateCaged(instrument(held.source), { ...buildEndowments(held.endowments), ...meter.endowments }) as (...args: unknown[]) => unknown;
      guards.push({ call, params: deepFreeze(structuredClone(ref.params)), accepts });
    }
    target = await evaluateCaged(instrument(source), { ...buildEndowments(granted), ...meter.endowments }, undeclared) as (...args: unknown[]) => unknown;
  } catch (err) {
    return result(meter.consumed(), said(err));
  }
  if (typeof target !== "function") {
    // check-handlers states this in the role's own words; reaching here means
    // the two disagree, and there is nothing to call.
    return result(0, `${role} source does not end in a function`);
  }

  const admits = (state: unknown, event: unknown) => {
    for (const guard of guards) {
      const accepted = guard.call({ context: state, event }, guard.params);
      if (typeof accepted !== "boolean") throw new Error("machine guard does not return a boolean");
      if (accepted !== guard.accepts) return false;
    }
    return true;
  };
  const examples: [BatteryInput][] = [];
  if (guards.length > 0) {
    try {
      for (const input of options.witnesses ?? []) {
        if (witnessesTried >= (options.witnessLimit ?? 4096)) { witnessBudgetExhausted = true; break; }
        witnessesTried++;
        meter.reset();
        if (admits(deepFreeze(structuredClone(input.state)), deepFreeze(structuredClone(input.event)))) {
          examples.push([input]);
          break;
        }
      }
    } catch (err) {
      return result(meter.consumed(), said(err));
    }
  }
  let maxFuel = 0;
  let satisfiedCount = 0;

  const checkSample = (
    state: unknown,
    event: unknown,
    effectiveParams: unknown,
    example?: (typeof compiledExamples)[number],
  ) => {
    const frozenBase = deepFreeze(structuredClone(state));
    const frozenState = allowedReads && isPlainRecord(frozenBase) && isPlainRecord(frozenBase.rows)
      ? Object.freeze({ ...frozenBase, rows: guardRows(frozenBase.rows, allowedReads) })
      : frozenBase;
    const frozenEvent = deepFreeze(structuredClone(event));
    meter.reset();
    if (!example && !admits(frozenBase, frozenEvent)) return;
    const call = (s: unknown, e: unknown) => {
      if (!example) admittedCalls++;
      return site.delay ? target({ context: s, event: e }) : target({ context: s, event: e }, effectiveParams);
    };

    if (example?.throws !== undefined) {
      meter.reset();
      let caught: unknown;
      let threw = false;
      try {
        call(frozenState, frozenEvent);
      } catch (err) {
        threw = true;
        caught = err;
      }
      const fuel = meter.consumed();
      if (fuel > maxFuel) maxFuel = fuel;
      if (!threw) {
        throw new Error(`example[${example.index}] expected throw matching ${JSON.stringify(example.throws)}`);
      }
      const msg = said(caught);
      if (!msg.includes(example.throws)) {
        throw new Error(`example[${example.index}] threw ${JSON.stringify(msg)}, expected ${JSON.stringify(example.throws)}`);
      }
      return;
    }

    if (requiresFn) {
      const ok = requiresFn({ state: celJson(state), event: celJson(event), params: celJson(effectiveParams ?? {}) });
      if (!ok) {
        if (example !== undefined) throw new Error("example violates requires");
        fc.pre(false);
      }
      satisfiedCount++;
    }

    meter.reset();
    const first = call(frozenState, frozenEvent);
    const firstFuel = meter.consumed();
    if (firstFuel > maxFuel) maxFuel = firstFuel;

    const wrong = shape(first);
    if (wrong !== null) throw new Error(wrong);
    if (role === "handler") {
      const note = uncharted(first);
      if (note !== null) advice.add(note);
    }

    meter.reset();
    const second = call(frozenState, frozenEvent);
    if (meter.consumed() !== firstFuel) {
      throw new Error(`the same input cost ${firstFuel} steps and then ${meter.consumed()}`);
    }
    if (JSON.stringify(first) !== JSON.stringify(second)) {
      throw new Error("the same input answered twice, differently");
    }

    if ((role === "handler" || role === "validation") && site.leaf !== true) {
      const s = state as Record<string, unknown>;
      const hasMultiRows = s.rows !== null && typeof s.rows === "object" &&
        Object.values(s.rows as Record<string, unknown>).some((v) => Array.isArray(v) && v.length > 1);
      if (hasMultiRows) {
        const revClone = structuredClone(state) as Record<string, unknown>;
        if (revClone.rows !== null && typeof revClone.rows === "object") {
          const rowsObj = revClone.rows as Record<string, unknown>;
          for (const [k, v] of Object.entries(rowsObj)) {
            if (Array.isArray(v)) rowsObj[k] = [...v].reverse();
          }
        }
        const revFrozen = deepFreeze(revClone);
        const reversedState = allowedReads && isPlainRecord(revFrozen) && isPlainRecord(revFrozen.rows)
          ? Object.freeze({ ...revFrozen, rows: guardRows(revFrozen.rows, allowedReads) })
          : revFrozen;
        meter.reset();
        let reversed: unknown;
        try {
          reversed = call(reversedState, frozenEvent);
        } catch (err) {
          throw new Error(`on reversed row order: ${said(err)}`);
        }
        const revFuel = meter.consumed();
        if (revFuel > maxFuel) maxFuel = revFuel;
        const revWrong = shape(reversed);
        if (revWrong !== null) throw new Error(`on reversed row order: ${revWrong}`);
        if (role === "handler") {
          const note = uncharted(reversed);
          if (note !== null) advice.add(note);
        }
      }
    }

    if (contract) {
      if (contract.writes !== undefined) {
        checkWritesFrame(first, site.table, fieldsOf, contract.writes);
      }
      const rawBefore = isPlainRecord(frozenBase) && isPlainRecord(frozenBase.rows)
        ? frozenBase.rows
        : (site.table && isPlainRecord(frozenBase) && Array.isArray(frozenBase.items) ? { [site.table]: frozenBase.items } : {});
      const before: Record<string, Record<string, unknown>[]> = {};
      for (const [tableName, tableRows] of Object.entries(rawBefore)) {
        if (Array.isArray(tableRows)) before[tableName] = tableRows.filter(isPlainRecord);
      }
      const after = applyUpdates(before, site.table, first);
      const bindings = {
        before: celJson(before),
        state: celJson(frozenBase),
        event: celJson(frozenEvent),
        params: celJson(effectiveParams ?? {}),
        result: celJson(first),
        after: celJson(after),
      };
      for (const [name, fn] of ensuresFns) {
        if (!fn(bindings)) throw new Error(`ensures "${name}" failed`);
      }
      if (example?.expect && !example.expect(bindings)) {
        throw new Error(`example[${example.index}] expect failed`);
      }
    }
  };

  for (const example of compiledExamples) {
    try {
      checkSample(example.sample.state, example.sample.event, example.params ?? params, example);
    } catch (err) {
      return result(maxFuel, [said(err), `  on ${JSON.stringify(example.sample)}`].join("\n"));
    }
  }

  const details = fc.check(
    propertyFor(({ state, event }) => {
      checkSample(state, event, params);
      return true;
    }),
    { numRuns: runs, seed: options.seed ?? SEED, examples },
  );
  if (contract?.requires !== undefined && satisfiedCount === 0) {
    return result(maxFuel, "requires was satisfied by 0 inputs; narrow schema bounds or add examples");
  }
  if (!details.failed) return result(maxFuel, guards.length > 0 && admittedCalls === 0 ? `coverage gap: no generated input admitted this guarded call site${witnessBudgetExhausted ? "; deterministic witness budget exhausted" : ""}` : undefined);
  // The module's own words first, and the input it said them on after: a
  // finding a reader has to unwrap a property runner's framing from is a
  // finding they will read as the runner's problem. The counterexample is the
  // shrunk one, which is the smallest state and event that still provoke it.
  return result(maxFuel, [said(details.errorInstance), `  on ${JSON.stringify(details.counterexample?.[0])}`].join("\n"));
}

/** shell.yaml, as this check reads it: the entity projection the generators
 * are built from, the two places a module is declared with a state and an
 * event to be run on, and the pipelines whose folds are run over their
 * source's rows. A renderer and an adapter take a value, so neither is drawn
 * here — check-handlers loads all five roles. */
type SchemaEntity = { durability: string; fields: (FieldDef & BehaviorField)[] };
type Edge = { table: string; key: string; from: string };
type Shell = {
  cortex?: { actors?: Record<string, unknown> };
  i18n?: { default: string; locales?: Record<string, unknown> };
  schema?: Record<string, SchemaEntity>;
  routes?: { screen?: string; files?: { html?: string; handlers?: string[] } }[];
  validations?: Record<string, Record<string, { src?: string; edges?: Edge[] }>>;
  pipelines?: (Partial<FoldPipeline> & { fold?: string })[];
  endowments?: Record<string, string[]>;
};

/** The entities as the generators take them, keyed by the table they are
 * filed under — which is the name a validation and a handler's `context.rows`
 * both reach them by. */
export function entitiesOf(schema: Record<string, SchemaEntity>): Record<string, EntityDef> {
  const entities: Record<string, EntityDef> = {};
  for (const [table, e] of Object.entries(schema)) {
    entities[table] = { table, durability: e.durability, fields: e.fields };
  }
  return entities;
}

/** The name a screen's markup reaches a module by: its file's basename. */
export const basenameOf = (path: string) => path.replace(/^.*\//, "").replace(/\.js$/, "");

/** Every call site the app's screens state, merged, and every column their
 * charts move or read. A screen the readers refuse is a finding rather than a
 * throw: the modules the other screens name are still worth running, and
 * check-markup reports the refusal in the grammar's own words. */
async function screenCallSites(appDir: URL, findings: Finding[], shell: Shell): Promise<{ sites: Map<string, CallSite[]>; concerns: ChartConcerns }> {
  const merged = new Map<string, CallSite[]>();
  const concerns: ChartConcerns = { moved: new Set(), read: new Set() };
  const paths = new Map<string, string>();
  for (const route of shell.routes ?? []) {
    if (!route.screen || !route.files?.html) throw new Error("route declares no screen or HTML file");
    paths.set(route.screen, route.files.html);
  }

  for (const [name, path] of [...paths].sort(([a], [b]) => a.localeCompare(b))) {
    let sites: Map<string, CallSite[]>;
    let charted: ChartConcerns;
    try {
      const html = resolveMachineMarkup(await Deno.readTextFile(new URL(path, appDir)), shell.cortex?.actors, name);
      sites = callSites(html);
      charted = chartConcerns(html);
    } catch (err) {
      findings.push({ severity: "error", path, message: said(err) });
      continue;
    }
    for (const [module, found] of sites) {
      const held = merged.get(module) ?? [];
      for (const site of found) if (!held.some((s) => sameSite(s, site))) held.push(site);
      merged.set(module, held);
    }
    for (const key of charted.moved) concerns.moved.add(key);
    for (const key of charted.read) concerns.read.add(key);
  }
  return { sites: merged, concerns };
}

export type Checked = { findings: Finding[]; exercised: Exercised[] };

export async function checkApp(appDir: URL, options: BatteryOptions = {}): Promise<Checked> {
  let shell: Shell;
  try {
    shell = await loadShell(appDir, { inlineSeed: false }) as Shell;
  } catch (err) {
    // The one file this check cannot do without. Unreadable or malformed, it
    // is a finding in the format the verb reads rather than a stack trace: a
    // run that cannot enumerate has exercised nothing.
    return { findings: [{ severity: "error", path: ".pronto/shell/index.json", message: said(err) }], exercised: [] };
  }
  const schema = shell.schema;
  if (schema === undefined) {
    // An emitted key, so its absence is a file that is not a shell.json rather
    // than an app that declares no entities — and every generator below would
    // be drawing from nothing.
    return {
      findings: [{
        severity: "error",
        path: "shell/shell.json",
        message: "no schema: in shell.json; run plugins/pronto/write.ts",
      }],
      exercised: [],
    };
  }

  const entities = entitiesOf(schema);
  const schemaTables = Object.values(entities).map((e) => e.table);
  let contracts: Record<string, HandlerContract> = {};
  try {
    const checkInputs = JSON.parse(await Deno.readTextFile(new URL(".pronto/check-inputs.json", appDir)));
    if (isPlainRecord(checkInputs.handlers)) contracts = checkInputs.handlers as Record<string, HandlerContract>;
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) {
      return { findings: [{ severity: "error", path: ".pronto/check-inputs.json", message: said(err) }], exercised: [] };
    }
  }
  const findings: Finding[] = [];
  const exercised: Exercised[] = [];

  /** One declaration, read and run. A module the app names and does not ship
   * is check-handlers' finding, said in the role's words; this one says it in
   * its own rather than falling over. */
  const take = async (
    path: string,
    role: "handler" | "validation",
    inputsFor: (table?: string) => fc.Arbitrary<BatteryInput>,
    sites: CallSite[],
  ) => {
    let source: string;
    try {
      source = await Deno.readTextFile(new URL(path, appDir));
    } catch (err) {
      exercised.push({ path, role, runs: 0, maxFuel: 0, error: said(err) });
      return;
    }
    const keyOf = (site: CallSite) => JSON.stringify([site.table, site.leaf === true, site.delay === true, site.filter, site.event, site.origins]);
    const uses = new Map<string, number>();
    for (const site of sites) uses.set(keyOf(site), (uses.get(keyOf(site)) ?? 0) + 1);
    const inputStreams = new Map<string, {
      inputs: fc.Arbitrary<BatteryInput>;
      propertyFor: PropertyFor<BatteryInput>;
    }>();
    for (const [siteIndex, site] of sites.entries()) {
      const key = keyOf(site);
      let inputs: fc.Arbitrary<{ state: unknown; event: unknown }>;
      let propertyFor: PropertyFor<BatteryInput>;
      try {
        let stream = inputStreams.get(key);
        if (stream === undefined) {
          inputs = inputsFor(site.table);
          if (site.leaf) inputs = machineInputs(inputs, entities[site.table!], site).map(({ state, event }) => ({
            state: { items: [(state as { items: unknown[] }).items[0]] }, event,
          }));
          if (site.delay) inputs = fc.tuple(inputs, fc.boolean()).map(([{ state }, present]) => ({
            state: { items: present ? [(state as { items: unknown[] }).items[0]] : [] }, event: { type: "after" },
          }));
          stream = {
            inputs,
            propertyFor: uses.get(key)! > 1 ? sharedInputs(inputs) : (predicate) => fc.property(inputs, predicate),
          };
          inputStreams.set(key, stream);
        }
        ({ inputs, propertyFor } = stream);
      } catch (err) {
        // A call site naming a region the schema does not declare: the world
        // it asks for does not exist, so there is nothing to draw and the
        // disagreement is the finding.
        exercised.push({ path, role, table: site.table, params: site.params, runs: 0, maxFuel: 0, error: said(err) });
        continue;
      }
      const guardSources = new Map<string, { source: string; endowments: string[] }>();
      for (const { ref } of site.guards ?? []) {
        const guardPath = [...handlers].find((path) => basenameOf(path) === ref.type);
        if (guardPath) guardSources.set(ref.type, { source: await Deno.readTextFile(new URL(guardPath, appDir)), endowments: shell.endowments?.[guardPath] ?? [] });
      }
      exercised.push(await exercise(
        path,
        role,
        source,
        inputs,
        site,
        { ...options, guardSources, witnesses: site.leaf && site.table ? machineWitnesses(entities[site.table], site) : [] },
        propertyFor,
        shell.endowments?.[path] ?? [],
        (t) => schema[t]?.fields,
        concernOf,
        role === "handler" ? contracts[path] : undefined,
        schemaTables,
        siteIndex === 0,
      ));
      const remaining = uses.get(key)! - 1;
      uses.set(key, remaining);
      if (remaining === 0) inputStreams.delete(key);
    }
  };

  // One module named by two routes is one run per call site: the world is the
  // app's whole schema either way, so what separates two runs is the literals
  // the reference hands it.
  const handlers = new Set<string>();
  for (const route of shell.routes ?? []) for (const path of route.files?.handlers ?? []) handlers.add(path);
  const { sites, concerns } = await screenCallSites(appDir, findings, shell);
  const concernOf: Concern = (table, col) => concerns.moved.has(`${table}.${col}`) ? "moved" : concerns.read.has(`${table}.${col}`) ? "read" : undefined;
  if (handlers.size > 0 && Object.keys(entities).length === 0) {
    // A module reads a world and the world is the app's collections. An app
    // that ships modules and registers no table has nothing to draw one from,
    // and a run that drew an empty world would report every module sound.
    findings.push({
      severity: "error",
      path: "shell/shell.json",
      message: `${handlers.size} module(s) declared and no table in schema: to draw a world from`,
    });
  } else {
    for (const path of [...handlers].sort()) {
      const named = sites.get(basenameOf(path));
      if (named === undefined) {
        // Two emitted keys disagreeing: a route lists a module its own screen
        // names nowhere. Called with no literals it might pass, and the
        // reference that would have said which literals does not exist.
        findings.push({
          severity: "error",
          path: "shell/shell.json",
          message: `a route lists ${path}, which no screen names`,
        });
        continue;
      }
      await take(path, "handler", (table) => {
        const input = arbitraryHandlerInput(entities, table);
        if (!shell.i18n) return input;
        const locales = [...new Set([shell.i18n.default, ...Object.keys(shell.i18n.locales ?? {})])];
        return fc.tuple(input, fc.constantFrom(...locales)).map(([sample, locale]) => ({
          ...sample, state: { ...sample.state, locale },
        }));
      }, named);
    }
  }

  for (const [table, declared] of Object.entries(shell.validations ?? {})) {
    for (const [name, v] of Object.entries(declared)) {
      if (v.src === undefined) continue;
      const entity = entities[table];
      if (entity === undefined) {
        findings.push({
          severity: "error",
          path: "shell/shell.json",
          message: `validations "${name}" is filed under "${table}", which the emitted schema does not declare`,
        });
        continue;
      }
      // A validation is handed the row being written and the rows its edges
      // walk to — the same world the store and plv8 hand it — so the inputs
      // are drawn against those edges and not against the whole schema.
      await take(v.src, "validation", () => arbitraryValidationInput(entity, v.edges ?? [], entities), [{}]);
    }
  }

  for (const pipeline of shell.pipelines ?? []) {
    if (pipeline.fold === undefined) continue;
    const { fold, key, from, projects } = pipeline;
    const entity = from === undefined ? undefined : entities[from];
    if (key === undefined || projects === undefined || entity === undefined) {
      findings.push({
        severity: "error",
        path: "shell/shell.json",
        message: `pipeline fold ${fold} states no key, no projected column, or a source "${from}" the emitted schema does not declare`,
      });
      continue;
    }
    let source: string;
    try {
      source = await Deno.readTextFile(new URL(fold, appDir));
    } catch (err) {
      exercised.push({ path: fold, role: "fold", table: from, runs: 0, maxFuel: 0, error: said(err) });
      continue;
    }
    exercised.push(await exerciseFold(
      { fold, key, from: from!, projects },
      source,
      // Every synced row carries the server's txid beside its entity's columns,
      // and none while its write is unacknowledged.
      fc.tuple(arbitraryRow(entity), fc.option(fc.bigInt({ min: 0n, max: 1n << 62n }).map(String), { nil: null }))
        .map(([row, txid]) => ({ ...row, txid })),
      { numRuns: options.numRuns ?? RUNS, fuelLimit: options.fuelLimit ?? FUEL, seed: options.seed ?? SEED },
      shell.endowments?.[fold] ?? [],
    ));
  }

  // A declared mutation fold, once per seat that differs: the same module
  // over another region or other outputs is another view.
  const seated = new Set<string>();
  for (const route of shell.routes ?? []) {
    if (!route.files?.html) continue;
    for (const seat of mutationSeats(await Deno.readTextFile(new URL(route.files.html, appDir)))) {
      const path = [...handlers].find((candidate) => basenameOf(candidate) === seat.handler);
      const key = JSON.stringify(seat);
      if (path === undefined || seated.has(key)) continue;
      seated.add(key);
      const source = await Deno.readTextFile(new URL(path, appDir));
      const rowsOf = (table: string) => entities[table] === undefined ? undefined : arbitraryRow(entities[table]);
      const drawn = { numRuns: options.numRuns ?? RUNS, fuelLimit: options.fuelLimit ?? FUEL, seed: options.seed ?? SEED };
      const contract = contracts[path];
      const stated = contract?.writes?.map((w) => w.split(".")[0]).filter((t) => entities[t] !== undefined);
      let outputs = seat.outputs ?? stated?.filter((t) => t !== seat.table);
      if (outputs === undefined) {
        try {
          // Discover obligations independently of the exploration budget.
          outputs = await writesElsewhere(source, seat, rowsOf, { ...drawn, numRuns: RUNS }, shell.endowments?.[path] ?? []);
        } catch {
          // A module that does not load is the handler run's finding.
          continue;
        }
        if (outputs.length > 0) {
          findings.push({ severity: "advisory", path, message: `fold: on ${seat.table}'s mutation it writes ${outputs.join(", ")} and states no writes; name them in the handler's writes` });
        }
      }
      const read = new Set([...tablesRead(seat), ...(contract?.reads ?? []).map((r) => r.split(".")[0])]);
      const compared = outputs.filter((t) => !read.has(t));
      const fedBack = outputs.filter((t) => read.has(t) && entities[t] !== undefined);
      if (compared.length === 0 && fedBack.length === 0) continue;
      const compare = (numRuns: number) => exerciseMutation(
        path, source, { ...seat, outputs: compared }, rowsOf, { ...drawn, numRuns }, shell.endowments?.[path] ?? [], fedBack,
      );
      let run = await compare(drawn.numRuns);
      // An effect or continuation can consume the entire sample without one comparison.
      if (!run.error && !run.compared && drawn.numRuns < RUNS) run = await compare(RUNS);
      exercised.push(run);
      if (run.error === undefined && run.compared < run.runs) {
        findings.push({ severity: "advisory", path, message: `fold: on ${seat.table}'s mutation ${run.compared} of ${run.runs} drawn histories were compared; in the rest it returned an effect or a continuation, or did not come to rest` });
      }
    }
  }

  for (const run of exercised) {
    if (run.error !== undefined) findings.push({ severity: "error", path: run.path, message: `${run.role}: ${run.error}` });
    for (const note of run.advice ?? []) findings.push({ severity: "advisory", path: run.path, message: `${run.role}: ${note}` });
  }
  return { findings, exercised };
}

/**
 * The check's own claims, as sentences; empty is a pass. Returned rather than
 * printed so the caller owns the stream — check-markup's self-test says why.
 */
export async function selfTest(): Promise<{ failures: string[] }> {
  const failures: string[] = [];
  // The two halves this check is assembled from answer for themselves.
  failures.push(...(await instrumentSelfTest()).failures);
  failures.push(...arbitrarySelfTest().failures);

  // The orchestration, against a fixture app carrying one module per property.
  // Each property is exercised on its own below; what is proven here is that
  // every declaration shell.yaml makes is REACHED, with the inputs the
  // schema's own domains admit.
  const fixture = new URL("./test/fixtures/battery/", import.meta.url);
  const run = await checkApp(fixture, { numRuns: 20, fuelLimit: 2000 });
  const got = run.findings.map((f) => `${f.path.split("/").pop()}: ${f.message.split("\n")[0]}`);
  const want = [
    "hidden-move.js: handler: a patch writes \"note.kind\", the field of a chart",
    "implicit.js: handler: a patch writes \"note.mood\", a closed set no chart moves or reads",
    "mutating.js: handler: ",
    "shapeless.js: handler: an update's op is \"nudge\", not put, patch, delete or insert",
    "spinning.js: handler: Jessie fuel limit exceeded (2000 steps)",
    "unshipped.js: handler: ",
    "not-a-predicate.js: validation: returned object, not a boolean",
  ];
  const orchestrated = got.length === want.length && want.every((w, i) => got[i].startsWith(w));
  if (!orchestrated) failures.push(`the fixture app's findings: ${JSON.stringify(got, null, 2)}`);
  // The sound modules are the half that would go dark if the first defect
  // stopped the walk: a count, so a fixture that grows is not silently
  // half-run.
  if (run.exercised.length !== 12) {
    failures.push(`the fixture app declares 12 runnable modules, exercised ${run.exercised.length}`);
  }
  // A module that answers is a module that was RUN: a battery whose generator
  // produced nothing would report the same empty findings as one that ran.
  const sound = run.exercised.find((e) => e.path.endsWith("sound.js"));
  if (sound === undefined || sound.error !== undefined || sound.maxFuel <= 0) {
    failures.push(`the fixture's sound handler: ${JSON.stringify(sound)}`);
  }

  // The generated rows obey the fixture's own schema. The handler under
  // `bounded.js` refuses any row outside the domains shell.yaml states, so its
  // silence is the assertion: the bounds crossed, and the generator obeyed
  // them. Weaken either end and this is the entry that appears above.
  const bounded = run.exercised.find((e) => e.path.endsWith("bounded.js"));
  if (bounded === undefined || bounded.error !== undefined) {
    failures.push(`generated rows left the schema's bounds: ${JSON.stringify(bounded?.error)}`);
  }

  // A chart's reference is a third argument, and the fixture's screen states
  // one. `params-read.js` reads the column it names, so its silence — and the
  // literals carried on its own result row — is the assertion that the call
  // site reached the module.
  const named = run.exercised.find((e) => e.path.endsWith("params-read.js"));
  if (named?.error !== undefined || JSON.stringify(named?.params) !== '{"col":"code"}') {
    failures.push(`a chart's literals did not reach the leaf: ${JSON.stringify(named)}`);
  }

  // A module runs CONFINED, not merely metered. Every property above passes
  // just as well when the source runs with this process's own globals in
  // scope, so the authority it can SEE is the thing to assert on: `fetch` and
  // `Deno` are both real here and neither may reach a module.
  const confined = await exercise(
    "confinement",
    "handler",
    `({ context, event }) => {
  if (typeof fetch !== "undefined") throw new Error("fetch reached a handler");
  if (typeof Deno !== "undefined") throw new Error("Deno reached a handler");
  return { updates: [] };
};`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    {},
    { numRuns: 5 },
  );
  if (confined.error !== undefined) failures.push(`a module ran outside the compartment: ${confined.error}`);

  // A handler's updates are a client's writes, held to their fields'
  // behaviour: an output-only column is written by no update, an immutable
  // one by no patch, and a put restates what its row holds. A closed set is a
  // phase: a mecha machine's field is moved by no patch, and one no chart
  // moves or reads is a state machine nothing walks. The fixture app holds
  // the terminal chart's half: its field refused, its guard's intent column
  // admitted.
  const ledger = (t: string) =>
    t === "ledger"
      ? [{ name: "code", immutable: true }, { name: "stamp", outputOnly: true }, { name: "phase", enum: ["a", "b"], machine: true }, { name: "mood", enum: ["calm", "tense"] }, { name: "step", machine: true }]
      : undefined;
  const behaved = async (update: string) => (await exercise(
    "behaviour",
    "handler",
    `({ context, event }) => ({ updates: [${update}] });`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    { table: "ledger" },
    { numRuns: 1 },
    undefined,
    [],
    ledger,
  )).error;
  if (!(await behaved(`{ op: "put", id: "a", row: { code: "A", stamp: "now" } }`))?.startsWith('a put writes "ledger.stamp", which is outputOnly')) {
    failures.push("a handler's put of an output-only column passed");
  }
  if (!(await behaved(`{ op: "patch", entity: "ledger", id: "a", row: { code: "B" } }`))?.startsWith('a patch writes "ledger.code", which is immutable')) {
    failures.push("a handler's patch of an immutable column passed");
  }
  if ((await behaved(`{ op: "put", id: "a", row: { code: "A" } }`)) !== undefined) {
    failures.push("a handler's put restating an immutable column was refused");
  }
  if (!(await behaved(`{ op: "patch", id: "a", row: { phase: "b" } }`))?.startsWith('a patch writes "ledger.phase", the field of a chart')) {
    failures.push("a handler's patch of a mecha machine's field passed");
  }
  // A chart's field is a chart's whatever its type: a string column with no
  // closed set is moved by the chart alone as well.
  if (!(await behaved(`{ op: "patch", id: "a", row: { step: "wherever" } }`))?.startsWith('a patch writes "ledger.step", the field of a chart')) {
    failures.push("a handler's patch of a chart's open-set field passed");
  }
  const moodPatch = await exercise(
    "behaviour",
    "handler",
    `({ context, event }) => ({ updates: [{ op: "patch", id: "a", row: { mood: "calm" } }] });`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    { table: "ledger" },
    { numRuns: 3 },
    undefined,
    [],
    ledger,
  );
  if (moodPatch.error !== undefined || !moodPatch.advice?.[0]?.startsWith('a patch writes "ledger.mood", a closed set no chart moves or reads') || moodPatch.advice.length !== 1) {
    failures.push(`a handler's patch of a closed set no chart owns: ${JSON.stringify([moodPatch.error, moodPatch.advice])}`);
  }
  if ((await behaved(`{ op: "insert", id: "a", row: { mood: "calm", phase: "a" } }`)) !== undefined) {
    failures.push("a handler's insert stating a row's first phase was refused");
  }
  // The handler a local cortex actor runs is the chart, and moves its field.
  const actor = await exercise(
    "behaviour",
    "handler",
    `({ context, event }) => ({ updates: [{ op: "patch", id: "a", row: { phase: "b", mood: "calm" } }] });`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    { table: "ledger" },
    { numRuns: 1 },
    undefined,
    ["Statechart"],
    ledger,
  );
  if (actor.error !== undefined || actor.advice !== undefined) {
    failures.push(`a Statechart handler moving its own field: ${JSON.stringify([actor.error, actor.advice])}`);
  }
  // An effect a handler returns is a write the terminal submits as well.
  const effected = async (effect: string) => (await exercise(
    "behaviour",
    "handler",
    `({ context, event }) => ({ updates: [], effects: [${effect}] });`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    { table: "ledger" },
    { numRuns: 1 },
    undefined,
    [],
    ledger,
  )).error;
  if (!(await effected(`{ op: "create", values: { id: "a", stamp: "now" } }`))?.startsWith('a create effect writes "ledger.stamp", which is outputOnly')) {
    failures.push("a handler's create effect of an output-only column passed");
  }
  if (!(await effected(`{ op: "update", entity: "ledger", values: { id: "a", code: "B" } }`))?.startsWith('an update effect writes "ledger.code", which is immutable')) {
    failures.push("a handler's update effect of an immutable column passed");
  }
  if ((await effected(`{ op: "create", values: { id: "a", code: "A" } }`)) !== undefined) {
    failures.push("a handler's create effect setting an immutable column was refused");
  }

  // And the realm around it was sealed: a compartment on an unlocked realm
  // still shares mutable intrinsics with everything else in the process.
  if ((globalThis as { __prontoLockdown?: boolean }).__prontoLockdown !== true) {
    failures.push("the realm was never locked down, so the compartment shares mutable intrinsics");
  }

  // A module is metered, which means it may spend the meter and may not be
  // the meter. The rewrite refuses one that binds the name, and the refusal
  // is a finding about THAT module — named, with the line it did it on —
  // rather than a throw that would take the whole run down with it.
  const captured = await exercise(
    "capture",
    "handler",
    `const ${METER} = Function.prototype;\n({ context, event }) => ({ updates: [] });\n`,
    fc.record({ state: fc.constant({}), event: fc.constant({}) }),
    {},
    { numRuns: 5 },
  );
  if (captured.error === undefined || !captured.error.includes(METER)) {
    failures.push(`a module that binds the meter's name: ${JSON.stringify(captured.error)}`);
  }

  // An app whose shell.yaml carries no schema is not an app with no modules to
  // run: the run says so instead of drawing every input from nothing.
  const bare = await checkApp(new URL("./test/fixtures/handlers/", import.meta.url));
  if (bare.exercised.length !== 0 || !bare.findings.some((f) => f.message.includes("no schema:"))) {
    failures.push(`a shell.yaml with no schema: ${JSON.stringify(bare.findings.map((f) => f.message))}`);
  }

  // The verb gate.
  const gate: [Finding[], boolean][] = [
    [[], false],
    [[{ severity: "advisory", path: "t", message: "m" }], false],
    [[{ severity: "error", path: "t", message: "m" }], true],
  ];
  for (const [given, want] of gate) {
    if (fails(given) !== want) failures.push(`the verb gate on ${JSON.stringify(given.map((f) => f.severity))}`);
  }

  // Handler contracts: writes frame, reads table proxy, CEL ensures, anti-vacuity requires, and examples.
  const contractInput = fc.record({
    state: fc.record({ rows: fc.record({ draft: fc.array(fc.record({ id: fc.constant("d"), text: fc.string({ maxLength: 8 }), secret: fc.string({ maxLength: 8 }) }), { minLength: 1, maxLength: 1 }), extra: fc.constant([]) }), items: fc.constant([]) }),
    event: fc.record({ type: fc.constantFrom("edit", "noop"), value: fc.string({ maxLength: 8 }) }),
  });
  const writeViolation = await exercise(
    "contract-writes",
    "handler",
    `({ context, event }) => ({ updates: [{ op: "patch", entity: "draft", id: "d", row: { secret: "x" } }] });`,
    contractInput,
    { table: "draft" },
    { numRuns: 5 },
    undefined,
    [],
    undefined,
    () => undefined,
    { writes: ["draft.text"] },
    ["draft", "extra"],
  );
  if (!writeViolation.error?.includes('handler wrote undeclared target "draft.secret"')) {
    failures.push(`contract writes check missed undeclared write: ${JSON.stringify(writeViolation.error)}`);
  }
  const readViolation = await exercise(
    "contract-reads",
    "handler",
    `({ context }) => { void context.rows.extra; return { updates: [] }; };`,
    contractInput,
    { table: "draft" },
    { numRuns: 5 },
    undefined,
    [],
    undefined,
    () => undefined,
    { reads: ["draft"] },
    ["draft", "extra"],
  );
  if (!readViolation.error?.includes('handler read undeclared table "extra"')) {
    failures.push(`contract reads check missed undeclared read: ${JSON.stringify(readViolation.error)}`);
  }
  const ensuresViolation = await exercise(
    "contract-ensures",
    "handler",
    `({ context, event }) => ({ updates: [{ op: "patch", entity: "draft", id: "d", row: { text: event.value } }] });`,
    contractInput,
    { table: "draft" },
    { numRuns: 10 },
    undefined,
    [],
    undefined,
    () => undefined,
    {
      reads: ["draft"],
      writes: ["draft.text"],
      ensures: { "stays non-empty": 'after.draft.all(r, r.text != "")' },
    },
    ["draft", "extra"],
  );
  if (!ensuresViolation.error?.includes('ensures "stays non-empty" failed')) {
    failures.push(`contract ensures check missed violation: ${JSON.stringify(ensuresViolation.error)}`);
  }
  const vacuousRequires = await exercise(
    "contract-vacuous",
    "handler",
    `() => ({ updates: [] });`,
    contractInput,
    { table: "draft" },
    { numRuns: 5 },
    undefined,
    [],
    undefined,
    () => undefined,
    { requires: 'event.type == "never"' },
    ["draft", "extra"],
  );
  if (!vacuousRequires.error?.includes("requires was satisfied by 0 inputs")) {
    failures.push(`contract requires anti-vacuity missed 0-hit run: ${JSON.stringify(vacuousRequires.error)}`);
  }
  const exampleOnly = await exercise(
    "contract-example",
    "handler",
    `({ context, event }) => event.type === "special" ? { updates: [{ op: "patch", entity: "draft", id: "d", row: { text: "ok" } }] } : { updates: [] };`,
    contractInput,
    { table: "draft" },
    { numRuns: 5 },
    undefined,
    [],
    undefined,
    () => undefined,
    {
      reads: ["draft"],
      writes: ["draft.text"],
      ensures: { "special sets ok": 'event.type != "special" || after.draft.exists(r, r.text == "ok")' },
      examples: [{
        state: { rows: { draft: [{ id: "d", text: "", secret: "" }] } },
        event: { type: "special" },
        expect: 'result.updates.size() == 1 && after.draft[0].text == "ok"',
      }],
    },
    ["draft", "extra"],
  );
  if (exampleOnly.error !== undefined) {
    failures.push(`contract example run failed unexpectedly: ${JSON.stringify(exampleOnly.error)}`);
  }

  const throwsPass = await exercise(
    "contract-throws-pass",
    "handler",
    `({ event }) => { if (event.type === "boom") throw new Error("missing place_answer row"); return { updates: [] }; };`,
    contractInput,
    { table: "draft" },
    { numRuns: 3 },
    undefined,
    [],
    undefined,
    () => undefined,
    {
      examples: [{
        state: { rows: { draft: [{ id: "d", text: "", secret: "" }] } },
        event: { type: "boom" },
        throws: "missing place_answer",
      }],
    },
    ["draft", "extra"],
  );
  if (throwsPass.error !== undefined) {
    failures.push(`throws example failed unexpectedly: ${JSON.stringify(throwsPass.error)}`);
  }

  const throwsMiss = await exercise(
    "contract-throws-miss",
    "handler",
    `() => ({ updates: [] });`,
    contractInput,
    { table: "draft" },
    { numRuns: 3 },
    undefined,
    [],
    undefined,
    () => undefined,
    {
      examples: [{
        state: { rows: { draft: [{ id: "d", text: "", secret: "" }] } },
        event: { type: "boom" },
        throws: "missing place_answer",
      }],
    },
    ["draft", "extra"],
  );
  if (!throwsMiss.error?.includes('expected throw matching "missing place_answer"')) {
    failures.push(`throws example did not catch missing throw: ${JSON.stringify(throwsMiss.error)}`);
  }

  const multiParamLeaf = await exercise(
    "contract-multi-param-leaf",
    "handler",
    `({ context }, params) => params?.mode === "a" ? "alpha" : String(context.items?.[0]?.id ?? "beta");`,
    fc.record({ state: fc.record({ items: fc.constant([{ id: "d" }]), rows: fc.constant({ draft: [{ id: "d" }] }) }), event: fc.constant({}) }),
    { table: "draft", leaf: true },
    { numRuns: 3 },
    undefined,
    [],
    undefined,
    () => undefined,
    {
      examples: [
        { state: { items: [{ id: "d" }] }, event: {}, params: { mode: "a" }, expect: 'result == "alpha"' },
        { state: { items: [{ id: "d" }] }, event: {}, params: { mode: "b" }, expect: 'result == "d"' },
      ],
    },
    ["draft", "extra"],
  );
  if (multiParamLeaf.error !== undefined) {
    failures.push(`multi-param leaf examples failed unexpectedly: ${JSON.stringify(multiParamLeaf.error)}`);
  }

  const putAbsentSchema = {
    rows: {
      draft: {
        kind: "object",
        fields: {
          id: { kind: "string" },
          text: { kind: "string" },
          secret: { kind: "string" },
          seed_note: { kind: "string" },
        },
      },
    },
  } as const;
  const putAbsentInput = fc.record({
    rows: fc.record({ draft: fc.constant([{ id: "existing", text: "old", secret: "", seed_note: "keep" }]) }),
    event: fc.constant({}),
  }).map(({ rows, event }) => ({ state: { rows }, event }));

  const putAbsentPass = await exercise(
    "contract-put-absent-pass",
    "handler",
    `() => ({ updates: [
      { op: "put", entity: "draft", id: "new-row", row: { text: "created" }, absent: { seed_note: "fresh" } },
      { op: "put", entity: "draft", id: "existing", row: { text: "updated" }, absent: { seed_note: "ignored" } },
    ] });`,
    putAbsentInput,
    { table: "draft" },
    { numRuns: 2 },
    undefined,
    [],
    (table) => Object.keys(putAbsentSchema.rows[table as keyof typeof putAbsentSchema.rows]?.fields ?? {}).map((name) => ({ name })),
    () => undefined,
    {
      writes: ["draft.text", "draft.seed_note"],
      ensures: {
        "insert-uses-absent": 'after["draft"].exists(r, r.id == "new-row" && r.seed_note == "fresh")',
        "existing-keeps-value": 'after["draft"].exists(r, r.id == "existing" && r.seed_note == "keep" && r.text == "updated")',
      },
    },
    ["draft"],
  );
  if (putAbsentPass.error !== undefined) {
    failures.push(`put absent contract failed unexpectedly: ${JSON.stringify(putAbsentPass.error)}`);
  }

  const putAbsentUndeclared = await exercise(
    "contract-put-absent-undeclared",
    "handler",
    `() => ({ updates: [{ op: "put", entity: "draft", id: "new-row", row: { text: "created" }, absent: { seed_note: "sneaky" } }] });`,
    putAbsentInput,
    { table: "draft" },
    { numRuns: 2 },
    undefined,
    [],
    (table) => Object.keys(putAbsentSchema.rows[table as keyof typeof putAbsentSchema.rows]?.fields ?? {}).map((name) => ({ name })),
    () => undefined,
    { writes: ["draft.text"] },
    ["draft"],
  );
  if (!putAbsentUndeclared.error?.includes('wrote undeclared target "draft.seed_note"')) {
    failures.push(`put absent undeclared write was not caught: ${JSON.stringify(putAbsentUndeclared.error)}`);
  }

  // The fold laws, each against the smallest fold that breaks it alone.
  const FOLD = { fold: "pipelines/f.js", key: "k", from: "t", projects: "n" };
  const foldRows = fc.record({ k: fc.constant("k"), v: fc.integer({ min: 1, max: 9 }) });
  const foldOptions = { numRuns: 50, fuelLimit: 2000, seed: 0 };
  const folded = (empty: string, step: string, combine: string) =>
    exerciseFold(FOLD, `export const empty = (k) => (${empty});\nexport const step = (a, r) => (${step});\nexport const combine = (a, b) => (${combine});\nexport const result = (a) => a;`, foldRows, foldOptions);
  const foldCases: [string, Promise<{ error?: string }>, string | undefined][] = [
    ["a sum", folded("{ k, n: 0 }", "{ ...a, n: a.n + r.v }", "{ ...a, n: a.n + b.n }"), undefined],
    ["an empty that counts", folded("{ k, n: 1 }", "{ ...a, n: a.n + r.v }", "{ ...a, n: a.n + b.n }"), "identity: combine(empty, a)"],
    ["a combine that keeps one half", folded("{ k, n: 0 }", "{ ...a, n: a.n + r.v }", "a"), "split: a list folded whole, and its halves combined"],
    ["a last row that wins", folded("{ k, n: 0, last: 0 }", "{ ...a, n: a.n + r.v, last: r.v }", "{ ...a, n: a.n + b.n, last: b.last === 0 ? a.last : b.last }"), "order: the same rows in another order"],
    ["a maximum", folded("{ k, n: 0 }", "{ ...a, n: a.n > r.v ? a.n : r.v }", "{ ...a, n: a.n > b.n ? a.n : b.n }"), "additive: combine's n is"],
  ];
  for (const [what, run, want] of foldCases) {
    const { error } = await run;
    if (want === undefined ? error !== undefined : !error?.startsWith(want)) {
      failures.push(`fold laws on ${what}: wanted ${want ?? "no finding"}, got ${JSON.stringify(error)}`);
    }
  }

  // The declared mutation fold's law, against a recomputed total and the three
  // ways a kept one goes stale.
  const SEAT = { handler: "total", table: "expense", outputs: ["summary"], pinned: {}, reads: [], named: { summary: { table: "summary", where: {} } } };
  const seatRows = (table: string) =>
    table === "expense" ? fc.record({ id: fc.constant(""), amount: fc.integer({ min: 1, max: 9 }) })
      : table === "summary" ? fc.record({ id: fc.constant("s"), total: fc.integer({ min: 0, max: 99 }) })
      : undefined;
  const seated = (body: string) =>
    exerciseMutation("shell/handlers/total.js", `({ context }) => { const sum = context.items.reduce((n, r) => n + r.amount, 0); const kept = context.rows.summary[0]; ${body} }`, SEAT, seatRows, { numRuns: 50, fuelLimit: 2000, seed: 0 });
  const put = (total: string) => `{ updates: [{ op: "put", entity: "summary", id: "s", row: { total: ${total} } }] }`;
  const seatCases: [string, Promise<{ error?: string }>, boolean][] = [
    ["a total recomputed from the rows", seated(`return kept?.total === sum ? { updates: [] } : ${put("sum")};`), true],
    ["a total written once", seated(`return kept ? { updates: [] } : ${put("sum")};`), false],
    ["a total that only grows", seated(`return kept && kept.total >= sum ? { updates: [] } : ${put("sum")};`), false],
    ["a total kept when the rows are gone", seated(`return context.items.length === 0 || kept?.total === sum ? { updates: [] } : ${put("sum")};`), false],
  ];
  // A named read answers by its filter, the region's own binding the name: a
  // total kept per ledger reads its own row and not another ledger's.
  const perLedger = { ...SEAT, pinned: { ledger_id: "{id}" }, named: { summary: { table: "summary", where: { id: "total-{id}" } } } };
  const ledgerRows = (table: string) => table === "expense" ? fc.record({ id: fc.constant(""), ledger_id: fc.constantFrom("a", "b"), amount: fc.integer({ min: 1, max: 9 }) }) : seatRows(table);
  seatCases.push(["a total filed under its ledger", exerciseMutation("shell/handlers/total.js", `({ context }) => { const sum = context.items.reduce((n, r) => n + r.amount, 0); const kept = context.rows.summary[0]; return kept?.total === sum ? { updates: [] } : { updates: [{ op: "put", entity: "summary", id: "total-" + context.params.id, row: { total: sum } }] }; }`, perLedger, ledgerRows, { numRuns: 50, fuelLimit: 2000, seed: 0 }), true]);
  // A table the reduce reads and writes: held to the rows the at-once history
  // claims, and no further.
  const fedBack = (body: string) =>
    exerciseMutation("shell/handlers/total.js", `({ context }) => { const sum = context.items.reduce((n, r) => n + r.amount, 0); const kept = context.rows.summary[0]; ${body} }`, { ...SEAT, outputs: [] }, seatRows, { numRuns: 50, fuelLimit: 2000, seed: 0 }, [], ["summary"]);
  const fedCases: [string, Promise<{ error?: string }>, boolean][] = [
    ["a fed-back total recomputed", fedBack(`return kept?.total === sum ? { updates: [] } : ${put("sum")};`), true],
    ["a fed-back total that only grows", fedBack(`return kept && kept.total >= sum ? { updates: [] } : ${put("sum")};`), false],
    ["a fed-back row kept when the rows are gone", fedBack(`return context.items.length === 0 || kept?.total === sum ? { updates: [] } : ${put("sum")};`), true],
    ["a fed-back row holding a reader's choice", fedBack(`return kept ? (kept.total === sum ? { updates: [] } : { updates: [{ op: "patch", entity: "summary", id: "s", row: { total: sum } }] }) : { updates: [{ op: "put", entity: "summary", id: "s", row: { total: sum, page: 1 } }] };`), true],
  ];
  for (const [what, run, sound] of fedCases) {
    const { error } = await run;
    if (sound ? error !== undefined : !error?.startsWith("the fold's summary depends on how its rows arrived")) {
      failures.push(`mutation fold law on ${what}: wanted ${sound ? "no finding" : "a finding"}, got ${JSON.stringify(error)}`);
    }
  }
  const bootstrap = (finish: string) => exerciseMutation("lease.js", `({context, event}) => {
    const kept = context.rows.summary[0];
    if (event.type === "start" && event.with !== undefined) return ${put(finish)};
    if (!kept) return {updates: [], then: {type: "start", seed: true, with: event.seed}};
    return {updates: []};
  }`, SEAT, seatRows, foldOptions);
  const leased = await bootstrap("event.seed + event.with");
  if (leased.error || leased.compared !== leased.runs) failures.push(`seeded bootstrap: ${JSON.stringify(leased)}`);
  const stale = await bootstrap("context.items.length");
  if (!stale.error?.includes("depend on how")) failures.push(`bootstrap hid stale outputs: ${JSON.stringify(stale)}`);
  for (const process of ['then: {type: "fetch"}', 'then: {type: "loop", seed: true}', 'effects: [{}]', 'then: {type: "wait", seed: true, delay: 1}']) {
    const run = await seated(`return {updates: [], ${process}};`);
    if (run.error || run.compared !== 0) failures.push(`compared process ${process}: ${JSON.stringify(run)}`);
  }
  const strays = await writesElsewhere(`({ context }) => (${put("context.items.length")})`, { ...SEAT, outputs: null }, seatRows, { numRuns: 20, fuelLimit: 2000, seed: 0 });
  if (strays.join() !== "summary") failures.push(`writesElsewhere: got ${JSON.stringify(strays)}`);
  for (const [what, run, sound] of seatCases) {
    const { error } = await run;
    if (sound ? error !== undefined : !error?.startsWith("the fold's outputs depend on how its rows arrived")) {
      failures.push(`mutation fold law on ${what}: wanted ${sound ? "no finding" : "a finding"}, got ${JSON.stringify(error)}`);
    }
  }
  const seatsFound = mutationSeats(`<div data-live="expense" data-filter="ledger_id=eq.{id}&amount=gt.0" data-on-mutation="total" data-mutation-writes="summary,expense" data-reads="rate" data-read-kept="summary?id=eq.total-{id}"></div><div data-live="run" data-on-mutation="run"></div>`);
  const wantSeats = [
    { handler: "total", table: "expense", outputs: ["summary"], pinned: { ledger_id: "{id}" }, reads: ["rate"], named: { kept: { table: "summary", where: { id: "total-{id}" } } } },
    { handler: "run", table: "run", outputs: null, pinned: {}, reads: [], named: {} },
  ];
  if (JSON.stringify(seatsFound) !== JSON.stringify(wantSeats)) failures.push(`mutationSeats: got ${JSON.stringify(seatsFound)}`);

  return { failures };
}

// What the `check battery` leaf of the command line is: runtime/cli.ts
// resolves the permissions this needs and hands over what followed the
// subcommand.
export async function run(args: string[]): Promise<void> {
  // A module that stalls without spending a step — one awaiting something that
  // never comes — drains the event loop with nothing reported, and Deno exits
  // 0 on an empty loop. So the run is failed until it has said what it found.
  Deno.exitCode = 1;
  if (args[0] === "--self-test") {
    const { failures } = await selfTest();
    for (const f of failures) console.error(`FAIL ${f}`);
    console.error(failures.length === 0 ? "check-battery self-test: passed" : `check-battery self-test: ${failures.length} failed`);
    Deno.exit(failures.length === 0 ? 0 : 1);
  }
  const appDir = args[0];
  if (appDir === undefined) {
    console.error("usage: check-battery.ts <appDir> | --self-test");
    Deno.exit(1);
  }
  const draws = handlerDraws(RUNS, generatedFuel("OMNISHELL_GENERATED_FUEL"), batterySeed());
  console.error(`check-battery: ${draws.numRuns}/${RUNS} draws per property, seed ${draws.seed}`);
  const { findings, exercised } = await checkApp(new URL(`${appDir.replace(/\/*$/, "")}/`, `file://${Deno.cwd()}/`), draws);
  console.log(JSON.stringify(findings, null, 2));
  // What was covered, module by module, not just what was wrong: an app whose
  // handlers all survive prints the same empty findings as one whose modules
  // were never run, and only the steps each one spent separates them.
  for (const e of exercised) {
    const where = [e.table === undefined ? "" : `@${e.table}`, e.params === undefined ? "" : ` ${JSON.stringify(e.params)}`, e.event === undefined ? "" : ` ${e.event}`].join("");
    console.error(
      `check-battery: ${e.path} (${e.role}${where}) ${e.runs} run(s), ${e.maxFuel} step(s)${e.compared === undefined ? "" : `, ${e.compared} compared`}${e.admittedCalls === undefined ? "" : `, ${e.admittedCalls} admitted call(s), ${e.witnessesTried} witness(es)${e.witnessBudgetExhausted ? " (budget exhausted)" : ""}`}${e.error === undefined ? "" : " FAILED"}`,
    );
  }
  console.error(`check-battery: ${exercised.length} module(s) exercised; ${findings.length} finding(s).`);
  if (!fails(findings)) Deno.exitCode = 0;
}

if (import.meta.main) await run(Deno.args);
