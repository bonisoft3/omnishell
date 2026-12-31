import { createHash } from "node:crypto";

function rank(seed: string, key: string): number {
  return createHash("sha256").update(JSON.stringify([seed, key])).digest().readInt32BE();
}

export function generatedFuel(name: string, value = Deno.env.get(name)): number {
  if (!value || value === "max") return Infinity;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${name} must be a nonnegative integer or max`);
  }
  return Number(value);
}

export function batterySeed(): string {
  return Deno.env.get("BATTERY_SEED") || Deno.env.get("GITHUB_SHA") || "";
}

export function handlerDraws(limit: number, fuel: number, seed: string) {
  return { numRuns: Math.min(limit, 1 + fuel), seed: seed ? rank(seed, "handlers") : 0 };
}

// Only pass optional variations. Mandatory regressions run outside the sample.
export function generatedCases<T>(
  cases: readonly T[], fuel = generatedFuel("OMNISHELL_GENERATED_FUEL"), seed = batterySeed(),
): T[] {
  if (fuel === 0) return [];
  if (fuel >= cases.length) return [...cases];
  const ranked = cases.map((item, i) => ({ i, rank: rank(seed, JSON.stringify(item)) }));
  const selected = new Set(ranked.sort((a, b) => a.rank - b.rank).slice(0, fuel).map(({ i }) => i));
  return cases.filter((_, i) => selected.has(i));
}

// Adjacent windows cover the recording. Anchor the tail at the last tick
// even when the recording length is not a multiple of the window size.
export function rollbackWindows(
  ticks: number, depth: number, fuel = generatedFuel("OMNISHELL_GENERATED_FUEL"), seed = batterySeed(),
) {
  if (!Number.isSafeInteger(depth) || depth < 1 || !Number.isSafeInteger(ticks) || ticks < depth) {
    throw new RangeError("a recording must contain at least one complete rollback window");
  }
  const ends = new Set<number>();
  const optional = [];
  for (let tick = depth; tick <= ticks; tick++) {
    if (tick % depth === 0 || tick === ticks) ends.add(tick);
    else optional.push(tick);
  }
  for (const tick of generatedCases(optional, fuel, seed)) ends.add(tick);
  return ends;
}

// Cover each route at the required widths and the first route at every
// width. Ranking the remainder once makes larger budgets strict supersets.
export function screenMatrix(
  paths: string[], widths: number[], required: number[],
  fuel = generatedFuel("SCREEN_GENERATED_FUEL"), seed = batterySeed(),
) {
  const selected = paths.map(() => new Set<number>());
  const keepAll = !required.some((w) => widths.includes(w));
  const optional: { row: number; path: string; width: number }[] = [];
  for (const [row, path] of paths.entries()) {
    for (const width of widths) {
      if (!row || keepAll || required.includes(width)) {
        selected[row].add(width);
      } else {
        optional.push({ row, path, width });
      }
    }
  }
  for (const { row, width } of generatedCases(optional, fuel, seed)) {
    selected[row].add(width);
  }
  return selected;
}
