// The server terminal: a route's document rendered on request, with its rows.
//
//   DOOR=http://caddy:8080 ENTRY=<entry page> ORIGIN=https://app.example \
//     deno run --config server/deno.json --allow-net --allow-env --allow-read server/render.ts
//
// It reads the app as a reader does, through the door (DOOR, the cluster's
// proxy): the files the door serves, a guest it mints, and a store over the
// door's /electric, so every row it renders passed the shape gate a fresh
// guest's would. That is what makes a document cacheable by anyone: it holds
// nothing a stranger could not read, whoever asked for it.
//
// A document with request-only reads is rendered for each request. Others
// are held until a read that drew them changes. The store already knows when
// that is — it wakes a region when
// its read moves — so each read a render makes is listened to from the moment
// it is made, and the document is dropped on the first wake. A wake that comes
// before the document is held means it is answered and not held. Nothing
// guesses a lifetime. A 404 is not held: a row that does not exist yet will.
//
// Independent documents render concurrently; requests for the same address
// share one job. Each job owns its dependency ticket and captured reads.
//
// Its absolute links are spelled against the deployment's origin (ORIGIN),
// never the request's: the door answers any Host, and a document anyone may
// keep must not spell what a stranger asked for.

import { withSignal } from "../interpreter/abort.js";
import { classifyRenderRequest, RenderCapacity, type RenderPriority, renderQueue, type RenderQueueOptions } from "./render-queue.ts";
import { parseHTML } from "linkedom";
import { controlProperties } from "./linkedom-controls.ts";
import { createPersonRenderer, type Draw, unnamed } from "./person.ts";
import { isCacheableRead, notifyDemandMirror, personSSR, publicSSR, type SchemaReadMeta } from "./render-eligibility.ts";
export { isCacheableRead, notifyDemandMirror, type SchemaReadMeta };

const PRIORITY_RANK: Record<RenderPriority, number> = { interactive: 0, prefetch: 1, crawler: 2 };

type Store = {
  subscribe(table: string, fn: () => void, opts?: unknown): () => void;
  query(...args: unknown[]): Promise<unknown[]>;
};
type Route = { screen: string; path: string; states?: string[]; ssr?: string; access?: string };
type Found = { route: Route; params: Record<string, unknown>; locale?: string; written?: string };
type Rendered = { html: string; gone: boolean };
type Drawn = Rendered & { admitted: boolean };
type Stream = { onHead: (info: { status: number; gone: boolean }) => void; onChunk: (chunk: string) => void };
/** One render's listening: what it heard, and how to stop hearing. */
export class RenderTimeout extends Error {}
export type RenderTrace = { id: number; screen: string; event: string; priority: RenderPriority; bgWindow: number; elapsedMs: number; waitMs: number; readers: number; pending: Record<string, number>; table?: string; readMs?: number };
type Job = { id: number; priority: RenderPriority; promote?: (priority: RenderPriority) => void; abort: AbortController; readers: number; done: boolean; created: number; queuedAt: number; started?: number; pending: Record<string, number>; interrupted?: Record<string, number>; promise: Promise<Drawn> };
type Ticket = { stale: boolean; cacheable: boolean; stops: (() => void)[]; key?: string };

export type Renderer = {
  handle(req: Request): Promise<Response>;
  /** How many documents are held. */
  readonly held: number;
};

export async function warmEagerTables(store: Pick<Store, "query">, cfg: {
  tables: string[];
  schema?: Record<string, { durability?: string }>;
  read?: Record<string, string>;
}): Promise<void> {
  await Promise.all(cfg.tables
    .filter(t => cfg.schema?.[t]?.durability !== "server" && cfg.read?.[t] !== "lazy")
    .map(t => store.query(t, null, {})));
}

/** The deployment's origin as ORIGIN states it, or the renderer's end: a
 * guess would be written into every document anyone may keep. */
export function admittedOrigin(value: string | undefined): string {
  if (value === undefined) throw new Error("ORIGIN names no origin: set it to the scheme and host readers reach the door at, as https://app.example");
  const url = URL.parse(value);
  if (url === null || !/^https?:$/.test(url.protocol) || url.origin !== value) {
    throw new Error(`ORIGIN ${value} is not an origin: set it to the scheme and host readers reach the door at, as https://app.example`);
  }
  return value;
}

const etagOf = async (html: string) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(html)));
  return `"${Array.from(digest.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("")}"`;
};

/** What a screen reads of a query once one of its renders walked its params
 * whole: every key. */
const ALL = Symbol("all");

/**
 * The renderer over a store and an app. `render` draws one route's document
 * at an address; it is injected so the cache, the eviction and the answer can
 * be held to their contract without a cluster. `queue` bounds the renders
 * active or waiting: past it a request is answered 503. `concurrency` bounds
 * active documents independently of same-address followers.
 */
export function createRenderer({
  store,
  openDocument,
  isLocal = () => false,
  origin,
  route,
  render,
  capacity,
  queue,
  concurrency = 4,
  deadlineMs = 40_000,
  crawlerQueueMs,
  queueOptions,
  trace = () => {},
  beforeRead,
  cacheableRead = () => true,
  retain = true,
  authRequired = false,
}: {
  store: Store;
  openDocument?: () => Store & { close(): Promise<void> };
  isLocal?: (table: string) => boolean;
  /** What every document's absolute links are spelled against. */
  origin: string;
  /** What an address says, or null where it names no screen. */
  route: (pathname: string, search: string) => Found | null;
  render: (found: Found, store: Store, base: URL, stream: Stream, signal: AbortSignal) => Promise<{ html: string; gone: boolean }>;
  capacity: number;
  queue: number;
  concurrency?: number;
  deadlineMs?: number;
  crawlerQueueMs?: number;
  queueOptions?: Omit<RenderQueueOptions, "crawlerWaitMs">;
  trace?: (event: RenderTrace) => void;
  /** Runs before each query read (e.g. renewing a demand-mirror lease). */
  beforeRead?: (table: string, signal?: AbortSignal) => Promise<void>;
  /** Whether changes to this read can invalidate a retained document. */
  cacheableRead?: (table: string) => boolean;
  retain?: boolean;
  authRequired?: boolean;
}): Renderer {
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 2_147_483_647) throw new Error("invalid render deadline");
  const effectiveCrawlerWaitMs = crawlerQueueMs ?? Math.min(deadlineMs, 8_000);
  if (!Number.isSafeInteger(effectiveCrawlerWaitMs) || effectiveCrawlerWaitMs < 1 || effectiveCrawlerWaitMs > deadlineMs) {
    throw new Error("invalid crawler render queue wait");
  }
  let serial = 0;
  const now = queueOptions?.now ?? (() => performance.now());
  const deadlineReason = (job: Job) =>
    job.started === undefined && job.priority === "crawler"
      ? new RenderCapacity("crawler render queue wait exceeded")
      : new RenderTimeout("render deadline exceeded");
  const expire = (job: Job) => {
    const crawlerExpired = job.started === undefined && job.priority === "crawler" &&
      Math.max(performance.now() - job.created, now() - job.queuedAt) >= effectiveCrawlerWaitMs;
    if (crawlerExpired || performance.now() - job.created >= deadlineMs) {
      job.abort.abort(deadlineReason(job));
    }
  };
  const watch = (ticket: Ticket, job: Job, screen: string, source: Store): Store => new Proxy(source, {
    get(target, name, receiver) {
      if (name === "query") return async (table: string, order: unknown, opts: unknown) => {
        job.abort.signal.throwIfAborted();
        if (beforeRead) await beforeRead(table, job.abort.signal);
        ticket.cacheable &&= cacheableRead(table);
        job.pending[table] = (job.pending[table] ?? 0) + 1;
        const started = performance.now();
        let event = "read-failed";
        try {
          const rows = await withSignal(target.query(table, order, opts, job.abort.signal), job.abort.signal);
          event = "read-completed";
          return rows;
        } finally {
          const readMs = Math.round(performance.now() - started);
          const clientCancelled = job.abort.signal.aborted && !(job.abort.signal.reason instanceof RenderTimeout);
          schedule.observeRead(readMs, event !== "read-completed" && !clientCancelled);
          report(job, screen, event, { table, readMs });
          if (--job.pending[table] === 0) delete job.pending[table];
        }
      };
      if (name !== "subscribe") return Reflect.get(target, name, receiver);
      return (table: string, fn: () => void, opts?: { reads?: string[] }) => {
        job.abort.signal.throwIfAborted();
        if (isLocal(table)) return target.subscribe(table, fn, opts);
        if (!cacheableRead(table)) ticket.cacheable = false;
        else {
          const retained = opts?.reads ? { ...opts, reads: opts.reads.filter(t => !isLocal(t)) } : opts;
          ticket.stops.push(store.subscribe(table, () => {
            ticket.stale = true;
            if (ticket.key !== undefined && held.get(ticket.key)?.ticket === ticket) drop(ticket.key);
          }, retained));
        }
        return target.subscribe(table, fn, opts);
      };
    },
  });
  // Insertion-ordered, so the first key is the one used longest ago.
  const held = new Map<string, Drawn & { ticket: Ticket }>();
  const stopAll = (ticket: Ticket) => {
    for (const stop of ticket.stops.splice(0)) stop();
  };
  const drop = (key: string) => {
    const entry = held.get(key);
    if (entry === undefined) return;
    held.delete(key);
    stopAll(entry.ticket);
  };
  const drawing = new Map<string, Job>();
  const schedule = renderQueue(queue, concurrency, { ...queueOptions, crawlerWaitMs: effectiveCrawlerWaitMs });

  // A document depends on its path and on the query keys its screen reads, so
  // those are its address; any other key rides along without making another
  // document. Which keys a screen reads is learnt from its renders, and until
  // one has run every key counts.
  const reads = new Map<string, Set<string> | typeof ALL>();
  // Screens reading non-retained tables cannot be admitted on revalidation.
  const uncacheable = new Set<string>();
  const addressOf = (url: URL, screen: string) => {
    const known = reads.get(screen);
    const kept = [...new URLSearchParams(url.search)]
      .filter(([k]) => k === "lang" || known === undefined || known === ALL || known.has(k))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const query = new URLSearchParams(kept).toString();
    return new URL(`${url.pathname}${query === "" ? "" : `?${query}`}`, origin);
  };
  const noting = (found: Found) => {
    const asked = new Set<string>();
    let whole = false;
    const params = new Proxy(found.params, {
      has: (t, k) => (typeof k === "string" && asked.add(k), Reflect.has(t, k)),
      get: (t, k, r) => (typeof k === "string" && asked.add(k), Reflect.get(t, k, r)),
      ownKeys: (t) => ((whole = true), Reflect.ownKeys(t)),
    });
    // A key the screen asked for is a query key unless the path supplied it,
    // so one the address lacked is noted too: the next address may carry it.
    const note = (screen: string, url: URL) => {
      const before = reads.get(screen) ?? new Set<string>();
      if (before === ALL || whole) return reads.set(screen, ALL);
      const query = new URLSearchParams(url.search);
      for (const k of asked) if (query.has(k) || !Object.hasOwn(found.params, k)) before.add(k);
      reads.set(screen, before);
    };
    return { found: { ...found, params }, note };
  };

  const report = (job: Job, screen: string, event: string, read: Pick<RenderTrace, "table" | "readMs"> = {}) => trace({
    id: job.id, screen, event, priority: job.priority, bgWindow: schedule.window(),
    elapsedMs: Math.round(performance.now() - job.created),
    waitMs: Math.round((job.started ?? performance.now()) - job.created), readers: job.readers,
    pending: { ...(job.interrupted ?? job.pending) }, ...read,
  });
  const draw = (found: Found, base: URL, url: URL, stream: Stream, job: Job) =>
    schedule(async () => {
      expire(job);
      job.abort.signal.throwIfAborted();
      job.started = performance.now();
      report(job, found.route.screen, "started");
      const ticket: Ticket = { stale: false, cacheable: retain, stops: [] };
      const { found: asked, note } = noting(found);
      const document = openDocument?.();
      const watched = watch(ticket, job, found.route.screen, document ?? store);
      try {
        const { html, gone } = await render(asked, watched, base, stream, job.abort.signal);
        expire(job);
        job.abort.signal.throwIfAborted();
        note(found.route.screen, url);
        const key = addressOf(url, found.route.screen).href;
        // Admission transfers the render's subscriptions to the retained entry.
        const admitted = !gone && ticket.cacheable && !ticket.stale && key === base.href;
        if (retain && !ticket.cacheable) {
          uncacheable.delete(key);
          uncacheable.add(key);
          while (uncacheable.size > capacity) uncacheable.delete(uncacheable.values().next().value!);
        } else if (admitted) {
          uncacheable.delete(key);
        }
        if (admitted) {
          drop(key);
          held.set(key, { html, gone, admitted, ticket });
          ticket.key = key;
          while (held.size > capacity) drop(held.keys().next().value!);
        }
        return { html, gone, admitted };
      } finally {
        if (ticket.key === undefined) stopAll(ticket);
        await document?.close();
      }
    }, job.abort.signal, job.priority);

  const answer = async ({ html, gone, admitted }: Drawn, req: Request) => {
    const headers = new Headers({
      "Content-Type": "text/html; charset=utf-8",
      // Anyone may keep it, nobody may serve it unasked: the next change to
      // a read that drew it is not a time anyone downstream can know.
      "Cache-Control": admitted ? "public, no-cache" : "no-store",
    });
    if (admitted) {
      const etag = await etagOf(html);
      headers.set("ETag", etag);
      if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    }
    return new Response(html, { status: gone ? 404 : 200, headers });
  };

  return {
    get held() {
      return held.size;
    },
    async handle(req) {
      const url = new URL(req.url);
      const found = route(url.pathname, url.search);
      if (found === null || !publicSSR({ auth: { required: authRequired } }, found.route)) return new Response("no such address\n", { status: 404 });
      const base = addressOf(url, found.route.screen);
      const key = base.href;
      const hit = held.get(key);
      if (hit !== undefined) {
        held.delete(key);
        held.set(key, hit);
        return answer(hit, req);
      }
      req.signal.throwIfAborted();
      const priority = classifyRenderRequest(req);
      const retryAfter = priority === "crawler" ? "5" : "1";
      let job = drawing.get(key);
      const leader = job === undefined;
      if (leader && drawing.size >= queue) {
        for (const existing of drawing.values()) expire(existing);
      }
      if (leader && (drawing.size >= queue || !schedule.canAdmit(priority))) {
        return new Response("too many documents waiting to be rendered\n", {
          status: 503,
          headers: { "Retry-After": retryAfter, "Cache-Control": "no-store" },
        });
      }
      const buffered = req.headers.get("Pronto-Render") === "buffered";
      const early = Promise.withResolvers<Response>();
      let streamed: Response | undefined;
      let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
      const encoder = new TextEncoder();
      if (!job) {
        job = { id: ++serial, priority, abort: new AbortController(), readers: 0, done: false,
          created: performance.now(), queuedAt: now(), pending: {}, promise: undefined! };
        drawing.set(key, job);
      } else if (PRIORITY_RANK[priority] < PRIORITY_RANK[job.priority]) {
        job.priority = priority;
        job.promote?.(priority);
      }
      const current = job;
      let attached = true;
      current.readers++;
      const detach = () => {
        if (!attached) return;
        attached = false;
        req.signal.removeEventListener("abort", disconnected);
        if (--current.readers === 0 && !current.done) current.abort.abort(new DOMException("render has no readers", "AbortError"));
      };
      const disconnected = () => {
        controller?.error(req.signal.reason);
        controller = null;
        detach();
      };
      req.signal.addEventListener("abort", disconnected, { once: true });
      if (leader) {
        current.abort.signal.addEventListener("abort", () => {
          current.interrupted = { ...current.pending };
          report(current, found.route.screen, current.abort.signal.reason instanceof RenderTimeout ? "timeout-requested" : "cancel-requested");
          if (drawing.get(key) === current) drawing.delete(key);
        }, { once: true });
        const timer = setTimeout(() => current.abort.abort(deadlineReason(current)), deadlineMs);
        report(current, found.route.screen, "queued");
        let scheduled: Promise<Drawn>;
        try {
          const task = draw(found, base, url, {
            onHead({ status }) {
              expire(current);
              if (buffered || !attached || current.abort.signal.aborted) return;
              const body = new ReadableStream<Uint8Array>({
                start(c) { controller = c; },
                cancel() { controller = null; detach(); },
              });
              const headers: Record<string, string> = {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
              };
              if (retain && !uncacheable.has(key)) headers["Pronto-Render"] = "streamed";
              streamed = new Response(body, { status, headers });
              early.resolve(streamed);
            },
            onChunk(chunk) {
              expire(current);
              if (!current.abort.signal.aborted) controller?.enqueue(encoder.encode(chunk));
            },
          }, current);
          current.promote = task.promote;
          scheduled = task;
        } catch (err) {
          scheduled = Promise.reject(err);
        }
        current.promise = scheduled.then(result => {
          report(current, found.route.screen, "completed");
          return result;
        }, error => {
          if (error instanceof RenderCapacity && !current.abort.signal.aborted) {
            current.abort.abort(error);
          }
          report(current, found.route.screen, current.abort.signal.aborted
            ? current.abort.signal.reason instanceof RenderTimeout ? "timed-out" : "cancelled" : "failed");
          throw error;
        }).finally(() => {
          current.done = true;
          clearTimeout(timer);
          if (drawing.get(key) === current) drawing.delete(key);
        });
      }
      const delivered = withSignal(current.promise, req.signal).then(async (drawn: Drawn) => {
        controller?.close();
        controller = null;
        return streamed ?? await answer(drawn, req);
      }, (error: unknown) => {
        controller?.error(error);
        controller = null;
        const capacityError = error instanceof RenderCapacity || current.abort.signal.reason instanceof RenderCapacity;
        if (!streamed && capacityError) return new Response("too many documents waiting to be rendered\n", {
          status: 503, headers: { "Cache-Control": "no-store", "Retry-After": retryAfter },
        });
        if (!streamed && error instanceof RenderTimeout) return new Response("render deadline exceeded\n", {
          status: 504, headers: { "Cache-Control": "no-store" },
        });
        throw error;
      }).finally(detach);
      return leader ? Promise.race([early.promise, delivered]) : delivered;
    },
  };
}

/**
 * Every fetch the renderer makes goes to its door, and none outlives `ms`: the
 * door's own bound on its upstreams is shorter, and the bound of whatever
 * proxies the render is longer (pronto's resilience package holds all three).
 */
export function boundedFetch(fetch: typeof globalThis.fetch, ms: number): typeof globalThis.fetch {
  return (input, init) => {
    const limit = AbortSignal.timeout(ms);
    const own = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    return fetch(input, { ...init, signal: own ? AbortSignal.any([own, limit]) : limit });
  };
}

/** Attach one render's read capture explicitly to every store query it makes. */
export function scopeStoreReads(store: Store, captureRead: ReturnType<typeof recordReads>["capture"]): Store {
  return new Proxy(store, {
    get(target, name, receiver) {
      if (name === "query") return (table: string, order?: unknown, opts?: Record<string, unknown>, signal?: AbortSignal) =>
        target.query(table, order, { ...opts, captureRead }, signal);
      return Reflect.get(target, name, receiver);
    },
  });
}

/**
 * A read the renderer makes as it starts, made again until its door answers
 * or `by` (epoch ms) passes. On Kubernetes the door is the pod's Dapr
 * sidecar, which waits on the renderer's port before it is ready and is
 * restarted by its own probe if it waits too long: the renderer listens first
 * and reads after, so neither waits on the other. A refusal (the sidecar not
 * listening yet), a read past the per-read bound, or a 5xx (caddy not yet
 * reachable through the mesh) is made again; anything else is the answer.
 */
export async function untilAnswered(read: () => Promise<Response>, by: number, pause = 500): Promise<Response> {
  for (;;) {
    let last: unknown;
    try {
      const res = await read();
      if (res.status < 500) return res;
      last = new Error(`${res.status}: ${await res.text()}`);
    } catch (err) {
      if (!(err instanceof TypeError || (err instanceof DOMException && err.name === "TimeoutError"))) throw err;
      last = err;
    }
    if (Date.now() + pause > by) throw new Error("the door did not answer before the renderer's start bound", { cause: last });
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

/**
 * Remote answers used by a render: completed store queries, plus successful
 * /crud GETs made by nested store operations. A maintained query need not make
 * an HTTP request. Both use the same address, with no request credentials.
 * The renderer reads as a guest (interpreter/data-sync.js).
 */
export function recordReads(door: string, fetch: typeof globalThis.fetch, readKey: (url: string) => string) {
  const crud = `${door}/crud/`;
  // The browser asks at its own origin, whatever path the door is under here.
  const keyOf = (url: string) => readKey(url.slice(door.length));
  let made: Promise<[string, string]>[] | null = null;
  const recorded: typeof globalThis.fetch = async (input, init) => {
    const owner = made;
    const res = await fetch(input, init);
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (owner !== null && made === owner && method === "GET" && url.startsWith(crud) && res.status === 200) {
      made.push(res.clone().text().then((body): [string, string] => [keyOf(url), body]));
    }
    return res;
  };
  return {
    fetch: recorded,
    capture(url: string) {
      const owner = made;
      if (owner === null) return undefined;
      return (rows: Record<string, unknown>[]) => {
        if (made !== owner) return;
        // Collection metadata is not a row column. JSON-valued columns retain
        // their own keys, including keys that happen to begin with "$".
        const body = JSON.stringify(rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !key.startsWith("$")))));
        owner.push(Promise.resolve([keyOf(url), body]));
      };
    },
    start() {
      made = [];
    },
    /** What the render read, in the order it read it. */
    async stop(): Promise<Map<string, string>> {
      const pending = made ?? [];
      made = null;
      return new Map(await Promise.all(pending));
    },
  };
}

export async function renderWithReads(
  reads: { start(): void; stop(): Promise<Map<string, string>> },
  stream: Stream,
  render: (callbacks: { onHead: Stream["onHead"]; onChunk: (chunk: string, meta?: { beforeBodyClose?: boolean }) => void }) => Promise<Rendered & { handle: { stop(): void } }>,
  carryReads: (html: string, reads: Map<string, string>, script: (reads: Map<string, string>) => string) => string,
  servedReadsScript: (reads: Map<string, string>) => string,
  signal?: AbortSignal,
): Promise<Rendered> {
  reads.start();
  let drawn: (Rendered & { handle: { stop(): void } }) | undefined;
  let output: Promise<void> | undefined;
  let made: Map<string, string> | undefined;
  try {
    drawn = await render({
      onHead: stream.onHead,
      onChunk: (chunk, meta) => {
        if (meta?.beforeBodyClose) {
          output = (async () => {
            made = await withSignal(reads.stop(), signal);
            if (made.size > 0) stream.onChunk(servedReadsScript(made));
          })();
        } else if (output) {
          output = output.then(() => stream.onChunk(chunk));
        } else {
          stream.onChunk(chunk);
        }
      },
    });
    await withSignal(output, signal);
    made ??= await withSignal(reads.stop(), signal);
    signal?.throwIfAborted();
    return { html: drawn.gone ? drawn.html : carryReads(drawn.html, made, servedReadsScript), gone: drawn.gone };
  } finally {
    try {
      await withSignal(output, signal);
    } finally {
      drawn?.handle.stop();
      if (made === undefined) await withSignal(reads.stop(), signal);
    }
  }
}

const parse = (html: string) => (parseHTML(html) as unknown as { document: unknown }).document;

/**
 * The world the interpreter expects, installed on this realm: a screen reads
 * its clock knobs off location at module evaluation, and its stylesheet and
 * markup by URL against the door. The renderer's reload exits so the
 * supervisor can start it again with a fresh guest.
 */
export function inhabit(door: string, die: (err: unknown) => void): void {
  const global = globalThis as unknown as Record<string, unknown>;
  global.location = Object.assign(new URL(`${door}/`), {
    reload: () => die(new Error(`the door at ${door} refused the renderer's token`)),
  });
  global.document = parse("<!doctype html><html><head></head><body></body></html>");
  // A bound select or checkbox is drawn through the control's property, which
  // linkedom's lacks.
  controlProperties(global.document);
  (global as { CSS?: unknown }).CSS ??= { escape: (s: string) => s };
  global.requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0);
}

if (import.meta.main) await serve().catch((err) => {
  // The realm is sealed by then, and a sealed realm reports an unhandled
  // rejection and exits 0: a renderer that could not start must say so in its
  // exit code, or nothing restarts it.
  console.error(err);
  Deno.exit(1);
});

export async function serve(env: (name: string) => string | undefined = (name) => Deno.env.get(name)) {
  let server: Deno.HttpServer<Deno.NetAddr> | undefined;
  let handler: ((req: Request) => Promise<Response> | Response) | undefined;
  try {
    handler = await createRenderServer(env, () => {
      server = Deno.serve({ port: Number(env("PORT") ?? "8090"), hostname: env("SAYT_PLATFORM") === "host" ? "127.0.0.1" : "0.0.0.0", onListen: () => {} }, (req) => {
        if (handler) return handler(req);
        const health = new URL(req.url).pathname === "/health";
        return new Response(health ? "syncing\n" : "starting\n", { status: 503, headers: { "Retry-After": "1" } });
      });
    });
    return server!;
  } catch (error) {
    await server?.shutdown();
    throw error;
  }
}

export async function createRenderServer(env: (name: string) => string | undefined = (name) => Deno.env.get(name), onStarting?: () => void) {
  const door = env("DOOR");
  if (door === undefined) throw new Error("DOOR names no door: the renderer reads the app through the cluster's proxy");
  const origin = admittedOrigin(env("ORIGIN"));
  const capacity = Number(env("RENDER_CAPACITY") ?? "512");
  const queue = Number(env("RENDER_QUEUE") ?? "64");
  const concurrency = Number(env("RENDER_CONCURRENCY") ?? "4");
  const deadlineMs = Number(env("RENDER_TIMEOUT_MS") ?? "40000");
  const rawCrawlerQueueMs = env("RENDER_CRAWLER_QUEUE_MS");
  const crawlerQueueMs = rawCrawlerQueueMs === undefined ? undefined : Number(rawCrawlerQueueMs);
  const doorTimeout = Number(env("DOOR_TIMEOUT_MS"));
  if (!(doorTimeout > 0)) throw new Error(`DOOR_TIMEOUT_MS is ${env("DOOR_TIMEOUT_MS")}: the renderer bounds every read through its door`);
  const doorStart = Number(env("DOOR_START_MS"));
  if (!(doorStart > 0)) throw new Error(`DOOR_START_MS is ${env("DOOR_START_MS")}: the renderer bounds how long it waits for its door as it starts`);

  // Whatever ends the renderer says why, and exits so whatever runs it can
  // start it again.
  const die = (err: unknown) => {
    console.error(err);
    Deno.exit(1);
  };
  inhabit(door, die);
  if (typeof globalThis.navigator === "object" && globalThis.navigator !== null) {
    try {
      Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });
    } catch {
      // ignore if non-configurable
    }
  }
  globalThis.fetch = boundedFetch(globalThis.fetch, doorTimeout);

  const startBy = Date.now() + doorStart;
  const read = async (path: string) => {
    const res = await untilAnswered(() => fetch(`${door}${path}`), startBy);
    if (!res.ok) throw new Error(`${res.status} reading ${path} through ${door}`);
    return res;
  };
  // The Jessie tier's realm is sealed before anything else loads, as the
  // terminal's own harness seals it: a renderer evaluates app handlers too.
  await import("../interpreter/vendor/ses.umd.min.js");
  const { ensureSes } = await import("../interpreter/jessie.js");
  await ensureSes();
  const { renderDocument, revealScript } = await import("../interpreter/document.js");
  const { entryConfig, routeAddress, routeAt } = await import("../interpreter/fragment.js");
  const { carryReads, createPersonStore, createRenderStores, readKey, servedReadsScript } = await import("../interpreter/data-sync.js");
  const { compileCatalog } = await import("../interpreter/vendor/messages.js");

  onStarting?.();

  const cfg = await (await read("/shell/shell.json")).json();
  // The entry is the one file read off the image rather than through the
  // door: the door answers its own address with a redirect to the app's root,
  // which is a document already rendered.
  const entryPath = env("ENTRY");
  if (entryPath === undefined) throw new Error("ENTRY names no entry page to render documents from");
  const livePresentation = !!env("PRONTO_PRESENTATION_WATCH");
  let entry = await Deno.readTextFile(entryPath);
  const messages: Record<string, unknown> = {};
  for (const tag of Object.keys(cfg.i18n?.locales ?? {})) {
    messages[tag] = compileCatalog(JSON.parse(await (await read(`/messages/${tag}.json`)).text()));
  }
  // The renderer's store runs subjectlessly: public reads arrive as anon
  // through the door, while localStorage lives in memory for linkedom/DOM code.
  Object.defineProperty(globalThis, "localStorage", { value: sessionStorage, configurable: true });
  const appBase = new URL(`${door}/`);
  if (cfg.auth?.required) {
    const limitMs = Number(env("FIRST_ROWS_MS"));
    if (!(limitMs > 0)) throw new Error(`FIRST_ROWS_MS is ${env("FIRST_ROWS_MS")}: the renderer bounds how long a page waits for its reader's rows`);
    const { admitsSession, nameDrawn } = await import("../interpreter/signin.js");
    const { documentPieces } = await import("../interpreter/document.js");
    const routed = entryConfig(cfg, parseHTML(entry).document);
    const tags: (string | undefined)[] = cfg.i18n === undefined ? [undefined] : Object.keys(cfg.i18n.locales);
    // The frames the door serves everyone else, as the release made them.
    const frames = new Map<string, string>();
    for (const route of routed.routes.filter((r: Route) => personSSR(cfg, r))) {
      for (const tag of tags) {
        const address = routeAddress(routed, route, {}, tag);
        // Another home takes this one's address (render-documents.ts).
        if (routeAt(routed, address, "", [])?.route !== route) continue;
        frames.set(`${route.path} ${tag}`, await (await read(address)).text());
      }
    }
    const draw: Draw = async ({ found, url, session, request, signal, ...stream }) => {
      const store = createPersonStore(door, { ...cfg, appBase }, session, request);
      const reads = recordReads(door, globalThis.fetch, (at) => readKey(at));
      reads.start();
      try {
        const { handle, state } = await renderDocument({
          entry, parse, cfg: routed, appBase, preloadBase: new URL("/", origin),
          route: found.route, params: found.params, locale: found.locale, written: found.written,
          store: scopeStoreReads(store as unknown as Store, reads.capture), messages, rows: true,
          origin, here: url.pathname, signal, ...stream,
          report: (error: unknown) => console.warn(JSON.stringify({ screenError: { screen: found.route.screen, ...unnamed(error) } })),
        });
        handle.stop();
        return revealScript(state) + servedReadsScript(await reads.stop());
      } finally {
        await store.close();
      }
    };
    const person = await createPersonRenderer({
      door, limitMs, queue, concurrency, draw,
      route: (pathname, search) => {
        const found = routeAt(routed, pathname, search, []) as Found | null;
        return found !== null && personSSR(cfg, found.route) ? found : null;
      },
      frames,
      pieces: (html) => documentPieces(parse(html)),
      admits: (session) => admitsSession(cfg.auth, session),
      name: nameDrawn,
      entry: cfg.auth.entry,
      report: (event) => console.warn(JSON.stringify({ firstRows: event })),
    });
    return (req: Request) => new URL(req.url).pathname === "/health" ? new Response("ok\n") : person(req);
  }
  // Carry the answers the renderer used, including answers maintained locally.
  const { store, openDocument, collections } = createRenderStores(door, { ...cfg, appBase, keepReads: false, visitor: true }, { refreshUrl: `${door}/auth/refresh` });
  const mirrorUrl = env("MIRROR_URL");
  const serviceJwt = env("SERVICE_JWT");
  const cacheableRead = (table: string) => isCacheableRead(cfg.schema, table);
  const beforeRead = (table: string, signal?: AbortSignal) =>
    notifyDemandMirror(mirrorUrl, cfg.schema, table, serviceJwt, undefined, signal);

  const worker = crypto.randomUUID();
  const forEntry = (entry: string) => {
    const routed = entryConfig(cfg, parseHTML(entry).document);
    return createRenderer({
      store,
      openDocument,
      isLocal: (table) => Object.hasOwn(cfg.local ?? {}, table),
      origin,
      capacity,
      queue,
      concurrency,
      deadlineMs,
      crawlerQueueMs,
      trace: env("RENDER_TRACE") === "1" ? (event) => console.info(JSON.stringify({ renderer: event, worker, pid: Deno.pid })) : undefined,
      beforeRead,
      cacheableRead,
      retain: !livePresentation,
      authRequired: cfg.auth?.required,
      // The door has already chosen the language: an unprefixed address reaching
      // here is the default's, so no preference is consulted.
      route: (pathname, search) => routeAt(routed, pathname, search, []) as Found | null,
      async render(found, watched, base, stream, signal) {
        const reads = recordReads(door, globalThis.fetch, (url) => readKey(url));
        const scoped = scopeStoreReads(watched, reads.capture);
        return await renderWithReads(reads, stream, async (callbacks) => await renderDocument({
          entry,
          parse,
          cfg: routed,
          appBase,
          preloadBase: new URL("/", origin),
          route: found.route,
          params: found.params,
          locale: found.locale,
          written: found.written,
          store: scoped,
          messages,
          rows: true,
          origin: base.origin,
          here: base.pathname,
          ...callbacks,
          signal,
        }), carryReads, servedReadsScript, signal);
      },
    });
  };
  let renderer = forEntry(entry);

  // Each retained document's subscriptions hold its lazy views.
  await warmEagerTables(store, cfg);
  for (const t of cfg.tables.filter((t: string) => cfg.schema?.[t]?.durability !== "server" && cfg.read?.[t] !== "lazy")) {
    collections[t]?.subscribeChanges?.(() => {});
  }
  return async (req: Request) => {
    if (new URL(req.url).pathname === "/health") return new Response("ok\n");
    if (livePresentation) {
      const current = await Deno.readTextFile(entryPath);
      if (current !== entry) {
        renderer = forEntry(current);
        entry = current;
      }
    }
    return renderer.handle(req);
  };
}
