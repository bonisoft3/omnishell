import assert from "node:assert/strict";
import { productionStore } from "./production-store.ts";
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js";

Deno.test("production fixture derives component rows from sources instead of UI seed placeholders", async () => {
  const tables = {
    ui: [{ id: "the", phase: "closed", draft: "", active: "a", all: [], enabled: [] }],
    options: [{ id: "a", owner: "the", label: "Alpha", disabled: false, order: 0 }],
    output: [{ id: "the", choice: "a" }], candidates: [],
  };
  const store = await productionStore({ carriers: FIXTURE_CARRIERS, interactions: { picker: {
    kind: "combobox", state: { table: "ui", id: "the" }, options: { table: "options" },
    output: { table: "output", id: "the", field: "choice" }, optionPrefix: "option-", views: { options: "candidates" },
  } } }, tables);
  try {
    assert.equal(store.rows("ui")[0].choice, "Alpha");
    let changes = 0;
    const stop = store.subscribe("ui", () => { changes++; });
    await store.update("options", "a", { label: "Renamed" });
    assert.equal(store.rows("ui")[0].choice, "Renamed");
    await store.remove("options", "a");
    assert.deepEqual(store.rows("ui")[0].enabled, []);
    assert.ok(changes > 0);
    assert.ok(store.version > 0);
    assert.equal(store.pendingWakes, 0);
    await assert.rejects(store.update("ui", "the", { all: [] }), /read-only/);
    stop();
  } finally { await store.close(); }
});
