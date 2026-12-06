// pronto visual lint: the terminal's own rendering invariants, measured
// against a running app.
//
//   deno run -A ../../plugins/omnishell/check-visual.ts .
//   deno run ../../plugins/omnishell/check-visual.ts --self-test
//
// The DOM checks under src/lint/playwright/ describe omnishell's rendering
// surface rather than any one app's, which is why the terminal declares them
// and no app restates them. They need a laid-out page over real content, so
// this runs at integrate with the cluster up. The fixture storybook cannot
// host them: there a screen is a 360px frame on a flex board, so every
// geometry check resolves against the board instead of the screen.
//
// Findings print as {severity, path, message} JSON (SPEC.md lint format).
// Only `critical` exits non-zero. Visual lint reports genuine but
// advisory design findings at major/minor — tap targets below the AAA size,
// focus-order nits — and a gate that fails on advice is muted within a week,
// taking the criticals with it.
import { parse as parseYaml } from "jsr:@std/yaml@1.3.0"

import { optionalSegment } from "./interpreter/fragment.js"
import { checkInteractiveOverlap } from "./src/lint/playwright/checks/interactive-overlap.ts"
import { checkClippedContent } from "./src/lint/playwright/checks/clipped-content.ts"
import { checkFocusableInvisible } from "./src/lint/playwright/checks/focusable-invisible.ts"
import { checkHorizontalOverflow } from "./src/lint/playwright/checks/horizontal-overflow.ts"
import { checkConstrainedImages } from "./src/lint/playwright/checks/constrained-images.ts"
import { checkViewportBounds } from "./src/lint/playwright/checks/viewport-bounds.ts"
import { checkTouchTargets } from "./src/lint/playwright/checks/touch-targets.ts"
import { checkFocusOrder } from "./src/lint/playwright/checks/focus-order.ts"
import { checkClippedControls } from "./src/lint/playwright/checks/clipped-controls.ts"
import { checkAlignmentDrift } from "./src/lint/playwright/checks/alignment-drift.ts"
import { checkGridBaseline } from "./src/lint/playwright/checks/grid-baseline.ts"
import { checkWhiteSpace } from "./src/lint/playwright/checks/whitespace-balance.ts"
import { checkEmptyStrip } from "./src/lint/playwright/checks/empty-strip.ts"
import { baseUrl } from "./base-url.ts"
import { checkContrast, contrastFloor, contrastRatio } from "./src/lint/playwright/checks/contrast.ts"
import { armCLS, checkCLS } from "./src/lint/playwright/checks/cls.ts"
import { captureConsole, analyzeConsole } from "./src/lint/playwright/checks/console-messages.ts"
import type { VisualBug } from "./src/lint/playwright/types.ts"
import { type ParamPlan, paramPlans, machineRegions, resolveMachineMarkup } from "./interpreter/lint.ts"
import { type MachineRegionInfo, extractRegions, generateCoveringArrayFrames } from "./test/storybook-injector.ts"
import type { Machine } from "./test/canonical.ts"
import { parseFilter, parseFilterSpec, PLACEHOLDER, PLACEHOLDERS, routeAt } from "./interpreter/fragment.js"

type Finding = { severity: string; path: string; message: string }
/** Only what this driver drives; the checks take @playwright/test's Page, which is the same object. */
type PageLike = {
  goto(url: string, opts?: unknown): Promise<unknown>
  waitForFunction(fn: unknown, arg?: unknown, opts?: unknown): Promise<{ jsonValue(): Promise<unknown> }>
  evaluate(fn: unknown, arg?: unknown): Promise<unknown>
  close(): Promise<void>
}
/** Likewise: the one method a lane calls on a viewport's context. */
type ContextLike = { newPage(): Promise<PageLike> }
type Route = { path: string; screen?: string; files?: { html?: string } }

export type Viewport = { name: string; width: number; height: number }

export const KNOWN_VIEWPORTS: Record<string, Viewport> = {
  "phone": { name: "phone", width: 393, height: 852 },
  "tablet": { name: "tablet", width: 820, height: 1180 },
  "laptop": { name: "laptop", width: 1512, height: 982 },
  "desktop": { name: "desktop", width: 1920, height: 1080 },
  "mobile": { name: "phone", width: 393, height: 852 },
  "iphone": { name: "phone", width: 393, height: 852 },
  "redmi": { name: "redmi", width: 360, height: 800 },
  "compact-mobile": { name: "redmi", width: 360, height: 800 },
}

export const BASELINE_VIEWPORTS: Viewport[] = [
  KNOWN_VIEWPORTS["phone"],
  KNOWN_VIEWPORTS["tablet"],
  KNOWN_VIEWPORTS["laptop"],
]

export const DEFAULT_VIEWPORTS: Viewport[] = [
  KNOWN_VIEWPORTS["phone"],
  KNOWN_VIEWPORTS["tablet"],
  KNOWN_VIEWPORTS["laptop"],
  KNOWN_VIEWPORTS["desktop"],
]

export function parseViewports(spec?: string): Viewport[] {
  if (!spec || spec === "all" || spec === "default") return DEFAULT_VIEWPORTS
  if (spec === "baseline" || spec === "standard") return BASELINE_VIEWPORTS
  const names = spec.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  const resolved: Viewport[] = []
  for (const name of names) {
    if (name in KNOWN_VIEWPORTS) {
      resolved.push(KNOWN_VIEWPORTS[name])
    } else {
      const match = name.match(/^(?:([a-z0-9_-]+):)?(\d+)x(\d+)$/)
      if (match) {
        resolved.push({
          name: match[1] ?? `${match[2]}x${match[3]}`,
          width: parseInt(match[2], 10),
          height: parseInt(match[3], 10),
        })
      } else {
        throw new Error(`unknown viewport "${name}". Known: ${Object.keys(KNOWN_VIEWPORTS).join(", ")}, baseline, all`)
      }
    }
  }
  return resolved.length > 0 ? resolved : DEFAULT_VIEWPORTS
}

// Cap live pages across the browser; multiplying this by viewport count
// makes readiness deadlines depend on how many viewport sizes were requested.
export function visualLanes(value: string | undefined): number {
  if (value === undefined) return 4
  const lanes = Number(value)
  if (!Number.isSafeInteger(lanes) || lanes < 1) throw new Error(`VISUAL_LANES must be a positive integer, got ${value}`)
  return lanes
}

// A screen is ready to measure when it stops changing. This long without a
// mutation, a moved box or a loading image means it has; past the cap it is
// still changing and says so. A constant wait instead of a predicate would
// have to be sized for the slowest screen, be paid by every screen, and still
// be a guess on the slowest one.
const SETTLE_STABLE_MS = 100
const SETTLE_CAP_MS = 2500

/** Electric announces its transport once per boot; a property of the dev cluster, not a screen. */
// SES announces every intrinsic it removes when a compartment is first built.
// That is the terminal's own vendored runtime talking, and it says the same
// dozen lines for every app that evaluates a Jessie module — it is not the
// app's console and must not spend the app's advisory budget.
const IGNORE = [
  /\[Electric\] Using HTTP \(not HTTPS\)/,
  /ERR_NETWORK_IO_SUSPENDED/,
  /^Removing intrinsics\./,
]

/** shell.yaml, parsed once by main and handed to each reader; a reader given
 * text parses it itself, which is what the unit tests do. */
type ShellDoc = Record<string, unknown>
const shellDoc = (yaml: string | ShellDoc): ShellDoc => typeof yaml === "string" ? (parseYaml(yaml) as ShellDoc) ?? {} : yaml

/** An emitted key the lint cannot do without: pronto always writes it, so
 * its absence is a file that is not a shell.yaml, never a default. */
function emitted<T>(doc: ShellDoc, key: string, is: (v: unknown) => v is T): T {
  const v = doc[key]
  if (!is(v)) throw new Error(`no ${key}: in shell.yaml; run plugins/pronto/write.ts`)
  return v
}

export function routesFrom(yaml: string | ShellDoc): Route[] {
  return emitted(shellDoc(yaml), "routes", (v): v is Route[] => Array.isArray(v) && v.length > 0)
}

/**
 * The terminal's measured floors, in device px, off the emitted shell.yaml.
 * The terminal declares them, and
 * omnishell.#Terminal.capabilities.floors argues why it is one declaration. A
 * file without them raises: a default here would be a second number.
 */
export function floorsFrom(yaml: string | ShellDoc): Record<string, number> {
  const doc = shellDoc(yaml) as { floors?: Record<string, number> }
  if (typeof doc.floors?.touch !== "number") throw new Error("no floors.touch in shell.yaml; run plugins/pronto/write.ts")
  return doc.floors
}

/** Substitute resolved values for `:param` segments; an optional `:name?`
 * segment with no value is left out. */
export function fillRoute(pattern: string, params: Record<string, string>): string {
  const filled = pattern
    .split("/")
    .flatMap((seg) => {
      if (!seg.startsWith(":")) return [seg]
      const optional = optionalSegment(seg)
      const v = params[seg.slice(1, optional ? -1 : undefined)]
      if (v === undefined || (optional && v === "")) {
        if (optional) return []
        throw new Error(`no fixture value for :${seg.slice(1)}`)
      }
      return [encodeURIComponent(v)]
    })
    .join("/")
  return filled || "/"
}

/** Resolve an address with the same route and locale matcher as the shell. */
export function renderedRouteParams(cfg: ShellDoc, pattern: string, href: string, known: Record<string, string>, origin: string): Record<string, string> | undefined {
  let url: URL
  try { url = new URL(href) } catch { return undefined }
  if (url.origin !== origin) return undefined
  let found
  try { found = routeAt(cfg, url.pathname, url.search) } catch (err) {
    if (err instanceof URIError) return undefined
    throw err
  }
  if (found?.route?.path !== pattern) return undefined
  const params = found.params as Record<string, string>
  for (const [name, value] of Object.entries(known)) if (params[name] !== value) return undefined
  return params
}

/** A tab view may be materialized only when the real parent screen runs. */
export async function resolveRenderedFixture(page: any, cfg: ShellDoc, base: string, route: Route, parentPath: string, known: Record<string, string>, param: string, timeout: number): Promise<Record<string, string> | undefined> {
  await page.goto(`${base}${fillRoute(parentPath, known)}`, { waitUntil: "domcontentloaded" })
  const deadline = Date.now() + timeout
  do {
    const addresses: string[] = await page.evaluate((screen: string) => [location.href, ...Array.from(document.querySelectorAll(`.shell-screen:not([hidden]) a[data-route="${screen}"][href]`), (a) => (a as HTMLAnchorElement).href)], route.screen)
    const found = addresses.map((href) => renderedRouteParams(cfg, route.path, href, known, new URL(base).origin)).find((p) => p?.[param] !== undefined)
    if (found) return found
    await page.waitForTimeout(50)
  } while (Date.now() < deadline)
  return undefined
}

type Row = Record<string, unknown>
/** Where each table's rows live, off the emitted shell.yaml. `local:` names
 * the browser-owned tables, each with its durability (tab, device), that the
 * store builds from a local factory and fills from `seed:`; every other table is a server one the store reads
 * through /crud. pronto emits either key only when it is non-empty, so a file
 * carrying neither is the emitted statement that every table is a server one.
 * `server` is whether the cluster runs an auth and a crud service at all,
 * emitted from the predicate that runs them (pronto's #serverOn). */
export type Tiers = { local: Record<string, string>; seed: Record<string, Row[]>; server: boolean }
/** One /crud query, answered as rows. Injected so the resolver can be held to
 * WHICH reads it makes without a cluster. */
export type Reader = (query: string) => Promise<Row[]>

export function tiersFrom(yaml: string | ShellDoc): Tiers {
  const doc = shellDoc(yaml) as { local?: Record<string, string>; seed?: Record<string, Row[]> }
  const server = emitted(doc, "server", (v): v is boolean => typeof v === "boolean")
  return { local: doc.local ?? {}, seed: doc.seed ?? {}, server }
}

/**
 * Whether the terminal answers this read from the collection it seeded, or
 * through /crud: a table named in `local:` reads locally exactly when the
 * store can translate the region's WHOLE filter, which is fragment.js's own
 * predicate over every clause — one fts expression, embed path or `in` list
 * sends the read to the server whatever the durability. The store parses the
 * filter with its params filled, so each binding is filled here with `true`, a
 * value every operator accepts, `is` included.
 */
function onDevice(plan: ParamPlan, tiers: Tiers): boolean {
  return tiers.local[plan.table] !== undefined && parseFilterSpec(plan.filter.replace(PLACEHOLDERS, "true")) !== null
}

/** A guest is a real row, so it needs no signing key and no seeded handle.
 * The whole response is the session: the shell stores it as such, and the
 * store reads the user's id off it to scope owned rows. */
type Session = { token: string; user: { id: string; handle: string } }
async function guestSession(base: string): Promise<Session> {
  const r = await fetch(`${base}/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
  if (!r.ok) throw new Error(`POST /auth/guest -> ${r.status} ${await r.text()}`)
  return (await r.json()) as Session
}

/** How `postAs` reaches the app: TLS, unless a test stands in for it. */
export type Connect = (at: { hostname: string; port: number }) => Promise<Deno.Conn>

/** A POST to `base` that says it is for `host`: fetch will not send a Host of
 * its own choosing, so this speaks HTTP/1.0 over TLS itself. */
export async function postAs(base: string, host: string, path: string, body: unknown, connect: Connect = Deno.connectTls): Promise<Response> {
  const enc = new TextEncoder()
  const at = new URL(base)
  const conn = await connect({ hostname: at.hostname, port: Number(at.port || 443) })
  const payload = enc.encode(JSON.stringify(body))
  const head = enc.encode(`POST ${path} HTTP/1.0\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: ${payload.length}\r\nConnection: close\r\n\r\n`)
  const out = new Uint8Array(head.length + payload.length)
  out.set(head)
  out.set(payload, head.length)
  // One write may take only part of the request.
  for (let sent = 0; sent < out.length;) sent += await conn.write(out.subarray(sent))
  const text = new TextDecoder().decode(await new Response(conn.readable).arrayBuffer())
  const split = text.indexOf("\r\n\r\n")
  return new Response(text.slice(split + 4), { status: Number(text.slice(0, split).split(" ")[1]) })
}

/**
 * A member instead of a guest, for an app that refuses guests: a software
 * passkey (a P-256 key under a "none" attestation, which the auth service
 * admits) registered through the same ceremony a browser runs. The session it
 * answers has the guest's shape, so the store and the resolver use it alike.
 */
export async function passkeySession(base: string, connect?: Connect): Promise<Session> {
  const enc = new TextEncoder()
  const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  const concat = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) (out.set(p, at), at += p.length)
    return out
  }
  // The CBOR a registration carries: small ints, byte and text strings, maps.
  type Cbor = number | string | Uint8Array | Map<number | string, Cbor>
  const cbor = (v: Cbor): Uint8Array => {
    const head = (major: number, n: number) =>
      n < 24 ? new Uint8Array([major << 5 | n]) : n < 256 ? new Uint8Array([major << 5 | 24, n]) : new Uint8Array([major << 5 | 25, n >> 8, n & 255])
    if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v)
    if (typeof v === "string") return concat(head(3, enc.encode(v).length), enc.encode(v))
    if (v instanceof Uint8Array) return concat(head(2, v.length), v)
    return concat(head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)]))
  }
  // The auth service admits a ceremony from the page its Host names, and a
  // harness inside a cluster reaches it as caddy: name the RP's host instead,
  // once the start answer has said which RP that is.
  let host: string | undefined
  const post = async (path: string, body: unknown) => {
    const r = host ? await postAs(base, host, path, body, connect) : await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`POST ${path} -> ${r.status} ${await r.text()}`)
    return await r.json()
  }
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
  const id = crypto.getRandomValues(new Uint8Array(16))
  const start = await post("/auth/register/start", {}) as { state: string; challenge: string; rp?: { id?: string }; options?: { rp?: { id?: string } } }
  const rpId = start.rp?.id ?? start.options?.rp?.id ?? new URL(base).hostname
  const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(rpId)))
  // The page a browser would run this on: the RP's own host. A harness that
  // reaches the app by another name (caddy, inside a cluster) still signs
  // for the RP, as a browser at https://localhost would.
  const at = new URL(base)
  const origin = at.hostname === rpId || at.hostname.endsWith(`.${rpId}`) ? at.origin : `${at.protocol}//${rpId}${at.port ? `:${at.port}` : ""}`
  if (new URL(origin).host !== at.host) host = new URL(origin).host
  const key = cbor(new Map<number, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, raw.slice(1, 33)], [-3, raw.slice(33)]]))
  const authData = concat(rpIdHash, new Uint8Array([0x41, 0, 0, 0, 0]), new Uint8Array(16), new Uint8Array([0, id.length]), id, key)
  const attestationObject = cbor(new Map<string, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]))
  const clientDataJSON = enc.encode(JSON.stringify({ type: "webauthn.create", challenge: start.challenge, origin, crossOrigin: false }))
  const response = {
    id: b64url(id),
    rawId: b64url(id),
    type: "public-key",
    response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(attestationObject) },
    clientExtensionResults: {},
  }
  return await post("/auth/register/verify", { state: start.state, response }) as Session
}

/**
 * The cluster's /crud as the guest. No token means no cluster runs one: a
 * browser-only app has no crud service behind caddy, so a read that reaches
 * here is a plan the seed cannot answer, and it says so instead of 502-ing.
 */
function crudReader(base: string, token: string | undefined): Reader {
  return async (q) => {
    if (token === undefined) {
      throw new Error(`GET /crud/${q}: shell.yaml says server: false, so no crud service answers it`)
    }
    const r = await fetch(`${base}/crud/${q}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`GET /crud/${q} -> ${r.status} ${await r.text()}`)
    return (await r.json()) as Row[]
  }
}

/**
 * The rows an app writes before the battery resolves its `:params`, as its
 * own guest, through the same /crud doors a browser uses. A row the guest
 * cannot read — a private one owned by a member, which a seed can never be —
 * leaves its route unlinted; the app names the requests that make the guest
 * own one instead, in the app's `tests/visual-fixtures.json` (integrate copies `tests/`):
 *
 *   {"writes": [{"table": "add_target", "row": {"id": "{uuid:target}", "value": "a.invalid"}}]}
 *
 * Writes run in order; `{uuid:name}` is one fresh uuid per name per run, so a
 * later write names an earlier row. Each is a request the app's own policies
 * and guards admit or refuse, so a fixture can make nothing a member could not.
 */
export type FixtureWrite = { table: string; row: Record<string, unknown> }
export const FIXTURES_FILE = "tests/visual-fixtures.json"

/** Who the battery signs in as: a guest, unless the fixtures file says
 * `"session": "passkey"` — an app that refuses guests shows them no rows, so
 * its member screens are linted as a member. */
export type SessionKind = "guest" | "passkey"
export function fixtureSession(text: string): SessionKind {
  const doc = JSON.parse(text) as { session?: unknown }
  if (doc?.session === undefined || doc.session === "guest") return "guest"
  if (doc.session === "passkey") return "passkey"
  throw new Error(`${FIXTURES_FILE}: session must be "guest" or "passkey"`)
}

/** The app's fixtures — whom to sign in as and what to write — undefined when
 * it declares none, or the finding that says why the file cannot be used. */
type Fixtures = { session: SessionKind; writes: FixtureWrite[] }
async function readFixtures(appDir: string): Promise<Fixtures | Finding | undefined> {
  let text: string
  try {
    text = await Deno.readTextFile(`${appDir}/${FIXTURES_FILE}`)
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return undefined
    throw e
  }
  try {
    return { session: fixtureSession(text), writes: fixtureWrites(text) }
  } catch (e) {
    return { severity: "critical", path: FIXTURES_FILE, message: `${e instanceof Error ? e.message : e}, so no fixture rows were written` }
  }
}

/** The writes a fixtures file declares, or why it cannot be read as such. */
export function fixtureWrites(text: string): FixtureWrite[] {
  const doc = JSON.parse(text) as { writes?: unknown }
  if (!Array.isArray(doc?.writes)) throw new Error(`${FIXTURES_FILE}: expected {"writes": [...]}`)
  return doc.writes.map((w, i) => {
    const { table, row } = (w ?? {}) as { table?: unknown; row?: unknown }
    if (typeof table !== "string" || !/^[a-z_][a-z0-9_]*$/.test(table)) throw new Error(`${FIXTURES_FILE}: writes[${i}].table must be a table name`)
    if (row === null || typeof row !== "object" || Array.isArray(row)) throw new Error(`${FIXTURES_FILE}: writes[${i}].row must be an object`)
    return { table, row: row as Record<string, unknown> }
  })
}

/** A row with every `{uuid:name}` string replaced by that name's uuid. */
export function fillFixture(row: Record<string, unknown>, ids: Map<string, string>, mint: () => string = () => crypto.randomUUID()): Record<string, unknown> {
  const fill = (v: unknown): unknown => {
    if (typeof v === "string") {
      const m = /^\{uuid:([A-Za-z0-9_-]+)\}$/.exec(v)
      if (!m) return v
      if (!ids.has(m[1])) ids.set(m[1], mint())
      return ids.get(m[1])
    }
    if (Array.isArray(v)) return v.map(fill)
    if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
    return v
  }
  return fill(row) as Record<string, unknown>
}

/** Posts one fixture row; answers the refusal's text, or undefined when admitted. */
export type Poster = (table: string, row: Record<string, unknown>) => Promise<string | undefined>

/** Runs the writes in order, stopping at the first refusal, which it reports:
 * the rows after it would name rows that do not exist. */
export async function applyFixtures(writes: FixtureWrite[], post: Poster, mint?: () => string): Promise<Finding[]> {
  const ids = new Map<string, string>()
  for (const [i, w] of writes.entries()) {
    const refused = await post(w.table, fillFixture(w.row, ids, mint))
    if (refused !== undefined) {
      return [{ severity: "critical", path: FIXTURES_FILE, message: `writes[${i}] to ${w.table} was refused (${refused.slice(0, 300)}), so the routes its rows were for go unlinted` }]
    }
  }
  return []
}

function crudPoster(base: string, token: string): Poster {
  return async (table, row) => {
    const r = await fetch(`${base}/crud/${table}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(row),
    })
    const text = await r.text()
    return r.ok ? undefined : `${r.status} ${text}`
  }
}

/** Writes the app's fixtures as the battery's session and answers what went
 * wrong: nothing when it declares none or all are admitted. */
async function writeFixtures(writes: FixtureWrite[], session: Session | undefined, base: string): Promise<Finding[]> {
  if (session === undefined) {
    return [{ severity: "critical", path: FIXTURES_FILE, message: "shell.yaml says server: false, so no crud service takes the fixture writes" }]
  }
  return await applyFixtures(writes, crudPoster(base, session.token))
}

/** PostgREST nests a select the way the filter nests the path, at any depth:
 * `article_tag.tag` selects `article_tag(tag)`, `a.b.name` selects `a(b(name))`.
 * Any dotted column in `ctxFilter` is added as an `!inner` embed so PostgREST
 * joins and filters by that resource instead of rejecting with PGRST108. */
export function embedSelect(column: string, ctxFilter = ""): string {
  type Node = { inner: boolean; leaves: Set<string>; children: Map<string, Node> }
  const node = (): Node => ({ inner: false, leaves: new Set(), children: new Map() })
  const root = node()
  const add = (col: string, inner: boolean) => {
    const path = col.split(".")
    const leaf = path.pop() as string
    let cur = root
    for (const rel of path) {
      let child = cur.children.get(rel)
      if (!child) {
        child = node()
        cur.children.set(rel, child)
      }
      if (inner) child.inner = true
      cur = child
    }
    cur.leaves.add(leaf)
  }
  add(column, false)
  for (const clause of ctxFilter.split("&")) {
    const eq = clause.indexOf("=")
    if (eq <= 0) continue
    const col = clause.slice(0, eq)
    if (col.includes(".")) add(col, true)
  }
  const render = (n: Node): string => [
    ...n.leaves,
    ...[...n.children].map(([rel, c]) => `${rel}${c.inner ? "!inner" : ""}(${render(c)})`),
  ].join(",")
  return render(root)
}

/** One hop of an embed walk: the first row of a to-many relation, or a to-one
 * as it is; an empty relation of either kind is null, and not a row that lacks
 * the key. */
const hop = (c: unknown) => Array.isArray(c) ? (c.length === 0 ? null : c[0]) : c

/** The same path walked back out. Which hops answer with an array is the
 * relation's business and unreadable off the filter, so take the first either
 * way. An EMPTY relation on the way is null — the row has the column and
 * nothing behind it, a hole — where a key the row lacks stays undefined. */
export function embedValue(row: Record<string, unknown>, column: string): unknown {
  let cursor: unknown = row
  for (const step of column.split(".")) {
    cursor = hop(cursor)
    if (cursor === null) return null
    cursor = (cursor as Record<string, unknown> | undefined)?.[step]
  }
  return hop(cursor)
}

/**
 * Words the full-text index will answer, read off the indexed column itself
 * rather than a `title` every table is presumed to have. A tsvector prints as
 * `'lexeme':pos …`, so its lexemes are the words; a plain text column is
 * split into its own words. Either is queried back with the plan's operator.
 */
export function ftsWords(values: unknown[]): string[] {
  const words = values.flatMap((v) => {
    const text = String(v ?? "")
    const lexemes = [...text.matchAll(/'([^']+)':\d/g)].map((m) => m[1])
    return lexemes.length > 0 ? lexemes : text.toLowerCase().split(/[^a-z0-9]+/)
  })
  // Words only, in any script: the `simple` dictionary keeps accents, so a
  // Portuguese index prints `'farmácia':1`, and one such word is a fair probe.
  return [...new Set(words.filter((w) => w.length >= 4 && /^[\p{L}\p{N}]+$/u.test(w)))]
}

/**
 * A value that makes each parametrized route paint, from wherever the app put
 * the entity's rows: the seed for a device table, the running cluster for a
 * server one. `lt`/`gt` cursors take the extreme so the rest of the set
 * remains; full-text search samples a word the index actually matches.
 *
 * A read the API refuses, or answers with a row lacking a column the read
 * selected, raises: the lint's report is only as true as its fixtures, and
 * a hole that was really a broken cluster would be muted as coverage advice.
 * A table with no row carrying a value for the column is a hole, wherever its
 * rows live: nothing was there to match. A seed row that omits the column is such a
 * row, since a seed is an open map and the store reads what it omits as null.
 *
 * Answers per route, because a plan is one: two routes spelling `:id` over
 * different tables want different rows, and a single answer held under the name
 * fills the second route with the first one's value.
 */
export async function resolveParams(
  plans: ParamPlan[],
  tiers: Tiers,
  api: Reader,
): Promise<{ params: Map<string, Record<string, string>>; unresolved: { route: string; param: string }[] }> {
  const params = new Map<string, Record<string, string>>()
  const unresolved: { route: string; param: string }[] = []
  const keep = (plan: ParamPlan, value: string) => {
    const held = params.get(plan.route) ?? {}
    held[plan.param] = value
    params.set(plan.route, held)
  }
  const hole = (plan: ParamPlan) => unresolved.push({ route: plan.route, param: plan.param })
  const pinnedContext = (plan: ParamPlan): string => {
    if (!plan.filter) return ""
    const held = params.get(plan.route) ?? {}
    const clauses: string[] = []
    for (const part of plan.filter.split("&")) {
      if (!part || part.startsWith("limit=") || part.startsWith("offset=")) continue
      if (part.includes(`{param.${plan.param}}`)) continue
      const filled = part.replace(/\{param\.(\w+)\}/g, (m, p) => (p in held ? encodeURIComponent(held[p]) : m))
      if (!/\{/.test(filled)) clauses.push(filled)
    }
    return clauses.join("&")
  }
  for (const plan of plans) {
    const table = plan.table
    const ctxFilter = pinnedContext(plan)
    if (onDevice(plan, tiers)) {
      // The seeded values, and for a cursor the one whose own predicate admits
      // the most other rows: the interpreter's parseFilter orders the rows, so
      // the lint never carries a comparison of its own that could disagree
      // with it. Any read a value answers by itself takes the first.
      const allRows = tiers.seed[table] ?? []
      let rows = allRows
      if (ctxFilter) {
        const ctxPreds = parseFilter(ctxFilter) as ((row: Row) => boolean)[] | null
        if (ctxPreds === null) { hole(plan); continue }
        rows = allRows.filter((r) => ctxPreds.every((p) => p(r)))
      }
      const values = rows
        .map((r) => r[plan.column] as number | string | null | undefined)
        .filter((v): v is number | string => v !== undefined && v !== null)
      if (values.length === 0) { hole(plan); continue }
      const admits = (v: number | string) => {
        const preds = parseFilter(`${plan.column}=${plan.op}.${v}`) as ((row: Row) => boolean)[] | null
        return preds === null ? -1 : rows.filter((r) => preds.every((p) => p(r))).length
      }
      const best = plan.op === "eq" ? values[0] : [...new Set(values)].reduce((a, b) => (admits(b) > admits(a) ? b : a))
      keep(plan, String(best))
      continue
    }
    if (plan.op.startsWith("plfts")) {
      const rows = await api(`${table}?select=${plan.column}&limit=40`)
      const words = ftsWords(rows.map((r) => r[plan.column]))
      let hit: string | undefined
      for (const w of words) {
        const got = await api(`${table}?select=id&${plan.column}=${plan.op}.${encodeURIComponent(w)}&limit=1`)
        if (got.length) { hit = w; break }
      }
      if (hit) keep(plan, hit)
      else hole(plan)
      continue
    }
    const select = embedSelect(plan.column, ctxFilter)
    const order = plan.op === "lt" ? `&order=${plan.column}.desc` : plan.op === "gt" ? `&order=${plan.column}.asc` : ""
    const rows = await api(`${table}?select=${select}${ctxFilter ? `&${ctxFilter}` : ""}${order}&limit=1`)
    const row = rows[0]
    if (!row) { hole(plan); continue }
    const raw = embedValue(row, plan.column)
    if (raw === undefined) {
      throw new Error(`/crud/${table} answered a row without ${plan.column}, which ${plan.route} filters on: ${JSON.stringify(row)}`)
    }
    if (raw === null) hole(plan)
    else keep(plan, String(raw))
  }
  return { params, unresolved }
}

export async function resolveReadyParams(plans: ParamPlan[], tiers: Tiers, api: Reader, timeoutMs: number) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("fixture readiness timeout must be positive")
  const deadline = Date.now() + timeoutMs
  const expired = new Error("fixture readiness timed out")
  const read: Reader = async (query) => {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw expired
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        api(query),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(expired), remaining) }),
      ])
    } finally { clearTimeout(timer) }
  }
  let result = await resolveParams(plans, tiers, read)
  for (;;) {
    const routes = new Set(result.unresolved.filter((hole) =>
      plans.some((plan) => plan.route === hole.route && plan.param === hole.param && !onDevice(plan, tiers))
    ).map((hole) => hole.route))
    const remaining = deadline - Date.now()
    if (!routes.size || remaining <= 0) return result
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, remaining)))
    if (Date.now() >= deadline) return result
    // Re-resolve the entire missing route so later params stay bound to its selected row.
    const next = await resolveParams(plans.filter((plan) => routes.has(plan.route)), tiers, read)
    for (const route of routes) result.params.delete(route)
    for (const [route, params] of next.params) result.params.set(route, params)
    result = { params: result.params, unresolved: [...result.unresolved.filter((hole) => !routes.has(hole.route)), ...next.unresolved] }
  }
}

/**
 * Never wait for networkidle: Electric holds its shape connections open, so
 * that state never arrives and the wait consumes the whole timeout.
 */
// How long a screen may take to settle, which its deployment bounds: the
// guest it mints and the reads it makes each answer inside their door's
// bound, so a wait shorter than theirs fails a page the cluster serves.
function settleTimeout(): number {
  const ms = Number(Deno.env.get("SETTLE_TIMEOUT_MS"))
  if (!(ms > 0)) throw new Error(`SETTLE_TIMEOUT_MS must be a positive number of milliseconds, got ${Deno.env.get("SETTLE_TIMEOUT_MS")}`)
  return ms
}

async function openRoute(
  page: PageLike,
  base: string,
  url: string,
): Promise<{ state: string; moving: string | null }> {
  // A route is a real path, so this asks the door for it the way a reader does
  // — the proxy's try_files is what hands back the entry document, and a URL
  // the route table does not answer stays a 404 here rather than a screen that
  // silently never settles. ?clock=manual holds machine after: timers in
  // pending so posed states do not transition out from under the linter.
  const clockUrl = `${url}${url.includes("?") ? "&" : "?"}clock=manual&epoch=2026-01-01T00:00:00Z`
  await page.goto(`${base}${clockUrl}`, { waitUntil: "domcontentloaded" })
  const state = await page
    .waitForFunction(
      () => {
        // The shell's own screen, never a served document's it has not yet
        // replaced: that one is painted but not yet the app.
        const el = document.querySelector("#app .shell-screen:not([hidden]):not([data-served]) .screen")
        const s = el?.getAttribute("data-state")
        return s && s !== "loading" ? s : null
      },
      undefined,
      { timeout: settleTimeout() },
    )
    .then((h) => h.jsonValue() as Promise<string>)
  return { state, moving: await motion(page) }
}

/**
 * Coalesces synchronous `page.evaluate(fn, arg)` checks dispatched in the same
 * microtask tick (`Promise.all([...])`) into a single CDP `Runtime.evaluate`
 * round-trip.
 */
function batchEvaluates(page: PageLike): PageLike {
  let queue: Array<{ fn: unknown; arg: unknown; resolve: (v: unknown) => void; reject: (e: unknown) => void }> = []
  let scheduled = false
  return {
    goto: (url, opts) => page.goto(url, opts),
    waitForFunction: (fn, arg, opts) => page.waitForFunction(fn, arg, opts),
    close: () => page.close(),
    evaluate(fn: unknown, arg?: unknown): Promise<unknown> {
      if (typeof fn !== "function") return page.evaluate(fn, arg)
      return new Promise((resolve, reject) => {
        queue.push({ fn, arg, resolve, reject })
        if (!scheduled) {
          scheduled = true
          queueMicrotask(async () => {
            const batch = queue
            queue = []
            scheduled = false
            if (batch.length === 1) {
              try {
                batch[0].resolve(await page.evaluate(batch[0].fn, batch[0].arg))
              } catch (e) {
                batch[0].reject(e)
              }
              return
            }
            const expr = `Promise.all([${
              batch.map(({ fn: f, arg: a }) => `(${String(f)})(${a === undefined ? "" : JSON.stringify(a)})`).join(",")
            }])`
            try {
              const results = (await page.evaluate(expr)) as unknown[]
              batch.forEach((item, i) => item.resolve(results[i]))
            } catch (e) {
              batch.forEach((item) => item.reject(e))
            }
          })
        }
      })
    },
  }
}

// A screen that locks vertical scrolling (overflow-y: hidden|clip on html,
// body, or [data-screen]) is a viewport-fitted board rather than a scrolling
// document: the document itself must not exceed the viewport height, and every
// visible interactive control outside a scrollable container must sit within
// 0..innerHeight.
export async function checkVerticalFit(page: { evaluate(fn: unknown, arg?: unknown): Promise<unknown> }): Promise<VisualBug[]> {
  return (await page.evaluate(() => {
    const bugs: Array<{ rule: string; description: string; severity: "critical" | "major" | "minor"; element?: string }> = []
    const screenEl = document.querySelector<HTMLElement>("[data-screen]")
    const locked = [document.documentElement, document.body, screenEl]
      .filter((el): el is HTMLElement => el !== null)
      .some((el) => {
        const y = getComputedStyle(el).overflowY
        return y === "hidden" || y === "clip"
      })
    if (!locked) return bugs

    const viewportH = window.innerHeight
    const docHeight = (document.scrollingElement ?? document.documentElement).scrollHeight
    if (docHeight > viewportH + 1) {
      bugs.push({
        rule: "vertical-overflow",
        description: `Document height (${docHeight}px) exceeds locked viewport (${viewportH}px) by ${docHeight - viewportH}px`,
        severity: "critical",
      })
    }

    const clippedAway = (el: Element): boolean => {
      for (let a: Element | null = el; a; a = a.parentElement) {
        const box = a.getBoundingClientRect()
        if (box.width > 1 && box.height > 1) continue
        const s = getComputedStyle(a)
        if (s.overflow !== "visible" || s.clipPath !== "none") return true
      }
      return false
    }
    const inScrollableY = (el: Element): boolean => {
      for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        const y = getComputedStyle(a).overflowY
        if ((y === "auto" || y === "scroll") && a.scrollHeight > a.clientHeight + 1) return true
      }
      return false
    }
    const name = (el: Element) =>
      el.getAttribute("data-testid") || el.getAttribute("aria-label") ||
      el.textContent?.trim().slice(0, 30) || el.tagName.toLowerCase()

    for (const el of document.querySelectorAll('button, a[href], input, textarea, select, [role="button"], [tabindex="0"]')) {
      const htmlEl = el as HTMLElement
      if (!htmlEl.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) continue
      if (htmlEl.closest('[inert],[aria-hidden="true"]') || clippedAway(htmlEl) || inScrollableY(htmlEl)) continue
      const rect = htmlEl.getBoundingClientRect()
      if (rect.width * rect.height === 0) continue
      if (rect.top < -1 || rect.bottom > viewportH + 1) {
        const id = name(htmlEl)
        bugs.push({
          rule: "vertical-overflow",
          description: `"${id}" overflows locked viewport vertically (${Math.round(rect.top)}..${Math.round(rect.bottom)} against 0..${viewportH})`,
          severity: "critical",
          element: id,
        })
      }
    }
    return bugs
  })) as VisualBug[]
}

export async function checkUnstyledControls(page: { evaluate(fn: unknown, arg?: unknown): Promise<unknown> }): Promise<VisualBug[]> {
  return (await page.evaluate(() => {
    const bugs: Array<{ rule: string; description: string; severity: "critical" | "major" | "minor"; element?: string }> = []
    const skipInput = new Set(["hidden", "checkbox", "radio", "range", "color", "file"])
    const uaBorderColors = new Set(["rgb(118, 118, 118)", "rgb(133, 133, 133)"])
    const desc = (el: Element) => {
      const id = el.getAttribute("id")
      const cls = [...el.classList].slice(0, 2).map((c) => `.${c}`).join("")
      return `<${el.tagName.toLowerCase()}${id ? `#${id}` : ""}${cls}>`
    }
    for (const el of document.querySelectorAll("button, input, select, textarea")) {
      const htmlEl = el as HTMLElement
      const tag = htmlEl.tagName.toLowerCase()
      if (tag === "input" && skipInput.has((htmlEl.getAttribute("type") ?? "text").toLowerCase())) continue
      if (!htmlEl.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true })) continue
      if (htmlEl.closest('[inert],[aria-hidden="true"]')) continue
      const rect = htmlEl.getBoundingClientRect()
      if (rect.width * rect.height === 0) continue
      const s = getComputedStyle(htmlEl)
      const label = htmlEl.closest("label, fieldset")
      const labelStyled = label !== null && getComputedStyle(label).borderTopStyle !== "none" &&
        parseFloat(getComputedStyle(label).borderTopWidth) > 0
      const rawBevel = s.borderTopStyle === "outset" || s.borderTopStyle === "inset"
      const rawUaSelect = tag === "select" && s.appearance === "auto" && !labelStyled &&
        parseFloat(s.borderTopWidth) > 0 && uaBorderColors.has(s.borderTopColor)
      const disguisedSelectPopup = tag === "select" && s.appearance === "none"
      if (rawBevel || rawUaSelect || disguisedSelectPopup) {
        const element = desc(htmlEl)
        bugs.push({
          rule: "unstyled-control",
          description: disguisedSelectPopup
            ? `${element} sets appearance: none on a native <select>, which leaves its open dropdown popup unstyled; use a [popover] [role="listbox"] picker or ::picker(select)`
            : `${element} renders with the browser's default UA control surface`,
          severity: "critical",
          element,
        })
      }
    }
    return bugs
  })) as VisualBug[]
}

/**
 * Hold until the screen stops becoming itself: no DOM mutation, no geometry
 * change, no image still loading, for one quiet interval.
 *
 * Mutation matters as much as motion: a machine writes `data-state` without
 * moving a box, and a predicate watching only geometry would clear the screen
 * before the state a check reads has landed.
 *
 * Console messages need no separate window: measured across two apps, every
 * error and warning arrived before this predicate cleared, because what logs
 * during boot is what mutates the DOM. An error with no DOM effect at all
 * could still outrun it, and always could.
 *
 * Sampling runs in the page — one round trip for the whole wait, and the
 * geometry never crosses the wire. False means the cap came first, which the
 * caller reports. The cap is armed before anything else is awaited:
 * `page.evaluate` takes no timeout, so a promise that never settles in here
 * would hang the run with no output at all.
 */
export async function settle(
  page: PageLike,
  // Overridable for the one kind of caller that exists to REACH the cap rather
  // than to stay under it. No production caller passes either.
  opts: { capMs?: number; stableMs?: number } = {},
): Promise<boolean> {
  return (await motion(page, opts)) === null
}

/**
 * `settle`'s wait, answering what was still moving when the cap came: the last
 * mutated node, moved box, loading image, running animation or entering
 * screen, so a report names its cause. Null when the screen went quiet.
 */
export async function motion(
  page: PageLike,
  opts: { capMs?: number; stableMs?: number } = {},
): Promise<string | null> {
  const { capMs = SETTLE_CAP_MS, stableMs = SETTLE_STABLE_MS } = opts
  return await page.evaluate(
    ({ stableMs, capMs }: { stableMs: number; capMs: number }) =>
      new Promise<string | null>((resolve) => {
        const named = (node: Node | null | undefined): string => {
          const el = (node?.nodeType === 1 ? node : node?.parentElement) as Element | null | undefined
          if (!el) return "?"
          const cls = [...el.classList].slice(0, 2).map((c) => `.${c}`).join("")
          return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`
        }
        let cause = "the first sample"
        let done = false
        const finish = (quiet: boolean) => {
          if (done) return
          done = true
          observer.disconnect()
          resolve(quiet ? null : cause)
        }
        const cap = setTimeout(() => finish(false), capMs)

        let mutated: string | null = "the document"
        const observer = new MutationObserver((records) => {
          const r = records[records.length - 1]
          mutated = `${r.type}${r.attributeName ? ` ${r.attributeName}` : ""} on ${named(r.target)}`
        })
        observer.observe(document.documentElement, {
          attributes: true,
          characterData: true,
          childList: true,
          subtree: true,
        })

        const boxes = () =>
          [...document.querySelectorAll("*")].map((el) => {
            const r = el.getBoundingClientRect()
            return `${r.x},${r.y},${r.width},${r.height}`
          })
        // Read fresh each sample: an image the second shape inserts is not in
        // any list taken earlier. `complete` covers errored images too, where
        // awaiting decode() would wait on a promise that never settles.
        const loading = () => [...document.images].find((img) => !img.complete)
        // A fade moves no box and mutates no node, and a screen read inside one
        // is a screen at some opacity between the two it will have. The finite
        // ones are waited out, by the rule checkContrast states.
        const fading = () =>
          document.getAnimations().find((a) =>
            a.timeline instanceof DocumentTimeline && a.playState === "running" && a.playbackRate !== 0 &&
            a.effect?.getTiming().iterations !== Infinity
          )
        const entering = () => document.querySelector(".shell-screen[data-entering]")
        const busyRegions = () =>
          (window as unknown as { __prontoBusy?: () => { regions?: number } }).__prontoBusy?.().regions ?? 0

        let previous = boxes()
        let stableSince = performance.now()
        const sample = () => {
          if (done) return
          const now = performance.now()
          const current = boxes()
          const all = document.querySelectorAll("*")
          const moved = current.findIndex((b, i) => b !== previous[i])
          const image = loading()
          const animation = fading()
          const screen = entering()
          const busy = busyRegions()
          const why = mutated ??
            (moved >= 0 || current.length !== previous.length
              ? `a box moved: ${moved >= 0 ? named(all[moved]) : "the element count changed"}`
              : busy > 0
              ? `${busy} region(s) still hydrating or reducing`
              : image
              ? `an image still loading: ${image.currentSrc || image.src}`
              : animation
              ? (() => {
                const effect = animation.effect as KeyframeEffect | null
                const kind = "transitionProperty" in animation
                  ? `transition of ${(animation as CSSTransition).transitionProperty}`
                  : "animationName" in animation
                  ? `animation ${(animation as CSSAnimation).animationName}`
                  : "script animation"
                const timing = effect?.getComputedTiming()
                return `a ${kind} running on ${named(effect?.target)}${effect?.pseudoElement ?? ""}, at ${
                  Math.round(Number(animation.currentTime))
                }ms of ${Math.round(Number(timing?.endTime))}ms`
              })()
              : screen
              ? `a screen entering: ${named(screen)}`
              : null)
          if (why) {
            cause = why
            mutated = null
            previous = current
            stableSince = now
          } else if (now - stableSince >= stableMs) {
            clearTimeout(cap)
            return finish(true)
          }
          setTimeout(sample, 50)
        }
        setTimeout(sample, 50)
      }),
    { stableMs, capMs },
  ) as string | null
}

async function main(appDir: string, viewports: Viewport[] = DEFAULT_VIEWPORTS): Promise<number> {
  const lanes = visualLanes(Deno.env.get("VISUAL_LANES"))
  // Lazily, because playwright touches the environment at module scope and
  // --self-test must stay runnable with no permissions.
  const { chromium } = await import("npm:playwright@1.65.1")
  const base = await baseUrl(appDir)
  const shell = shellDoc(await Deno.readTextFile(`${appDir}/shell/shell.yaml`))
  const routes = routesFrom(shell)
  const floors = floorsFrom(shell)
  const tiers = tiersFrom(shell)
  // One session for the resolver's reads and the browser's alike, minted only
  // where a cluster runs the auth service that mints it: a guest, or a
  // passkey member when the app's fixtures ask for one.
  const fixtures = await readFixtures(appDir)
  const usable = fixtures !== undefined && "writes" in fixtures ? fixtures : undefined
  const session = tiers.server ? await (usable?.session === "passkey" ? passkeySession(base) : guestSession(base)) : undefined

  const markup: Record<string, string> = {}
  for (const route of routes) {
    if (!route.files?.html) continue
    markup[route.path] = resolveMachineMarkup(await Deno.readTextFile(`${appDir}/${route.files.html}`), (shell.cortex as { actors?: Record<string, unknown> } | undefined)?.actors, route.screen)
  }
  const { plans, unplanned } = paramPlans(routes, markup)
  // The app's own requests, as the battery's guest, so a route over rows only
  // their member reads has one the guest owns.
  const fixtureFindings = usable ? await writeFixtures(usable.writes, session, base) : fixtures ? [fixtures as Finding] : []
  const { params, unresolved } = await resolveReadyParams(plans, tiers, crudReader(base, session?.token), settleTimeout())
  // Only browser-owned tab views can be materialized by a live screen; a
  // missing server row stays the coverage hole the reader found.
  const tabHoles = unresolved.filter((hole) => {
    const plan = plans.find((p) => p.route === hole.route && p.param === hole.param)
    return plan !== undefined && tiers.local[plan.table] === "tab" && onDevice(plan, tiers)
  })
  if (tabHoles.length) {
    const browser = await chromium.launch({ args: ["--ignore-certificate-errors"] })
    try {
      const context = await browser.newContext()
      try {
        if (session !== undefined) await context.addInitScript((s) => { if (window === window.top) localStorage.setItem("pronto-token", JSON.stringify(s)) }, session)
        for (const hole of tabHoles) {
          const route = routes.find((r) => r.path === hole.route)
          const parentPath = hole.route.slice(0, hole.route.lastIndexOf("/")) || "/"
          if (!route?.screen || !routes.some((r) => r.path === parentPath)) continue
          const known = params.get(hole.route) ?? {}
          if (parentPath.split("/").some((p) => p.startsWith(":") && !optionalSegment(p) && known[p.slice(1)] === undefined)) continue
          const page = await context.newPage()
          try {
            const found = await resolveRenderedFixture(page, shell, base, route, parentPath, known, hole.param, settleTimeout())
            if (found) { params.set(hole.route, { ...known, ...found }); unresolved.splice(unresolved.indexOf(hole), 1) }
          } finally { await page.close() }
        }
      } finally { await context.close() }
    } finally { await browser.close() }
  }
  const findings: Finding[] = [...fixtureFindings]

  // A route whose param never resolved is a coverage hole, not a pass, and a
  // param nothing plans for is that hole one step earlier.
  for (const hole of unplanned) {
    findings.push({
      severity: "critical",
      path: hole.route,
      message: `no read filters on :${hole.param}, so no fixture can be resolved and this route went unlinted. Give the screen a region whose data-filter pins the param.`,
    })
  }
  for (const hole of unresolved) {
    findings.push({
      severity: "critical",
      path: hole.route,
      message: `no fixture value for :${hole.param} — this route went unlinted. Seed a row the param's read can match, or, for a row only its member reads, name the requests that make the guest own one in ${FIXTURES_FILE}.`,
    })
  }

  // A route whose param never resolved was already reported above; linting it
  // would measure the gone state.
  const live = routes.filter(
    (route) =>
      !route.path.split("/").some(
        (s) => s.startsWith(":") && !optionalSegment(s) && params.get(route.path)?.[s.slice(1)] === undefined,
      ),
  )

  const lintRoute = async (context: ContextLike, viewport: Viewport, route: Route, out: Finding[]) => {
    const url = fillRoute(route.path, params.get(route.path) ?? {})
    const where = `${viewport.name} ${route.path}`
    // Opening the page is inside the report: at eight pages in flight the
    // browser can refuse one, and a lane that threw would take every finding
    // both boards had collected with it.
    let page: PageLike
    let console_: ReturnType<typeof captureConsole>
    try {
      page = await context.newPage()
      // Armed before navigation: the leak this hunts is transient by nature —
      // a binding's brace text painted during the hydration window — so the
      // sampler must be watching from the first frame. innerText is the
      // rendered projection: it never sees a <template>'s content, script or
      // style text (an inline script templating {dx} is not a leak), or the
      // data-* attributes the binder consumes — so anything matched was
      // really painted. No static rule catches an unbound placeholder.
      // The binding grammar is the renderer's, handed in as the source and
      // flags of the whole-text regex fragment.js exports, since an init
      // script cannot import.
      await (page as { addInitScript?: (fn: (arg: [string, string]) => void, arg: [string, string]) => Promise<void> })
        .addInitScript?.(([source, flags]: [string, string]) => {
        const BRACES = new RegExp(source, flags)
        const leaks = new Set<string>()
        // The brace spellings painted on the page that no `data-verbatim` region
        // accounts for. One scan, installed on the window so the settled read
        // below runs the very same one: a rule the sampler honours and the read
        // does not is a rule an app cannot satisfy. A region that declares its
        // braces is subtracted by COUNT, not by spelling — a leak spelling the
        // same binding elsewhere is one brace more than the declaration
        // encloses, and stays a leak — and only while it is rendered, since an
        // unrendered element's innerText is its textContent, which the body's
        // projection never counted. Outermost regions only, so a nested one is
        // not subtracted twice. An authored attribute arrives with its stamped
        // item and a template's content is not in innerText, so there is no
        // window in which text is painted and its declaration is not yet on it.
        const standing = (text: string): string[] => {
          const count = (s: string) => {
            const c = new Map<string, number>()
            for (const m of s.match(BRACES) ?? []) c.set(m, (c.get(m) ?? 0) + 1)
            return c
          }
          const found = count(text)
          if (found.size > 0) {
            for (const el of document.querySelectorAll<HTMLElement>("[data-verbatim]")) {
              if (el.parentElement?.closest("[data-verbatim]")) continue
              // A `display: contents` region has no box of its own and answers
              // checkVisibility() false while its text is painted; its parent
              // holds the answer.
              const rendered = el.checkVisibility() ||
                (getComputedStyle(el).display === "contents" && (el.parentElement?.checkVisibility() ?? false))
              if (!rendered) continue
              for (const [m, n] of count(el.innerText ?? "")) found.set(m, (found.get(m) ?? 0) - n)
            }
          }
          return [...found].filter(([, n]) => n > 0).map(([m]) => m)
        }
        const w = window as unknown as { __placeholderLeaks: Set<string>; __standingBraces: () => string[] }
        w.__placeholderLeaks = leaks
        w.__standingBraces = () => standing(document.body?.innerText ?? "")
        const tick = () => {
          const t = document.body?.innerText
          if (t !== undefined && t !== "") {
            for (const m of standing(t)) leaks.add(m)
          }
          if (leaks.size < 20) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, [PLACEHOLDERS.source, PLACEHOLDERS.flags])
      // Before navigation for the same reason as the sampler above; armCLS
      // states why it cannot be anywhere else.
      await armCLS(page as never)
      console_ = captureConsole(page as never)
    } catch (err) {
      out.push({
        severity: "critical",
        path: url,
        message: `${where}: no page to lint in — ${err instanceof Error ? err.message : String(err)}`,
      })
      // The page is open whenever newPage was what succeeded, and the lanes
      // reach browser.close() only after every route: leaving it would hold
      // one per failure for the rest of the run.
      await page!?.close().catch(() => {})
      return
    }
    try {
      const { state, moving } = await openRoute(page, base, url)
      if (state === "gone") {
        out.push({
          severity: "major",
          path: url,
          message: `${where}: rendered the gone state, so nothing below was measured — the fixture value is stale.`,
        })
        return
      }
      if (moving !== null) {
        out.push({
          severity: "major",
          path: url,
          message: `${where}: still moving after ${SETTLE_CAP_MS}ms (${moving}), so everything below measured a moving screen.`,
        })
      }
      const p = page as never
      const b = batchEvaluates(page) as never
      // theme-stability is absent by design: it toggles a `.dark` class,
      // and pronto themes through prefers-color-scheme plus a `-dark`
      // state suffix, so the toggle changes no computed colour and the
      // check passes without measuring.
      const bugs: VisualBug[] = (
        await Promise.all([
          checkInteractiveOverlap(b),
          checkHorizontalOverflow(b),
          checkVerticalFit(b),
          checkUnstyledControls(b),
          checkClippedContent(b),
          checkFocusableInvisible(b),
          checkConstrainedImages(b),
          checkViewportBounds(b),
          checkTouchTargets(b, { minSize: floors.touch }),
          checkFocusOrder(b),
          checkClippedControls(b),
          checkAlignmentDrift(b),
          checkGridBaseline(b),
          checkWhiteSpace(b),
          checkEmptyStrip(b),
          checkCLS(b),
        ])
      ).flat()
      // After the parallel batch: checkContrast says why.
      bugs.push(...await checkContrast(p))
      bugs.push(...analyzeConsole(console_, { ignore: IGNORE }))
      let consoleCursor = console_.messages.length
      // The sampler above and this settled read are one scan over one projection,
      // taken at two times: it catches braces painted during hydration, this
      // catches braces still standing. Neither can tell a leak from an app that
      // renders braces ON PURPOSE, and one does — a screen quoting a vendor's
      // token-naming convention spells a binding without being one — so
      // `data-verbatim` subtracts what it encloses from both, through the one
      // scan the init script installed on the window.
      const leaked = (await page.evaluate(() => {
        const w = window as unknown as { __placeholderLeaks?: Set<string>; __standingBraces?: () => string[] }
        return [...new Set([...(w.__placeholderLeaks ?? []), ...(w.__standingBraces?.() ?? [])])]
      })) as string[]
      if (leaked.length > 0) {
        bugs.push({
          severity: "critical",
          rule: "placeholder-leak",
          description: `rendered binding text reached the screen: ${leaked.slice(0, 5).join(", ")}` +
            (leaked.length > 5 ? ` (+${leaked.length - 5} more)` : ""),
        })
      }
      for (const b of bugs) {
        out.push({
          severity: b.severity,
          path: url,
          message: `${where} [${b.rule}] ${b.description}`,
        })
      }

      // Machine-posed frames: if the route's screen declares [data-machine] charts,
      // pose each discrete machine state in-memory via __prontoPose and assert
      // visual invariants without full page reloads.
      const routeHtml = markup[route.path]
      if (routeHtml) {
        // A row seeded from the row it is nested in names that row's columns,
        // and posing it here would write the placeholders themselves: nothing
        // this pass holds binds them, as check-machines says of a stamped chart.
        const regions = machineRegions(routeHtml).filter((reg) => !PLACEHOLDER.test(reg.emptyRow ?? ""))
        if (regions.length > 0) {
          const allRegionInfos: MachineRegionInfo[] = []
          const baseRows: Record<string, Record<string, unknown>> = {}
          for (const reg of regions) {
            const parsedMachine: Machine = JSON.parse(reg.machine)
            const emptyObj = reg.emptyRow ? JSON.parse(reg.emptyRow) : {}
            if (emptyObj.id === "") delete emptyObj.id
            const prev = baseRows[reg.table] ?? { ...(tiers.seed[reg.table]?.[0] ?? {}) }
            for (const [k, v] of Object.entries(emptyObj)) {
              if (v !== "" || !(k in prev)) prev[k] = v
            }
            baseRows[reg.table] = prev
            const infos = extractRegions(parsedMachine, reg.table)
            allRegionInfos.push(...infos)
          }
          const frames = generateCoveringArrayFrames(allRegionInfos, baseRows)
          const contrastChecked = new Set<string>()
          for (const f of frames) {
            const settled = (await page.evaluate(
              async ({
                tables,
                capMs,
              }: {
                tables: Record<string, Record<string, unknown>>
                capMs: number
              }) => {
                const w = window as unknown as {
                  __prontoPose?: (t: string, r: Record<string, unknown>) => Promise<void>
                  __prontoBusy?: () => { regions: number; waits: number }
                }
                if (typeof w.__prontoPose !== "function") return { posed: false, quiet: true }
                let mutated = false
                const observer = new MutationObserver(() => {
                  mutated = true
                })
                observer.observe(document.documentElement, {
                  attributes: true,
                  characterData: true,
                  childList: true,
                  subtree: true,
                })
                try {
                  for (const [table, row] of Object.entries(tables)) {
                    await w.__prontoPose(table, row)
                  }
                  const fastForward = () => {
                    for (const a of document.getAnimations()) {
                      if (
                        a.timeline instanceof DocumentTimeline &&
                        a.playState === "running" &&
                        a.playbackRate !== 0 &&
                        a.effect?.getTiming().iterations !== Infinity
                      ) {
                        const target = (a.effect as KeyframeEffect | null)?.target as Element | null
                        const drivesHandler =
                          target?.closest?.("[data-on-animationend],[data-machine*='animationend']") !== null
                        if ("transitionProperty" in a || drivesHandler) a.cancel()
                        else {
                          try {
                            a.finish()
                          } catch {
                            a.cancel()
                          }
                        }
                      }
                    }
                  }
                  const deadline = performance.now() + capMs
                  let calmFrames = 0
                  while (performance.now() < deadline) {
                    fastForward()
                    if ((w.__prontoBusy?.().regions ?? 0) === 0 && !mutated) {
                      calmFrames += 1
                      if (calmFrames >= 2) break
                    } else {
                      calmFrames = 0
                    }
                    mutated = false
                    await new Promise((r) => requestAnimationFrame(() => r(undefined)))
                  }
                  fastForward()
                } finally {
                  observer.disconnect()
                }
                const busy = (w.__prontoBusy?.().regions ?? 0) > 0
                const loading = [...document.images].some((img) => !img.complete)
                const entering = document.querySelector(".shell-screen[data-entering]") !== null
                return { posed: true, quiet: !busy && !loading && !entering }
              },
              { tables: f.tables ?? { [regions[0].table]: f.row }, capMs: SETTLE_CAP_MS },
            )) as { posed: boolean; quiet: boolean }
            if (!settled.posed) continue
            const moving = settled.quiet ? null : await motion(page)
            if (moving !== null) {
              out.push({
                severity: "major",
                path: url,
                message: `${where} [${f.name}:${f.state}]: still moving after ${SETTLE_CAP_MS}ms (${moving}), so everything below measured a moving screen.`,
              })
            }

            const frameBugs: VisualBug[] = (
              await Promise.all([
                checkInteractiveOverlap(b),
                checkHorizontalOverflow(b),
                checkVerticalFit(b),
                checkUnstyledControls(b),
                checkClippedContent(b),
                checkFocusableInvisible(b),
                checkConstrainedImages(b),
                checkViewportBounds(b),
                checkTouchTargets(b, { minSize: floors.touch }),
                checkFocusOrder(b),
                checkClippedControls(b),
                checkAlignmentDrift(b),
                checkGridBaseline(b),
                checkWhiteSpace(b),
                checkEmptyStrip(b),
              ])
            ).flat()
            // Geometry checks run on every pairwise interaction; checkContrast
            // flips color-scheme and rasterizes via CDP, so it runs once per
            // distinct (field, state) invariant on each route and viewport.
            const invariantKeys = Object.entries(f.visualInvariants).map(([k, v]) => `${k}=${v}`)
            if (invariantKeys.some((k) => !contrastChecked.has(k))) {
              for (const k of invariantKeys) contrastChecked.add(k)
              frameBugs.push(...await checkContrast(p))
            }
            const frameConsole = console_.messages.slice(consoleCursor)
            consoleCursor = console_.messages.length
            frameBugs.push(...analyzeConsole({ messages: frameConsole, dispose: () => {} }, { ignore: IGNORE }))

            for (const b of frameBugs) {
              out.push({
                severity: b.severity,
                path: url,
                message: `${where} [${f.name}:${f.state}] [${b.rule}] ${b.description}`,
              })
            }
          }
          // A posed row on a device table outlives this route (the collection
          // persists it), so the next route's base frame would wear the last
          // frame's state — its theme. Those base rows go back before it; a
          // tab row is the next route's to rebuild.
          const persisted = Object.fromEntries(Object.entries(baseRows).filter(([table]) => tiers.local[table] === "device"))
          if (Object.keys(persisted).length > 0) await page.evaluate(async (tables: Record<string, Record<string, unknown>>) => {
            const w = window as unknown as { __prontoPose?: (t: string, r: Record<string, unknown>) => Promise<void> }
            if (typeof w.__prontoPose !== "function") return
            for (const [table, row] of Object.entries(tables)) await w.__prontoPose(table, row)
            // The way back runs the same transitions the frame ran; a contrast
            // pass that rasterized mid-way would read a colour that is neither.
            await Promise.race([
              Promise.allSettled(document.getAnimations().map((a) => a.finished)),
              new Promise((r) => setTimeout(r, 500)),
            ])
          }, persisted)
        }
      }
    } catch (err) {
      // What the page logged is the only account of a screen that never left
      // loading.
      const logged = console_.messages.map((m) => `${m.type}: ${m.text}`).join(" | ")
      out.push({
        severity: "critical",
        path: url,
        message: `${where}: could not be linted — ${err instanceof Error ? err.message : String(err)}${logged ? ` (console: ${logged})` : ""}`,
      })
    } finally {
      console_.dispose()
      // A page whose browser already died throws on close; the findings this
      // route produced are worth more than the tidy teardown.
      await page.close().catch(() => {})
    }
  }

  // Each job owns the findings it produces. The lanes finish in whatever order
  // they finish, and the output stays in viewport-then-route order — so the
  // order is stable run to run even though the set need not be: a console
  // message or a screen that misses the settle cap is wall-clock dependent.
  const boards = viewports.map((viewport) => ({
    viewport,
    failure: [] as Finding[],
    jobs: live.map((route) => ({ route, out: [] as Finding[] })),
  }))

  // The door is TLS on a certificate Caddy's own CA signs, which this browser
  // does not trust; ignoring it lets the lint drive h2 without a trust install.
  // Browser-wide, because a context's ignoreHTTPSErrors does not reach the
  // service worker's script fetch.
  const browser = await chromium.launch({ args: ["--ignore-certificate-errors"] })
  try {
    for (const { viewport, failure, jobs } of boards) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
      })
      try {
        // The shell reads its session only behind `auth.required`, which a
        // browser-only app never declares, so it is written only where minted.
        if (session !== undefined) {
          await context.addInitScript((s) => { if (window === window.top) localStorage.setItem("pronto-token", JSON.stringify(s)) }, session)
        }
        let next = 0
        const lane = async () => {
          for (;;) {
            const job = jobs[next++]
            if (!job) return
            await lintRoute(context, viewport, job.route, job.out)
          }
        }
        await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, lane))
      } catch (err) {
        failure.push({
          severity: "critical",
          path: "shell/shell.yaml",
          message: `${viewport.name}: the viewport went unlinted — ${err instanceof Error ? err.message : String(err)}`,
        })
      } finally {
        await context.close().catch(() => {})
      }
    }
  } finally {
    await browser.close()
  }
  findings.push(...boards.flatMap((b) => [...b.failure, ...b.jobs.flatMap((j) => j.out)]))

  console.log(JSON.stringify(findings, null, 2))
  const critical = findings.filter((f) => f.severity === "critical")
  if (critical.length) {
    // Restated last: a runner's log keeps its tail, and the report above
    // runs to megabytes a builder clips.
    for (const f of critical) console.error(`critical ${f.path}: ${f.message}`)
    console.error(`\ncheck-visual: ${critical.length} critical finding(s); ${findings.length - critical.length} advisory.`)
    return 1
  }
  console.error(`check-visual: no critical findings; ${findings.length} advisory.`)
  return 0
}

function selfTest() {
  // Shaped like a real emitted shell.yaml: routes carry `files`, never
  // `reads`. A fixture shaped the other way lets paramPlans pass here while
  // planning nothing for any app, which is a green self-test over a lint
  // that opens no parametrized route.
  const yaml = [
    "routes:",
    "  - path: /",
    "    files:",
    "      html: shell/screens/home.html",
    "  - path: '/article/:slug'",
    "    files:",
    "      html: shell/screens/article.html",
    "  - path: '/tag/:name'",
    "    files:",
    "      html: shell/screens/tag.html",
    "  - path: '/older/:when'",
    "    files:",
    "      html: shell/screens/older.html",
    "  - path: '/search/:q'",
    "    files:",
    "      html: shell/screens/search.html",
    "  - path: '/profile/:handle'",
    "    files:",
    "      html: shell/screens/profile.html",
    "  - path: '/category/:id'",
    "    files:",
    "      html: shell/screens/category.html",
    "  - path: '/entry/:id'",
    "    files:",
    "      html: shell/screens/entry.html",
  ].join("\n")
  const markup: Record<string, string> = {
    "/article/:slug": `<div data-live="article" data-filter="slug=eq.{param.slug}"></div>`,
    "/tag/:name": `<div data-live="article" data-filter="article_tag.tag=eq.{param.name}&amp;limit=20"></div>`,
    "/older/:when": `<div data-live="article_stats" data-filter="created_at=lt.{param.when}&amp;limit=20"></div>`,
    "/search/:q": `<div data-live="article" data-filter="search=plfts(simple).{param.q}&amp;limit=20"></div>`,
    // Printed, never filtered on — the shape no fixture can come from.
    "/profile/:handle": `<h1 data-text="{param.handle}"></h1><div data-live="article"></div>`,
    // One name, two tables. Both plans must survive.
    "/category/:id": `<div data-live="category" data-filter="id=eq.{param.id}"></div>`,
    "/entry/:id": `<div data-live="expense" data-filter="id=eq.{param.id}"></div>`,
  }
  const routes = routesFrom(yaml)
  // The floors ride the same file. Pinned here because the number is one
  // declaration shared with #scale's --min-* rungs, and a lint that fell back
  // to its own constant would let the two drift apart.
  const floors = floorsFrom("floors:\n  touch: 24\n" + yaml)
  if (floors.touch !== 24) throw new Error(`floors.touch: got ${floors.touch}, want 24`)
  let raised = ""
  try {
    floorsFrom(yaml)
  } catch (e) {
    raised = (e as Error).message
  }
  if (raised !== "no floors.touch in shell.yaml; run plugins/pronto/write.ts") {
    throw new Error(`a shell.yaml with no floors must raise, got ${JSON.stringify(raised)}`)
  }
  const { plans, unplanned } = paramPlans(routes, markup)
  const by = Object.fromEntries(plans.map((p) => [p.route, p]))
  const eq = (got: unknown, want: unknown, what: string) => {
    const g = JSON.stringify(got), w = JSON.stringify(want)
    if (g !== w) throw new Error(`${what}: got ${g}, want ${w}`)
  }
  eq(routes.length, 8, "route count")
  // A plan carries its region's whole filter; a case whose region says more
  // than the one clause spells it.
  const plan = (route: string, rest: Record<string, string>) => ({
    route,
    ...rest,
    filter: rest.filter ?? `${rest.column}=${rest.op}.{param.${rest.param}}`,
  })
  eq(by["/article/:slug"], plan("/article/:slug", { param: "slug", table: "article", column: "slug", op: "eq" }), "slug plan")
  eq(
    by["/tag/:name"],
    plan("/tag/:name", { param: "name", table: "article", column: "article_tag.tag", op: "eq", filter: "article_tag.tag=eq.{param.name}&limit=20" }),
    "embedded column plan",
  )
  eq(
    by["/older/:when"],
    plan("/older/:when", { param: "when", table: "article_stats", column: "created_at", op: "lt", filter: "created_at=lt.{param.when}&limit=20" }),
    "cursor plan",
  )
  eq(
    by["/search/:q"],
    plan("/search/:q", { param: "q", table: "article", column: "search", op: "plfts(simple)", filter: "search=plfts(simple).{param.q}&limit=20" }),
    "full-text plan",
  )
  // The regression: one `:id` over two tables. Keyed by the name alone, the
  // second route is filled with the first route's row and lints the gone
  // state — clean, and measuring nothing.
  eq(by["/category/:id"]?.table, "category", "a shared param name keeps its own route's table")
  eq(by["/entry/:id"]?.table, "expense", "and the second route is not answered by the first")
  // The regression: a param only ever printed plans nothing, and saying so is
  // the difference between a reported hole and a silent pass.
  eq(
    unplanned,
    [{ route: "/profile/:handle", param: "handle" }],
    "a param nothing filters on is reported, not dropped",
  )
  const namedReadPlan = paramPlans(
    [{ path: "/study/:id" }],
    { "/study/:id": `<div data-live="study_session" data-read-deck="deck?id=eq.{param.id}"></div>` },
  )
  eq(
    namedReadPlan.plans,
    [plan("/study/:id", { param: "id", table: "deck", column: "id", op: "eq" })],
    "a param pinned via data-read-* is planned from that named read's table",
  )
  eq(namedReadPlan.unplanned, [], "a param planned via data-read-* is not unplanned")
  eq(fillRoute("/article/:slug", { slug: "a b" }), "/article/a%20b", "fillRoute encodes")
  eq(embedSelect("slug"), "slug", "plain column selects itself")
  eq(embedSelect("article_tag.tag"), "article_tag(tag)", "one hop")
  // Truncating this to two segments selects a relation instead of a column and
  // resolves the fixture to "[object Object]", which fills a route that then
  // lints an empty screen — clean, and measuring nothing.
  eq(embedSelect("note_label.label.name"), "note_label(label(name))", "two hops")
  eq(
    embedSelect("team.slug", "player.slug=eq.everson"),
    "team(slug),player!inner(slug)",
    "dotted context filter embeds inner resource",
  )
  eq(embedValue({ slug: "s" }, "slug"), "s", "plain value")
  eq(embedValue({ article_tag: [{ tag: "t" }] }, "article_tag.tag"), "t", "through a to-many hop")
  eq(
    embedValue({ note_label: [{ label: { name: "n" } }] }, "note_label.label.name"),
    "n",
    "through two hops, the second to-one",
  )
  eq(contrastFloor(12, 400), 4.5, "body text floor")
  eq(contrastFloor(24, 400), 3, "24px is large text")
  eq(contrastFloor(19, 700), 3, "18.66px at 700 is large text")
  eq(contrastFloor(19, 400), 4.5, "18.66px at 400 is not")
  eq(contrastRatio([0, 0, 0], [255, 255, 255]), 21, "black on white is the criterion's 21")
  eq(Math.round(contrastRatio([119, 119, 119], [255, 255, 255]) * 100) / 100, 4.48, "#777 on white misses AA")
  eq(contrastRatio([255, 255, 255], [0, 0, 0]), contrastRatio([0, 0, 0], [255, 255, 255]), "the ratio has no direction")
  eq(parseViewports().length, 4, "default has 4 viewports")
  eq(parseViewports("baseline").length, 3, "baseline has 3 viewports")
  eq(parseViewports("phone,desktop").map((v) => v.name), ["phone", "desktop"], "comma-separated")

  const batchExprs: string[] = []
  const batched = batchEvaluates({
    goto: () => Promise.resolve(null),
    waitForFunction: () => Promise.resolve({ jsonValue: () => Promise.resolve(null) }),
    close: () => Promise.resolve(),
    evaluate: (fn: unknown) => {
      batchExprs.push(String(fn))
      return Promise.resolve([10, 20])
    },
  })
  return Promise.all([
    batched.evaluate((x: number) => x + 1, 9),
    batched.evaluate((y = 20) => y),
  ]).then((res) => {
    eq(res, [10, 20], "batchEvaluates resolves each caller in order")
    eq(batchExprs.length, 1, "batchEvaluates coalesces synchronous calls into one round-trip")
    eq(batchExprs[0].includes("undefined"), false, "batchEvaluates omits undefined argument")
    console.log("check-visual: self-test ok")
  })
}

if (import.meta.main) {
  const args = [...Deno.args]
  if (args.includes("--self-test")) {
    await selfTest()
    Deno.exit(0)
  }

  if (args.includes("--help") || args.includes("-h")) {
    console.log("usage: check-visual.ts [--viewports=...] <app dir> | --self-test");
    console.log("\nViewports options: default (all 4), baseline (phone, tablet, laptop), or comma-separated names:");
    console.log("  phone:   393x852  (Mobile phone standard)");
    console.log("  tablet:  820x1180 (Tablet / iPad Air 10.9\")");
    console.log("  laptop:  1512x982 (Laptop / MacBook Pro 14\")");
    console.log("  desktop: 1920x1080 (Full HD Desktop 1080p)");
    Deno.exit(0);
  }

  let viewportSpec: string | undefined = undefined
  if (Deno.permissions?.querySync?.({ name: "env", variable: "VIEWPORTS" })?.state === "granted") {
    viewportSpec = Deno.env.get("VIEWPORTS")
  }
  const filteredArgs: string[] = []
  for (const a of args) {
    if (a.startsWith("--viewports=")) {
      viewportSpec = a.slice("--viewports=".length)
    } else if (a.startsWith("--viewport=")) {
      viewportSpec = a.slice("--viewport=".length)
    } else {
      filteredArgs.push(a)
    }
  }

  const [appDir] = filteredArgs
  if (!appDir) {
    console.error("usage: check-visual.ts [--viewports=...] <app dir> | --self-test")
    Deno.exit(1)
  }

  const viewports = parseViewports(viewportSpec)
  Deno.exit(await main(appDir, viewports))
}
