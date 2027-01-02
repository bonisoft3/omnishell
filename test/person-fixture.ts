// An app behind required sign-in with one `ssr: "ppr"` screen, as a release
// runs it: the frame made by render-documents.ts, the renderer a process of its
// own, and a door that answers each person's token with that person's rows.
import { FIXTURE_CARRIERS } from "../interpreter/fixture-types.js"

const ROOT = new URL("../", import.meta.url)
const encode = (value: unknown) => btoa(JSON.stringify(value)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
const field = (name: string) => ({ name, type: "string", ...(name === "id" ? { pk: true } : {}) })

export const sessionOf = (name: string) => ({
  user: { id: name },
  token: `${encode({ alg: "none" })}.${encode({ sub: name, role: "app_user", iss: "mecha:stack", acr: "1", exp: 4e9 })}.x`,
})
export const cookieOf = (name: string) => `__Host-mecha_session=${name}`

export const SCREEN = `<section class="screen" data-screen="home"><h1>Household</h1>
<ul data-live="member" data-order="id.asc" data-empty="No members"><template data-item><li class="member" data-text="{name}"></li></template></ul>
<p>Duties</p>
<ul data-live="duty" data-order="id.asc" data-empty="No duties"><template data-item><li class="duty" data-text="{name}"></li></template></ul></section>`

/** Hides its lists while it loads, as a screen with a skeleton does, and
 * answers a tap on a member, a member's form and a new duty with one write each. */
export const ACTING = {
  "shell/screens/home.html": `<section class="screen" data-screen="home"><h1>Household</h1>
<p class="skeleton">One moment</p><p class="none">Nobody yet</p>
<ul data-live="member" data-order="id.asc" data-handler="done" data-reads="member"><template data-item><li class="member"><span class="name" data-text="{name}"></span> <button type="button" class="done" data-on-click="done">Done</button>
<form data-on-submit="done"><input name="note" aria-label="Note"><button type="submit">Send</button></form></li></template></ul>
<form data-entity="duty" data-action="create"><input name="name" required aria-label="Duty"><button type="submit">Add</button></form>
<ul data-live="duty" data-order="id.asc"><template data-item><li class="duty" data-text="{name}"></li></template></ul></section>`,
  "shell/screens/home.css": `[data-screen="home"] :is(.skeleton, .none) { display: none; }
[data-screen="home"][data-state="loading"] .skeleton, [data-screen="home"][data-state="empty"] .none { display: block; }
[data-screen="home"][data-state="loading"] ul { display: none; }`,
  "shell/handlers/done.js": `({ event }) => ({ updates: [{ op: "patch", entity: "member", id: event.id, row: { name: "done" } }] })`,
}

export type Ask = { who: string | null; table: string; cookie: string | null; method: string }

export async function personApp({ limitMs = 5000, queue = 8, doorPath = "", home, path = "/", entry, files: own = {}, policy, before = async () => {}, door = async () => {} }: {
  limitMs?: number
  /** Renders active or waiting. Four run at once, or all of them where fewer. */
  queue?: number
  /** Where the renderer finds the door under its origin, as a sidecar places it. */
  doorPath?: string
  /** The entry's `data-home`. */
  home?: string
  /** The `ssr: "ppr"` screen's own address. */
  path?: string
  /** The app's `auth.entry`. Its rpc answers "manager", and "visitor" to cleo. */
  entry?: { rpc: string; admit: string; redirect: string }
  /** The app's files that are not the fixture's own. */
  files?: Record<string, string>
  /** The Content-Security-Policy of every page, in its header and its head. */
  policy?: string
  /** Runs before the door answers a read, or a session exchange; may answer it. */
  before?: (ask: Ask) => Promise<Response | void>
  /** Runs before any other answer of the door; may be the answer. */
  door?: (req: Request) => Promise<Response | void>
} = {}) {
  const dir = await Deno.makeTempDir({ prefix: "person-render-" })
  const files: Record<string, string> = {
    "shell/index.html": `<!doctype html><html${home === undefined ? "" : ` data-home="${home}"`}><head>${policy === undefined ? "" : `<meta http-equiv="Content-Security-Policy" content="${policy}">`}<base href="/shell/"><title>Home</title><link rel="stylesheet" href="shell.css"></head><body><main id="app"></main><script type="module" src="./boot.js"></script></body></html>`,
    "shell/shell.css": "",
    "shell/design.css": "",
    "shell/boot.js": `import { createShell } from "/omnishell/interpreter/shell.js";
      createShell({ config: "./shell.json", mount: document.getElementById("app"), worker: "/offline-first-sw.js" }).then(() => { document.body.dataset.booted = ""; });`,
    "shell/shell.json": JSON.stringify({
      app: "household",
      auth: { required: true, guests: false, service: "/auth", ...(entry ? { entry } : {}) },
      tables: ["member", "duty"],
      read: { member: "lazy", duty: "lazy" },
      access: { member: { scope: "private", owner: "owner" }, duty: { scope: "private", owner: "owner" } },
      schema: Object.fromEntries(["member", "duty"].map((t) => [t, { durability: "server", fields: ["id", "owner", "name"].map(field) }])),
      carriers: FIXTURE_CARRIERS,
      routes: [
        { path, screen: "home", ssr: "ppr", prerender: true, nav: { label: "Home" }, states: ["loading", "empty", "populated"], files: { html: "shell/screens/home.html", css: "shell/screens/home.css", handlers: Object.keys(own).filter((name) => name.startsWith("shell/handlers/")) } },
        { path: "/other", screen: "other", ssr: "spa", nav: { label: "Other" }, files: { html: "shell/screens/other.html", css: "shell/screens/home.css", handlers: [] } },
      ],
    }),
    "shell/screens/home.html": SCREEN,
    "shell/screens/home.css": "",
    "shell/screens/other.html": `<section class="screen" data-screen="other"><h1>Other</h1></section>`,
    ...own,
  }
  for (const [name, text] of Object.entries(files)) {
    await Deno.mkdir(`${dir}/${name.split("/").slice(0, -1).join("/")}`, { recursive: true })
    await Deno.writeTextFile(`${dir}/${name}`, text)
  }

  const asks: Ask[] = []
  const abort = new AbortController()
  let renderer = ""
  const server = Deno.serve({ hostname: "127.0.0.1", port: 0, signal: abort.signal, onListen() {} }, async (req) => {
    const res = await answer(req)
    if (policy === undefined || !res.headers.get("content-type")?.startsWith("text/html")) return res
    const headers = new Headers(res.headers)
    headers.set("content-security-policy", policy)
    return new Response(res.body, { status: res.status, headers })
  })
  const answer = async (req: Request): Promise<Response> => {
    const answered = await door(req)
    if (answered) return answered
    const asked = new URL(req.url).pathname
    const pathname = doorPath !== "" && asked.startsWith(`${doorPath}/`) ? asked.slice(doorPath.length) : asked
    const cookie = req.headers.get("cookie")
    if (pathname === "/test/signin") {
      const headers = new Headers()
      headers.append("set-cookie", `${cookieOf(new URL(req.url).searchParams.get("who")!)}; Path=/; Secure; HttpOnly; SameSite=Lax`)
      headers.append("set-cookie", "mecha_session_hint=1; Path=/")
      return new Response(null, { headers })
    }
    if (pathname === "/auth/session") {
      const name = /__Host-mecha_session=(\w+)/.exec(cookie ?? "")?.[1]
      const refused = await before({ who: null, table: "session", cookie, method: req.method })
      if (refused) return refused
      return name === undefined || name === "expired" ? new Response(null, { status: 401 }) : Response.json(sessionOf(name))
    }
    if (pathname.startsWith("/crud/")) {
      const table = pathname.split("/")[2]
      const bearer = req.headers.get("authorization")?.replace("Bearer ", "")
      const who = bearer ? JSON.parse(atob(bearer.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))).sub : null
      const ask = { who, table, cookie, method: req.method }
      asks.push(ask)
      const other = await before(ask)
      if (other) return other
      if (who !== null && table === "rpc") return Response.json(who === "cleo" ? "visitor" : "manager")
      return who === null ? new Response(null, { status: 401 }) : Response.json([{ id: `${who}-1`, owner: who, name: `${table} of ${who}` }])
    }
    // What the door does with a page opened by someone holding a session.
    if (pathname === "/" && /__Host-mecha_session=/.test(cookie ?? "") && req.headers.get("sec-fetch-dest") === "document" && renderer) {
      return fetch(`${renderer}/`, { headers: { cookie: cookie! }, signal: req.signal })
    }
    const file = pathname === "/" ? root
      : pathname === path ? `${dir}/documents${path}/index.html`
      : pathname === "/other" ? `${dir}/shell/index.html`
      : pathname === "/offline-first-sw.js" ? new URL("offline-first-sw.js", ROOT)
      : pathname.startsWith("/omnishell/") ? new URL(pathname.slice("/omnishell/".length), ROOT)
      : `${dir}${pathname}`
    try {
      const type = pathname.endsWith(".js") ? "text/javascript" : pathname.endsWith(".json") ? "application/json" : pathname.endsWith(".css") ? "text/css" : "text/html"
      return new Response(await Deno.readFile(file), { headers: { "content-type": type, "cache-control": "no-cache" } })
    } catch (error) {
      if (error instanceof Deno.errors.NotFound || error instanceof Deno.errors.IsADirectory) return new Response(null, { status: 404 })
      throw error
    }
  }
  const origin = `http://127.0.0.1:${server.addr.port}`
  // A home that is no `ssr: "ppr"` screen has the entry itself at `/`.
  const root = home === "other" ? `${dir}/shell/index.html` : `${dir}/documents/index.html`

  const rendered = await new Deno.Command("deno", {
    args: ["run", "--quiet", "--no-check", "--config", `${ROOT.pathname}server/deno.json`, "-A", `${ROOT.pathname}render-documents.ts`, dir, `${dir}/documents`, origin],
    stderr: "piped",
  }).output()
  if (!rendered.success) throw new Error(new TextDecoder().decode(rendered.stderr))
  const frame = await Deno.readTextFile(root)

  const spare = Deno.listen({ hostname: "127.0.0.1", port: 0 })
  const port = (spare.addr as Deno.NetAddr).port
  spare.close()
  const child = new Deno.Command("deno", {
    args: ["run", "--quiet", "--no-check", "--config", `${ROOT.pathname}server/deno.json`, "-A", `${ROOT.pathname}server/render.ts`],
    env: {
      SAYT_PLATFORM: "host", PORT: String(port), DOOR: `${origin}${doorPath}`, ORIGIN: origin, ENTRY: `${dir}/shell/index.html`,
      DOOR_TIMEOUT_MS: "10000", DOOR_START_MS: "10000", FIRST_ROWS_MS: String(limitMs), RENDER_CONCURRENCY: String(Math.min(4, queue)), RENDER_QUEUE: String(queue),
    },
    stdout: "piped", stderr: "piped",
  }).spawn()
  let log = ""
  const drain = async (stream: ReadableStream<Uint8Array>) => {
    const text = new TextDecoder()
    for await (const chunk of stream) log += text.decode(chunk, { stream: true })
  }
  const drained = Promise.all([drain(child.stdout), drain(child.stderr)])
  let exited = false
  const ended = child.status.then(() => { exited = true })
  renderer = `http://127.0.0.1:${port}`
  const close = async () => {
    if (!exited) child.kill("SIGTERM")
    await ended
    await drained
    abort.abort()
    await server.finished
    await Deno.remove(dir, { recursive: true })
  }
  for (let tries = 0; ; tries++) {
    const healthy = await fetch(`${renderer}/health`).then(async (res) => { await res.body?.cancel(); return res.ok }, (error) => {
      if (error instanceof TypeError) return false
      throw error
    })
    if (healthy) break
    if (exited || tries > 200) {
      await close()
      throw new Error(`the renderer did not start: ${log}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return {
    origin, renderer, frame, asks, close,
    log: () => log,
    open: (name?: string, signal?: AbortSignal, at = "/") => fetch(`${renderer}${at}`, { headers: name === undefined ? {} : { cookie: cookieOf(name) }, signal }),
  }
}
