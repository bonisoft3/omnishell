import { strict as assert } from "node:assert";
import { generatedCases, generatedFuel, handlerDraws, rollbackWindows, screenMatrix } from "./generated-fuel.ts";

Deno.test("a zero exploration budget keeps a draw, max retains the full battery", () => {
  assert.deepEqual(handlerDraws(100, generatedFuel("fuel", "0"), ""), { numRuns: 1, seed: 0 });
  assert.equal(handlerDraws(100, generatedFuel("fuel", "max"), "x").numRuns, 100);
  assert.equal(handlerDraws(100, generatedFuel("fuel", ""), "x").numRuns, 100);
  assert.equal(handlerDraws(100, 7, "x").numRuns, 8);
  assert.equal(handlerDraws(100, 0, "x").seed, handlerDraws(100, 7, "x").seed);
  assert.notEqual(handlerDraws(100, 7, "x").seed, handlerDraws(100, 7, "y").seed);
  for (const invalid of ["-1", "1.2", "MAX", "2e1", " ", "9007199254740992"]) {
    assert.throws(() => generatedFuel("fuel", invalid), /fuel must/);
  }
});

Deno.test("screen budgets preserve routes, widths and the smaller plan", () => {
  const paths = ["/", "/a", "/b", "/c", "/d"];
  const widths = [390, 768, 1366, 1920];
  const plan = (fuel: number, seed = "x") => screenMatrix(paths, widths, [390, 1366], fuel, seed);
  const floor = plan(0);
  assert.deepEqual(floor[0], new Set(widths));
  for (const row of floor.slice(1)) assert.deepEqual(row, new Set([390, 1366]));
  assert.deepEqual(plan(3), plan(3));
  assert.notDeepEqual(plan(3), plan(3, "another"));
  for (let i = 0; i < 8; i++) {
    const next = plan(i + 1);
    assert.equal(next.reduce((count, row) => count + row.size, 0), 13 + i);
    for (const [j, row] of plan(i).entries()) for (const width of row) assert(next[j].has(width));
  }
  assert.deepEqual(plan(Infinity), paths.map(() => new Set(widths)));
  assert.deepEqual(screenMatrix(paths, widths, widths, 0, ""), plan(Infinity));
  assert.deepEqual(screenMatrix([], widths, widths, 0, ""), []);
  const sampled = screenMatrix(paths, widths, [], 3, "x");
  assert.deepEqual(sampled[0], new Set(widths));
  assert.equal(sampled.slice(1).reduce((n, row) => n + row.size, 0), 3);
  assert.deepEqual(screenMatrix(paths, widths, [], Infinity, "x"), plan(Infinity));
});

Deno.test("optional cases retain source order and grow with fuel", () => {
  const candidates = Array.from({ length: 30 }, (_, i) => i);
  const draw = (n: number, seed = "a") => generatedCases(candidates, n, seed);
  assert.deepEqual(draw(0), []);
  assert.deepEqual(draw(Infinity), candidates);
  assert.notDeepEqual(draw(10), draw(10, "b"));
  for (let i = 0; i < candidates.length; i++) {
    const next = draw(i + 1);
    assert.equal(next.length, i + 1);
    const prev = draw(i);
    assert.deepEqual(next.filter((n) => prev.includes(n)), prev);
  }
});

Deno.test("zero fuel compares every frame and max checks every rollback point", () => {
  assert.throws(() => rollbackWindows(7, 8, 0, "a"), RangeError);
  for (const ticks of [8, 9, 16, 23, 65]) {
    const plan = (fuel: number) => rollbackWindows(ticks, 8, fuel, "a");
    const covered = new Set<number>();
    for (const end of plan(0)) for (let i = end - 7; i <= end; i++) covered.add(i);
    assert.deepEqual([...covered], Array.from({ length: ticks }, (_, i) => i + 1));
    assert.equal(plan(0).size, Math.ceil(ticks / 8));
    assert.equal(plan(3).size, Math.min(ticks - 7, plan(0).size + 3));
    assert.deepEqual(plan(Infinity), new Set(Array.from({ length: ticks - 7 }, (_, i) => i + 8)));
  }
});
