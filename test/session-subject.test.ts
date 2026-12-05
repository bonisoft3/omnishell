// A row the session inserts carries the session where the database would
// state it, and a write made before any guest can be minted is queued under
// a provisional subject the guest later takes. Regression: an offline first
// write was lost when the mint's fetch rejected, and a pending row's
// defaulted owner bound blank until it synced.
import { expect } from "@test/harness"
import { createStore } from "../interpreter/data-sync.js"
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"
import { mintGuest } from "../interpreter/signin.js"
import { createSqliteStorageBridge } from "../runtime/swr-cache.ts"

const fields = [
  { name: "id", type: "string", pk: true, required: true },
  { name: "note", type: "string", required: true },
  { name: "who_id", type: "string", required: true, defaulted: true, subject: true },
  { name: "owner_id", type: "string", required: true, defaulted: true },
]

function serverStore() {
  const sent: any[] = []
  const request = async (_url: string, init: RequestInit = {}) => {
    if ((init.method ?? "GET") === "GET") return Response.json([])
    const body = JSON.parse(String(init.body))
    sent.push(body)
    return Response.json(Array.isArray(body) ? body : [body])
  }
  const store = createStore("https://sighting.test", {
    carriers: FIXTURE_CARRIERS,
    schema: { sighting: { durability: "server", fields } },
    access: { sighting: { scope: "private", owner: "owner_id" } },
    tables: [],
  }, { request })
  return { store, sent }
}

const signedIn = (id: string | null) => {
  ;(globalThis as any).__omnishellAuth = { loadSession: () => (id === null ? null : { token: "t", user: { id } }) }
}

Deno.test({ name: "a server table's command leaves its subject to the database", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  signedIn("u1")
  const { store, sent } = serverStore()
  try {
    await store.add("sighting", [{ id: "s1", note: "heron" }])
    await store.write("sighting", [{ key: "s2", row: { note: "egret", who_id: "stated" } }])
    expect(sent[0]).toEqual([{ id: "s1", note: "heron" }])
    expect(sent[1]).toEqual({ id: "s2", note: "egret", who_id: "stated" })
  } finally {
    await store.close()
    delete (globalThis as any).__omnishellAuth
  }
} })

Deno.test({ name: "a server table's command waits for the session itself", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const sent: any[] = []
  localStorage.removeItem("pronto-token")
  localStorage.setItem("pronto-provisional", "11111111-1111-4111-8111-111111111111")
  const store = createStore("https://sighting.test", {
    carriers: FIXTURE_CARRIERS,
    schema: { sighting: { durability: "server", fields } },
    tables: [],
    ensureWriteSession: () => new Promise(() => {}),
    ensureWriteSubject: async () => {},
  }, { request: async (_url: string, init: RequestInit = {}) => { sent.push(init.method ?? "GET"); return Response.json([]) } })
  try {
    const added = store.add("sighting", [{ id: "s1", note: "heron" }]).then(() => "sent")
    expect(await Promise.race([added, new Promise((r) => setTimeout(() => r("waiting"), 200))])).toBe("waiting")
    expect(sent).toEqual([])
  } finally {
    await store.close()
    localStorage.removeItem("pronto-provisional")
  }
} })

Deno.test("a guest's mint waits for the network and is asked again when it is back", async () => {
  const realFetch = globalThis.fetch
  let asked = 0
  globalThis.fetch = (async () => {
    asked++
    if (asked === 1) {
      queueMicrotask(() => dispatchEvent(new Event("online")))
      throw new TypeError("Failed to fetch")
    }
    return Response.json({ token: "tok", user: { id: "u1", guest: true } })
  }) as typeof fetch
  try {
    let waited = 0
    expect(await mintGuest({ auth: { service: "/auth" } }, false, () => waited++)).toEqual({ token: "tok", user: { id: "u1", guest: true } })
    expect(asked).toBe(2)
    expect(waited).toBe(1)
  } finally { globalThis.fetch = realFetch }
})

Deno.test("a guest's mint the service refuses is an error, not a wait", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch
  try {
    let refused: Error | undefined
    try { await mintGuest({ auth: { service: "/auth" } }, false) } catch (err) { refused = err as Error }
    expect(refused?.message).toBe("Guest auth failed with status 503: no")
  } finally { globalThis.fetch = realFetch }
})

Deno.test({ name: "a write made before a guest can be minted is queued provisionally and leaves as the guest's", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const realFetch = globalThis.fetch
  const provisionalId = "11111111-1111-4111-8111-111111111111"
  const guestId = "22222222-2222-4222-8222-222222222222"
  const b64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  const guest = { token: `${b64url({ alg: "HS256" })}.${b64url({ sub: guestId, role: "app_user" })}.sig`, user: { id: guestId, guest: true } }
  const posts: { body: any; auth: string | null }[] = []
  const rows: Record<string, unknown>[] = []
  const waiters: (() => void)[] = []
  let online = false
  let seq = 10
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!online) throw new TypeError("Failed to fetch: offline")
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "https://notes.test")
    if (u.pathname === "/auth/shape") return Response.json({ token: "shape-tok", where: "true", expires_in: 900 })
    if (u.pathname.startsWith("/electric/v1/shape")) {
      const offset = u.searchParams.get("offset")
      const seen = offset && offset.startsWith("0_") ? Number(offset.slice(2)) : -1
      if (u.searchParams.get("live") === "true" && !rows.some((r) => Number(r.txid) > seen)) {
        await new Promise<void>((resolve, reject) => {
          waiters.push(resolve)
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true })
        })
      }
      const unseen = rows.filter((r) => Number(r.txid) > seen)
      return new Response(JSON.stringify([
        ...unseen.map((r) => ({ key: `"public"."note"/"${r.id}"`, value: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])), headers: { operation: "insert", relation: ["public", "note"], txids: [Number(r.txid)] } })),
        { headers: { control: "up-to-date", global_last_seen_lsn: String(seq) } },
      ]), { headers: { "Content-Type": "application/json", "electric-handle": "h-note", "electric-offset": `0_${seq}`, "electric-schema": JSON.stringify({ txid: { type: "int8" }, id: { type: "text" }, body: { type: "text" }, who_id: { type: "text" } }), "electric-cursor": String(seq) } })
    }
    if (u.pathname === "/crud/note") {
      const body = JSON.parse(String(init?.body))
      posts.push({ body, auth: new Headers(init?.headers).get("Authorization") })
      const txid = String(++seq)
      for (const item of Array.isArray(body) ? body : [body]) rows.push({ ...item, txid })
      for (const wake of waiters.splice(0)) wake()
      return new Response(JSON.stringify(rows), { status: 201, headers: { "Content-Type": "application/json", "x-txid": txid } })
    }
    throw new Error(`unexpected ${u.href}`)
  }) as typeof fetch
  localStorage.removeItem("pronto-token")
  localStorage.removeItem("pronto-provisional")
  // The stores a browser keeps the outbox and each shape's snapshot in.
  const tmpDir = await Deno.makeTempDir({ prefix: "session-subject-" })
  const bridge = createSqliteStorageBridge(`${tmpDir}/store.sqlite`)
  ;(globalThis as any).__omnishellStorage = bridge
  const store = createStore("https://notes.test", {
    carriers: FIXTURE_CARRIERS,
    tables: ["note"],
    schema: { note: { durability: "live", fields: [
      { name: "id", type: "string", pk: true, required: true },
      { name: "body", type: "string", required: true },
      { name: "who_id", type: "string", required: true, defaulted: true, subject: true },
    ] } },
    access: { note: { scope: "public", write: true } },
    ensureWriteSession: () => new Promise(() => {}),
    ensureWriteSubject: async () => { localStorage.setItem("pronto-provisional", provisionalId) },
  })
  try {
    // A visitor read the table while online; then the network goes.
    online = true
    expect(await store.query("note")).toEqual([])
    online = false
    await store.add("note", [{ id: "n1", body: "heron" }])
    expect((await store.query("note")).map((r: any) => [r.id, r.who_id])).toEqual([["n1", provisionalId]])

    // The network is back before the guest is: the write stays queued.
    online = true
    await new Promise((r) => setTimeout(r, 300))
    expect(posts).toEqual([])

    // The shell's order: the session, the queued writes rebound, the marker gone.
    localStorage.setItem("pronto-token", JSON.stringify(guest))
    await store.adoptProvisionalSubject(provisionalId, guestId)
    localStorage.removeItem("pronto-provisional")
    let deadline = Date.now() + 20000
    while (posts.length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25))
    expect(posts.length).toBe(1)
    const sent = Array.isArray(posts[0].body) ? posts[0].body[0] : posts[0].body
    expect(sent.who_id).toBe(guestId)
    expect(posts[0].auth).toBe(`Bearer ${guest.token}`)
    // The synced row replaces the pending one, and is the guest's.
    let synced: any[] = []
    deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      synced = await store.query("note")
      if (synced[0]?.who_id === guestId && synced[0]?.$hasPendingWrites !== true) break
      await new Promise((r) => setTimeout(r, 25))
    }
    expect(synced.map((r: any) => [r.id, r.who_id])).toEqual([["n1", guestId]])

    // With the session there, a pending row is its writer's at once.
    online = false
    await store.add("note", [{ id: "n2", body: "egret" }])
    const pending = (await store.query("note")).find((r: any) => r.id === "n2")
    expect([pending.who_id, pending.$hasPendingWrites]).toEqual([guestId, true])
  } finally {
    await store.close()
    globalThis.fetch = realFetch
    localStorage.removeItem("pronto-token")
    localStorage.removeItem("pronto-provisional")
    delete (globalThis as any).__omnishellStorage
    bridge.close()
    await Deno.remove(tmpDir, { recursive: true }).catch(() => {})
  }
} })
