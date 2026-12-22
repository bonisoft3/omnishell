import { expect } from "@test/harness"
import { parseHTML } from "linkedom"
import { batched } from "../interpreter/batched-store.js"

const locationBeforeImport = Object.getOwnPropertyDescriptor(globalThis, "location")
Object.defineProperty(globalThis, "location", { value: { search: "?clock=manual" }, configurable: true, writable: true })
const { interpretScreen } = await import("../interpreter/screen.js")
if (locationBeforeImport) Object.defineProperty(globalThis, "location", locationBeforeImport)
else delete (globalThis as any).location

async function until(test: () => boolean) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (test()) return
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  throw new Error("the form did not settle")
}

const schema = {
  item: {
    durability: "server",
    fields: [
      { name: "id", type: "uuid", pk: true, required: true },
      { name: "parent_id", type: "uuid", required: false },
      { name: "count", type: "int32", required: false },
      { name: "amount", type: "decimal", required: false },
      { name: "due_on", type: "date", required: false },
      { name: "label", type: "string", required: false },
      { name: "note", type: "text", required: false },
    ],
  },
}

const route = { screen: "edit", files: { html: "edit.html", css: "edit.css", handlers: [] }, states: ["loading", "empty", "populated"] }

async function mount(formHtml: string, opts: { schema?: typeof schema; valid?: boolean } = {}) {
  const markup = `<section class="screen" data-screen="edit">${formHtml}</section>`
  const { document, Event } = parseHTML("<html><head></head><body><main id=app></main></body></html>")
  globalThis.document = document as any
  const prior = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "https://edit.test")
    return new Response(url.pathname === "/edit.html" ? markup : "")
  }) as typeof fetch
  const writes: Record<string, unknown>[] = []
  const store = batched({
    query: async () => [],
    subscribe: () => () => {},
    create: async (_table: string, row: Record<string, unknown>) => { writes.push(row) },
  })
  const handle = await interpretScreen(
    document.getElementById("app"),
    "https://edit.test/",
    route,
    store,
    {},
    { handlers: false, ...(opts.schema ? { schema: opts.schema } : {}) },
  )
  const form = document.querySelector("form") as any
  for (const radio of form.querySelectorAll('input[type="radio"]')) {
    if (radio.hasAttribute("checked")) radio.checked = true
  }
  form.checkValidity = () => opts.valid ?? true
  form.reset = () => {}
  const submit = async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    if (opts.valid ?? true) await until(() => writes.length > 0)
    else await new Promise(resolve => setTimeout(resolve, 0))
  }
  const done = () => {
    (globalThis as any).__prontoClock.advance(600)
    handle.stop()
    globalThis.fetch = prior
  }
  return { document, writes, submit, done }
}

Deno.test({ name: "blank select option submits null for typed columns and empty string for text columns", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const m = await mount(`<form data-entity="item" data-action="create">
    <select name="parent_id"><option value="" selected>None</option><option value="11111111-1111-1111-1111-111111111111">P</option></select>
    <select name="count"><option value="" selected>None</option><option value="3">Three</option></select>
    <select name="amount"><option value="" selected>None</option><option value="1.50">1.50</option></select>
    <select name="due_on"><option value="" selected>None</option><option value="2026-12-22">Today</option></select>
    <select name="label"><option value="" selected>None</option><option value="a">A</option></select>
    <select name="note"><option value="" selected>None</option><option value="b">B</option></select>
    <button type="submit">Save</button>
  </form>`, { schema })
  try {
    await m.submit()
    const [row] = m.writes
    expect(row.parent_id).toBe(null)
    expect(row.count).toBe(null)
    expect(row.amount).toBe(null)
    expect(row.due_on).toBe(null)
    expect(row.label).toBe("")
    expect(row.note).toBe("")
  } finally {
    m.done()
  }
} })

Deno.test({ name: "non-empty select option values submit unchanged for typed and text columns", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const m = await mount(`<form data-entity="item" data-action="create">
    <select name="parent_id"><option value="">None</option><option value="11111111-1111-1111-1111-111111111111" selected>P</option></select>
    <select name="count"><option value="">None</option><option value="3" selected>Three</option></select>
    <select name="label"><option value="">None</option><option value="a" selected>A</option></select>
    <button type="submit">Save</button>
  </form>`, { schema })
  try {
    await m.submit()
    const [row] = m.writes
    expect(row.parent_id).toBe("11111111-1111-1111-1111-111111111111")
    expect(row.count).toBe("3")
    expect(row.label).toBe("a")
  } finally {
    m.done()
  }
} })

Deno.test({ name: "blank unadapted inputs and radios submit null only for typed columns", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const m = await mount(`<form data-entity="item" data-action="create">
    <input name="count" value="   ">
    <input name="due_on" value="">
    <input name="label" value="   ">
    <input type="radio" name="amount" value="" checked>
    <input type="radio" name="note" value="" checked>
    <button type="submit">Save</button>
  </form>`, { schema })
  try {
    await m.submit()
    const [row] = m.writes
    expect(row.count).toBe(null)
    expect(row.due_on).toBe(null)
    expect(row.amount).toBe(null)
    expect(row.label).toBe("")
    expect(row.note).toBe("")
  } finally {
    m.done()
  }
} })

Deno.test({ name: "untyped forms keep empty string and invalid required selects stay rejected", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const untyped = await mount(`<form data-entity="item" data-action="create">
    <select name="count"><option value="" selected>None</option></select>
    <button type="submit">Save</button>
  </form>`)
  try {
    await untyped.submit()
    expect(untyped.writes[0].count).toBe("")
  } finally {
    untyped.done()
  }

  const invalid = await mount(`<form data-entity="item" data-action="create">
    <select name="parent_id" required><option value="" selected>None</option></select>
    <button type="submit">Save</button>
  </form>`, { schema, valid: false })
  try {
    await invalid.submit()
    expect(invalid.writes.length).toBe(0)
    expect((invalid.document.querySelector(".screen") as any).dataset.state).toBe("validation-error")
  } finally {
    invalid.done()
  }
} })
