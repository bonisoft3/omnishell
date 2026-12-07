import { expect } from "@test/harness";
import { createTime } from "../interpreter/time.js";

Deno.test("manual time exposes deadlines without executing their future successors", () => {
  const { time, clock } = createTime({ manual: true, epoch: 1000 });
  const seen: number[] = [];
  time.after(400, () => {
    seen.push(time.now());
    time.after(1200, () => seen.push(time.now()), { kind: "tracking" });
  }, { kind: "quote" });
  expect(clock.due()).toEqual([{ in: 400, label: { kind: "quote" } }]);
  clock.advance(399);
  expect(seen).toEqual([]);
  clock.advance(1);
  expect(seen).toEqual([1400]);
  expect(clock.due()).toEqual([{ in: 1200, label: { kind: "tracking" } }]);
  clock.advance(1200);
  clock.advance(0);
  expect(seen).toEqual([1400, 2600]);
  clock.reset();
  expect(time.now()).toBe(1000);
});

Deno.test("manual time honors cancellation during delivery and refuses invalid time", () => {
  const { time, clock } = createTime({ manual: true, epoch: 0 });
  let cancel = () => {};
  let fired = false;
  time.after(1, () => cancel(), { kind: "cancel" });
  cancel = time.after(1, () => { fired = true; }, { kind: "cancelled" });
  expect(() => clock.reset()).toThrow();
  for (const invalid of [-1, NaN, Infinity]) {
    expect(() => clock.advance(invalid)).toThrow();
    expect(() => time.after(invalid, () => {}, { kind: "invalid" })).toThrow();
  }
  expect(() => time.after(1, () => {})).toThrow();
  clock.advance(1);
  expect(fired).toBe(false);
  expect(clock.due()).toEqual([]);
});
