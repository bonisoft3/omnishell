import { createStore } from "../interpreter/data-sync.js";
import type { FakeDataSync, Call } from "./data-sync-fake.ts";
import type { Row } from "./screen-harness.ts";

export async function productionStore(config: Record<string, unknown>, tables: Record<string, Row[]>): Promise<FakeDataSync & { close(): Promise<void> }> {
  const core = createStore("", { types: config.types, carriers: config.carriers, schema: config.schema, keys: config.keys, uniques: config.uniques,
    interactions: config.interactions, seed: tables, local: Object.fromEntries(Object.keys(tables).map(table => [table, "tab"])) });
  const calls: Call[] = [];
  let version = 0, pending = 0;
  const mutate = (name: string) => async (table: string, ...args: unknown[]) => {
    pending++;
    try { calls.push({ op: name, table }); await (core as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[name](table, ...args); version++; }
    finally { pending--; }
  };
  const store = {
    ...core, calls,
    get version() { return version; }, get pendingWakes() { return pending; },
    rows: (table: string) => { const rows = core.answer(table); if (rows === undefined) throw new Error(`production fixture ${table} is not prepared`); return rows; },
    subscribe: (table: string, fn: (changes?: unknown) => void, opts = {}) => core.subscribe(table, (changes: unknown) => { version++; fn(changes); }, opts),
    ...Object.fromEntries(["add", "write", "patch", "drop", "dropWhere", "upsertBy"].map(name => [name, mutate(name)])),
  } as unknown as FakeDataSync & { close(): Promise<void> };
  const key = (table: string) => (config.keys as Record<string, string> | undefined)?.[table] ?? "id";
  store.create = (table, row) => store.add(table, [row]);
  store.upsert = (table, row) => store.upsertBy(table, row);
  store.update = (table, id, changes) => store.patch(table, [{ key: String(id), changes }]);
  store.put = (table, row) => store.write(table, [{ key: String(row[key(table)]), row }]);
  store.remove = (table, id) => store.drop(table, [String(id)]);
  store.removeWhere = (table, filter) => store.dropWhere(table, filter);
  try { await Promise.all(Object.keys(tables).map(table => core.query(table))); }
  catch (error) { await core.close(); throw error; }
  return store;
}
