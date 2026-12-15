import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { rows } from "./fixture.js";
import { createTableSession } from "./table.js";

const run = (session, command) => {
  const next = session.proposal(command);
  session.commit(next);
  return next;
};

test("a proposal is inert until the application commits it", () => {
  const session = createTableSession(rows(2));
  const proposal = session.proposal({ type: "sort", column: "rank" });
  assert.deepEqual(session.view().state.sorting, []);
  assert.deepEqual(proposal.state.sorting, [{ id: "rank", desc: true }]);
  session.commit(proposal);
  assert.deepEqual(session.view().state.sorting, [{ id: "rank", desc: true }]);
  assert.equal(session.view().sort.rank, "desc");
});

test("standard Table commands drive sorting, filtering, selection, and bounded pagination", () => {
  const session = createTableSession(rows(), { pageSize: 5 });
  for (let page = 0; page < 8; page++) run(session, { type: "nextPage" });
  assert.equal(session.view().pageCount, 9);
  assert.deepEqual(session.view().rows.map(row => row.id), ["row-41"]);
  assert.equal(session.view().canNextPage, false);
  run(session, { type: "previousPage" });
  assert.deepEqual(session.view().rows.map(row => row.id), ["row-36", "row-37", "row-38", "row-39", "row-40"]);
  run(session, { type: "sort", column: "rank" });
  assert.equal(session.view().sort.rank, "desc");
  run(session, { type: "filter", column: "name", value: "Item 41" });
  assert.equal(session.view().state.pagination.pageIndex, 0);
  assert.deepEqual(session.view().rows.map(row => row.id), ["row-41"]);
  run(session, { type: "toggleSelection", id: "row-41" });
  assert.equal(session.view().rows[0].pressed, "true");
  assert.deepEqual(session.view().selectedIds, ["row-41"]);
  run(session, { type: "filter", column: "name", value: "missing" });
  assert.deepEqual(session.view().rows, []);
});

test("source changes preserve stable selected IDs and do not silently prune removed IDs", () => {
  const source = rows(3);
  const session = createTableSession(source);
  run(session, { type: "toggleSelection", id: "row-02" });
  session.updateSource(source.map(row => row.id === "row-02" ? { ...row, name: "Retained identity" } : row));
  assert.deepEqual(session.view().selectedIds, ["row-02"]);
  assert.equal(session.view().rows.find(row => row.id === "row-02").pressed, "true");
  session.updateSource(source.filter(row => row.id !== "row-02"));
  assert.deepEqual(session.view().selectedIds, ["row-02"]);
  assert.equal(session.view().rows.some(row => row.id === "row-02"), false);
});

test("the pinned core runs in SES without DOM or network endowments with an explicit scheduler", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["ses-probe.mjs"], { cwd: import.meta.dirname });
  assert.deepEqual(JSON.parse(stdout), {
    first: "a",
    ambient: ["undefined", "undefined", "undefined"],
  });
});
