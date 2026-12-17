import { expect } from "@test/harness"
import { http } from "../interpreter/data-sync.js"

// The gateway reports a serialization conflict as a 500 naming 40001 and no
// longer runs the transaction again: the writer does, a bounded number of
// times, and a conflict that never clears is the server's refusal, not an
// outbox entry retried without end.
const conflict = () => new Response(JSON.stringify({ code: "40001", message: "could not serialize access" }), { status: 500 })
const stubbed = async (answers: (() => Response)[], fn: () => Promise<unknown>) => {
  const real = globalThis.fetch
  let calls = 0
  globalThis.fetch = (() => Promise.resolve(answers[Math.min(calls++, answers.length - 1)]())) as typeof fetch
  try {
    return { result: await fn().then((r) => r, (e) => e), calls }
  } finally {
    globalThis.fetch = real
  }
}

Deno.test({ name: "a write a serialization conflict aborted is sent again until it lands", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const { result, calls } = await stubbed([conflict, conflict, () => new Response("[]", { status: 201 })],
    () => http("/crud/t", { method: "POST", body: "[]" }))
  expect((result as Response).status).toBe(201)
  expect(calls).toBe(3)
} })

Deno.test({ name: "a conflict that never clears is refused after a bounded number of sends", sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const { result, calls } = await stubbed([conflict], () => http("/crud/t", { method: "POST", body: "[]" }))
  expect((result as Error).name).toBe("NonRetriableError")
  expect(calls).toBe(5)
} })

const opening = "https://door/electric/v1/shape?log=changes_only&offset=now&table=team"
for (const [url, status, expected] of [
  [opening, 499, 2],
  [opening, 401, 1],
  [opening, 403, 1],
  [opening, 503, 1],
  [opening.replace("now", "0_1"), 499, 1],
  [opening + "&subset__where=true", 499, 1],
  ["https://door/crud/team?offset=now", 499, 1],
] as const) {
  Deno.test(`${status} on ${url} fails after ${expected} send(s)`, async () => {
    const { result, calls } = await stubbed([() => new Response(null, { status })], () => http(url))
    expect((result as Error).message).toBe(`${status} GET ${url}`)
    expect(calls).toBe(expected)
  })
}

Deno.test("a shape abandoned while discarding the 499 is not reopened", async () => {
  const controller = new AbortController()
  const body = new ReadableStream({ cancel() { controller.abort() } })
  const { result, calls } = await stubbed([() => new Response(body, { status: 499 })],
    () => http(opening, { signal: controller.signal }))
  expect(result).toBe(controller.signal.reason)
  expect(calls).toBe(1)
})
