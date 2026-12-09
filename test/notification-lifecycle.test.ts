import assert from "node:assert/strict";
import "@test/harness";
import { createStore } from "../interpreter/data-sync.js";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";

Deno.test({ name: "notification histories keep one pending wake and never revive disposed subscriptions", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const events = ["write", "flush", "scheduled", "stop"];
  for (let code = 0; code < events.length ** 3; code++) {
    let value = code;
    const history = Array.from({ length: 3 }, () => { const event = events[value % events.length]; value = Math.floor(value / events.length); return event; });
    const queued = new Set<() => void>();
    const store = await createStore("", { carriers: FIXTURE_CARRIERS, local: { note: "tab" }, keys: { note: "id" } }, {
      schedule(fn: () => void) { queued.add(fn); return () => queued.delete(fn); },
    });
    let calls = 0, disposed = false;
    const stop = store.subscribe("note", () => { assert(!disposed, history.join(",")); calls++; }, {});
    await store.query("note", null, {});
    store.flushNotifications();
    let expected = calls, dirty = false, writes = 0;
    for (const event of history) {
      if (event === "write") {
        await store.write("note", [{ key: "one", row: { value: ++writes } }]);
        if (!disposed) dirty = true;
      }
      if (event === "flush" || event === "scheduled") {
        if (dirty && !disposed) expected++;
        dirty = false;
      }
      if (event === "flush") store.flushNotifications();
      if (event === "scheduled") for (const wake of [...queued]) wake();
      if (event === "stop") { stop(); disposed = true; }
      assert.equal(calls, expected, history.join(","));
      assert.equal(queued.size, dirty && !disposed ? 1 : 0, history.join(","));
      if (disposed) assert.equal(queued.size, 0, history.join(","));
    }
    store.flushNotifications();
    if (dirty && !disposed) expected++;
    assert.equal(calls, expected, history.join(","));
    const drained = calls;
    store.flushNotifications();
    assert.equal(calls, drained);
    assert.equal(queued.size, 0);
    stop();
  }
} });

Deno.test({ name: "a notification can dispose another subscription already in the flush snapshot", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const store = await createStore("", { carriers: FIXTURE_CARRIERS, local: { note: "tab" } }, { schedule: () => () => {} });
  let stopSecond = () => {}, secondCalls = 0;
  const stopFirst = store.subscribe("note", () => stopSecond(), {});
  stopSecond = store.subscribe("note", () => secondCalls++, {});
  await store.pose("note", { id: "one", value: 1 });
  store.flushNotifications();
  assert.equal(secondCalls, 0);
  stopFirst(); stopSecond();
} });
