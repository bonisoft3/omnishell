// Deno smoke: a `tab` collection's declared rows are there before anyone
// writes one, and a row the reader deletes does not come back.
//
// The deletion half is the one worth guarding: seeding "when the collection is
// empty" would resurrect a list the reader emptied on purpose, and seeding
// "insert whatever id is missing" would resurrect every deleted row on every
// read.

import { FIXTURE_CARRIERS } from "./fixture-types.js";
import { bindDocumentPreferences } from "./chrome.js";
import { assert, until, withBrowser } from "./smoke-browser.js";

const PALETTE = {
  local: { command: "tab" },
  seed: [
    { id: "new-note", label: "New note", position: 1 },
    { id: "search", label: "Search", position: 2 },
    { id: "sign-out", label: "Sign out", position: 3 },
  ],
};

const config = () => ({ local: PALETTE.local, seed: { command: PALETTE.seed } });

Deno.test({
  name: "a tab collection holds its declared rows on the first read",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const store = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      const rows = await store.query("command", "position.asc", {});
      assert(rows.length === 3, `three seeded rows, got ${rows.length}`);
      assert(
        rows.map((r) => r.label).join("|") === "New note|Search|Sign out",
        `the region's order is the region's, over rows that are simply there: ${JSON.stringify(rows)}`,
      );
    });
  },
});

Deno.test({
  name: "a filter reads seeded rows like any other rows",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const store = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      const rows = await store.query("command", null, { filter: "id=eq.search" });
      assert(rows.length === 1 && rows[0].label === "Search", `one row by id, got ${JSON.stringify(rows)}`);
    });
  },
});

Deno.test({
  name: "a deleted seed row stays deleted for the life of the store",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const store = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      await store.query("command", null, {});
      await store.drop("command", ["search"]);
      const after = await store.query("command", "position.asc", {});
      assert(after.length === 2, `the deleted row is gone, got ${after.length}`);
      assert(!after.some((r) => r.id === "search"), "and no read re-seeds it");
    });
  },
});

Deno.test({
  name: "a new store seeds again — the store's life is the whole ledger",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const first = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      await first.query("command", null, {});
      await first.drop("command", ["search"]);
      const next = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      const rows = await next.query("command", null, {});
      assert(rows.length === 3, `a tab collection is born empty and reseeds, got ${rows.length}`);
    });
  },
});

Deno.test({
  name: "tab recovery replaces bootstrap rows before the first read",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const first = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      await first.query("command", null, {});
      await first.drop("command", ["search"]);
      const snapshot = await first.tabSnapshot();
      const next = await createStore("", { ...config(), carriers: FIXTURE_CARRIERS });
      next.restoreTabs(snapshot);
      const rows = await next.query("command", null, {});
      assert(rows.length === 2, `recovery restores the deletion without duplicate seeds: ${JSON.stringify(rows)}`);
      assert(!rows.some((row) => row.id === "search"), "the removed row stays removed");
    });
  },
});

Deno.test({
  name: "a seed row with no key is a program error, not a row the store invents one for",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async (createStore) => {
      const store = await createStore("", { carriers: FIXTURE_CARRIERS,
        local: { command: "tab" },
        seed: { command: [{ label: "New note" }] },
      });
      let threw = null;
      try {
        await store.query("command", null, {});
      } catch (err) {
        threw = err;
      }
      assert(threw !== null, "the read refuses rather than minting a key the program did not name");
      assert(String(threw.message).includes("id"), `the message names the missing key: ${threw?.message}`);
    });
  },
});

Deno.test({
  name: "document preferences follow restored tab snapshots and release the previous store",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async createStore => {
      const cfg = {local: {settings: "tab"}, seed: {settings: [{id: "main", view: "list"}]}, carriers: FIXTURE_CARRIERS};
      const prefs = {"data-view": {table: "settings", id: "main", field: "view", values: ["list", "grid"]}};
      const attrs = new Map([["data-view", "before-mount"]]);
      const root = {
        getAttribute: key => attrs.get(key) ?? null,
        setAttribute: (key, value) => attrs.set(key, value),
        removeAttribute: key => attrs.delete(key),
      };
      const first = await createStore("", cfg);
      const release = await bindDocumentPreferences(root, first, prefs);
      assert(attrs.get("data-view") === "list", "first mount reads the seed");
      await first.patch("settings", [{key: "main", changes: {view: "grid"}}]);
      await until(() => attrs.get("data-view") === "grid", "document reflects the edit");
      const snapshot = await first.tabSnapshot();
      await first.patch("settings", [{key: "main", changes: {view: "list"}}]);
      await until(() => attrs.get("data-view") === "list", "document reflects the later edit");
      release();
      assert(attrs.get("data-view") === "before-mount", "release restores the original document attribute");
      await first.close();

      const restored = await createStore("", cfg);
      restored.restoreTabs(snapshot);
      const finish = await bindDocumentPreferences(root, restored, prefs);
      assert(attrs.get("data-view") === "grid", "document starts from the restored snapshot");
      finish();
      await restored.close();
    });
  },
});
