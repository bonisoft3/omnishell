// A declared mutation fold is a view: what it writes depends on the rows its
// region holds and not on how they came to be there. Held here over drawn
// write sequences, two histories that end on the same rows:
//
//   stepwise   the region's first rows, then each write, the fold settling
//              after every one
//   at once    the region's last rows alone, the fold settling once
//
// Both start with the fold's declared outputs empty, as a first visit does,
// and must leave them equal. A fold that adds on insert and forgets an edit or
// a delete, or that writes once and never again, parts the two.
//
// The outputs are the tables the reduce writes beside its region's own: the
// ones its seat's `data-mutation-writes` or its handler contract's `writes`
// name, or else the ones it is seen writing. A table the reduce also reads is
// an input to itself and may hold what the region's rows do not give: a
// reader's choices, a game's moves. It is held only to what the reduce itself
// claims the rows give: a row the at-once history writes there and the
// stepwise history holds under the same key must be the same row, which a
// total that adds to itself is not. A row only one history holds is left
// alone: a reduce that seeds its state from the region's first row holds
// another's, and what else the
// reduce writes may follow them, so those outputs are compared only when the
// two histories leave such tables equal. A total kept after its last source
// row is gone passes, which only the store diffing
// a reduce's whole result would close (the generated-evidence record).
//
// A reduce that returns an effect or a continuation is driving a process, a
// request in flight or a game's next move, and what it stores tracks that
// process. Only a first visit requesting pure seed draws before writing
// can replay the same inputs in both histories. Other processes are not
// compared. Nor is one
// compared in which the reduce does not come to rest: drawn rows reach states
// a game never does, and termination is the handler run's to hold. `compared`
// counts the histories that were.
//
// A named read is filtered by its `col=eq.value` clauses, a `{name}` in the
// value bound as the region's own filter binds it or to one fixed parameter;
// any other operator is not applied, so such a read sees its table whole.

import fc from "npm:fast-check@4.11.0";
import { parseMutationWrites, parseReadSpec } from "./interpreter/fragment.js";
import { attrMap } from "./interpreter/lint.ts";
import { buildEndowments, ensureSes, evaluateCaged, SAFE_ENDOWMENTS } from "./interpreter/jessie.js";
import { fuelMeter, instrument } from "./instrument.ts";

type Row = Record<string, unknown>;
type World = Record<string, Row[]>;

/** One declared fold as a screen seats it. */
export type MutationSeat = {
  handler: string;
  table: string;
  /** Declared outputs other than the region's own table; null where the seat declares none. */
  outputs: string[] | null;
  /** The region's `col=eq.value` clauses: every row it reads agrees on them. */
  pinned: Record<string, string>;
  /** `data-reads`, each a whole table under its own name. */
  reads: string[];
  /** `data-read-<name>`, each its table's rows under the name, by its `col=eq.value` clauses. */
  named: Record<string, { table: string; where: Record<string, string> }>;
};
export type MutationRun = { path: string; role: "fold"; table: string; runs: number; compared: number; maxFuel: number; error?: string };

const TAG = /<([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const said = (err: unknown) => err instanceof Error ? err.message : String(err);
const record = (v: unknown): v is Row => v !== null && typeof v === "object" && !Array.isArray(v);

const equalities = (filter: string | undefined) =>
  Object.fromEntries((filter ?? "").split("&").map((clause) => /^([a-z_][a-z0-9_]*)=eq\.(.*)$/.exec(clause)).filter((m) => m !== null).map((m) => [m[1], m[2]]));

export function mutationSeats(html: string): MutationSeat[] {
  const seats: MutationSeat[] = [];
  for (const [, , attrText] of html.matchAll(TAG)) {
    const attrs = attrMap(attrText);
    const handler = attrs.get("data-on-mutation"), table = attrs.get("data-live");
    if (handler === undefined || table === undefined) continue;
    const outputs = parseMutationWrites(attrs.get("data-mutation-writes")) as string[] | null;
    seats.push({
      handler,
      table,
      outputs: outputs === null ? null : outputs.filter((name) => name !== table),
      pinned: equalities(attrs.get("data-filter")),
      reads: (attrs.get("data-reads") ?? "").split(",").map((t) => t.trim()).filter(Boolean),
      named: Object.fromEntries([...attrs].filter(([name]) => name.startsWith("data-read-")).map(([name, value]) => {
        const read = parseReadSpec(value);
        return [name.slice("data-read-".length), { table: read.table, where: equalities(read.filter) }];
      })),
    });
  }
  return seats;
}

/** A reduce's updates over a world, as the store applies them. */
export function applied(world: World, ownTable: string, value: unknown): World {
  const after = structuredClone(world);
  if (!record(value) || !Array.isArray(value.updates)) return after;
  for (const update of value.updates) {
    if (!record(update) || typeof update.op !== "string") continue;
    const list = after[typeof update.entity === "string" ? update.entity : ownTable] ??= [];
    const at = list.findIndex((row) => row.id === update.id);
    const row = record(update.row) ? update.row : {};
    if (update.op === "delete") {
      if (at !== -1) list.splice(at, 1);
    } else if (update.op === "patch") {
      if (at !== -1) list[at] = { ...list[at], ...row };
    } else if (update.op === "put") {
      const next = { ...(at === -1 ? (record(update.absent) ? update.absent : {}) : list[at]), ...row, ...(update.id === undefined ? {} : { id: update.id }) };
      if (at === -1) list.push(next);
      else list[at] = next;
    } else if (update.op === "insert") {
      list.push({ ...row, ...(update.id === undefined ? {} : { id: update.id }) });
    }
  }
  return after;
}

type Write = { op: "insert"; row: Row } | { op: "patch"; at: number; row: Row } | { op: "delete"; at: number };
type Options = { numRuns: number; fuelLimit: number; seed: number };
type RowsOf = (table: string) => fc.Arbitrary<Row> | undefined;

const ROUNDS = 8;
const PLACE = /\{([a-zA-Z_][a-zA-Z0-9_.]*)\}/g;

/** The reduce in its cage, and one call of it over a world. */
async function seated(source: string, seat: MutationSeat, options: Options, endowments: string[]) {
  const meter = fuelMeter(options.fuelLimit);
  await ensureSes();
  const granted = [...new Set(endowments)];
  const undeclared = Object.fromEntries(
    Object.keys(SAFE_ENDOWMENTS).filter((name) => !granted.includes(name)).map((name) => [name, `handler: ${name} is not endowed; declare it among the module's endowments`]),
  );
  const target = await evaluateCaged(instrument(source), { ...buildEndowments(granted), ...meter.endowments }, undeclared) as (input: unknown) => unknown;
  let maxFuel = 0, drove = false;
  // What each `{name}` stands for: the region's filter binds a name to the
  // value it pins a column to, and any other is one fixed parameter.
  const bind = (pins: Row) => {
    const bound: Record<string, string> = {};
    for (const [col, value] of Object.entries(seat.pinned)) {
      const whole = /^\{([a-zA-Z_][a-zA-Z0-9_.]*)\}$/.exec(value);
      if (whole) bound[whole[1]] = String(pins[col]);
    }
    const said = (template: string) => template.replace(PLACE, (_, name) => bound[name] ??= `param-${name}`);
    const named = Object.entries(seat.named).map(([name, read]) => ({ name, table: read.table, where: Object.entries(read.where).map(([col, value]) => [col, said(value)]) }));
    return { bound, named };
  };
  const invoke = (world: World, binding: ReturnType<typeof bind>, event: Row) => {
    meter.reset();
    const context = {
      items: world[seat.table],
      rows: {
        ...Object.fromEntries(seat.reads.map((t) => [t, world[t] ?? []])),
        ...Object.fromEntries(binding.named.map((read) => [read.name, (world[read.table] ?? []).filter((row) => read.where.every(([col, value]) => String(row[col]) === value))])),
      },
      params: binding.bound,
      timeZone: "UTC",
    };
    try {
      return target({ context: structuredClone(context), event });
    } finally {
      maxFuel = Math.max(maxFuel, meter.consumed());
    }
  };
  let draws: number[] | undefined;
  const call = (world: World, binding: ReturnType<typeof bind>, visit: boolean, initial = false) => {
    let value = invoke(world, binding, { type: "mutation", visit });
    for (let i = 0; record(value); i++) {
      if (Array.isArray(value.effects) && value.effects.length > 0) {
        drove = true;
        break;
      }
      const next = value.then;
      if (next == null) break;
      if (!initial || i >= ROUNDS || !record(next) || next.seed !== true ||
          typeof next.type !== "string" || !next.type || next.type.startsWith("intent:") ||
          Object.keys(next).some((k) => !["type", "seed", "with"].includes(k)) ||
          !Array.isArray(value.updates) || value.updates.length !== 0) {
        drove = true;
        break;
      }
      draws ??= fc.sample(fc.integer({ min: 0, max: 0xffffffff }), { seed: options.seed, numRuns: ROUNDS });
      value = invoke(world, binding, { type: next.type, seed: draws[i], ...(next.with === undefined ? {} : { with: next.with }) });
    }
    return value;
  };
  return { bind, call, maxFuel: () => maxFuel, drove: () => drove, rest: () => { drove = false; } };
}

/** The rows one region could hold together: its pinned columns agree, and a literal pin is the literal. */
const pinsOf = (seat: MutationSeat, own: fc.Arbitrary<Row>) =>
  own.map((row) => Object.fromEntries(Object.entries(seat.pinned).map(([col, value]) => [col, value.includes("{") ? row[col] : value])));

export const tablesRead = (seat: MutationSeat) => [...new Set([...seat.reads, ...Object.values(seat.named).map((read) => read.table)])];

export async function exerciseMutation(
  path: string,
  source: string,
  seat: MutationSeat,
  rowsOf: RowsOf,
  options: Options,
  endowments: string[] = [],
  accumulators: string[] = [],
): Promise<MutationRun> {
  let fuel = () => 0, compared = 0;
  const done = (error?: string): MutationRun => ({ path, role: "fold", table: seat.table, runs: options.numRuns, compared, maxFuel: fuel(), ...(error === undefined ? {} : { error }) });

  const outputs = seat.outputs ?? [];
  const own = rowsOf(seat.table);
  const others = tablesRead(seat).filter((t) => t !== seat.table && !outputs.includes(t) && !accumulators.includes(t));
  const missing = [seat.table, ...others, ...outputs].find((t) => rowsOf(t) === undefined);
  if (own === undefined || missing !== undefined) return done(`the fold's seat names "${missing}", which the emitted schema does not declare`);

  let reduce: Awaited<ReturnType<typeof seated>>;
  try {
    reduce = await seated(source, seat, options, endowments);
  } catch (err) {
    return done(said(err));
  }
  fuel = reduce.maxFuel;

  const RESTLESS = Symbol("restless");
  const settle = (world: World, binding: ReturnType<typeof reduce.bind>, initial = false): World => {
    let now = world;
    for (let round = 0; round < ROUNDS; round++) {
      const next = applied(now, seat.table, reduce.call(now, binding, round === 0, initial && round === 0));
      if (JSON.stringify(next) === JSON.stringify(now)) return now;
      now = next;
    }
    throw RESTLESS;
  };
  const held = (world: World, compared: string[]) =>
    JSON.stringify(Object.fromEntries(compared.map((t) => [t, [...(world[t] ?? [])].sort((a, b) => String(a.id).localeCompare(String(b.id)))])));

  const drawn = fc.record({
    pins: pinsOf(seat, own),
    first: fc.array(own, { maxLength: 3 }),
    world: fc.record(Object.fromEntries(others.map((t) => [t, fc.array(rowsOf(t)!, { maxLength: 3 })]))),
    writes: fc.array(
      fc.oneof(
        fc.record({ op: fc.constant("insert" as const), row: own }),
        fc.record({ op: fc.constant("patch" as const), at: fc.nat(), row: own }),
        fc.record({ op: fc.constant("delete" as const), at: fc.nat() }),
      ),
      { minLength: 1, maxLength: 4 },
    ),
  });

  const details = fc.check(
    fc.property(drawn, (sample) => {
      try {
        return both(sample);
      } catch (err) {
        if (err === RESTLESS) return true;
        throw err;
      }
    }),
    { numRuns: options.numRuns, seed: options.seed },
  );
  function both({ pins, first, world, writes }: { pins: Row; first: Row[]; world: World; writes: unknown[] }): boolean {
      const binding = reduce.bind(pins);
      reduce.rest();
      const empty = Object.fromEntries([...outputs, ...accumulators].map((t) => [t, [] as Row[]]));
      let rows: Row[] = first.map((row, i) => ({ ...row, ...pins, id: `row-${i}` })), minted = rows.length;
      let stepwise = settle({ ...world, ...empty, [seat.table]: rows }, binding, true);
      for (const write of writes as Write[]) {
        if (write.op === "insert") rows = [...rows, { ...write.row, ...pins, id: `row-${minted++}` }];
        else if (rows.length === 0) continue;
        else if (write.op === "delete") rows = rows.filter((_, i) => i !== write.at % rows.length);
        else rows = rows.map((row, i) => i === write.at % rows.length ? { ...write.row, ...pins, id: row.id } : row);
        stepwise = settle({ ...stepwise, [seat.table]: rows }, binding);
      }
      const atOnce = settle({ ...world, ...empty, [seat.table]: rows }, binding, true);
      if (reduce.drove()) return true;
      compared++;
      for (const t of accumulators) {
        for (const claimed of atOnce[t] ?? []) {
          const kept = (stepwise[t] ?? []).find((row) => row.id === claimed.id);
          if (kept !== undefined && JSON.stringify(kept) !== JSON.stringify(claimed)) {
            throw new Error(`the fold's ${t} depends on how its rows arrived: from the rows at once it writes ${JSON.stringify(claimed)}, and written one change at a time ${t} holds ${JSON.stringify(kept)}`);
          }
        }
      }
      if (held(stepwise, accumulators) !== held(atOnce, accumulators)) return true;
      if (held(stepwise, outputs) !== held(atOnce, outputs)) {
        throw new Error(`the fold's outputs depend on how its rows arrived: written one change at a time they are ${held(stepwise, outputs)}, and from the same rows at once ${held(atOnce, outputs)}`);
      }
      return true;
  }
  if (!details.failed) return done();
  const [sample] = details.counterexample ?? [];
  return done([said(details.errorInstance), `  on ${JSON.stringify(sample)}`].join("\n"));
}

/**
 * The tables a seat's reduce writes beside its region's own, over drawn
 * worlds. A reduce that throws writes nothing here: what it says is the
 * handler run's finding.
 */
export async function writesElsewhere(
  source: string,
  seat: MutationSeat,
  rowsOf: RowsOf,
  options: Options,
  endowments: string[] = [],
): Promise<string[]> {
  const own = rowsOf(seat.table);
  const tables = tablesRead(seat).filter((t) => t !== seat.table && rowsOf(t) !== undefined);
  if (own === undefined) return [];
  const reduce = await seated(source, seat, options, endowments);
  const written = new Set<string>();
  const drawn = fc.record({
    pins: pinsOf(seat, own),
    rows: fc.array(own, { maxLength: 3 }),
    world: fc.record(Object.fromEntries(tables.map((t) => [t, fc.array(rowsOf(t)!, { maxLength: 3 })]))),
  });
  for (const { pins, rows, world } of fc.sample(drawn, { numRuns: options.numRuns, seed: options.seed })) {
    let value: unknown;
    try {
      value = reduce.call({ ...world, [seat.table]: rows.map((row, i) => ({ ...row, ...pins, id: `row-${i}` })) }, reduce.bind(pins), true);
    } catch {
      continue;
    }
    if (!record(value) || !Array.isArray(value.updates)) continue;
    for (const update of value.updates) {
      if (record(update) && typeof update.entity === "string" && update.entity !== seat.table) written.add(update.entity);
    }
  }
  return [...written].sort();
}
