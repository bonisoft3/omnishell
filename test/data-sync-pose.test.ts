import { expect } from "@test/harness"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

Deno.test({ name: "posing a tab row inserts and updates the collection", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const store = await createStore("", { carriers: FIXTURE_CARRIERS, local: { view: "tab" }, keys: { view: "id" } })
  await store.pose("view", { id: "games", state: "upcoming" })
  expect((await store.query("view", null, {})).map(({ id, state }: { id: string; state: string }) => ({ id, state }))).toEqual([{ id: "games", state: "upcoming" }])
  await store.pose("view", { id: "games", state: "results" })
  expect((await store.query("view", null, {})).map(({ id, state }: { id: string; state: string }) => ({ id, state }))).toEqual([{ id: "games", state: "results" }])
} })
