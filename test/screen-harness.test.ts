import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { describe, expect, it } from "@test/harness"
import { fakeDataSync } from "./data-sync-fake.ts"
import { mountScreen } from "./screen-harness.ts"

describe("the harness store", () => {
  for (const durability of ["live", "offline"]) {
    it(`${durability}: a hidden key can be acknowledged without creating a visible row`, async () => {
      const hidden = { slug: "box", owner: "other" }
      const store = fakeDataSync({ note: [hidden] }, {
        keys: { note: "slug" },
        schema: { note: { durability, fields: [{ name: "slug", type: "string" }, { name: "owner", type: "string" }] } },
        access: { note: { scope: "private", owner: "owner" } },
        owners: { note: "owner" },
        me: "reader",
      })
      await store.add("note", [{ slug: "box" }])
      expect(await store.query("note", null, { confirmed: true })).toEqual([])
      expect(store.version).toBe(0)
      const fresh = { slug: "new" }
      await store.add("note", [fresh, { slug: "box" }])
      expect(await store.query("note")).toEqual([{ ...fresh, owner: "reader" }])
      await expect(store.create("note", fresh)).rejects.toThrow(/already there/)
      expect(store.rows("note")).toEqual([hidden, { ...fresh, owner: "reader" }])
    })
  }

  it("a public sync declaration can still have a key hidden by SQL policies", async () => {
    const store = fakeDataSync({ note: [] }, {
      access: { note: { scope: "public" } },
      schema: { note: { durability: "live", fields: [{ name: "id", type: "string" }] } },
      hiddenKeys: { note: new Set(["taken"]) },
    })
    await store.add("note", [{ id: "taken" }, { id: "free" }])
    expect(store.calls.map(c => [c.id, !!c.ignored])).toEqual([["taken", true], ["free", false]])
    expect(store.rows("note")).toEqual([{ id: "free" }])
  })

  it("reads through the fragment grammar's own parsers", async () => {
    const store = fakeDataSync({
      note: [
        { id: "a", title: "alpha", done: false, position: 3 },
        { id: "b", title: "beta", done: true, position: 1 },
        { id: "c", title: "gamma", done: false, position: 2 },
      ],
    })
    expect((await store.query("note", "position.asc")).map((r) => r.id)).toEqual(["b", "c", "a"])
    expect((await store.query("note", "position.desc")).map((r) => r.id)).toEqual(["a", "c", "b"])
    expect((await store.query("note", "position.asc", { filter: "done=is.false" })).map((r) => r.id))
      .toEqual(["c", "a"])
    expect((await store.query("note", "position.asc", { filter: "title=ilike.ALP*" })).map((r) => r.id))
      .toEqual(["a"])
    // The cap falls after the ordering, which is the only reading of a limit
    // that answers the same question the server's does.
    expect((await store.query("note", "position.asc", { filter: "limit=2" })).map((r) => r.id))
      .toEqual(["b", "c"])
  })

  it("sorts nulls last ascending and first descending", async () => {
    const store = fakeDataSync({
      note: [{ id: "a", at: "2024-01-01" }, { id: "b", at: null }, { id: "c", at: "2023-01-01" }],
    })
    expect((await store.query("note", "at.asc")).map((r) => r.id)).toEqual(["c", "a", "b"])
    expect((await store.query("note", "at.desc")).map((r) => r.id)).toEqual(["b", "a", "c"])
  })

  it("refuses a fragment the grammar cannot state, rather than widening the read", async () => {
    const store = fakeDataSync({ note: [] })
    await expect(store.query("note", null, { filter: "title=fts.hello" })).rejects.toThrow(
      /outside the grammar/,
    )
    await expect(store.query("ghost")).rejects.toThrow(/no table "ghost"/)
  })

  it("resolves a flat embed through the row's own foreign key", async () => {
    const store = fakeDataSync({
      note: [{ id: "n1", label_id: "l1" }, { id: "n2", label_id: "gone" }],
      label: [{ id: "l1", name: "urgent" }],
    }, { schema: { note: { fields: [{ name: "id", type: "uuid" }, { name: "label_id", type: "uuid", ref: "label" }] } } })
    const rows = await store.query("note", "id.asc", { select: "*,label(name)" })
    expect(rows[0].label).toEqual({ name: "urgent" })
    // An unresolvable embed binds null and is never omitted: a region reading
    // {label.name} would otherwise render the brace text.
    expect(rows[1].label).toBe(null)
  })

  it("resolves nested and column-named embeds through the schema's refs", async () => {
    // PostgREST answers both, and the shipped store hands them to it; a
    // harness that refused them failed `check machines` on a screen the
    // browser renders (golaberto's games list, under its tabs machine).
    const store = fakeDataSync({
      game: [{ id: "g1", home_id: "t1", phase_id: "p1" }],
      team: [{ id: "t1", name: "Bahia-BA" }],
      phase: [{ id: "p1", name: "Turno", championship_id: "c1" }],
      championship: [{ id: "c1", full_name: "Brasileiro 2026" }],
    }, {
      schema: {
        game: { fields: [{ name: "home_id", type: "uuid", ref: "team" }, { name: "phase_id", type: "uuid", ref: "phase" }] },
        phase: { fields: [{ name: "id", type: "uuid" }, { name: "name", type: "string" }, { name: "championship_id", type: "uuid", ref: "championship" }] },
      },
    })
    const [row] = await store.query("game", null, { select: "*,home:home_id(name),phase(name,championship(full_name))" })
    expect(row.home).toEqual({ name: "Bahia-BA" })
    expect(row.phase).toEqual({ name: "Turno", championship: { full_name: "Brasileiro 2026" } })
    expect((await store.query("game", null, { select: "*,phase!inner(name)" }))[0].phase).toEqual({ name: "Turno" })
  })

  it("wakes a region whose embed names a foreign-key column when its table moves", async () => {
    // `home:home_id(name)` names a column, not a table: the dependency set
    // dropped it, and a renamed club never reached the game lists showing it.
    const store = fakeDataSync({
      game: [{ id: "g1", home_id: "t1" }],
      team: [{ id: "t1", name: "Bahia-BA" }],
    }, { schema: { game: { fields: [{ name: "home_id", type: "uuid", ref: "team" }] } } })
    let wakes = 0
    const stop = store.subscribe("game", () => wakes++, { select: "*,home:home_id(name)" })
    await store.put("team", { id: "t1", name: "Bahia" })
    await new Promise((r) => setTimeout(r, 0))
    expect(wakes).toBe(1)
    stop()
  })

  it("wakes with the change set, and never on subscribe itself", async () => {
    const store = fakeDataSync({ note: [{ id: "a", title: "alpha" }] })
    const seen: unknown[] = []
    const stop = store.subscribe("note", (changes) => seen.push(changes))
    await new Promise((r) => setTimeout(r, 0))
    expect(seen).toEqual([])

    await store.put("note", { id: "a", title: "ALPHA" })
    await store.put("note", { id: "b", title: "beta" })
    // Both writes land in one wake: the interpreter re-reads once per burst,
    // and a wake per write would hide a coalescing bug behind the extra pass.
    expect(seen.length).toBe(0)
    await new Promise((r) => setTimeout(r, 0))
    expect(seen.length).toBe(1)
    // Each write's change, and the key it settled, as the shipped store names it.
    expect(seen[0]).toEqual([
      { value: { id: "a", title: "ALPHA" }, previousValue: { id: "a", title: "alpha" } },
      { value: { id: "a" } },
      { value: { id: "b", title: "beta" } },
      { value: { id: "b" } },
    ])

    stop()
    await store.put("note", { id: "c" })
    await new Promise((r) => setTimeout(r, 0))
    expect(seen.length).toBe(1)
  })

  it("states a row without replacing it, and patches one that is there", async () => {
    const store = fakeDataSync({ note: [{ id: "a", title: "alpha", body: "kept" }] })
    await store.put("note", { id: "a", title: "ALPHA" })
    expect(store.rows("note")[0]).toEqual({ id: "a", title: "ALPHA", body: "kept" })
    await store.update("note", "a", { body: "new" })
    expect(store.rows("note")[0]).toEqual({ id: "a", title: "ALPHA", body: "new" })
    await expect(store.update("note", "zz", {})).rejects.toThrow(/no row zz/)
  })
})

const SCREEN = `<section class="screen" data-screen="counter">
  <div class="tally" data-live="tick" data-filter="id=eq.t1"
       data-on-mutation="beat" data-reads="tick">
    <span class="beats" data-text="{beats}"></span>
  </div>
</section>`

// A fold that writes its own collection and asks for a pause between beats:
// the smallest screen that cannot finish without the clock being driven.
const BEAT = `({ context, event }) => {
  const row = (context.rows.tick ?? []).find((r) => r.id === "t1");
  const beats = Number(row.beats);
  if (beats >= 3) return { updates: [] };
  return {
    updates: [{ op: "patch", entity: "tick", id: row.id, row: { beats: String(beats + 1) } }],
    then: { type: "mutation", delay: 500 },
  };
}`

const ROUTE = {
  screen: "counter",
  files: {
    html: "shell/screens/counter.html",
    css: "shell/screens/counter.css",
    handlers: ["shell/handlers/beat.js"],
  },
  states: ["loading", "empty", "populated"],
}

const FILES = {
  "shell/screens/counter.html": SCREEN,
  "shell/screens/counter.css": "",
  "shell/handlers/beat.js": BEAT,
}

describe("a whole screen under the harness", () => {
  it("holds every wait until the test says time has passed", async () => {
    const m = await mountScreen({
      route: ROUTE,
      files: FILES,
      seed: 7,
      tables: { tick: [{ id: "t1", beats: "0" }] },
    })
    await m.quiet()
    // The first beat rides the mount's own wake; the second is behind a pause
    // that no amount of yielding can retire. A harness that raced the clock
    // would show 3 here, and would show it flakily.
    expect(m.rows("tick")[0].beats).toBe("1")
    expect(m.advance(0)).toBe(1)
    await m.quiet()
    expect(m.rows("tick")[0].beats).toBe("1")

    await m.settle()
    expect(m.rows("tick")[0].beats).toBe("3")
    expect(m.one(".beats").textContent).toBe("3")
    expect(m.advance(0)).toBe(0)
    await m.stop()
  })

  it("refuses a fetch the route does not name", async () => {
    await expect(mountScreen({
      route: { ...ROUTE, files: { ...ROUTE.files, css: "shell/screens/missing.css" } },
      files: FILES,
      seed: 7,
      tables: { tick: [{ id: "t1", beats: "0" }] },
    })).rejects.toThrow(/does not name/)
  })

  // The refused fetch rejects inside interpretScreen, after the seam and the
  // rejection listener are armed. A report raised after it, outside any mount,
  // is printed: the tamed console inspects what it prints, and the seam's
  // collector never does. A rejection is left to the runtime, not cancelled.
  it("disarms a mount that rejects before it resolves", async () => {
    await expect(mountScreen({
      route: { ...ROUTE, files: { ...ROUTE.files, css: "shell/screens/missing.css" } },
      files: FILES,
      seed: 7,
      tables: { tick: [{ id: "t1", beats: "0" }] },
    })).rejects.toThrow(/does not name/)

    let printed = false
    const probe = new Error("a report outside any mount")
    Object.defineProperty(probe, "message", {
      get() {
        printed = true
        return "a report outside any mount"
      },
      enumerable: true,
    })
    console.error(probe)
    expect(printed).toBe(true)
    const rejection = new Event("unhandledrejection", { cancelable: true })
    globalThis.dispatchEvent(rejection)
    expect(rejection.defaultPrevented).toBe(false)

    const m = await mountScreen({ route: ROUTE, files: FILES, seed: 7, tables: { tick: [{ id: "t1", beats: "0" }] } })
    await m.settle()
    await m.stop()
  })

  // Lockdown has run before any mount, and every mount after the first boots
  // an interpreter that already evaluated Jessie: the escape a screen raises
  // there is the one the seam exists for.
  it("fails the stop of a mount a console.error escaped from", async () => {
    const mount = () =>
      mountScreen({ route: ROUTE, files: FILES, seed: 7, tables: { tick: [{ id: "t1", beats: "0" }] } })
    const first = await mount()
    await first.settle()
    await first.stop()
    const m = await mount()
    await m.settle()
    console.error(new Error("escaped from the second mount"))
    await expect(m.stop()).rejects.toThrow(/escaped from the second mount/)
  })

  // A guard on expectRefusal itself, which the seam keeps: the stop of a mount
  // that says it drives a refusal resolves over the console.error it hears.
  it("keeps expectRefusal: a mount that expects a refusal hears one and stops", async () => {
    const m = await mountScreen({
      route: ROUTE,
      files: FILES,
      seed: 7,
      tables: { tick: [{ id: "t1", beats: "0" }] },
      expectRefusal: true,
    })
    await m.settle()
    console.error(new Error("a refusal the test drove"))
    await m.stop()
  })

  // Each mount wrapped the last one's getComputedStyle on globalThis, so every
  // page held the one before it: a check walking an app's charts kept them all
  // and ran out of memory on a large screen.
  it("lets a stopped page go", async () => {
    setFlagsFromString("--expose-gc")
    const gc = runInNewContext("gc") as () => void
    const page = async () => {
      const m = await mountScreen({ route: ROUTE, files: FILES, seed: 7, tables: { tick: [{ id: "t1", beats: "0" }] } })
      await m.stop()
      return new WeakRef((m.mount as unknown as { ownerDocument: object }).ownerDocument)
    }
    const first = await page()
    // The latest page stays on globalThis until the next is mounted.
    await page()
    await new Promise((resolve) => setTimeout(resolve, 0))
    gc()
    expect(first.deref() === undefined).toBe(true)
  })

  it("keeps the clock and the seed the file's", async () => {
    await expect(mountScreen({
      route: ROUTE,
      files: FILES,
      seed: 99,
      tables: { tick: [{ id: "t1", beats: "0" }] },
    })).rejects.toThrow(/belong to the test file/)
  })
})
