// The laws a pipeline's fold answers to, held over rows its source entity
// admits. The terminal reads a fold sink as a partial fold and resumes it over
// the reader's own row (interpreter/data-sync.js, worthOf): it subtracts what
// one row is worth and adds it back, which is sound only where these hold.
//
//   identity   combine(empty(k), a) and combine(a, empty(k)) are a
//   split      folding a list whole is folding two halves and combining them
//   order      the rows' order does not reach the result
//   additive   the projected column is zero at empty and adds under combine
//
// A maximum or a latest-value fold splits and ignores order and is not
// additive: the projection cannot take one reader's row back out of it.

import fc from "npm:fast-check@4.11.0";
import { buildEndowments, ensureSes, evaluateCaged, SAFE_ENDOWMENTS } from "./interpreter/jessie.js";
import { fuelMeter, instrument } from "./instrument.ts";

export type FoldPipeline = { name?: string; fold: string; key: string; from: string; projects: string };
export type FoldRun = { path: string; role: "fold"; table: string; runs: number; maxFuel: number; error?: string };

type Row = Record<string, unknown>;
type Fold = {
  empty: (key: unknown) => Row;
  step: (acc: Row, row: Row) => Row;
  combine: (a: Row, b: Row) => Row;
  result: (acc: Row) => Row;
};

const said = (err: unknown) => err instanceof Error ? err.message : String(err);
const text = (value: unknown) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? `${v}n` : v);

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** A fold source as the compartment takes it: interpreter/jessie.js's fold role. */
const wrapped = (source: string) => `${source.replace(/^[ \t]*export[ \t]+/gm, "")}\nharden({ empty, step, combine, result });`;

export async function exerciseFold(
  pipeline: FoldPipeline,
  source: string,
  rows: fc.Arbitrary<Row>,
  options: { numRuns: number; fuelLimit: number; seed: number },
  endowments: string[] = [],
): Promise<FoldRun> {
  const meter = fuelMeter(options.fuelLimit);
  let maxFuel = 0;
  const done = (error?: string): FoldRun => ({
    path: pipeline.fold,
    role: "fold",
    table: pipeline.from,
    runs: options.numRuns,
    maxFuel,
    ...(error === undefined ? {} : { error }),
  });

  let fold: Fold;
  try {
    await ensureSes();
    const granted = [...new Set(endowments)];
    const undeclared = Object.fromEntries(
      Object.keys(SAFE_ENDOWMENTS).filter((name) => !granted.includes(name)).map((name) => [name, `fold: ${name} is not endowed; declare it among the module's endowments`]),
    );
    fold = await evaluateCaged(instrument(wrapped(source)), { ...buildEndowments(granted), ...meter.endowments }, undeclared) as Fold;
  } catch (err) {
    return done(said(err));
  }

  const { key, projects } = pipeline;
  const over = (k: unknown, list: Row[]) => list.reduce((acc, row) => fold.step(acc, row), fold.empty(k));
  const same = (law: string, left: Row, right: Row) => {
    const l = text(fold.result(left)), r = text(fold.result(right));
    if (l !== r) throw new Error(`${law}: ${l} is not ${r}`);
  };
  const worth = (law: string, acc: Row) => {
    const value = fold.result(acc)[projects];
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${law}: ${projects} is ${text(value)}, not a number`);
    return value;
  };

  const drawn = fc.record({
    left: fc.array(rows, { maxLength: 6 }),
    right: fc.array(rows, { maxLength: 6 }),
    order: fc.array(fc.nat(), { minLength: 12, maxLength: 12 }),
  });
  const details = fc.check(
    fc.property(drawn, ({ left, right, order }) => {
      meter.reset();
      try {
        const k = (left[0] ?? right[0])?.[key] ?? null;
        const keyed = (list: Row[]) => list.map((row) => deepFreeze({ ...structuredClone(row), [key]: k }));
        const xs = keyed(left), ys = keyed(right), all = [...xs, ...ys];
        const a = over(k, xs), b = over(k, ys), whole = over(k, all);

        same("identity: combine(empty, a)", fold.combine(fold.empty(k), a), a);
        same("identity: combine(a, empty)", fold.combine(a, fold.empty(k)), a);
        same("split: a list folded whole, and its halves combined", whole, fold.combine(a, b));
        const shuffled = all.map((row, i) => ({ row, at: order[i] })).sort((p, q) => p.at - q.at).map((entry) => entry.row);
        same("order: the same rows in another order", over(k, shuffled), whole);

        if (worth("additive: empty", fold.empty(k)) !== 0) throw new Error(`additive: empty's ${projects} is ${worth("additive", fold.empty(k))}, not 0`);
        const sum = worth("additive", a) + worth("additive", b), combined = worth("additive", fold.combine(a, b));
        if (combined !== sum) throw new Error(`additive: combine's ${projects} is ${combined}, and its halves' are ${worth("additive", a)} and ${worth("additive", b)}`);
      } finally {
        maxFuel = Math.max(maxFuel, meter.consumed());
      }
      return true;
    }),
    { numRuns: options.numRuns, seed: options.seed },
  );
  if (!details.failed) return done();
  const [sample] = details.counterexample ?? [];
  return done([said(details.errorInstance), `  on ${text(sample)}`].join("\n"));
}
