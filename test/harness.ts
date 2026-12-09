import "npm:fake-indexeddb@6.2.8/auto"

// Deno backs localStorage with one shared SQLite file across --parallel workers, causing lock contention and cross-test token races.
const backing = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    get length() { return backing.size },
    clear() { backing.clear() },
    getItem(k: string) { return backing.get(String(k)) ?? null },
    key(i: number) { return [...backing.keys()][i] ?? null },
    removeItem(k: string) { backing.delete(String(k)) },
    setItem(k: string, v: string) { backing.set(String(k), String(v)) },
  },
})

export {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  it,
  it as test,
} from "jsr:@std/testing@1/bdd"
export { expect } from "jsr:@std/expect@1"

// @std/expect's call matchers require its own fn.
export { fn as mock } from "jsr:@std/expect@1"

