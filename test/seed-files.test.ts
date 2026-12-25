import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { expect } from "@test/harness"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { emitNativeHostRuntimeJs } from "../runtime/reconciler.ts"

const schema = {
  notes: {
    durability: "tab",
    fields: [
      { name: "id", type: "string", pk: true, required: true },
      { name: "title", type: "string", required: true },
    ],
  },
}

async function withMockEnv(
  handler: (input: string | URL | Request) => Promise<Response> | Response,
  fn: () => Promise<void>,
) {
  const prevFetch = globalThis.fetch
  const hadStorage = Object.prototype.hasOwnProperty.call(globalThis, "localStorage")
  const kv = new Map<string, string>()
  if (!hadStorage) {
    ;(globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => kv.get(k) ?? null,
      setItem: (k: string, v: string) => void kv.set(k, v),
      removeItem: (k: string) => void kv.delete(k),
    }
  }
  globalThis.fetch = ((input: string | URL | Request) => Promise.resolve(handler(input))) as typeof fetch
  try {
    await fn()
  } finally {
    globalThis.fetch = prevFetch
    if (!hadStorage) delete (globalThis as Record<string, unknown>).localStorage
  }
}

Deno.test({ name: "renderer seeds retain the door path even with a document", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const door = "http://localhost:3500/v1.0/invoke/caddy/method"
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document")
  const { parseHTML } = await import("linkedom")
  const { document } = parseHTML(`<html><head><base href="${door}/"></head><body></body></html>`)
  Object.defineProperty(globalThis, "document", { value: document, configurable: true })
  try {
    await withMockEnv(
      (input) => {
        expect(String(input)).toEqual(`${door}/shell/seed/notes.jsonl`)
        return new Response('{"id":"n1","title":"first"}\n')
      },
      async () => {
        const store = createStore(door, {
          app: "seed-files-test", carriers: FIXTURE_CARRIERS, schema,
          local: { notes: "tab" }, tables: [], keepReads: false,
          seedFiles: { notes: "/shell/seed/notes.jsonl" },
        })
        try {
          expect((await store.query("notes", "id.asc", {})).length).toEqual(1)
        } finally {
          await store.close()
        }
      },
    )
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous)
    else Reflect.deleteProperty(globalThis, "document")
  }
} })

Deno.test({ name: "seed(table) lazily fetches JSONL from cfg.seedFiles and populates local collection", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const requested: string[] = []
  await withMockEnv(
    (input) => {
      const url = String(input)
      requested.push(url)
      if (url === "https://app.test/shell/seed/notes.jsonl") {
        return new Response('{"id":"n1","title":"first"}\n{"id":"n2","title":"second"}\n', { status: 200 })
      }
      return new Response("not found", { status: 404 })
    },
    async () => {
      const store = createStore("https://app.test", {
        app: "seed-files-test",
        carriers: FIXTURE_CARRIERS,
        schema,
        local: { notes: "tab" },
        tables: [],
        seedFiles: { notes: "/shell/seed/notes.jsonl" },
      })
      try {
        const rows = await store.query("notes", "id.asc", {})
        expect(requested).toEqual(["https://app.test/shell/seed/notes.jsonl"])
        expect(rows.map((r: Record<string, unknown>) => ({ id: r.id, title: r.title }))).toEqual([
          { id: "n1", title: "first" },
          { id: "n2", title: "second" },
        ])
      } finally {
        await store.close()
      }
    },
  )
} })

Deno.test({ name: "seed(table) fails loudly when fetching cfg.seedFiles[table] returns HTTP error", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  await withMockEnv(
    () => new Response("missing", { status: 500 }),
    async () => {
      const store = createStore("https://app.test", {
        app: "seed-files-error-test",
        carriers: FIXTURE_CARRIERS,
        schema,
        local: { notes: "tab" },
        tables: [],
        seedFiles: { notes: "/shell/seed/notes.jsonl" },
      })
      try {
        let caught: Error | undefined
        try {
          await store.query("notes", null, {})
        } catch (err) {
          caught = err as Error
        }
        expect(caught?.message).toMatch(/seed notes: fetch https:\/\/app\.test\/shell\/seed\/notes\.jsonl failed with HTTP 500/)
      } finally {
        await store.close()
      }
    },
  )
} })

Deno.test("emitNativeHostRuntimeJs populates mecha_shape_row from shell.seedFiles JSONL and fails loudly if missing", () => {
  const keys = ["__omnishellOrigin", "__omnishellStorage", "__readBundledScreenDivKit"]
  const saved = keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const)
  const runWithCache = (cacheRows: Array<[string, string]>) => {
    const db = new DatabaseSync(":memory:")
    try {
      db.exec("CREATE TABLE omnishell_http_cache (cache_name TEXT, pathname TEXT, body TEXT);")
      const insert = db.prepare("INSERT INTO omnishell_http_cache (cache_name, pathname, body) VALUES (?, ?, ?);")
      for (const [pathname, body] of cacheRows) insert.run("pronto-addressed-v1", pathname, body)
      Object.assign(globalThis, {
        __omnishellOrigin: "https://app.test",
        __omnishellStorage: {
          sql: {
            query: (sqlText: string, params: SQLInputValue[] = []) => db.prepare(sqlText).all(...params),
            exec: (sqlText: string, params: SQLInputValue[] = []) => void db.prepare(sqlText).run(...params),
          },
        },
        __readBundledScreenDivKit: () => JSON.stringify({ card: { log_id: "home", states: [{ div: { type: "text", text: "ok" } }] } }),
      })
      new Function(emitNativeHostRuntimeJs())()
      return db.prepare("SELECT row_key, row_json FROM mecha_shape_row WHERE shape_id = 'notes' ORDER BY row_key").all() as Array<{ row_key: string; row_json: string }>
    } finally {
      db.close()
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  }

  const shellJson = JSON.stringify({
    routes: [{ path: "/", screen: "home", files: {} }],
    schema: { notes: { durability: "device", fields: [{ name: "id", type: "text", pk: true }] } },
    seedFiles: { notes: "/shell/seed/notes.jsonl" },
  })
  const seeded = runWithCache([
    ["/shell/shell.json", shellJson],
    ["/shell/seed/notes.jsonl", '{"id":"n1","title":"native"}\n'],
  ])
  expect(seeded.map((r) => [r.row_key, JSON.parse(r.row_json).title])).toEqual([["n1", "native"]])

  expect(() => runWithCache([["/shell/shell.json", shellJson]])).toThrow("Missing seed in cache: /shell/seed/notes.jsonl")
})

function withServiceWorker(controller: unknown, fn: (sw: EventTarget) => Promise<void>) {
  const nav = globalThis.navigator as unknown as Record<string, unknown>
  const prev = Object.getOwnPropertyDescriptor(nav, "serviceWorker")
  const sw = Object.assign(new EventTarget(), { controller })
  Object.defineProperty(nav, "serviceWorker", { value: sw, configurable: true })
  return fn(sw).finally(() => {
    if (prev) Object.defineProperty(nav, "serviceWorker", prev)
    else delete nav.serviceWorker
  })
}

Deno.test({ name: "seed(table) skips fetching cfg.seedFiles when collection already holds rows", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const requested: string[] = []
  await withMockEnv(
    (input) => {
      requested.push(String(input))
      return new Response('{"id":"n1","title":"fetched"}\n', { status: 200 })
    },
    async () => {
      const store = createStore("https://app.test", {
        app: "seed-files-restored-skip-test",
        carriers: FIXTURE_CARRIERS,
        keepReads: false,
        schema,
        local: { notes: "tab" },
        tables: [],
        seedFiles: { notes: "/shell/seed/notes.jsonl" },
      })
      try {
        store.restoreTabs({ notes: { schema: schema.notes, rows: [{ id: "n0", title: "restored" }] } })
        const rows = await store.query("notes", "id.asc", {})
        expect(requested).toEqual([])
        expect(rows.map((r: Record<string, unknown>) => ({ id: r.id, title: r.title }))).toEqual([
          { id: "n0", title: "restored" },
        ])
      } finally {
        await store.close()
      }
    },
  )
} })

Deno.test({ name: "createStore warms cfg.seedFiles at boot when SW controls the page, and refetches on controllerchange otherwise", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const requested: string[] = []
  await withMockEnv(
    (input) => {
      requested.push(String(input))
      return new Response('{"id":"n1","title":"warmed"}\n', { status: 200 })
    },
    async () => {
      await withServiceWorker({}, async () => {
        const store = createStore("https://app.test", {
          app: "seed-files-warm-controlled",
          carriers: FIXTURE_CARRIERS,
          schema,
          local: { notes: "tab" },
          tables: [],
          seedFiles: { notes: "/shell/seed/notes.jsonl" },
        })
        try {
          await new Promise((r) => setTimeout(r, 0))
          expect(requested).toEqual(["https://app.test/shell/seed/notes.jsonl"])
        } finally {
          await store.close()
        }
      })

      requested.length = 0
      await withServiceWorker(null, async (sw) => {
        const store = createStore("https://app.test", {
          app: "seed-files-warm-uncontrolled",
          carriers: FIXTURE_CARRIERS,
          schema,
          local: { notes: "tab" },
          tables: [],
          seedFiles: { notes: "/shell/seed/notes.jsonl" },
        })
        try {
          await new Promise((r) => setTimeout(r, 0))
          expect(requested).toEqual([])
          sw.dispatchEvent(new Event("controllerchange"))
          await new Promise((r) => setTimeout(r, 0))
          expect(requested).toEqual(["https://app.test/shell/seed/notes.jsonl"])
        } finally {
          await store.close()
        }
      })
    },
  )
} })
