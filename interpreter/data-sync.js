import { interactionCollections } from "./interaction-collections.js";
import { withSignal } from "./abort.js";
// Cluster store adapter: the shell as virtual terminal against the real
// virtual cluster, riding mecha's published data plane (vendor/mecha-client):
// live/offline rows use Electric-synced collections and durable transactions;
// server rows use authenticated requests whose HTTP result settles the command.
//
// Server-durability queries go directly to PostgREST without remote
// subscriptions. Live reads use maintained views where possible; server-
// computed live reads observe authorized dependency changes without retaining
// snapshots. Own mutation settlement requests another read after its HTTP
// completes, so a refresh cannot remain stuck on the pre-write result.

import {
  BasicIndex,
  BTreeIndex,
  carriers,
  createCollection,
  createLiveQueryCollection,
  createMechaClient,
  eq,
  isNull,
  isUndefined,
  inArray,
  localOnlyCollectionOptions,
  localStorageCollectionOptions,
  not,
  or,
} from "./vendor/mecha-client.js";
import { uuidCreateRow, ClientFlagsPending, canCoalesceSchemaEq, coalesceReads, columnOrder, compareBy, embedDeps, embedTables, parseFilter, parseFilterSpec, parseInnerRead, parseLimit, parseSelect, ProgramError, progressiveReadsComment, routeOf, stripProgressiveReads, takeProgressiveReads, Unanswered } from "./fragment.js";
export { progressiveReadsComment, stripProgressiveReads, takeProgressiveReads };
import { evaluateRole, sesAddress } from "./jessie.js";
import { judge } from "./validate.js";
import { assetURL } from "./preloads.js";

export { columnOrder, compareBy, embedDeps, embedTables, parseFilter, parseFilterSpec, parseLimit, parseSelect, routeOf };

class UnansweredInsert extends TypeError {}
/** For a fetch or a body read alone: either rejects with a TypeError when the
 * line drops, and so does a mistake anywhere wider. */
const unheard = (err) => { throw err instanceof TypeError ? new Unanswered(`nothing answered a read: ${err.message}`, { cause: err }) : err; };

const HEADERS = { "Content-Type": "application/json" };

// RSA deployments keep seal2 until their published key rotates to X-Wing.
function xwingBytes(jwk) {
  if (typeof jwk.x !== "string" || !/^[A-Za-z0-9_-]{1622}$/.test(jwk.x)) throw new ProgramError("invalid X-Wing public key");
  const raw = Uint8Array.from(atob(jwk.x.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  if (sealBase64url(raw) !== jwk.x) throw new ProgramError("invalid X-Wing public key");
  return raw;
}
const SEAL_ALGORITHM = { name: "RSA-OAEP", hash: "SHA-256" };
const SEAL_MAX_BYTES = 16 * 1024;
const sealBase64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export async function sealKid(jwk) {
  if (jwk.kty === "X-Wing") {
    const raw = xwingBytes(jwk);
    return sealBase64url(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))).slice(0, 16);
  }
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, SEAL_ALGORITHM, true, ["encrypt"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", key));
  return sealBase64url(new Uint8Array(await crypto.subtle.digest("SHA-256", spki))).slice(0, 16);
}

export async function sealValue(jwk, kid, table, field, pk, value) {
  return await sealWith(await sealEncryptKey(jwk), kid, table, field, pk, value);
}

async function sealEncryptKey(jwk) {
  if (jwk.kty === "X-Wing") {
    const { suite } = await import("./vendor/xwing.js");
    return { suite, recipientPublicKey: await suite.kem.deserializePublicKey(xwingBytes(jwk)) };
  }
  return crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, SEAL_ALGORITHM, false, ["encrypt"]);
}

async function sealWith(key, kid, table, field, pk, value) {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > SEAL_MAX_BYTES) throw new RangeError(`${table}.${field} holds at most ${SEAL_MAX_BYTES} bytes`);
  if (key.suite) {
    const info = new TextEncoder().encode("pronto-secret/seal3");
    const aad = new TextEncoder().encode(`pronto-secret\n${table}\n${field}\n${pk}`);
    const { enc, ct } = await key.suite.seal({ recipientPublicKey: key.recipientPublicKey, info }, bytes, aad);
    return `seal3.${kid}.${sealBase64url(new Uint8Array(enc))}.${sealBase64url(new Uint8Array(ct))}`;
  }
  // seal1 sealed the value itself under the label without its first line.
  const label = new TextEncoder().encode(`seal2\npronto-secret\n${table}\n${field}\n${pk}`);
  const content = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aes = await crypto.subtle.importKey("raw", content, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: label }, aes, bytes));
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ ...SEAL_ALGORITHM, label }, key, content));
  return `seal2.${kid}.${sealBase64url(wrapped)}.${sealBase64url(iv)}.${sealBase64url(ciphertext)}`;
}



/**
 * Runs `fn` in a task of its own, after the current one and everything it
 * queues: a fold's writes — a drop, then a put, each awaited — all land before
 * the region wakes, and a shape commit's several batches wake it once.
 *
 * A message, not a zero-delay timer. The browser clamps a repeated timer to
 * four milliseconds, and a region wakes once per write — so every write past
 * the first few pays the clamp, most of what clearing a thousand rows costs.
 * A posted message is a task with no such floor.
 *
 * And the next frame, whichever comes first. After a click, Chrome renders
 * before it runs the tasks the click posted, so a wake that waits for its
 * message paints one frame late; an animation frame callback runs before that
 * frame's paint. Both come after the current task and its microtasks, so a
 * fold's awaited writes still land first. A hidden tab gets no frames, and
 * there the message wakes it.
 */
const later = (fn) => {
  // A channel per wake, closed as it fires: an open port is a resource a
  // runtime keeps alive, and a wake owns nothing once it has run.
  const channel = new MessageChannel();
  let frame;
  let done = false;
  const cancel = () => {
    done = true;
    channel.port1.close();
    channel.port2.close();
    if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame);
  };
  const run = () => {
    if (done) return;
    cancel();
    fn();
  };
  channel.port1.onmessage = run;
  channel.port2.postMessage(null);
  if (typeof globalThis.requestAnimationFrame === "function") frame = globalThis.requestAnimationFrame(run);
  return cancel;
};

// A native host's bridge holds its session; a page's is in localStorage.
function currentSession() {
  const bridge = globalThis.AuthBridge ?? globalThis.__omnishellAuth;
  if (typeof bridge?.loadSession === "function") {
    const loaded = bridge.loadSession();
    return loaded ? (typeof loaded === "string" ? JSON.parse(loaded) : loaded) : null;
  }
  if (typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem("pronto-token");
  return raw ? JSON.parse(raw) : null;
}

function writeSession(next) {
  const serialized = JSON.stringify(next);
  if (typeof localStorage !== "undefined") {
    localStorage.setItem("pronto-token", serialized);
  }
  const bridge = globalThis.AuthBridge ?? globalThis.__omnishellAuth;
  if (typeof bridge?.saveSession === "function") {
    bridge.saveSession(next);
  }
}

function clearStoredSession() {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("pronto-token");
  }
  const bridge = globalThis.AuthBridge ?? globalThis.__omnishellAuth;
  if (typeof bridge?.clearSession === "function") {
    bridge.clearSession();
  }
}

function token() {
  return currentSession()?.token ?? null;
}

/** The subject the device made for writes queued before a guest could be
 * minted (signin.js's provisionalKey). */
function provisionalSubject() {
  return typeof localStorage === "undefined" ? null : localStorage.getItem("pronto-provisional");
}

/** Who a store reads as: in a page, whoever the device holds now; in a
 * person's render, the one person it was opened for (createPersonStore). */
const DEVICE = { currentSession, provisionalSubject };

// Remote answers a server-rendered document was drawn from: completed store
// queries (including maintained views) and /crud GETs made as a guest. The
// shell taking the document over answers the same address from it while the
// page stands at that address and has written no remote table, so its first
// paint and initial reduces ask the door again only for what it never had. A
// request-only read has no live sync to resume: its body is its whole state.
//
// The document is current while it carries them. The server terminal draws a
// document with request-only reads for each request, and one without is
// dropped when a read that drew it moves (server/render.ts); the service
// worker keeps its copy of a document without them (offline-first-sw.js), so a
// document it paints asks the network as before. What is carried is what a
// fresh guest reads: only a store whose page minted its guest (createStore's
// `mintedGuest`) answers from them, while that guest is the reader. A guest
// from before may own rows; a reader signed in may read more. Behind required
// sign-in a document is instead drawn with its reader's own session
// (server/person.ts), and a store given that session's token (`servedReader`)
// answers from them while it is the reader's.

/** The element's id. offline-first-sw.js, a classic worker, spells it too. */
export const SERVED_READS = "pronto-reads";

/** The script element carrying `reads`, each body under the path and query it
 * answered. JSON in a script ends at the first `</`, and U+2028/2029 end a
 * line in older parsers: each is escaped, which JSON reads back unchanged. */
export function servedReadsScript(reads) {
  const json = JSON.stringify(Object.fromEntries(reads))
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `<script type="application/json" id="${SERVED_READS}">${json}</script>`;
}

/** `html` carrying `reads` at the end of its body, where the shell takes them,
 * in the element `script` draws. */
export function carryReads(html, reads, script = servedReadsScript) {
  if (reads.size === 0) return html;
  const at = html.lastIndexOf("</body>");
  if (at < 0) throw new Error("a document without a body cannot carry its reads");
  return html.slice(0, at) + script(reads) + html.slice(at);
}

/** The reads `html` carries, read from its text in the shape servedReadsScript
 * writes: a prefetch has a document's text and no document, and parsing one
 * is a sink Trusted Types refuses. */
export function servedReadsOf(html) {
  const open = `<script type="application/json" id="${SERVED_READS}">`;
  const at = html.lastIndexOf(open);
  if (at < 0) return new Map();
  const end = html.indexOf("</script>", at + open.length);
  if (end < 0) throw new Error(`a document's ${SERVED_READS} has no end`);
  return new Map(Object.entries(JSON.parse(html.slice(at + open.length, end))));
}

/** The reads `doc` carries, taken out of it: each answers once. */
export function takeServedReads(doc) {
  const el = doc?.getElementById?.(SERVED_READS);
  if (!el) return new Map();
  el.remove();
  return new Map(Object.entries(JSON.parse(el.textContent)));
}

/** The address a read is recorded and answered under: its path and query. */
export function readKey(url, base) {
  const u = new URL(url, base || "https://read.invalid");
  return u.pathname + u.search;
}

/** How often a write a serialization conflict aborted is sent, and the first
 * pause between sends, doubling. The gateway reports the conflict as a 500
 * naming 40001 and leaves running the transaction again to the writer; one
 * that never clears is refused, so the outbox does not send it forever. */
const CONFLICT_SENDS = 5;
const CONFLICT_FIRST_MS = 25;
function createTransport(pendingSession = null) {
  const reloading = new Set();
  let closed = false;
  const requireOpen = () => {
    if (closed) throw new DOMException("store transport is closed", "AbortError");
  };
  let inflightRefresh = null;
  let previousRendererBearer = null;

  async function tryRefreshSession(requestUrl, held, refreshUrl) {
    const refreshToken = held?.refresh_token ?? held?.refreshToken;
    if (!refreshToken) return null;
    if (inflightRefresh) return inflightRefresh;
    const endpoint = refreshUrl ?? new URL("/auth/refresh", new URL(requestUrl, globalThis.location?.origin || globalThis.__omnishellOrigin || "https://localhost")).href;
    inflightRefresh = (async () => {
      try {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        requireOpen();
        if (refreshUrl && (r.status >= 500 || r.status === 408 || r.status === 429)) return r;
        if (!r.ok) return null;
        const body = await r.json();
        requireOpen();
        if ((currentSession()?.user?.id ?? null) !== (held?.user?.id ?? null)) throw new DOMException("the session changed while refreshing", "AbortError");
        if (!body?.token) return null;
        const updated = {
          ...held,
          token: body.token,
          ...(body.refresh_token ? { refresh_token: body.refresh_token } : {}),
          ...(body.user ? { user: body.user } : {}),
        };
        if (refreshUrl) previousRendererBearer = `Bearer ${held.token}`;
        writeSession(updated);
        return body.token;
      } finally {
        inflightRefresh = null;
      }
    })();
    return inflightRefresh;
  }

  async function send(url, init, refreshUrl, retriedRefresh = false, identity, steppedUp = false) {
    requireOpen();
    if (init?.signal?.aborted) {
      throw init.signal.reason ?? new DOMException("aborted", "AbortError");
    }
    if (pendingSession && !token()) await pendingSession();
    requireOpen();
    const sender = currentSession();
    const address = url instanceof Request ? url.url : String(url);
    const electric = address.includes("/electric/");
    const dropped = !electric && (init?.method ?? "GET") === "GET" ? unheard : (cause) => { throw cause; };
    const headers = new Headers(init?.headers ?? (url instanceof Request ? url.headers : undefined));
    const bearer = sender?.token ? `Bearer ${sender.token}` : null;
    const sentBearer = headers.get("authorization");
    // Public shapes use the session directly. Electric can back off with the
    // previous header even after another read has successfully refreshed it.
    const sessionShape = refreshUrl && electric && bearer && sentBearer &&
      (sentBearer === bearer || sentBearer === previousRendererBearer);
    if (bearer && (!sentBearer || (sessionShape && sentBearer !== bearer))) {
      headers.set("Authorization", bearer);
      init = { ...init, headers };
    }
    let res;
    let conflicted = false;
    for (let sent = 1; ; sent++) {
      requireOpen();
      try {
        res = await fetch(url, init);
      } catch (cause) {
        if (init?.method === "POST" && headers.has("Idempotency-Key") && cause instanceof TypeError && !init.signal?.aborted) {
          throw new UnansweredInsert(cause.message, { cause });
        }
        dropped(cause);
      }
      requireOpen();
      conflicted = res.status === 500 && (await res.clone().text().catch(dropped)).includes('"code":"40001"');
      if (!conflicted || sent >= CONFLICT_SENDS) break;
      await new Promise((resolve) => setTimeout(resolve, CONFLICT_FIRST_MS * 2 ** (sent - 1)));
    }
    const denied = res.status === 401 && res.headers.get("content-type")?.includes("application/json")
      ? await res.clone().json() : null;
    requireOpen();
    if (denied?.code === "PT401" && denied.message === "insufficient_user_authentication") {
      // PT401 is raised before the effect is claimed; this transaction made no
      // change. Authentication failure and a lost response are not this retry.
      if (!identity || steppedUp || electric || (sentBearer && sentBearer !== bearer)) return { res, conflicted };
      const sameAccount = () => (currentSession()?.user?.id ?? null) === (sender?.user?.id ?? null);
      if (!sameAccount()) throw new DOMException("the session changed while the request was out", "AbortError");
      try {
        await identity(JSON.parse(denied.details));
      } catch (error) {
        if (["NotAllowedError", "AbortError"].includes(error?.name) || [401, 403, 409].includes(error?.status)) return { res, conflicted };
        throw error;
      }
      requireOpen();
      if (!sameAccount()) throw new DOMException("the session changed during step-up", "AbortError");
      headers.set("Authorization", `Bearer ${token()}`);
      return send(url, { ...init, headers }, refreshUrl, retriedRefresh, identity, true);
    }
    // PostgREST answers a row security refusal (42501) with 401 too, and that
    // is the write's refusal, not the session's end. Electric's /v1/shape
    // answers an expired shape token with 401 so the stream re-mints at /auth/shape.
    if (
      res.status === 401 &&
      Boolean(bearer) &&
      (!electric || sessionShape) &&
      !address.endsWith("/auth/refresh") &&
      !(await res.clone().text()).includes('"code":"42501"')
    ) {
      // The request was its sender's: another tab that made this device another
      // account's meanwhile is no reason to retry it as that account, nor to
      // end that account's session for it. The other tab's change reloads this one.
      const current = currentSession();
      if ((current?.user?.id ?? null) !== (sender?.user?.id ?? null)) {
        throw new DOMException("the session changed while the request was out", "AbortError");
      }
      if (!retriedRefresh) {
        // Renewed since it was sent, by another request: sent again with that token.
        const refreshed = current && current.token !== sender?.token
          ? current.token
          : await tryRefreshSession(address, current, refreshUrl);
        if (refreshed instanceof Response) return { res: refreshed.clone(), conflicted: false };
        if (refreshed) {
          headers.set("Authorization", `Bearer ${refreshed}`);
          return send(url, { ...init, headers }, refreshUrl, true, identity, steppedUp);
        }
      }
      // Expired/invalid token: re-gate through the login screen. The reload
      // tears the page down, so this promise never settles while the store is
      // open. The server terminal's reload is its end (server/render.ts inhabit).
      requireOpen();
      clearStoredSession();
      globalThis.location?.reload?.();
      return new Promise((resolve) => {
        reloading.add(() =>
          resolve({
            res: new Response(JSON.stringify({ token: "closed", where: "true", expires_in: 900 }), { status: 200 }),
            conflicted: false,
          })
        );
      });
    }
    return { res, conflicted };
  }

  async function http(url, init, refreshUrl, identity) {
    if (pendingSession && !token()) await pendingSession();
    const headers = { ...init?.headers };
    const t = token();
    if (t) headers.Authorization = `Bearer ${t}`;
    const { res, conflicted } = await send(url, { ...init, headers }, refreshUrl, false, identity);
    if (!res.ok) {
      const method = init?.method ?? "GET";
      const detail = await (method === "GET" ? res.text().catch(unheard) : res.text());
      const err = new (method === "GET" && res.status >= 500 ? Unanswered : Error)(`${res.status} ${method} ${url}${detail === "" ? "" : `: ${detail}`}`);
      if (method !== "GET" && (conflicted || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429))) {
        err.name = "NonRetriableError";
      }
      throw err;
    }
    return res;
  }
  return { send, http, close() {
    closed = true;
    for (const abort of reloading) abort();
    reloading.clear();
  } };
}

export const http = createTransport().http;


/**
 * Whether a batch of collection changes is this region's input changing.
 *
 * `preds` comes from parseFilter: null means untranslatable, [] means the
 * region reads the whole table. Both sides of an update count — a row leaving
 * the filter changes the region just as much as one entering it — and anything
 * unrecognisable counts, so being unsure costs a re-read rather than a miss.
 */
export function touches(preds, changes) {
  if (preds === null || !Array.isArray(changes)) return true;
  return changes.some((c) =>
    [c.value, c.previousValue].some((row) => row != null && preds.every((p) => p(row))),
  );
}

/**
 * Whether a read fragment.js's routeOf sends to a view can become one, given
 * its parsed select and the table's visibility rule: the program's half of
 * the question, where routeOf, which pronto's derive reads too, is the
 * markup's. It is kept pure and exported because the interesting failure is
 * silent: a read wrongly called maintainable builds a view whose rows are
 * missing what the region binds, and the region renders blank rather than
 * erroring.
 */
export function isMaintainable(embeds, access, accessOf = () => undefined) {
  // An embed becomes a left join, and a left join has nowhere to put a
  // per-row visibility test: the snapshot path binds the whole embed null for
  // a row this reader cannot see, and a join would leak its columns instead.
  // So only an embedded table everyone may read can be joined here.
  if (embeds.some((e) => isRestricted(accessOf(e.table)))) return false;
  if (access === undefined) return true;
  // Only a table everyone may read: not even `private` can admit an unconfirmed
  // optimistic row — see subscribe-smoke.js, "only visibility the query can
  // restate is maintainable".
  return access.scope === "public";
}

/**
 * A reader's visibility test per table: cfg.access, the emitted mirror of the
 * row policies, with what the reader holds (the grants naming them, the
 * groups they are in) read once per table and not once per row. `uid` is the
 * reader, null when nobody is signed in; `rows` and `row` read a table's
 * collection and one row of it, undefined where the tab has none; `visible`
 * judges a folder's parent row, so what the caller exempts is exempt there too.
 */
export function reachOf(access, uid, { rows, row: rowOf, keyOf, visible }) {
  const tests = new Map();
  // The groups the reader is in, by the list that says so: one list serves
  // every table whose grants and groups name it.
  const memberships = new Map();
  const groupsOf = (m, site) => {
    const at = `${m.table}\n${m.user}\n${m.group}`;
    let mine = memberships.get(at);
    if (mine === undefined) {
      mine = new Set((rows(m.table, site) ?? []).filter((r) => r[m.user] === uid).map((r) => r[m.group]));
      memberships.set(at, mine);
    }
    return mine;
  };
  const build = (table) => {
    const a = access[table];
    if (!a || a.scope === "public") return () => true;
    if (a.scope === "internal") return (row) => row.$hasPendingWrites === true;
    const site = `${table}'s visibility`;
    // Optimistic rows are this session's own writes; their DB-defaulted
    // owner column has not materialized yet.
    const own = (row) => row.$hasPendingWrites === true;
    // folder: visible exactly when the parent row is (a vanished parent
    // hides the child, matching the policy's EXISTS).
    if (a.scope === "folder") {
      return (row) => {
        if (own(row)) return true;
        const p = rowOf(a.parent, row[a.on], site);
        return p !== undefined && visible(a.parent, p);
      };
    }
    // Nobody is signed in: no row is theirs, and a grant that names a group
    // leaves its user empty, which must not read as this nobody's.
    if (uid == null) return own;
    // A membership row is its member's.
    if (a.scope === "group") return (row) => own(row) || row[a.user] === uid;
    if (a.scope !== "private") return () => true;
    // Read at the first row that is neither the reader's own nor their
    // write: a read of their own rows scans no grant and no membership.
    let held;
    const hold = () => {
      const granted = new Set();
      if (a.shared) {
        const via = rows(a.shared.via, site);
        // A grant that names a group is this subject's while the membership
        // list has their row for it.
        const mine = a.shared.group !== undefined && via !== undefined ? groupsOf(a.shared.members, site) : undefined;
        for (const s of via ?? []) {
          if (s[a.shared.user] === uid || (mine !== undefined && s[a.shared.group] != null && mine.has(s[a.shared.group]))) granted.add(s[a.shared.on]);
        }
      }
      // A group the row is shared with: `<row[of]>:<group>`, held when the
      // membership list has this subject's row for it.
      return { granted, groups: (a.groups ?? []).map((g) => ({ g, mine: groupsOf(g.members, site) })) };
    };
    const key = keyOf(table);
    return (row) => {
      if (own(row) || row[a.owner] === uid) return true;
      held ??= hold();
      if (held.granted.has(row[key])) return true;
      for (const { g, mine } of held.groups) {
        // A row that names no owner of the group is shared with no group,
        // as the cluster's NULL answers.
        if (row[g.of] == null) continue;
        // The cluster's own spelling where the row carries it: a value's text
        // there need not be its text here.
        if (mine.has((g.column !== undefined ? row[g.column] : undefined) ?? `${row[g.of]}:${g.group}`)) return true;
      }
      return false;
    };
  };
  return (table) => {
    let test = tests.get(table);
    if (test === undefined) tests.set(table, test = build(table));
    return test;
  };
}

/** A table not everyone may read. undefined means no policy at all, so anyone may. */
const isRestricted = (a) => a !== undefined && a.scope !== "public";

// Every mecha table's txid is the platform's int8, delivered as its int64
// carrier string. It is set after the schema's own fields below, so a table
// that declares a column of that name is still compared as the platform's.
const TXID = { name: "txid", type: "int64" };
/** A filter literal its column cannot hold: equal to no row of it. */
const NOHOLD = Symbol("a literal its column cannot hold");
// The filter clauses a maintained view states (snapshotDemands).
const STATED = /^(eq|neq|in)\.|^is\.null$|^not\.is\.null$/;
// A page being left takes its requests with it: what fails then failed
// because the document is going, and is not said. It is still asked again —
// the timer goes with a page that unloads, and one the back-forward cache
// gives back resumes retries on its held view.
let leaving = false;
globalThis.addEventListener("pagehide", () => { leaving = true; });
globalThis.addEventListener("pageshow", () => { leaving = false; });
/** The pause before a view whose subset failed in transit is reloaded, and the
 * most it doubles to. Electric's own fetch already waits out a 5xx and a
 * dropped connection; what reaches a view is a 4xx a retry answers, so the
 * first retry is prompt. A view reloaded this many times without settling
 * fails the reads waiting on it, about six seconds on: a failure that keeps
 * coming back is an outage the screen says, not one the console alone does. */
const RETRY_FIRST_MS = 100;
const RETRY_LAST_MS = 5000;
const RETRY_ATTEMPTS = 6;

// Mutations resolve on confirmation OR on durable queueing: the client's
// promise settles only when the write's txid is seen in the shape stream,
// which can lag arbitrarily (offline outbox, a starved long-poll pool) —
// and the screen must not wedge in form-submit meanwhile; the pending
// badge is the feedback. A refusal (4xx → NonRetriableError) normally
// rejects well inside the window; one that loses the race still rolls the
// optimistic row back and re-renders, only its message is lost.
const ACCEPT_MS = 2500;
export function settle(promise, acceptMs = ACCEPT_MS, onRefused) {
  return new Promise((resolve, reject) => {
    let accepted = false;
    const timer = setTimeout(() => {
      accepted = true;
      resolve();
    }, acceptMs);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err) => {
        clearTimeout(timer);
        if (!accepted) {
          reject(err);
          return;
        }
        // A refusal landing after the acceptance window can no longer reject
        // the (already-resolved) submit; the optimistic rollback re-renders
        // the truth, and onRefused carries the words back to the form.
        console.error("late store refusal (optimistic state rolled back):", err);
        onRefused?.(err);
      },
    );
  });
}

/**
 * The natural key an upsert resolves against: the declared composite uniques
 * where the table has any, else the row's own pk — a single-row toggle must
 * not restate its primary key as a unique. An owner column counts as covered
 * (it materialises server-side from the session). null when nothing covers
 * the values, which the caller turns into a program error.
 */
export function upsertKey(uniques, pk, owner, values) {
  const candidates = uniques ?? [[pk]];
  return candidates.find((cols) => cols.every((c) => values[c] !== undefined || c === owner)) ?? null;
}

/**
 * What one source row adds to a fold sink's projected column: the pipeline's
 * fold over that row alone. The projection subtracts and adds this, so the
 * fold's projected column is additive under `combine` and zero at `empty`,
 * which check battery holds every fold to.
 */
export function worthOf(fold, p, row) {
  const worth = fold.result(fold.step(fold.empty(row[p.key]), { ...row }))[p.projects];
  if (!Number.isFinite(worth)) throw new Error(`fold ${p.fold}: one ${p.from} row's ${p.projects} is ${JSON.stringify(worth)}, not a number`);
  return worth;
}

/**
 * What a fold sink holds of OTHER readers' rows, before this reader's own intent.
 *
 * Pure on purpose: the caller looks the reader's source row and private pair
 * out of the local collections and hands them in, so the rule this file
 * exists to state can be tested without a client, a network or a store.
 *
 * Every answer is one read's view of the others. The public total is never
 * paired with the reader's row: whether that read counted this reader is not
 * a function of the total, its watermark and the reader's txid — two reads
 * can agree on all three and disagree about the reader
 * (plugins/pronto/lean/Snapshot.lean, no_public_overlay) — so the evidence
 * rides on the reader's own row, stamped by the write's own read, and on the
 * private pair a later read writes. Each is older than the sink, never wrong.
 */
// Every input is a synced, persisted collection, so this answers at boot and
// stays answerable offline — there is no branch that waits on the network.
export function othersFor(p, sinkRow, mine, pair, compareTxid) {
  const total = sinkRow[p.projects];
  // No row of the reader's exists, so no read has counted them.
  if (mine === undefined) return total;
  // The pair's read saw this very version of the row, so it is at least as
  // recent as the write that stamped the evidence.
  if (pair !== undefined && mine.txid != null && compareTxid(pair[p.pair.asOf], mine.txid) === 0) {
    return pair[p.pair.total] - pair[p.pair.counted];
  }
  // The write's own read of everyone else, carried on the row it wrote. An
  // unacknowledged write keeps the last acknowledged version's, since no
  // uncommitted write can have been counted by anyone; a first write carries
  // the sink total the reader saw before writing (firstWriteEvidence).
  const evidence = mine[p.evidence.column];
  if (evidence != null) return evidence;
  if (mine.txid != null && mine.$hasPendingWrites !== true) {
    throw new Error(`fold ${p.fold}: ${p.from} row ${mine[p.key]} was acknowledged without ${p.evidence.column}`);
  }
  // A first write in flight with no sink row to have read: no total counts
  // the reader yet, this one included.
  return total;
}

// The offline worker keeps what the page fetches while the worker controls
// it (offline-first-sw.js), and a first visit fetches before the worker it
// registers (boot.js) has claimed the page. So a page that starts with no
// controller fetches `urls` again once one takes over, and the worker keeps
// them then. Answers what stops waiting for it.
export function refetchOnControl(container, urls, fetcher) {
  if (container == null || container.controller != null || urls.length === 0) return () => {};
  const again = () => {
    for (const url of urls) {
      Promise.resolve().then(() => fetcher(url)).catch(() => {});
    }
  };
  container.addEventListener("controllerchange", again, { once: true });
  return () => container.removeEventListener("controllerchange", again);
}

export function createRenderStores(base, cfg, options) {
  let shared;
  // The renderer owns one rotating refresh token across concurrent documents.
  const transport = createTransport(cfg.ensureSession);
  const store = createStore(base, { ...cfg, local: {} }, {
    ...options, transport,
    createClient(config) {
      shared = createMechaClient(config);
      return shared;
    },
  });
  const openDocument = Object.keys(cfg.local ?? {}).length
    ? () => createStore(base, cfg, { ...options, shared, transport })
    : undefined;
  return { store, openDocument, collections: shared.collections };
}

/**
 * One person's store for one render on the server: every read is a /crud GET
 * `request` makes, so the door and the database decide each as they decide the
 * person's own. `session` is theirs and is named nowhere else, since renders
 * for different people run at once in one process. It opens no shape, keeps no
 * answer and writes nothing remote.
 *
 * @param {string} base
 * @param {any} cfg
 * @param {{ token: string, user: { id: string } }} session
 * @param {(url: string, init?: RequestInit) => Promise<Response>} request
 */
export function createPersonStore(base, cfg, session, request) {
  const schema = { ...cfg.schema };
  for (const t of cfg.tables ?? []) if (cfg.local?.[t] === undefined) schema[t] = { ...schema[t], durability: "server" };
  return createStore(base, { ...cfg, schema, read: {}, flags: undefined, keepReads: false }, {
    request,
    shared: {
      collections: {}, ready: Promise.resolve(),
      invalidationEpoch: () => null, subscribeInvalidation: () => () => {},
    },
    transport: { http: request, send: async (url, init) => ({ res: await request(url, init), conflicted: false }), close() {} },
    reader: { currentSession: () => session, provisionalSubject: () => null },
  });
}

export function createStore(base = "", cfg = {}, { refreshUrl = /** @type {string | undefined} */ (undefined), request: transportRequest = /** @type {typeof http | undefined} */ (undefined), schedule: enqueue = later, createClient = createMechaClient, shared = undefined, transport = createTransport(cfg.ensureSession), reader = DEVICE } = {}) {
  // These shadow the module's: nothing below may ask the device directly.
  const { currentSession, provisionalSubject } = reader;
  const token = () => currentSession()?.token ?? null;
  const userId = () => {
    const s = currentSession();
    return s === null ? provisionalSubject() : s.user?.id ?? null;
  };
  /** Whether the reader is a guest: no session yet, or a guest's. */
  const guest = () => {
    const s = currentSession();
    return s === null || s.user?.guest === true;
  };
  const pendingSession = cfg.ensureSession ?? null;
  const ensureWriteSession = cfg.ensureWriteSession ?? null;
  const subjectlessVisitor = cfg.visitor === true || ensureWriteSession !== null;
  // A visit restored without a subject carries public rows only; one kept
  // under a subject (cfg.checkpointPrivate()) carries that subject's rows too.
  // Eager offline rows are opened from the snapshots under the current subject.
  const publicRestore = cfg.publicCheckpoint != null;
  const checkpointsPrivate = () => cfg.checkpointPrivate?.() === true;
  const restoredRows = (t) => publicRestore && checkpointsPrivate() && cfg.publicCheckpoint[t] !== undefined;
  const deferPrivateReads = () => publicRestore || (subjectlessVisitor && !pendingSession && !token());
  const flagListeners = new Set();
  const visitorWaiters = new Set();
  const notifySessionAvailable = () => {
    ensureGroupSubscriptions();
    for (const wake of flagListeners) wake();
    for (const wake of [...visitorWaiters]) {
      visitorWaiters.delete(wake);
      wake();
    }
  };
  let writingSession = null;
  async function requireWriteSession() {
    if (token()) return;
    if (pendingSession) await pendingSession();
    else if (ensureWriteSession) await (writingSession ??= Promise.resolve().then(ensureWriteSession).finally(() => { writingSession = null; }));
    if (token()) notifySessionAvailable();
  }
  // A write to a collection needs only a subject to be queued under: the
  // session, or the provisional one the shell makes while no guest can be
  // minted. The outbox holds the write until the guest exists.
  const ensureWriteSubject = cfg.ensureWriteSubject ?? null;
  async function requireWriteSubject() {
    if (token()) return;
    if (!ensureWriteSubject) return requireWriteSession();
    await ensureWriteSubject();
    if (token()) notifySessionAvailable();
  }
  const queuedProvisionally = () => token() === null && provisionalSubject() !== null;
  const { send } = transport;
  // What the document was served with, taken out of it by the first request
  // after it arrived, and the address it was served at. A remote write, or the
  // shell moving to another address, may move a read they answer, so either
  // drops them; writes to browser-owned tables (`cfg.local`) do not.
  let served = new Map();
  const prefetchedPages = new Map();
  const servedReader = cfg.servedReader ?? null;
  let adoption = cfg.mintedGuest === true || servedReader !== null
    ? { reader: servedReader ?? token(), document: globalThis.document, page: globalThis.location?.href }
    : null;

  function canServeReads() {
    if (adoption === null) return false;
    const current = token();
    if (servedReader !== null ? current === servedReader : guest() && (adoption.reader === null || current === adoption.reader)) {
      adoption.reader = current;
      return true;
    }
    clearAllServed();
    adoption = null;
    return false;
  }

  function peekServedBody(url) {
    if (!canServeReads()) return undefined;
    const here = globalThis.location?.href;
    const taken = takeServedReads(adoption.document);
    if (taken.size > 0) served = taken;
    if (here !== adoption.page) served.clear();
    const rKey = readKey(url, here);
    return served.get(rKey) ?? (here ? prefetchedPages.get(here)?.get(rKey) : undefined);
  }

  function takeServedBody(url) {
    const body = peekServedBody(url);
    const at = globalThis.location?.href;
    if (body !== undefined) queueMicrotask(() => dropServedRead(url, at));
    return body;
  }

  function hasServedRead(url) {
    return peekServedBody(url) !== undefined;
  }

  function dropServedRead(url, here = globalThis.location?.href) {
    const rKey = readKey(url, here);
    served.delete(rKey);
    if (here) prefetchedPages.get(here)?.delete(rKey);
  }

  function clearAllServed() {
    served.clear();
    if (adoption !== null) {
      takeServedReads(adoption.document);
      adoption.page = null;
    }
    prefetchedPages.clear();
  }

  const request = async (url, init) => {
    if ((init?.method ?? "GET") === "GET" && init?.cache !== "no-store") {
      const body = takeServedBody(url);
      if (body !== undefined) {
        return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
      }
    }
    return (transportRequest ?? transport.http)(url, init, refreshUrl, cfg.identity);
  };
  // cfg.local names the browser-owned tables (shell.yaml `local:`), which are
  // collections like any other here — read by a region, mutated by a form —
  // but built from a local factory rather than an Electric shape, so they are
  // listed apart from the tables the terminal subscribes.
  const local = cfg.local ?? {};
  const liveFlags = !!cfg.flags?.length && !cfg.staticFlags;
  const checkpointTable = t => (liveFlags && t === "pronto_client_flags") || ["offline", "live"].includes(cfg.schema?.[t]?.durability);
  // A visit keeps what no snapshot keeps: eager offline rows of a subject are
  // the snapshot store's, under that subject.
  const visitTable = t => checkpointTable(t) &&
    (cfg.access?.[t]?.scope === "public" || !(snapshots && cfg.schema?.[t]?.durability === "offline"));
  const visitCheckpointed = t => visitTable(t) && (cfg.access?.[t]?.scope === "public" || checkpointsPrivate());
  const tables = [...(cfg.tables ?? []).filter(t => !cfg.flags || t !== "pronto_client_flags" || liveFlags), ...Object.keys(local)];
  // The carrier table the shell was served with (shell.yaml `carriers`); it
  // decides what canonical is, and the client converts into it. Bound on the
  // first question that needs it, because a store whose config declares no
  // schema — the fixture adapter, a smoke — asks none.
  let bound;
  const carrier = () => (bound ??= carriers(cfg.carriers));
  let orders;
  const ordersInEngine = () => (orders ??= carrier().engineOrders());
  const compareTxid = (a, b) => carrier().compareCarrier(TXID, a, b);
  const orderOf = (table) => columnOrder(carrier().compareCarrier, cfg.schema?.[table]?.fields);
  // shell.yaml `read:` names the tables pronto derived as lazy: their shapes
  // open from now and each view loads its rows as a subset. Every other
  // table is read whole.
  const lazy = (table) => cfg.read?.[table] === "lazy";
  const hostStorage = globalThis.__omnishellStorage;
  const sql = cfg.sql ?? globalThis.__omnishellSql ?? hostStorage?.sql;
  const snapshots = sql ? undefined : cfg.snapshots;
  const deviceStorage = cfg.deviceStorage ?? globalThis.__omnishellDeviceStorage ?? (
    hostStorage?.kv ? { getItem: (k) => hostStorage.kv.get(k), setItem: (k, v) => hostStorage.kv.set(k, v) } : undefined
  );
  const provisional = cfg.provisional ?? globalThis.__omnishellProvisional ?? queuedProvisionally;
  let flags, hasClientFlags;
  let online = true;
  const connected = state => { online = state; flags?.connected(state); };
  const disconnected = () => connected(false);
  const providerReady = liveFlags && import("./feature-flags.js").then(module => {
    if (flagsClosed.signal.aborted) return;
    hasClientFlags = module.hasClientFlags;
    flags = module.clientFlagProvider(cfg.flags, () => currentSession()?.user?.id ?? null);
    flags.connected(online);
    for (const wake of flagListeners) wake();
  });
  if (liveFlags) globalThis.addEventListener?.("offline", disconnected);
  const owned = createClient({
    ...((liveFlags || cfg.onReconnect) && { onShapeConnection(table, state) {
      if (table === "pronto_client_flags") connected(state);
      if (state && globalThis.navigator?.onLine) cfg.onReconnect?.();
    } }),
    snapshots,
    publicCheckpoint: cfg.publicCheckpoint,
    onPublicChange: cfg.onPublicChange,
    checkpointPrivate: checkpointsPrivate,
    carriers: cfg.carriers,
    // cfg.keys names the pk of every table whose pk is not "id" (pipeline
    // sinks like note_progress key on their subject). Without it the synced
    // collection keys every row on a missing column and the whole table
    // collapses onto one key.
    //
    // cfg.access rides along so the client knows which tables a grant can
    // reach; a note shared to this subject is not in its scopes, and arrives
    // one shape per row instead.
    tables: (shared ? Object.keys(local) : tables).map((t) => ({
      id: t,
      table: t,
      key: cfg.keys?.[t],
      // mecha's client knows a subject column by its SQL default, which is
      // how it finds the columns a provisional subject's rows are rebound by.
      fields: local[t] === undefined
        ? cfg.schema?.[t]?.fields?.map((f) => (f.subject ? { ...f, default: "auth_uid()" } : f))
        : cfg.schema?.[t]?.fields,
      durability: shared ? "tab" : local[t],
      checkpoint: visitTable(t),
      // An account-gated public declaration can have additional database
      // policies. Mint its shape token and keep its cache per account.
      access: cfg.auth?.guests === false && cfg.access?.[t]?.scope === "public" ? undefined : cfg.access?.[t],
      // mecha's client names the two modes in Electric's words.
      sync: lazy(t) ? "on-demand" : "eager",
    })),
    electricUrl: `${base || globalThis.location?.origin || ""}/electric`,
    crudUrl: `${base}/crud`,
    authUrl: `${base}/auth`,
    // A cluster whose door serves `/electric/v1/live` says so (pronto emits it).
    ...(cfg.batchLive ? { batchLive: true } : {}),
    // A write queued under the provisional subject stays in the outbox: sent
    // with no session, or naming that subject under the session that has not
    // yet taken it, it would be refused for good. A failure the outbox
    // retries, as a network that gave no answer is.
    fetcher: (url, init) => {
      const method = (init?.method ?? (url instanceof Request ? url.method : "GET")).toUpperCase();
      const address = url instanceof Request ? url.url : String(url);
      const queuedAs = provisionalSubject();
      if (queuedAs !== null && method !== "GET" && method !== "HEAD" && address.includes("/crud/")
        && (token() === null || (typeof init?.body === "string" && init.body.includes(queuedAs)))) {
        return Promise.reject(new TypeError("the write waits for its guest session"));
      }
      return send(url, init, refreshUrl, false, cfg.identity).then(({ res }) => res);
    },
    token,
    subject: userId,
    allowProvisionalAdoption: cfg.auth?.guests !== false,
    ...(sql ? { sql } : {}),
    ...(deviceStorage ? { deviceStorage } : {}),
    ...(provisional ? { provisional } : {}),
  });

  // Debug seam: the running client is inspectable from the console.
  if (!shared) globalThis.__mechaClient = owned;
  // A server document may join local and synced rows. Borrow only the reader;
  // its writes, device storage and cleanup must never touch another document.
  const client = shared ? {
    ...owned,
    collections: { ...shared.collections, ...owned.collections },
    ready: Promise.all([shared.ready, owned.ready]),
    invalidationEpoch: shared.invalidationEpoch,
    subscribeInvalidation: shared.subscribeInvalidation,
  } : owned;

  // cfg.access is the emitted RLS mirror (shell.yaml `access`). A synced
  // table's rows are the ones its shape's predicate admits, which the gate
  // mints as the table's whole reach, and PostgREST reads are RLS-scoped
  // server-side: neither is judged again here. A table of the tab's own holds
  // whatever was written to it, so `judged` is the mirror for those alone:
  // their reads re-apply row visibility, and a region re-renders when a table
  // that decides it changes (accessDeps below).
  const access = cfg.access ?? {};
  const judged = Object.fromEntries(Object.entries(access).filter(([t]) => local[t] !== undefined));
  const canReadWithoutSessionRequest = (t) =>
    local[t] !== undefined || (!cfg.auth?.required && (!access[t] || access[t].scope === "public")) ||
    (!!snapshots && !!userId() && cfg.schema?.[t]?.durability === "offline") || restoredRows(t);
  const needsSessionForRead = (table, opts = {}) =>
    [table, ...embedDeps(opts.select, table, cfg.schema), ...accessDeps(table)]
      .some((t) => !canReadWithoutSessionRequest(t));
  const keyOf = (t) => cfg.keys?.[t] ?? "id";
  const requestOnly = (table) => cfg.schema?.[table]?.durability === "server";

  // Partial collections are never an authoritative whole outside a query.
  // Queries explicitly lease completeness where their local evaluation needs
  // it; validation, visibility and fold reads still require an eager table.
  const whole = (table, site) => {
    if (lazy(table)) {
      throw new ProgramError(`${site} reads ${table} whole, and ${table} reads lazily: its collection holds only the rows its views loaded`);
    }
  };
  // A collection read as the table, once it holds the first snapshot: an
  // unsynced collection is empty, not authoritative.
  async function wholeCollection(table, site) {
    whole(table, site);
    if (access[table]?.scope === "group") ensureGroupSubscriptions();
    await client.ready;
    const c = client.collections[table];
    if (c === undefined) throw new Error(`${site} reads ${table}, which has no collection`);
    if (!c.isReady()) await c.toArrayWhenReady();
    return c;
  }

  let previousSubject, resolvedFlags, dirtyFlags = true;
  let waitingForFlags;
  const flagsClosed = new AbortController();
  const flagSubscription = liveFlags ? client.collections.pronto_client_flags.subscribeChanges(() => {
    dirtyFlags = true;
    resolvedFlags = undefined;
    if (waitingForFlags && hasClientFlags(client.collections.pronto_client_flags.toArray, cfg.flags)) {
      waitingForFlags.resolve();
      waitingForFlags = undefined;
    }
  }, { includeInitialState: false }) : undefined;
  // Membership rows can change outside this tab; keep synced `scope: "group"`
  // shapes live while signed in instead of holding an unsubscribed snapshot.
  const groupTables = Object.entries(access)
    .filter(([t, a]) => a?.scope === "group" && local[t] === undefined && !requestOnly(t) && !lazy(t) && client.collections[t] !== undefined)
    .map(([t]) => t);
  const groupSubscriptions = new Map();
  function ensureGroupSubscriptions() {
    if (cfg.keepReads === false || userId() == null || (currentSession() === null && !pendingSession)) return;
    const deferred = deferPrivateReads();
    for (const t of groupTables) {
      if (groupSubscriptions.has(t)) continue;
      if (deferred && !canReadWithoutSessionRequest(t)) continue;
      groupSubscriptions.set(t, client.collections[t].subscribeChanges(() => {}, { includeInitialState: false }));
    }
  }
  ensureGroupSubscriptions();
  async function waitForFlags(signal) {
    if (!liveFlags) return;
    const lifetime = signal ? AbortSignal.any([signal, flagsClosed.signal]) : flagsClosed.signal;
    await withSignal(providerReady, lifetime);
    const collection = await withSignal(wholeCollection("pronto_client_flags", "flags"), lifetime);
    while (!hasClientFlags(collection.toArray, cfg.flags)) {
      waitingForFlags ??= Promise.withResolvers();
      await withSignal(waitingForFlags.promise, lifetime);
    }
  }
  function flagSnapshot(required = false) {
    if (cfg.staticFlags) return structuredClone(cfg.staticFlags);
    if (!cfg.flags) return undefined;
    if (!cfg.flags.length) return { values: {}, variants: {} };
    const collection = client.collections.pronto_client_flags;
    if (!flags || !collection?.isReady() || (dirtyFlags && !hasClientFlags(collection.toArray, cfg.flags))) {
      if (required) throw new ClientFlagsPending("client flags have not synced");
      return undefined;
    }
    const subject = currentSession()?.user?.id ?? null;
    if (!resolvedFlags || previousSubject !== subject) {
      if (dirtyFlags) {
        flags.update(collection.toArray);
        dirtyFlags = false;
      }
      resolvedFlags = flags.snapshot();
      previousSubject = subject;
    }
    return structuredClone(resolvedFlags);
  }

  function flagRows(opts) {
    const snapshot = flagSnapshot();
    if (!snapshot) return undefined;
    const row = snapshot.values;
    const predicates = parseFilter(opts.filter);
    if (!predicates) throw new ProgramError(`unsupported flags filter: ${opts.filter}`);
    if (Number(new URLSearchParams(opts.filter).get("offset")) > 0 || parseLimit(opts.filter) === 0 || !predicates.every(test => test(row))) return [];
    if (!opts.select || opts.select === "*") return [{ ...row }];
    const columns = opts.select.split(",").map(col => col.trim());
    for (const col of columns) if (!Object.hasOwn(row, col)) throw new ProgramError(`unknown flags column: ${col}`);
    return [Object.fromEntries(columns.map(col => [col, row[col]]))];
  }

  function completeDemand(table) {
    const entry = maintainedView(table, { filter: `${keyOf(table)}=not.is.null` }, true);
    if (entry === null) throw new ProgramError(`cannot demand all rows of ${table}`);
    return entry;
  }

  // A snapshot read of a lazy table needs every row its filter could
  // admit, not the table: the clauses a view states (eq, neq, null tests)
  // bound that superset, and the predicates it cannot state (a boolean, a
  // cursor, a pattern, a cap a view cannot keep) run locally over it. Its
  // embeds come in with it, by the join's own lazy load. A read stating no
  // clause the engine can bind, or a join it cannot keep, is bounded only by
  // its tables.
  // `create` false asks only after the views the read would lean on, and
  // answers null where one is not open.
  function snapshotDemands(table, opts, create = true) {
    const tables = snapshotTables(table, opts).filter(lazy);
    if (tables.includes(table) && !isMaintainable([], judged[table]) && parseLimit(opts.filter) !== undefined) {
      throw new ProgramError(`a capped lazy read of ${table} needs a visibility-aware bounded plan`);
    }
    const stated = (opts.filter ?? "").split("&").filter(part => {
      const at = part.indexOf("=");
      return !["limit", "offset"].includes(part.slice(0, at)) && STATED.test(part.slice(at + 1));
    }).join("&");
    // Acquisition establishes completeness only; snapshots still enforce visibility.
    const bound = tables.includes(table) && stated !== ""
      ? maintainedView(table, { filter: stated, select: opts.select }, create, "acquisition")
      : null;
    if (bound !== null) return [bound];
    if (create) return tables.map(completeDemand);
    const open = tables.map((t) => maintainedView(t, { filter: `${keyOf(t)}=not.is.null` }, false));
    return open.includes(null) ? null : open;
  }

  // Adapter references alone do not prevent TanStack's five-second GC after
  // a screen's last subscriber leaves. Reads and writes need a real listener
  // across the wait too.
  function lease(entry) {
    return watch(entry.view, () => {});
  }

  // Registering a dependency does not prove a to-one relationship. Reverse
  // embeds and relationships without an emitted FK remain server-computed.
  const localEmbeds = (table, embeds) => embeds !== null && embeds.every(e =>
    client.collections[e.table] !== undefined &&
    cfg.schema?.[table]?.fields?.some(f => f.name === `${e.alias}_id` && f.ref === e.table));

  function snapshotTables(table, opts) {
    const spec = parseFilterSpec(opts.filter);
    const embeds = parseSelect(opts.select);
    if (routeOf(spec, embeds, parseLimit(opts.filter)) === "server" || client.collections[table] === undefined) return [];
    if (!localEmbeds(table, embeds)) return [];
    return [...new Set([table, ...embeds.map(e => e.table)])];
  }

  // Opaque reducers can request a whole-table mutation without making every
  // collection eager at startup. Its demand stays subscribed so later writes
  // keep the complete optimistic view, including rows no screen displays.
  const mutatilazys = new Map();
  async function mutationCollection(table, site) {
    if (!lazy(table)) return wholeCollection(table, site);
    const c = client.collections[table];
    if (c === undefined) throw new Error(`${site} reads ${table}, which has no collection`);
    let entry = mutatilazys.get(table);
    if (entry === undefined) {
      entry = completeDemand(table);
      lease(entry);
      mutatilazys.set(table, entry);
    }
    await settled(entry);
    return c;
  }

  // Validations by table (shell.yaml); every table's modules load with the
  // store, through the same compartment a handler runs in.
  const validations = cfg.validations ?? {};
  const predicates = new Map();
  function predicatesFor(table) {
    let p = predicates.get(table);
    if (p === undefined) {
      // Dropped on rejection: a fetch that failed once would otherwise refuse
      // the table for the rest of the session.
      p = Promise.all(Object.entries(validations[table] ?? {}).map(async ([name, v]) => {
        if (!Array.isArray(v.on) || v.on.length === 0 || v.on.some(op => !["insert", "update", "delete"].includes(op))) {
          throw new Error(`validation ${table}.${name}: missing or invalid lifecycle events`);
        }
        for (const op of v.on) {
          const order = v.order?.[op];
          if (!Array.isArray(order) || order.length !== 2 || order.some(n => !Number.isInteger(n) || n < 0)) {
            throw new Error(`validation ${table}.${name}: missing lifecycle order for ${op}`);
          }
        }
        const res = await fetch(assetURL(new URL(v.src, cfg.appBase)));
        if (!res.ok) throw new Error(`validation ${table}.${name}: ${v.src} ${res.status}`);
        const source = await res.text();
        const granted = cfg.endowments?.[v.src] ?? [];
        return { name, on: v.on, order: v.order, edges: v.edges ?? [], test: await evaluateRole(source, "validation", granted) };
      })).catch((e) => {
        predicates.delete(table);
        throw e;
      });
      predicates.set(table, p);
    }
    return p;
  }
  // At boot rather than on a table's first write, as a screen's handlers load
  // when it mounts: the offline worker keeps only what the page fetched
  // (offline-first-sw.js), so a guard first reached offline would have no
  // module to judge with. A load that fails here is dropped, and the table's
  // first write tries again. A store that keeps no reads renders a document
  // on the server (keepReads below), where there is no worker to keep them
  // and a store per render, so its modules load on a write, if one comes.
  const seedUrl = (target) => {
    // The renderer's door may include a Dapr invocation path. Resolving a
    // root-relative seed against the document first loses that path.
    const resolved = typeof base === "string" && base !== "" && !/^[a-z]+:/i.test(target)
      ? `${base.replace(/\/$/, "")}${target.startsWith("/") ? "" : "/"}${target}`
      : target;
    return globalThis.document ? assetURL(resolved).href : resolved;
  };
  let unwatchControl = () => {};
  if (cfg.keepReads !== false) {
    for (const table of Object.keys(validations)) predicatesFor(table).catch(() => {});
    const sources = [];
    for (const byName of Object.values(validations)) {
      for (const v of Object.values(byName)) {
        try {
          sources.push(assetURL(new URL(v.src, cfg.appBase)));
        } catch {
          // A source with no address fails its table's load, which says so.
        }
      }
    }
    // A validation runs in the cage, so the worker keeps the cage's bundle too.
    if (sources.length > 0) sources.push(sesAddress());
    const seedSources = [];
    for (const target of Object.values(cfg.seedFiles ?? {})) {
      if (typeof target !== "string") continue;
      try {
        seedSources.push(seedUrl(target));
      } catch {
        // A seed with no address fails its table's load, which says so.
      }
    }
    if (seedSources.length > 0) {
      if (globalThis.navigator?.serviceWorker?.controller != null) {
        for (const url of seedSources) fetch(url).catch(() => {});
      }
      sources.push(...seedSources);
    }
    unwatchControl = refetchOnControl(globalThis.navigator?.serviceWorker, sources, (url) => fetch(url));
  }

  // The store seat: every validation of the table judges the row the write
  // would produce (validate.js), over the reader's own copy of the rows its
  // edges name.
  // `current` is the standing row, when the caller already holds it: finding it
  // again is a scan of the table per row.
  // `edgeIndex` is one write's shared bucketing of each edge's visible rows by
  // the column it joins on, so a batch costs one pass over an edge table rather
  // than one per row. It is keyed by table AND join column: two validations of
  // one entity may walk to one table on different columns.
  async function validate(table, type, row, current, edgeIndex) {
    const list = (await predicatesFor(table)).filter(v => v.on.includes(type))
      .sort((a, b) => a.order[type][0] - b.order[type][0] || a.order[type][1] - b.order[type][1]);
    if (list.length === 0) return;
    const key = keyOf(table);
    // A table the tab holds whole answers from what it holds. One it holds
    // in part, or not at all, answers by its key: from the tab where the row
    // is loaded, its pending write with it, and from the server where not.
    const whole = !requestOnly(table) && !lazy(table);
    const collection = whole ? await wholeCollection(table, `validation of ${table}`) : undefined;
    const asked = async () =>
      (lazy(table) ? client.collections[table]?.get(row[key]) : undefined) ??
        (await readServer(table, null, { filter: `${key}=eq.${encodeURIComponent(row[key])}`, confirmed: true }))[0];
    const held = type === "insert" ? undefined : current ?? (whole
      ? collection.toArray.find((r) => String(r[key]) === String(row[key]))
      : await asked());
    // An update states the fields that change, so judging it without the row
    // it changes would judge a fragment as if it were the whole row.
    if (type === "update" && held === undefined) {
      throw new Error(`validation ${table}: update of a row the store does not hold: ${String(row[key])}`);
    }
    if (type === "delete" && held === undefined) return;
    const rowsFor = async (edge, produced, name) => {
      // An edge from the origin reads the rows addressed to this subject, and
      // with nobody signed in there is none to address.
      if (edge.from === "$origin") {
        const subject = userId();
        if (subject == null) return [];
        ensureGroupSubscriptions();
        if (local[edge.table] === undefined && globalThis.navigator?.onLine !== false) {
          const want = String(subject);
          const at = `$origin ${edge.table} ${edge.key} ${want}`;
          let rows = edgeIndex.get(at);
          if (rows === undefined) {
            rows = await readServer(edge.table, null, { filter: `${edge.key}=eq.${encodeURIComponent(want)}`, confirmed: true });
            edgeIndex.set(at, rows);
          }
          return rows;
        }
      }
      const want = String(edge.from === "$origin" ? userId() : produced[edge.from]);
      // The rows an edge reaches are asked of the server where the tab does
      // not hold their table whole: what it holds in part is not all of them.
      if (requestOnly(table) || requestOnly(edge.table) || lazy(edge.table)) {
        return readServer(edge.table, null, { filter: `${edge.key}=eq.${encodeURIComponent(want)}`, confirmed: true });
      }
      await ensurePrepared(edge.table);
      const c = await wholeCollection(edge.table, `validation ${table}.${name}`);
      const at = `${edge.table} ${edge.key}`;
      let index = edgeIndex.get(at);
      if (index === undefined) {
        index = new Map();
        seeing(() => {
          for (const r of c.toArray) {
            if (!visible(edge.table, r)) continue;
            const k = String(r[edge.key]);
            const bucket = index.get(k);
            if (bucket === undefined) index.set(k, [r]);
            else bucket.push(r);
          }
        });
        edgeIndex.set(at, index);
      }
      return index.get(want) ?? [];
    };
    await judge(list, { table, type, row: type === "delete" ? held : row, held, rowsFor, owner: access[table]?.owner, me: userId });
  }

  // A local collection is made ready for use once per boot, before the first
  // read or write touches it: its bootstrap rows are written, its optional
  // columns are filled, then its declared uniques are reconciled over
  // everything the collection holds — seeded rows included, so a seed that
  // collides with a natural key is caught by the same pass that catches any
  // other collision rather than being trusted because the program wrote it.
  //
  // Server tables never arrive here: Postgres owns their uniques, and their
  // bootstrap rows are 900_seed.sql.
  const preparedAt = new Map();
  // The local tables whose preparation has finished: before then a ready
  // collection may still lack its bootstrap rows.
  const prepared = new Set();
  const restoredTabs = new Map();
  const ensurePrepared = (table) => {
    if (local[table] === undefined) {
      return pendingSession && !token() ? pendingSession().then(() => {}) : Promise.resolve();
    }
    let p = preparedAt.get(table);
    if (p === undefined) {
      // Dropped on rejection, as a validation's load is: a bootstrap write
      // that failed once would otherwise refuse the table for the session.
      // The next use resumes after the steps that finished (prepare).
      p = prepare(table);
      const mine = p;
      p.then(() => prepared.add(table), () => {
        if (preparedAt.get(table) === mine) preparedAt.delete(table);
      });
      preparedAt.set(table, p);
    }
    return p;
  };
  const interactions = interactionCollections(cfg.interactions, client.collections, local, ensurePrepared);

  // The steps of a table's preparation it has finished, counted, so a retry
  // after a failure resumes rather than seeding rows the collection holds.
  const preparedSteps = new Map();
  async function prepare(table) {
    const steps = [seed, fill, reconcile];
    for (let i = preparedSteps.get(table) ?? 0; i < steps.length; i++) {
      await steps[i](table);
      preparedSteps.set(table, i + 1);
    }
  }

  // Every row of a local collection carries each column shell.yaml lists as
  // optional ({table: [{name, type}]}): a device collection outlives the
  // program that wrote it, so a stored row can predate a column, and binding a
  // column a row lacks throws. An unset text column (`string`, or its legacy
  // alias `text`) is "" and any other type is null, since "" is no value an
  // int, a bool or a timestamp can hold; a binding renders both as empty.
  // fill() patches the stored rows; blank() the rows created later.
  const unset = (type) => (type === "string" || type === "text" ? "" : null);
  async function fill(table) {
    const cols = cfg.optional?.[table];
    if (cols === undefined) return;
    const c = client.collections[table];
    if (c === undefined) throw new Error(`optional columns on unknown table: ${table}`);
    if (!c.isReady()) await c.toArrayWhenReady();
    const key = keyOf(table);
    const edits = [];
    for (const r of c.toArray) {
      const missing = cols.filter((col) => !(col.name in r));
      if (missing.length === 0) continue;
      edits.push({ key: r[key], changes: Object.fromEntries(missing.map((col) => [col.name, unset(col.type)])) });
    }
    if (edits.length > 0) await client.update(table, edits);
  }
  const blank = (table, row) => {
    const cols = cfg.optional?.[table];
    if (cols === undefined) return row;
    const filled = { ...row };
    for (const col of cols) if (!(col.name in filled)) filled[col.name] = unset(col.type);
    return filled;
  };

  // A row this session inserts states the session as its subject where the
  // database would: the owner column of its access and every field whose
  // default is the session's subject (`subject` in shell.yaml), so the
  // optimistic row is already the reader's own before the synced one arrives.
  // A server table's command shows no row, and leaves both to the database.
  const subjected = (table, row) => {
    const uid = userId();
    if (uid === null || requestOnly(table)) return row;
    const owner = access[table]?.owner;
    let out = row;
    for (const field of cfg.schema?.[table]?.fields ?? []) {
      if (field.name in row || !(field.subject || field.name === owner)) continue;
      if (out === row) out = { ...row };
      out[field.name] = uid;
    }
    return out;
  };

  // Judging a write awaits, and the session may arrive meanwhile and take
  // what is queued as its own: a row stated before is restated, so it is
  // queued as whoever the reader is by then.
  const restated = (table, rows, from) => {
    const uid = userId();
    if (uid === from || from === null) return rows;
    const owner = access[table]?.owner;
    const names = (cfg.schema?.[table]?.fields ?? []).filter((f) => f.subject || f.name === owner).map((f) => f.name);
    return rows.map((row) => {
      const stale = names.filter((name) => row[name] === from);
      return stale.length === 0 ? row : { ...row, ...Object.fromEntries(stale.map((name) => [name, uid])) };
    });
  };

  // A client's write, held to its fields' behaviour (pronto's
  // #Field.outputOnly and #Field.immutable, in Google AIP-203's words) before
  // its optimistic row stands, so the row never shows what the server will
  // not keep: an output-only value is dropped, as the server clears it, and
  // a change of an immutable one is refused, as the server refuses it, while
  // the value its row holds passes. `have` is the standing row an update
  // changes, where the store holds it. For a tab or device table this is the
  // enforcement. A json value is the value it states, as the server's jsonb
  // compares it: an object restated with its keys in another order is the
  // same object.
  const sortedKeys = (v) => Array.isArray(v) ? v.map(sortedKeys)
    : v !== null && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortedKeys(v[k])])) : v;
  const canonical = (field, value) => {
    if (value === null || value === undefined) return "null";
    if (field.type === "json" || field.type === "geojson") {
      let stated = value;
      if (typeof stated === "string") {
        try {
          stated = JSON.parse(stated);
        } catch {
          // Text that is no JSON is compared as itself.
        }
      }
      return JSON.stringify(sortedKeys(stated));
    }
    try {
      return JSON.stringify(carrier().normalizeValue(field, value, "canonical"));
    } catch {
      return JSON.stringify(value);
    }
  };
  const behaved = (table, row, have) => {
    if (row === undefined) return row;
    let out = row;
    for (const field of cfg.schema?.[table]?.fields ?? []) {
      if (!(field.name in row)) continue;
      if (field.outputOnly) {
        if (out === row) out = { ...row };
        delete out[field.name];
      } else if (field.immutable && have !== undefined && canonical(field, row[field.name]) !== canonical(field, have[field.name])) {
        const err = new Error(`${table}.${field.name} is immutable: it is set when its row is created and never changed`);
        err.name = "NonRetriableError";
        throw err;
      }
    }
    return out;
  };

  // Written straight through the client, not through create(): a seed is the
  // program stating the collection's initial world, not a reader's gesture, so
  // there is no refusal to settle and no key to mint — the program names each
  // row's own. Called only where the store is built, which is what makes the
  // empty collection the whole ledger #Entity.seed relies on.
  async function seed(table) {
    const restored = restoredTabs.has(table);
    let rows = restored ? restoredTabs.get(table) : cfg.seed?.[table];
    const seedFile = !restored && rows === undefined ? cfg.seedFiles?.[table] : undefined;
    if (rows === undefined && seedFile === undefined) return;
    const c = client.collections[table];
    if (c === undefined) throw new Error(`seed on unknown table: ${table}`);
    if (!c.isReady()) await c.toArrayWhenReady();
    if ((c.toArray?.length ?? 0) > 0) return;
    if (seedFile !== undefined) {
      const url = seedUrl(seedFile);
      const res = await fetch(url).catch(unheard);
      if (!res.ok) throw new (res.status >= 500 ? Unanswered : Error)(`seed ${table}: fetch ${url} failed with HTTP ${res.status}`);
      const text = await res.text().catch(unheard);
      rows = text.split("\n").map((line) => line.trim()).filter(Boolean).map((line, i) => {
        try {
          return JSON.parse(line);
        } catch (err) {
          throw new Error(`seed ${table}: ${url}:${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
    const key = keyOf(table);
    for (const row of rows) {
      if (row[key] === undefined) throw new Error(`seed ${table}: a row carries no ${key}`);
    }
    await client.insert(table, rows);
  }

  // Browser-owned rows outlive the invariants declared over them: a device
  // collection may hold rows written before a unique existed, and a slot
  // meeting them would die on data no one can repair from the screen. So a
  // local collection's declared uniques — cfg.uniques and the partial ones
  // shell.yaml carries as cfg.partialUniques {table: [{cols, where}]} — are
  // reconciled: within each unique's domain the newest row per key wins
  // (created_at when the rows carry it, else load order) and the rest are
  // dropped with one warning. Dropped, not repaired: the terminal cannot mint
  // domain values to move a loser out of the where-domain. The slot
  // cardinality error guards what appears after boot.
  async function reconcile(table) {
    const c = client.collections[table];
    if (c === undefined) return;
    if (!c.isReady()) await c.toArrayWhenReady();
    const declared = [
      ...(cfg.uniques?.[table] ?? []).map((cols) => ({ cols })),
      ...(cfg.partialUniques?.[table] ?? []),
    ];
    for (const u of declared) {
      // A where outside the translatable subset never ships: derive vets it.
      const preds = u.where === undefined ? [] : (parseFilter(u.where, orderOf(table)) ?? []);
      const groups = new Map();
      for (const r of c.toArray) {
        if (!preds.every((p) => p(r))) continue;
        const g = u.cols.map((col) => String(r[col] ?? "")).join("\u0000");
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(r);
      }
      let dropped = 0;
      for (const rows of groups.values()) {
        if (rows.length < 2) continue;
        const newestLast = [...rows].sort((a, b) =>
          String(a.created_at ?? "") < String(b.created_at ?? "") ? -1 : String(a.created_at ?? "") > String(b.created_at ?? "") ? 1 : 0
        );
        for (const loser of newestLast.slice(0, -1)) {
          await client.remove(table, [loser[keyOf(table)]]);
          dropped++;
        }
      }
      if (dropped > 0) {
        console.warn(
          `mecha: ${table}: ${dropped} surviving row(s) violated unique (${u.cols.join(", ")})` +
            (u.where === undefined ? "" : ` where ${u.where}`) + "; kept the newest, dropped the rest",
        );
      }
    }
  }
  const posed = new Map();
  const posedServerBase = new Map();
  // What the reader holds is the same for every row one read tests, so
  // `seeing` resolves it once for the rows `fn` tests, and no longer: the next
  // read may be another account's, or follow a grant's end. `fn` returns
  // before anything else runs, so nothing it read has changed.
  let reading = null;
  function seeing(fn) {
    if (reading !== null) return fn();
    reading = reachOf(judged, userId(), {
      rows: (t, site) => (whole(t, site), client.collections[t]?.toArray),
      row: (t, key, site) => (whole(t, site), client.collections[t]?.get(key)),
      keyOf,
      visible,
    });
    try {
      return fn();
    } finally {
      reading = null;
    }
  }
  function visible(table, row) {
    // Outside a read it would resolve the reader's holdings for one row, and
    // a loop of such calls is their scan per row.
    if (reading === null) throw new Error(`visible(${table}) outside seeing(): wrap the read that tests its rows`);
    if (posed.get(table)?.has(String(row?.[keyOf(table)]))) return true;
    return reading(table)(row);
  }

  // Tables whose changes can flip a row's visibility (the share table of a
  // private scope, the parent chain of a folder scope): regions must re-render
  // when they change — an unshare must revoke the row from the open wall.
  function accessDeps(table, out = new Set()) {
    const a = judged[table];
    if (!a) return out;
    if (a.scope === "private" && a.shared) out.add(a.shared.via);
    if (a.scope === "private" && a.shared?.members) out.add(a.shared.members.table);
    if (a.scope === "private") for (const g of a.groups ?? []) out.add(g.members.table);
    if (a.scope === "folder" && !out.has(a.parent)) {
      out.add(a.parent);
      accessDeps(a.parent, out);
    }
    return out;
  }

  // A typed column is compared with one literal of its type, in the
  // canonical spelling its rows carry, which is also what a subset sends
  // Electric to cast: `1.50` against a decimal column is the row holding
  // `1.5`, and an uppercase uuid the row holding it in lowercase. Only a
  // column the schema does not type, or types by a physical label, hedges
  // between the text and the number a value could be, and the hedge is an
  // `or`, which a subset carries only by the client's parenthesizing
  // (mecha-client.ts parenthesizeOr).
  //
  // A literal the column cannot hold is NOHOLD. Rows are canonical, so it
  // equals no row: the empty string a null placeholder interpolates to,
  // compared with a uuid, is the case every nullable foreign key's probe
  // meets. The column's own field is what it is read against, precision and
  // scale included, because a decimal out of the column's profile is one no
  // row of it holds either.
  const literal = (table, col, value) => {
    const field = col === TXID.name ? TXID : cfg.schema?.[table]?.fields?.find(f => f.name === col);
    // A column declared by a physical label holds the transport's own
    // spelling (normalizeRow leaves it), so it is compared as an untyped one.
    if (field === undefined || cfg.carriers?.aliases?.[field.type] !== undefined) return undefined;
    const json = carrier().canonicalType(field.type);
    const num = Number(value);
    const typed = json === "int32" || json === "double"
      ? (value !== "" && !Number.isNaN(num) ? num : value)
      : json === "bool" ? (value === "true" ? true : value === "false" ? false : value) : value;
    try {
      return carrier().normalizeValue(field, typed, "canonical");
    } catch (err) {
      if (err instanceof TypeError) return NOHOLD;
      throw err;
    }
  };
  // A server-computed read's filter as far as the client states it exactly.
  // Postgres decides the result, and its casts and comparisons are not the
  // client's: a pattern or a range, a column the schema does not type, or a
  // literal the client's carrier refuses but Postgres may cast is left to the
  // server. The remaining conjuncts still bound which rows can affect the read.
  // Missing columns pass conservatively; an unparsed expression stays unknown.
  function serverPredicates(table, filter) {
    const spec = parseFilterSpec(filter);
    if (spec === null) return null;
    const preds = [];
    for (const { col, op, value } of spec) {
      if (op === "offset") continue;
      const field = col === TXID.name ? TXID : cfg.schema?.[table]?.fields?.find(f => f.name === col);
      if (field === undefined || cfg.carriers?.aliases?.[field.type] !== undefined) continue;
      if (cfg.carriers?.types?.[field.type]?.json === "value") continue;
      let test;
      if (op === "null") test = (v) => v == null;
      else if (op === "notnull") test = (v) => v != null;
      else if (op === "true") test = (v) => v === true;
      else if (op === "false") test = (v) => v === false;
      else if (op === "eq" || op === "neq") {
        const typed = literal(table, col, value);
        if (typed === undefined || typed === NOHOLD) continue;
        test = op === "eq" ? (v) => v === typed : (v) => v != null && v !== typed;
      } else continue;
      preds.push((row) => !(col in row) || test(row[col]));
    }
    return preds;
  }
  function queryPredicates(table, filter) {
    const predicates = parseFilter(filter, orderOf(table));
    if (predicates === null) return null;
    return parseFilterSpec(filter).map(({ col, op, value, values }, i) => {
      if (!["eq", "neq", "in"].includes(op)) return predicates[i];
      const type = col === TXID.name ? TXID.type : cfg.schema?.[table]?.fields?.find(f => f.name === col)?.type;
      if (cfg.carriers?.types?.[type]?.json === "value") return predicates[i];
      if (op === "in") {
        const members = values.map(v => literal(table, col, v));
        return row => row[col] != null && values.some((v, n) => members[n] === undefined ? String(row[col]) === v : members[n] !== NOHOLD && row[col] === members[n]);
      }
      const typed = literal(table, col, value);
      if (typed === undefined) return predicates[i];
      if (typed === NOHOLD) return op === "eq" ? () => false : row => row[col] != null;
      return op === "eq"
        ? row => row[col] === typed
        : row => row[col] != null && row[col] !== typed;
    });
  }

  // A region's read as a view the engine maintains, rather than a snapshot it
  // re-derives on every wake. The differential-dataflow engine ships inside
  // the client bundle; this is the door into it.
  //
  // Not every read qualifies; routeOf and isMaintainable hold the
  // disqualifiers.
  const views = new Map();
  const indexed = new WeakMap();
  // Locale collation cannot form ordered cursors; canonical dates and UUIDs share lexical order with their carrier.
  const canonicalCollation = (table, column) => {
    const field = cfg.schema?.[table]?.fields?.find(f => f.name === column);
    if (field === undefined) return undefined;
    const type = carrier().canonicalType(field.type);
    return type === "date" || type === "uuid" ? "lexical" : undefined;
  };
  // createIndex refuses to choose a type, and the two questions want different
  // ones: equality for a join's key, ordered for an orderBy the engine should
  // be able to stop scanning early.
  const ensureIndex = (table, column, indexType) => {
    const collection = client.collections[table];
    let columns = indexed.get(collection);
    if (columns === undefined) indexed.set(collection, columns = new Map());
    let types = columns.get(column);
    if (types === undefined) columns.set(column, types = new Map());
    const id = types.get(indexType);
    const existing = id === undefined ? undefined : collection.indexes.get(id);
    if (existing instanceof indexType) return;
    const stringSort = indexType === BTreeIndex ? canonicalCollation(table, column) : undefined;
    const index = collection.createIndex((r) => r[column], {
      indexType,
      ...(stringSort ? { options: { compareOptions: { direction: "asc", nulls: "first", stringSort } } } : {}),
    });
    types.set(indexType, index.id);
  };
  // Debug seam, like the client above: which reads entered the graph, and
  // which fell to the snapshot path, is the first question when a region
  // re-renders more than it should.
  if (!shared) globalThis.__prontoViews = views;
  function maintainedView(table, opts = {}, create = false, purpose = "display") {
    const order = opts.order;
    // Views are keyed by the read they stand for, so the many nested regions
    // that share one — every row's comment probe on a screen — enter the graph
    // once between them.
    const acquisition = purpose === "acquisition" && !isMaintainable([], judged[table]);
    const key = `${acquisition ? "acquisition:" : ""}${table}|${order ?? ""}|${opts.filter ?? ""}|${opts.select ?? ""}`;
    const held = views.get(key);
    if (held !== undefined) return held;
    // A subscription or a temporary read lease owns every opened view.
    if (!create) return null;
    const collection = client.collections[table];
    if (collection === undefined) return null;
    const inner = order ? null : parseInnerRead(opts.filter, opts.select);
    const spec = inner ? inner.clauses.filter(s => s.alias === "row") : parseFilterSpec(opts.filter);
    const embeds = inner?.embeds ?? parseSelect(opts.select);
    const limit = parseLimit(opts.filter);
    // A whole read gets no view either: the collection already is that set,
    // kept current by the stream a view would be fed from, and a view over it
    // would keep its order by moving array elements, a bulk write the length
    // of the table per row (subscribe-smoke.js, "a whole-table read is served
    // by the collection").
    if (routeOf(spec, embeds, limit) !== "view" || !isMaintainable(embeds, acquisition ? undefined : judged[table], (t) => judged[t])) return null;
    // A column the engine would order differently from the carrier — or not at
    // all — is left to the snapshot path, which sorts by carrier and refuses
    // what has no order. An untyped column keeps the engine's own comparison.
    const fieldOf = (col) => col === TXID.name ? TXID : cfg.schema?.[table]?.fields?.find((f) => f.name === col);
    const typeOf = (col) => fieldOf(col)?.type;
    const ordered = (col) => typeOf(col) === undefined || ordersInEngine().has(typeOf(col));
    if (limit !== undefined && (order ?? "").split(",").filter(Boolean).length === 0) return null;
    if (!(order ?? "").split(",").filter(Boolean).every((k) => ordered(k.split(".")[0]))) return null;
    if (!localEmbeds(table, embeds)) return null;
    const profile = (t, col) => {
      const field = col === TXID.name ? TXID : cfg.schema?.[t]?.fields?.find(f => f.name === col);
      return field === undefined ? undefined : cfg.carriers?.types?.[carrier().canonicalType(field.type)];
    };
    const comparable = (t, col) => profile(t, col)?.subset !== false;
    // These restrictions belong to this query, not every use of its table.
    // Null tests bind no typed value, including the PK test for completeness.
    if (lazy(table) && spec.some(s => ["eq", "neq", "in"].includes(s.op) && !comparable(table, s.col))) return null;
    if (lazy(table) && limit !== undefined && (order ?? "").split(",").some(k => {
      const p = profile(table, k.split(".")[0]);
      return p?.subset === false || (p?.order === "text" && p.pattern === undefined);
    })) return null;
    if (embeds.some(e => lazy(e.table) && !comparable(e.table, keyOf(e.table)))) return null;
    if (inner) {
      if (embeds.some(e => e.cols.length === 0 || e.cols.some(col => col !== TXID.name &&
        !cfg.schema?.[e.table]?.fields?.some(f => f.name === col)))) return null;
      const anchor = inner.clauses.findLast(s => {
        if (s.alias === "row") return false;
        const source = embeds.find(e => e.alias === s.alias).table;
        return s.col === keyOf(source) || cfg.schema?.[source]?.fields?.some(f => f.name === s.col && f.unique);
      });
      if (!anchor || embeds.some(e => !comparable(table, `${e.alias}_id`))) return null;
      inner.anchor = anchor.alias;
    }
    if (inner && inner.clauses.some(s => {
      const t = s.alias === "row" ? table : embeds.find(e => e.alias === s.alias).table;
      return !comparable(t, s.col) || literal(t, s.col, s.value) === undefined || literal(t, s.col, s.value) === NOHOLD;
    })) return null;
    const clause = (row, { col, op, value, values }, source = table) => {
      if (op === "in") {
        const members = values.flatMap(v => {
          const typed = literal(source, col, v);
          if (typed === NOHOLD) return [];
          if (typed !== undefined) return [typed];
          const num = Number(v);
          return v !== "" && String(num) === v ? [v, num] : [v];
        });
        return members.length ? inArray(row[col], members) : isNull(row[keyOf(table)]);
      }
      const num = Number(value);
      const isNum = value !== "" && !Number.isNaN(num) && String(num) === value;
      const typed = op === "eq" || op === "neq" ? literal(source, col, value) : undefined;
      // Said as a key that is null rather than as the literal, which a subset
      // would send Electric to cast and Electric would refuse.
      if (typed === NOHOLD) {
        return op === "eq" ? isNull(row[keyOf(table)]) : not(isNull(row[col]));
      }
      const test = typed !== undefined
        ? eq(row[col], typed)
        : isNum
          ? or(eq(row[col], value), eq(row[col], num))
          : eq(row[col], value);
      return op === "eq"
        ? test
        : op === "neq"
          ? not(test)
          : op === "null"
            ? isNull(row[col])
            : not(isNull(row[col]));
    };
    // Joins and capped ordering load whole collections without indexes.
    // Indexes must precede compilation; creating one inside the query
    // builder leaves its view unready.
    for (const e of embeds) ensureIndex(e.table, keyOf(e.table), BasicIndex);
    if (inner) for (const e of embeds) ensureIndex(table, `${e.alias}_id`, BasicIndex);
    if (limit !== undefined) {
      for (const k of (order ?? "").split(",").filter(Boolean)) {
        ensureIndex(table, k.split(".")[0], BTreeIndex);
      }
    }
    const view = createLiveQueryCollection({
      query: (q) => {
        // Left + a joined-row presence test is inner, but preserves scoped demand
        // from the filtered anchor. A native inner join can choose an unfiltered
        // base as its acquisition root and request the entire table.
        const anchor = inner && embeds.find(e => e.alias === inner.anchor);
        let built = anchor ? q.from({ [anchor.alias]: client.collections[anchor.table] }) : q.from({ row: collection });
        if (anchor) {
          for (const s of inner.clauses.filter(s => s.alias === anchor.alias)) {
            built = built.where(refs => clause(refs[anchor.alias], s, anchor.table));
          }
          built = built.join({ row: collection }, refs => eq(refs[anchor.alias][keyOf(anchor.table)], refs.row[`${anchor.alias}_id`]), "left");
          built = built.where(({ row }) => not(isUndefined(row)));
        }
        for (const s of spec) built = built.where(({ row }) => clause(row, s));

        for (const k of (order ?? "").split(",").filter(Boolean)) {
          const [col, dir] = k.split(".");
          const direction = dir === "desc" ? "desc" : "asc";
          const stringSort = canonicalCollation(table, col);
          built = built.orderBy(({ row }) => row[col], stringSort ? { direction, stringSort } : direction);
        }
        if (limit !== undefined) built = built.limit(limit);
        if (embeds.length === 0) return built;
        // Ordinary embeds retain unmatched base rows; !inner excludes the
        // absent namespace, not nullable fields of a present joined row.
        for (const e of embeds) {
          if (e === anchor) continue;
          built = built.join(
            { [e.alias]: client.collections[e.table] },
            (refs) => eq(refs.row[`${e.alias}_id`], refs[e.alias][keyOf(e.table)]),
            "left",
          );
          if (inner) built = built.where(refs => not(isUndefined(refs[e.alias])));
          for (const s of inner?.clauses.filter(s => s.alias === e.alias) ?? []) {
            built = built.where(refs => clause(refs[e.alias], s, e.table));
          }
        }
        // The row the region binds: every base column, plus each embed under
        // the name it is addressed by.
        return built.select((refs) => {
          const out = { ...refs.row };
          for (const e of embeds) {
            out[e.alias] = Object.fromEntries(e.cols.map((col) => [col, refs[e.alias][col]]));
          }
          return out;
        });
      },
    });
    const sources = [[table, collection], ...embeds.map((e) => [e.table, client.collections[e.table]])];
    const entry = {
      view,
      // The subset failure charged to this view, as {table, error, refused}: a
      // load of one of its sources failed while it was loading, so it may hold
      // a partial set. The source failure callback names no subscription,
      // so a failure landing while two views of one table load is charged
      // to both; a reload re-asks for what each needs. A refusal stays; any
      // other failure is cleared by the reload `retry` schedules.
      failure: undefined,
      // The pending reload after a failure in transit, and the retries since
      // the view last settled, which double the pause before the next.
      retrying: undefined,
      attempts: 0,
      waiters: new Set(),
      dispose() {
        if (views.get(key) !== entry) return;
        views.delete(key);
        clearTimeout(entry.retrying);
        for (const off of offs) off();
        return entry.view.cleanup();
      },
      // Reload retains query identity and observers; policy owns only backoff
      // and the distinction between a transport failure and a refused predicate.
      reloading: false,
      reload() {
        entry.reloading = true;
        entry.failure = undefined;
        entry.view.reload().then(() => {
          entry.reloading = false;
          if (entry.failure !== undefined) return entry.retry(entry.failure);
          for (const check of [...entry.waiters]) check();
        }, (error) => {
          entry.reloading = false;
          entry.failure ??= { table, error, refused: refusal(error) };
          entry.retry(entry.failure);
        });
      },
      // A failure in transit is said, and the view reloaded after a pause,
      // while every read waiting on it goes on waiting: the read's own
      // backoff is the screen's, a network-error and seconds per miss, where
      // a load asked again costs one request. Once the retries run out the
      // failure is the reads', and the next read starts them over.
      retry(failure) {
        if (entry.view.subscriberCount === 0 || entry.retrying !== undefined) return;
        if (entry.failure.refused || exhausted(entry)) {
          for (const check of [...entry.waiters]) check();
          return;
        }
        const pause = Math.min(RETRY_FIRST_MS * 2 ** entry.attempts, RETRY_LAST_MS);
        if (!leaving) console.error(`a subset of ${failure.table} failed; asking again in ${pause}ms:`, failure.error);
        entry.retrying = setTimeout(() => {
          entry.retrying = undefined;
          entry.attempts += 1;
          entry.reload();
        }, pause);
      },
      // Whether the view holds every row it stands for: ready, loading no
      // subset, and charged with no failure. A view that does has spent its
      // retries.
      complete() {
        if (entry.reloading || entry.failure !== undefined || !entry.view.isReady() || entry.view.isLoadingSubset) return false;
        entry.attempts = 0;
        return true;
      },
    };
    const offs = sources.filter(([t]) => lazy(t)).map(([t, c]) =>
      c.utils.onSubsetFailure((error) => {
        if (!entry.view.isLoadingSubset || entry.failure !== undefined) return;
        entry.failure = { table: t, error, refused: refusal(error) };
        if (!entry.reloading && !entry.failure.refused) entry.retry(entry.failure);
      })
    );
    offs.push(view.on("subscribers:change", ({ subscriberCount }) => {
      if (subscriberCount === 0) entry.dispose();
    }));
    views.set(key, entry);
    return entry;
  }

  /**
   * A maintained view's rows, once they are all there: the view is ready and
   * loading no subset, the lazy side of a join included. Built on the
   * collection's public readiness and its `loadingSubset:change` event alone.
   *
   * toArrayWhenReady covers initial readiness, not subsequent joined demand.
   *
   * A view that failed rejects, and so does one whose subset was refused: the
   * program asking for a predicate that cannot be stated, which no retry
   * repairs, is a ProgramError naming the table. A subset that failed in
   * transit is asked again (`retry`), and the read waits on the reloaded view
   * until the retries run out.
   */
  function settled(entry, signal) {
    signal?.throwIfAborted();
    if (exhausted(entry)) {
      entry.attempts = 0;
      entry.reload();
    }
    return new Promise((resolve, reject) => {
      const { view } = entry;
      const offs = [];
      let finished = false;
      const abort = () => done(reject, signal.reason);
      const done = (settle, value) => {
        if (finished) return;
        finished = true;
        signal?.removeEventListener("abort", abort);
        entry.waiters.delete(check);
        for (const off of offs.splice(0)) off();
        settle(value);
      };
      function check() {
        const failure = entry.failure;
        if (failure?.refused) {
          return done(reject, new ProgramError(`the stack refused a subset of ${failure.table}: ${failure.error.message}`));
        }
        if (exhausted(entry)) {
          const { error } = failure;
          return done(reject, new (error instanceof TypeError || error?.status >= 500 ? Unanswered : Error)(`a subset of ${failure.table} failed ${RETRY_ATTEMPTS + 1} times in a row: ${failure.error?.message ?? failure.error}`, { cause: failure.error }));
        }
        if (failure !== undefined || entry.reloading) return;
        if (view.status === "error") return done(reject, new Error(`a view of ${view.id} failed`));
        if (view.status === "cleaned-up") return done(reject, new Error(`a view of ${view.id} was cleaned up while a read waited on it`));
        if (entry.complete()) done(resolve);
      }
      signal?.addEventListener("abort", abort, { once: true });
      entry.waiters.add(check);
      offs.push(view.on("loadingSubset:change", check), view.on("status:change", check));
      offs.push(view.onFirstReady(check));
      check();
    });
  }
  /** A failure in transit the view's retries ran out on: the reads' now. */
  const exhausted = (entry) => !entry.reloading && entry.failure !== undefined && !entry.failure.refused && entry.attempts >= RETRY_ATTEMPTS;
  /** A refusal of the subset itself, which every retry would meet again: a
   * 400 whose `errors.subset` names the parameter, as Electric, the stack's
   * gate and the page's cluster answer one. Anything else may be answered on
   * a retry: a token to re-mint, a token minted for a where the stream has
   * moved off, a 409 loop the client gave up on, a transport that dropped. */
  const refusal = (error) => error?.status === 400 && error.json?.errors?.subset !== undefined;

  const crud = (table) => `${base}/crud/${table}`;
  const search = (order, opts = {}) => {
    const parts = [`select=${opts.select ?? "*"}`];
    if (order) parts.push(`order=${order}`);
    if (opts.filter) parts.push(opts.filter);
    return parts.join("&");
  };

  // Pipeline sinks lag their source by the whole CDC loop, so a total read
  // straight from the sink is a second old. A fold sink names the column it
  // projects, the watermark its read covered and the private pair it writes,
  // so the reader's own contribution can be applied now: what the pipeline's
  // fold makes of the reader's row. Both sides come from the local collections — never a server read,
  // since relational operators are not maintainable in a region filter and a
  // gate on PostgREST would dip against a value from Electric.
  const foldSinks = new Map(
    (cfg.pipelines ?? []).filter((p) => p.fold).map((p) => [p.to, p]),
  );
  // By source, for the read a first write carries (firstWriteEvidence).
  const foldSources = new Map();
  for (const p of foldSinks.values()) foldSources.set(p.from, [...(foldSources.get(p.from) ?? []), p]);
  const folds = new Map();
  const foldLoads = new Map();
  function loadFold(p) {
    let load = foldLoads.get(p.to);
    if (load === undefined) {
      // Dropped on rejection, as a validation's fetch is.
      load = (async () => {
        const res = await fetch(assetURL(new URL(p.fold, cfg.appBase)));
        if (!res.ok) throw new Error(`fold ${p.fold}: ${res.status}`);
        folds.set(p.to, await evaluateRole(await res.text(), "fold", cfg.endowments?.[p.fold] ?? []));
      })().catch((e) => {
        foldLoads.delete(p.to);
        throw e;
      });
      foldLoads.set(p.to, load);
    }
    return load;
  }
  // A derived total, as the reader should see it:
  //
  //     shown = others + intent
  //
  // What each term is, and why the pipeline states per reader whether its read
  // counted them, is plugins/pronto/docs/access.md#a-count-the-reader-is-inside-of.
  function projects(table, rows) {
    const p = foldSinks.get(table);
    if (p === undefined || rows.length === 0 || p.pair === undefined) return false;
    if (deferPrivateReads() && (!canReadWithoutSessionRequest(p.from) || !canReadWithoutSessionRequest(p.pair.table))) return false;
    if (client.collections[p.from] === undefined) return false;
    whole(p.from, `the fold projection of ${table}`);
    whole(p.pair.table, `the fold projection of ${table}`);
    return true;
  }
  function projectNow(table, rows) {
    if (!projects(table, rows)) return rows;
    const p = foldSinks.get(table);
    const source = client.collections[p.from];
    const pairs = client.collections[p.pair.table];
    const fold = folds.get(table);
    const worth = (row) => worthOf(fold, p, row);
    return seeing(() => rows.map((sinkRow) => {
      const k = sinkRow[p.key];
      // One row per natural key: the unique index says the reader holds at
      // most one, and the newest wins.
      let mine;
      for (const r of source.toArray) {
        if (r[p.key] !== k || !visible(p.from, r)) continue;
        // An unconfirmed row carries no txid and is the newest there is.
        if (mine === undefined || (mine.txid != null && (r.txid == null || compareTxid(mine.txid, r.txid) < 0))) mine = r;
      }
      const pair = pairs?.toArray.find(
        (r) => visible(p.pair.table, r) && String(r[p.key]) === String(k),
      );
      const intent = mine === undefined ? 0 : worth(mine);
      // The projected column is the one the fold DECLARES; the interpreter is
      // generic and must never name an app's column.
      return { ...sinkRow, [p.projects]: othersFor(p, sinkRow, mine, pair, compareTxid) + intent };
    }));
  }

  const query = async (table, order, opts = {}, signal) => {
    signal?.throwIfAborted();
    if (interactions.has(table)) return withSignal(interactions.query(table, order, opts), signal);
    if (cfg.flags && table === "flags") {
      await waitForFlags(signal);
      return flagRows(opts);
    }
    const { captureRead, ...readOpts } = opts ?? {};
    const deferred = deferPrivateReads() && needsSessionForRead(table, readOpts);
    // Bind capture to the render that asked, before an asynchronous read can
    // outlive it. The browser applies its own reader-specific fold projection.
    const capture = !deferred && local[table] === undefined
      ? (captureRead ?? cfg.captureRead)?.(`${crud(table)}?${search(order ?? readOpts.order, readOpts)}`)
      : undefined;
    const rows = deferred ? [] : await withSignal(read(table, order, readOpts, signal), signal);
    if (!rows.fillsIn) capture?.(rows);
    if (projects(table, rows)) await withSignal(loadFold(foldSinks.get(table)), signal);
    return projectNow(table, rows);
  };

  // Server reads as the tab last read them, by reader and address: a later
  // read of the same address answers from here at once, as a view answers
  // from its collection, so a screen drawn again draws whole on its first
  // frame, and one request per address refreshes it behind. Rows that moved
  // wake the read's readers, so a read a change woke shows what it held for
  // that request and then what moved. A write this tab settles drops every
  // read that depends on the table instead: its writer asks the door.
  //
  // A tab's alone: the server terminal renders every document from one store,
  // where a kept answer would grow with every address rendered and answer a
  // later render without the answer its document has to record and carry
  // (render.ts sets keepReads: false). Each map keeps the KEPT_READS answers
  // used last.
  const keepsReads = cfg.keepReads !== false;
  const KEPT_READS = 256;
  const answered = new Map();
  // A view's last answer, by reader and query, for the same reason: a view
  // closes a few seconds after its last reader (mecha-client's
  // SHAPE_IDLE_MS), and a screen drawn again after that waited, empty, for
  // its subset to load again. While it loads, the read answers what the view
  // last held; the view's own subscription wakes the readers when it is whole.
  const recalled = new Map();
  // A guest session minted while adopting a served document is the same reader
  // before and after its token settles: keying on token() alone would orphan
  // every read answered from #pronto-reads before POST /auth/guest returned.
  const readerKey = () => canServeReads() && servedReader === null ? "guest" : token() ?? "";
  const recallKey = (table, order, opts) => `${readerKey()} ${table} ${JSON.stringify([order ?? null, opts.filter ?? null, opts.select ?? null])}`;
  function keep(memo, key, entry) {
    memo.delete(key);
    memo.set(key, entry);
    if (memo.size > KEPT_READS) memo.delete(memo.keys().next().value);
  }
  function kept(memo, key) {
    const entry = memo.get(key);
    if (entry !== undefined) keep(memo, key, entry);
    return entry;
  }
  // The rows are the read's own fresh array; a hit answers a copy of them.
  // While a view loads, what the tab has for it: its own last answer, or the
  // carried read of the same address a prefetched document seeded, which the
  // server drew from the same rows. Each answer is its own copy. A load
  // names only the rows it brings, so a row gone since the stand-in was drawn
  // is named by nothing: its readers are woken whole when the load ends
  // (subscribe), until a read answers what the view holds.
  const stoodIn = new Set();
  function standIn(key, table, order, opts) {
    if (opts.current || opts.confirmed) return undefined;
    const last = kept(recalled, key);
    const carried = last !== undefined || !keepsReads ? undefined : kept(answered, memoKey(`${crud(table)}?${search(order, opts)}`));
    if (last === undefined && carried === undefined) {
      if (!opts.fillsIn) return undefined;
      stoodIn.add(key);
      return Object.assign([], { fillsIn: true });
    }
    stoodIn.add(key);
    return last !== undefined ? [...last.rows] : JSON.parse(carried.body);
  }
  function recall(key, table, opts, rows) {
    stoodIn.delete(key);
    if (keepsReads) keep(recalled, key, { rows, tables: readDeps(table, opts) });
    return rows;
  }
  const isBoundServerDep = (t) => local[t] === undefined && !interactions.has(t) && !(cfg.flags && t === "flags");
  // Non-local tables bound by live subscriptions on each memo key, ref-counted
  // so retiring a reader drops its bound inputs from shared server answers.
  const activeBoundReads = new Map();
  const retainBoundReads = (key, tables) => {
    if (tables.length === 0) return () => {};
    let counts = activeBoundReads.get(key);
    if (counts === undefined) activeBoundReads.set(key, counts = new Map());
    for (const t of tables) counts.set(t, (counts.get(t) ?? 0) + 1);
    return () => {
      const live = activeBoundReads.get(key);
      if (live === undefined) return;
      const retired = [];
      for (const t of tables) {
        const next = (live.get(t) ?? 1) - 1;
        if (next <= 0) {
          live.delete(t);
          retired.push(t);
        } else live.set(t, next);
      }
      if (live.size === 0) activeBoundReads.delete(key);
      const held = answered.get(key);
      if (held && retired.length > 0) {
        for (const t of retired) {
          if (!held.baseTables?.has(t)) {
            held.tables.delete(t);
            held.stamps?.delete(t);
          }
        }
      }
    };
  };
  const activeBoundOf = (key) => activeBoundReads.get(key)?.keys() ?? [];
  const readDeps = (table, opts) => new Set([
    table,
    ...embedDeps(opts.select, table, cfg.schema),
    ...accessDeps(table),
    ...foldSourceOf(table),
    ...(opts.reads ?? []).filter(isBoundServerDep),
  ]);
  // Where one input's invalidation stream stood, or null while it is not
  // caught up. A request-only read opens no remote streams for its bound
  // `opts.reads` inputs, so those carry `${t}:-` when unstreamed; an embedded
  // synced table in `baseTables` still returns null so stale-while-revalidate
  // refreshes it.
  const stampFor = (t, baseTables) => {
    if (local[t] !== undefined) return undefined;
    const epoch = client.invalidationEpoch(t);
    const baseTable = baseTables.values().next().value;
    if (epoch === null && (requestOnly(t) || (requestOnly(baseTable) && !baseTables.has(t)))) return `${t}:-`;
    return epoch;
  };
  const stampsOf = (tables, baseTables = tables) => {
    const stamps = new Map();
    for (const t of tables) {
      const stamp = stampFor(t, baseTables);
      if (stamp === undefined) continue;
      if (stamp === null) return null;
      stamps.set(t, stamp);
    }
    return stamps;
  };
  const current = (held, tables = held.tables) => {
    if (held.stamps === null) return false;
    const baseTables = held.baseTables ?? tables;
    for (const t of tables) {
      const stamp = stampFor(t, baseTables);
      if (stamp === undefined) continue;
      if (stamp === null || !held.stamps.has(t) || held.stamps.get(t) !== stamp) return false;
    }
    return true;
  };
  // One spelling per address, the one a carried read is recorded under
  // (readKey): search() writes a query as the program stated it, a recorded
  // one is URL-serialized, and a non-ASCII value spells the two differently.
  const memoKey = (url) => `${readerKey()} ${readKey(url, "https://read.invalid")}`;
  // A read whose order the program leaves to Postgres comes back in heap
  // order, so the same rows in another order are no change: waking its
  // readers for one would refresh it again, and again.
  const cleanRow = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith("$")).sort(([a], [b]) => a.localeCompare(b)));
  const canon = (body) => JSON.parse(body).map((row) => JSON.stringify(cleanRow(row))).sort().join("\n");
  const sameOrdered = (a, b) => JSON.stringify(JSON.parse(a).map(cleanRow)) === JSON.stringify(JSON.parse(b).map(cleanRow));
  const unchanged = (url, a, b) => a === b || (/[?&]order=/.test(url) ? sameOrdered(a, b) : canon(a) === canon(b));
  // Bumped by each write this tab settles, so a read in flight across one
  // keeps nothing of what it brings back.
  const generation = new Map();
  function forget(table) {
    generation.set(table, (generation.get(table) ?? 0) + 1);
    for (const memo of [answered, recalled]) for (const [key, entry] of memo) if (entry.tables.has(table)) memo.delete(key);
  }
  const generations = (tables) => [...tables].map((t) => generation.get(t) ?? 0).join(",");
  const requestRows = async (url, init) => (await request(url, init)).json().catch(unheard);
  const coalescedRows = coalesceReads(requestRows, canCoalesceSchemaEq(cfg.schema, cfg.carriers));
  async function fetchServer(url) {
    const rows = await (!keepsReads || hasServedRead(url) ? requestRows(url) : coalescedRows(url));
    return { rows, body: JSON.stringify(rows) };
  }
  function dropHeldServed(url) {
    const held = answered.get(memoKey(url));
    if (held) held.servedAt = null;
    dropServedRead(url);
  }
  function clearRemoteServed() {
    clearAllServed();
    for (const entry of answered.values()) entry.servedAt = null;
  }
  function refresh(key, url, held, tables = held.tables) {
    if (held.refreshing) {
      held.pendingRefresh = true;
      return;
    }
    dropHeldServed(url);
    const active = new Set([...(held.baseTables ?? []), ...tables, ...activeBoundOf(key)]);
    held.tables = active;
    held.stamps = stampsOf(active, held.baseTables ?? active);
    held.pendingRefresh = false;
    held.refreshing = fetchServer(url).then(({ body }) => {
      if (answered.get(key) !== held || unchanged(url, body, held.body)) return;
      held.body = body;
      for (const t of held.tables) for (const fn of settleListeners.get(t) ?? []) fn();
    }, () => {
      // Resolved, not dropped: the rows on show stay as they were read, and
      // the next read asks the door and meets the failure itself.
      if (answered.get(key) === held) answered.delete(key);
    }).finally(() => {
      const pending = held.pendingRefresh;
      held.refreshing = null;
      held.pendingRefresh = false;
      if (!pending || answered.get(key) !== held) return;
      // Reconstruct from surviving readers and only follow up while streams are ready.
      const next = new Set([...(held.baseTables ?? held.tables), ...activeBoundOf(key)]);
      if (stampsOf(next, held.baseTables ?? next) !== null && !current(held, next)) {
        refresh(key, url, held, next);
      }
    });
  }

  let activeSeed = null;
  const seedWaiters = new Map();
  function notifySeeded(key) {
    const list = seedWaiters.get(key);
    if (list !== undefined) {
      seedWaiters.delete(key);
      for (const { resolve } of list) resolve();
    }
  }
  function notifyAllSeedWaiters(error) {
    const waiters = [...seedWaiters.values()].flat();
    seedWaiters.clear();
    for (const { resolve, reject } of waiters) {
      if (error !== undefined) reject(error);
      else resolve();
    }
    return waiters.length > 0;
  }
  function waitSeed(promise) {
    if (!promise) return;
    const p = Promise.resolve(promise).then(
      () => {
        if (activeSeed === p) {
          activeSeed = null;
          notifyAllSeedWaiters();
        }
      },
      (error) => {
        if (activeSeed === p) {
          activeSeed = null;
          if (!notifyAllSeedWaiters(error)) throw error;
        } else {
          throw error;
        }
      },
    );
    activeSeed = p;
  }
  function awaitSeedForUrl(url) {
    if (activeSeed === null) return Promise.resolve();
    const key = memoKey(url);
    if (hasServedRead(url) || (keepsReads && answered.has(key))) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const list = seedWaiters.get(key) ?? [];
      list.push({ resolve, reject });
      seedWaiters.set(key, list);
    });
  }

  /** The reads a prefetched document carries (takeServedReads), each kept as
   * the tab's answer to its address, so the screen they drew draws whole on
   * the click that opens it. They are what a fresh guest reads, so only a
   * store whose page minted its guest takes them, while that guest reads;
   * an address the tab already answers keeps its own. */
  function seedReads(reads, opts) {
    if (!keepsReads || !canServeReads()) return;
    const at = opts?.at;
    let pageReads;
    if (at !== undefined && reads.size > 0) {
      pageReads = prefetchedPages.get(at);
      if (pageReads === undefined) {
        pageReads = new Map();
        prefetchedPages.set(at, pageReads);
        if (prefetchedPages.size > 16) prefetchedPages.delete(prefetchedPages.keys().next().value);
      }
    }
    for (const [address, body] of reads) {
      const url = new URL(address, "https://read.invalid");
      const [, route, table] = url.pathname.split("/");
      if (route !== "crud" || table === undefined) throw new Error(`a carried read is no /crud read: ${address}`);
      const key = memoKey(`${base}${address}`);
      const select = url.searchParams.get("select") ?? undefined;
      const tables = readDeps(table, { select });
      // A document is a fresh guest's, rendered when it was: rows this tab
      // has written may have moved since, and their writer reads the door.
      // The rows a read returns, its table's and its embeds'; what decides
      // who may read them is the guest's own, written by the very mint that
      // makes this store one a document may seed.
      const returned = [table, ...embedDeps(select, table, cfg.schema)];
      if (returned.some((t) => (generation.get(t) ?? 0) > 0)) continue;
      if (pageReads !== undefined) {
        pageReads.set(readKey(address, at), body);
        if (globalThis.location?.href === at) answered.delete(key);
      } else if (!answered.has(key)) {
        keep(answered, key, { body, tables, baseTables: tables, refreshing: null, pendingRefresh: false, servedAt: null, stamps: null });
      }
      notifySeeded(key);
    }
  }

  const isServedAtPage = (at) =>
    Boolean(at && canServeReads() && at === globalThis.location?.href && (at === adoption?.page || prefetchedPages.has(at)));

  async function readServer(table, order, opts, signal) {
    signal?.throwIfAborted();
    if (posed.has(table) && (requestOnly(table) || client.collections[table] === undefined)) {
      const preds = parseFilter(opts.filter, orderOf(table));
      if (preds === null) {
        throw new Error(`unsupported filter on posed table ${table}: ${opts.filter}`);
      }
      const merged = new Map([
        ...(posedServerBase.get(table) ?? []),
        ...posed.get(table),
      ]);
      const rows = [...merged.values()].filter((r) => preds.every((p) => p(r)));
      if (order) rows.sort(compareBy(order, orderOf(table)));
      const spec = parseFilterSpec(opts.filter) ?? [];
      const offset = Number(spec.find((s) => s.op === "offset")?.value ?? 0);
      const limit = parseLimit(opts.filter);
      return rows.slice(offset, limit === undefined ? undefined : offset + limit).map((r) => ({ ...r }));
    }
    // A missing optional FK binds an empty UUID. Local views already know
    // that equality cannot match; sending it to Postgres would be a cast error.
    const clauses = parseFilterSpec(opts.filter);
    if (clauses?.some(({ col, op, value }) => op === "eq" && literal(table, col, value) === NOHOLD)) return [];
    const url = `${crud(table)}?${search(order, opts)}`;
    const key = memoKey(url);
    // Absence can trigger a state transition; a document snapshot cannot prove it.
    if (opts.confirmed) return withSignal(requestRows(url, { cache: "no-store" }), signal);
    if (!hasServedRead(url) && !(keepsReads && answered.has(key))) {
      await withSignal(awaitSeedForUrl(url), signal);
      signal?.throwIfAborted();
    }
    const fromServed = hasServedRead(url);
    const held = keepsReads ? kept(answered, key) : undefined;
    if (!keepsReads || opts.current) {
      if (held && isServedAtPage(held.servedAt) && !fromServed) {
        held.servedAt = null;
        return JSON.parse(held.body);
      }
      return (await withSignal(fetchServer(url), signal)).rows;
    }
    // Each answer is its own copy: a reader may sort or edit what it is given.
    const baseTables = readDeps(table, { ...opts, reads: [] });
    const beforeBound = new Set(activeBoundOf(key));
    const tables = new Set([...readDeps(table, opts), ...beforeBound]);
    if (held !== undefined && (!fromServed || isServedAtPage(held.servedAt))) {
      if (!current(held, tables) && (requestOnly(table) || !isServedAtPage(held.servedAt))) {
        refresh(key, url, held, tables);
      }
      return JSON.parse(held.body);
    }
    const at = fromServed ? globalThis.location?.href ?? null : null;
    const before = generations(tables);
    // A document's answer was drawn before this tab's streams began.
    const stamps = fromServed ? null : stampsOf(tables, baseTables);
    const { rows, body } = await withSignal(fetchServer(url), signal);
    if (generations(tables) === before) {
      const prev = answered.get(key);
      const liveBound = new Set(activeBoundOf(key));
      const mergedTables = new Set([
        ...baseTables,
        ...liveBound,
        ...(opts.reads ?? []).filter((t) => isBoundServerDep(t) && (!beforeBound.has(t) || liveBound.has(t))),
      ]);
      if (prev && prev.servedAt === null && at === null) {
        for (const t of prev.tables) mergedTables.add(t);
      }
      if (stamps !== null) {
        for (const t of beforeBound) {
          if (!liveBound.has(t) && !mergedTables.has(t)) stamps.delete(t);
        }
      }
      // Keep only stamps observed by this response: borrowing prev.stamps
      // could certify an older body as current for a bound dependency.
      keep(answered, key, { body, tables: mergedTables, baseTables, refreshing: null, pendingRefresh: false, servedAt: at, stamps });
    }
    return rows;
  }

  const answersLocally = (table, order, opts) => fromTab(table, order, opts) !== undefined;

  /** One read of a screen not on show yet, kept for the page at `at` as a document's would be,
   * and with the reader's own token, so it holds for any reader. */
  async function readAhead(table, order, opts, at) {
    if (deferPrivateReads() && needsSessionForRead(table, opts)) return;
    if (!keepsReads || local[table] !== undefined || answersLocally(table, order, opts)) return;
    if (!requestOnly(table) && routeOf(parseFilterSpec(opts.filter), parseSelect(opts.select), parseLimit(opts.filter)) !== "server") {
      await readSynced(table, order, { ...opts, current: true });
      notifySeeded(memoKey(`${crud(table)}?${search(order, opts)}`));
      return;
    }
    const url = `${crud(table)}?${search(order, opts)}`;
    const tables = readDeps(table, opts);
    const before = generations(tables);
    const { body } = await fetchServer(url);
    if (generations(tables) !== before) return;
    if (!prefetchedPages.has(at)) prefetchedPages.set(at, new Map());
    if (prefetchedPages.size > 16) prefetchedPages.delete(prefetchedPages.keys().next().value);
    prefetchedPages.get(at).set(readKey(url, at), body);
    notifySeeded(memoKey(url));
  }

  // What decides, before any row is looked at, who answers a read: the
  // server alone (`server`), a seed still on its way (`seed`), or the tab.
  // read() acts on it and answer() reads it, so the two cannot disagree.
  function owner(table, order, opts, touch = false) {
    // Independently synchronized collections can be ready before an accepted write arrives.
    if (opts.confirmed && local[table] === undefined) return "server";
    const url = `${crud(table)}?${search(order, opts)}`;
    const rKey = recallKey(table, order, opts);
    if (activeSeed !== null && !opts.confirmed && !requestOnly(table) && local[table] === undefined && !recalled.has(rKey) &&
        !hasServedRead(url) && !(keepsReads && answered.has(memoKey(url))) &&
        !answersLocally(table, order, opts)) return "seed";
    const heldAnswer = keepsReads ? (touch ? kept(answered, memoKey(url)) : answered.get(memoKey(url))) : undefined;
    const servedForPage = !opts.confirmed && (hasServedRead(url) || isServedAtPage(heldAnswer?.servedAt));
    if (requestOnly(table) || (servedForPage && !recalled.has(rKey))) return "server";
    return "tab";
  }

  async function read(table, order, opts = {}, signal) {
    signal?.throwIfAborted();
    if (deferPrivateReads() && needsSessionForRead(table, opts)) return [];
    order ??= opts.order;
    const url = `${crud(table)}?${search(order, opts)}`;
    const rKey = recallKey(table, order, opts);
    let by = owner(table, order, opts, true);
    if (by === "seed") {
      await withSignal(awaitSeedForUrl(url), signal);
      signal?.throwIfAborted();
      by = owner(table, order, opts, true);
    }
    if (by === "server") {
      const rows = await readServer(table, order, opts, signal);
      if (!requestOnly(table) && !opts.confirmed && routeOf(parseFilterSpec(opts.filter), parseSelect(opts.select), parseLimit(opts.filter)) !== "server") return recall(rKey, table, opts, rows);
      return rows;
    }
    return readSynced(table, order, opts, signal);
  }

  async function readSynced(table, order, opts, signal) {
    const rKey = recallKey(table, order, opts);
    await withSignal(Promise.all([table, ...embedDeps(opts.select, table, cfg.schema), ...accessDeps(table)].map(ensurePrepared)), signal);
    signal?.throwIfAborted();
    // A read the engine already maintains needs no re-derivation: the view is
    // the filter and the order, kept current by the deltas that woke us.
    const held = maintainedView(table, { ...opts, order }, lazy(table));
    const key = rKey;
    if (held !== null) {
      const release = lease(held);
      try {
        if (!held.complete()) {
          const shown = standIn(key, table, order, opts);
          if (shown !== undefined) return shown;
          await settled(held, signal);
        }
        return recall(key, table, opts, held.view.toArray);
      } finally {
        release();
      }
    }
    if (routeOf(parseFilterSpec(opts.filter), parseSelect(opts.select), parseLimit(opts.filter)) === "server") {
      return readServer(table, order, opts, signal);
    }
    const preds = queryPredicates(table, opts.filter);
    const embeds = preds !== null ? parseSelect(opts.select) : null;
    const c =
      localEmbeds(table, embeds)
        ? client.collections[table]
        : undefined;
    if (c !== undefined) {
      const releases = [];
      try {
        const demands = snapshotDemands(table, opts);
        for (const entry of demands) releases.push(lease(entry));
        if (demands.some(entry => !entry.complete())) {
          const shown = standIn(key, table, order, opts);
          if (shown !== undefined) return shown;
        }
        await withSignal(Promise.all([
          ...snapshotTables(table, opts).filter(t => !lazy(t)).map(t => wholeCollection(t, `a read of ${table}`)),
          ...demands.map(entry => settled(entry, signal)),
        ]), signal);
        return recall(key, table, opts, localRows(table, order, opts, c, preds, embeds));
      } finally {
        for (const release of releases) release();
      }
    }
    // Server-computed read: fts, embed-path filter, or untranslatable
    // select/filter.
    return readServer(table, order, opts, signal);
  }

  // A read evaluated over the collection as it stands.
  function localRows(table, order, opts, c, preds, embeds) {
    return seeing(() => localRowsSeen(table, order, opts, c, preds, embeds));
  }
  function localRowsSeen(table, order, opts, c, preds, embeds) {
    const all = c.toArray;
    // The snapshot is a fresh array, so it is sorted in place, and copied
    // only where a predicate, a cap or an embed makes a different one.
    const rows = judged[table] === undefined && preds.length === 0
      ? all
      : all.filter((r) => visible(table, r) && preds.every((p) => p(r)));
    if (order) rows.sort(compareBy(order, orderOf(table)));
    const limit = parseLimit(opts.filter);
    const capped = limit === undefined ? rows : rows.slice(0, limit);
    if (embeds.length === 0) return capped;
    return capped.map((row) => {
      const out = { ...row };
      for (const { alias, table: rel, cols } of embeds) {
        // A collection is keyed by the same column keyOf names, so the
        // joined row is one lookup; a scan of the related table per row
        // is the product of the two tables per read.
        const target = client.collections[rel].get(row[`${alias}_id`]);
        // null embed mirrors PostgREST under RLS: a joined row this
        // reader cannot see binds blank, never leaks.
        out[alias] =
          target !== undefined && visible(rel, target)
            ? Object.fromEntries(cols.map((col) => [col, target[col]]))
            : null;
      }
      return out;
    });
  }

  // What the tab's collections answer of a read now, before any projection,
  // or undefined where they cannot yet: a session still being minted (unless
  // every table is the tab's own), a table not yet prepared or synced, a view
  // or the subsets a lazy table leans on not yet whole.
  function fromTab(table, order, opts) {
    if (!answers(table, opts)) return undefined;
    const tables = [table, ...embedDeps(opts.select, table, cfg.schema), ...accessDeps(table)];
    if (pendingSession && !token() && !tables.every((t) => local[t] !== undefined)) return undefined;
    if (tables.some((t) => local[t] !== undefined && !prepared.has(t))) return undefined;
    if (tables.some((t) => !lazy(t) && client.collections[t]?.isReady?.() !== true)) return undefined;
    const held = maintainedView(table, { ...opts, order }, false);
    if (held !== null) return held.complete() ? held.view.toArray : undefined;
    const demands = snapshotDemands(table, opts, false);
    if (demands === null || !demands.every((entry) => entry.complete())) return undefined;
    return localRows(table, order, opts, client.collections[table], queryPredicates(table, opts.filter), parseSelect(opts.select));
  }

  // A read as `query` answers it, answered at once from what the tab holds,
  // its own writes included before the server has accepted them; undefined
  // where only a trip could answer it.
  function answer(table, order, opts = {}) {
    if (interactions.has(table)) return interactions.answer(table, order, opts);
    if (cfg.flags && table === "flags") {
      return flagRows(opts);
    }
    order ??= opts.order;
    if (deferPrivateReads() && needsSessionForRead(table, opts)) return projectNow(table, []);
    if (owner(table, order, opts) !== "tab") return undefined;
    const rows = fromTab(table, order, opts);
    if (rows === undefined) return undefined;
    // The fold arrives by a trip of its own, which `query` waits for.
    if (projects(table, rows) && !folds.has(table)) return undefined;
    return projectNow(table, rows);
  }

  // Whether a read can ever be answered from what the tab holds: not a table
  // read only from the server, nor a read the server computes (a text search,
  // a join the tab cannot make).
  function answers(table, opts = {}) {
    if (interactions.has(table)) return true;
    if (cfg.flags && table === "flags") return true;
    if (requestOnly(table) || client.collections[table] === undefined) return false;
    if (routeOf(parseFilterSpec(opts.filter), parseSelect(opts.select), parseLimit(opts.filter)) === "server") return false;
    const preds = queryPredicates(table, opts.filter);
    return preds !== null && localEmbeds(table, parseSelect(opts.select));
  }

  // How many tables have rows on their way into the tab: an eager collection
  // whose sync has begun and not yet held its first snapshot, and a local
  // table being prepared. Zero says no such sync or preparation is in
  // progress, not that every table answers. A collection no read has opened
  // has not begun, so it is not counted; a lazy table's views are its reads'.
  // A failed
  // preparation is not in progress, and the table does not answer either
  // until its next use prepares it again. A table posed into (pose, the
  // fixture seam) is marked ready, so it is not counted whether or not its
  // snapshot arrived: zero after a pose does not say the tab
  // holds the server's rows. A provisional session's collections are marked
  // ready empty by mecha's client, so they count as local from the start.
  function syncing() {
    let n = 0;
    for (const t of tables) {
      if (lazy(t) || requestOnly(t) || posed.has(t)) continue;
      const c = client.collections[t];
      if (c?.status === "loading" || (preparedAt.has(t) && !prepared.has(t))) n++;
    }
    return n;
  }

  // Server-computed regions have one blind spot the collections cannot
  // cover: a re-fetch triggered by this session's own optimistic write races
  // the write's HTTP, and once the write confirms the collection state shows
  // no further diff (the optimistic overlay already matched), so no change
  // event follows — the region would keep the raced, pre-write result until
  // navigation. Settlement of an own mutation is therefore its own signal.
  const settleListeners = new Map();
  function notifySettled(table, keys) {
    forget(table);
    for (const fn of settleListeners.get(table) ?? []) fn(keys);
  }
  function onSettled(promise, table, keys) {
    promise.then(
      () => notifySettled(table, keys),
      // A refusal rolls the optimistic state back, which re-renders through
      // the collections on its own.
      () => {},
    );
    return promise;
  }

  // A fold sink's shown value depends on the source rows the sink has not
  // folded in yet, so its region has to wake on the source too — the sink row
  // itself does not move when this session favourites something.
  const foldSourceOf = (table) => {
    const p = foldSinks.get(table);
    // The reader's private pair is an input to the shown value exactly as the
    // source rows are: when it lands, `others` changes.
    return p === undefined ? [] : [p.from, p.pair?.table].filter(Boolean);
  };

  /**
   * A collection's changes, every one of them. Left to its default, a
   * subscription hears only about keys it has been told of: a row already in
   * the collection when the subscription opens is not, so its later delete is
   * never delivered, and a region reading a seeded or resumed table keeps
   * drawing a row the store no longer holds. `includeInitialState: false`,
   * stated rather than left unset, is the engine's "every key is seen": no
   * filtering, no snapshot walked, no key set kept per subscription.
   */
  function watch(collection, fn) {
    return stopper(collection.subscribeChanges(fn, { includeInitialState: false }));
  }
  /** An engine subscription handle, either shape, as a plain stop. */
  const stopper = (sub) => (typeof sub === "function" ? sub : () => sub.unsubscribe());

  const notifications = new Set();
  /** Pending subscription wakes only; shape streams and machine clocks are
   * independent of a document finishing its present reads. */
  function flushNotifications() {
    const queued = [...notifications];
    for (const wake of queued) wake();
    return queued.length;
  }
  /** Subscription wakes posted and not yet run: a write has landed and a
   * reader it moves has not been told. */
  function wakes() {
    return notifications.size;
  }

  /**
   * One wake per burst, carrying what the burst named.
   *
   * Changes are accumulated across the window, because a shape commit arrives
   * as several batches and the region is woken once for all of them. The
   * wake carries the rows they named; a cause with no rows — a change set the
   * read cannot attribute, a settle on another table — widens it to
   * everything, which asks the region to reconsider every row rather than
   * pretend nothing moved. A wake that named nothing is not delivered, and
   * neither is one that comes due after the subscription stopped: a region
   * torn down in the same task would otherwise be refreshed as if it stood,
   * re-hydrating nested regions nothing will ever stop.
   */
  function coalesce(fn, holding = () => false) {
    let stopped = false;
    let batch = [];
    let unattributed = false;
    let cancel;
    // Even a discarded wake can be the last work a browser driver is waiting on.
    const unschedule = () => {
      cancel?.();
      if (notifications.delete(wake) && !notifications.size) globalThis.__prontoProgress?.dispatchEvent(new Event("change"));
    };
    const wake = () => {
      unschedule();
      if (stopped || (batch.length === 0 && !unattributed)) return;
      if (holding()) return;
      const changes = unattributed ? undefined : batch;
      batch = [];
      unattributed = false;
      fn(changes);
    };
    const schedule = () => {
      if (stopped || notifications.has(wake)) return;
      notifications.add(wake);
      cancel = enqueue(wake);
    };
    return {
      /** These rows moved. */
      named: (changes) => {
        for (const c of changes) batch.push(c);
        schedule();
      },
      /** Something moved, and which rows is not known. */
      widened: () => {
        unattributed = true;
        schedule();
      },
      /** A write of this table settled, naming the keys it wrote. */
      settled: (keys) => {
        if (keys === undefined) unattributed = true;
        else for (const id of keys) batch.push({ value: { id } });
        schedule();
      },
      /** What held the wake has let go of it. */
      released: () => schedule(),
      /** Drops buffered changes when an initial subset matches what #pronto-reads already painted. */
      discard: () => {
        batch = [];
        unattributed = false;
        unschedule();
      },
      stop: () => {
        stopped = true;
        unschedule();
      },
    };
  }

  function subscribe(table, fn, opts = {}) {
    if (interactions.has(table)) return interactions.subscribe(table, fn, opts.onError);
    if (cfg.flags && (table === "flags" || opts.reads?.includes("flags"))) {
      const wake = () => fn();
      const stops = [];
      const reads = (opts.reads ?? []).filter(t => t !== "flags");
      if (table === "flags") {
        for (const dependency of new Set(reads)) stops.push(subscribe(dependency, wake));
      } else {
        stops.push(subscribe(table, fn, { ...opts, reads }));
      }
      if (liveFlags) {
        flagListeners.add(wake);
        stops.push(subscribe("pronto_client_flags", wake));
      }
      return () => { flagListeners.delete(wake); for (const stop of stops) stop(); };
    }
    if (deferPrivateReads() && needsSessionForRead(table, opts)) {
      if (publicRestore || !ensureWriteSession) return () => {};
      let stopped = false;
      let stop = () => {};
      const waiter = () => {
        if (stopped || !token()) return;
        stop = subscribe(table, fn, opts);
        fn();
      };
      visitorWaiters.add(waiter);
      return () => {
        stopped = true;
        visitorWaiters.delete(waiter);
        stop();
      };
    }
    const readDeps = [...new Set(opts.reads ?? [])].filter((t) => t !== table);
    const boundReadDeps = readDeps.filter(isBoundServerDep);
    const syncedReadDeps = readDeps.filter((t) => !requestOnly(t));
    // Local controls can change a query address, not the server's answer at
    // that address. Embedded and declared remote dependencies still invalidate.
    const remoteInputs = [table, ...embedDeps(opts.select, table, cfg.schema), ...readDeps, ...foldSourceOf(table)]
      .some(t => local[t] === undefined);
    const invalidate = () => { if (remoteInputs) clearRemoteServed(); };
    if (requestOnly(table)) {
      // A completed local command requests a fresh read. It does not open a
      // remote subscription or react to another session's writes.
      const wakes = coalesce(fn);
      // Another session's writes reach a request-only read only when a region
      // asks for it again, so the answer held from an earlier visit is
      // revalidated once for this one, not again at every wake of it.
      const mKey = memoKey(`${crud(table)}?${search(opts.order, opts)}`);
      const releaseBound = retainBoundReads(mKey, boundReadDeps);
      const held = answered.get(mKey);
      if (held !== undefined) held.stamps = null;
      const deps = [...new Set([table, ...embedDeps(opts.select, table, cfg.schema), ...readDeps])];
      for (const t of deps) settleListeners.set(t, (settleListeners.get(t) ?? new Set()).add(wakes.widened));
      return () => {
        wakes.stop();
        releaseBound();
        for (const t of deps) settleListeners.get(t).delete(wakes.widened);
      };
    }
    const afterSession = (start) => {
      if (!pendingSession || token()) return start();
      let stopped = false;
      let stop = () => {};
      pendingSession().then(() => {
        // A settled session whose token is gone — a 401 forgot it, and the
        // page is reloading — would be waited on again at once, and again,
        // on the microtask queue, until the page ran out of heap.
        if (!token()) throw new Error(`subscribe ${table}: the session settled without a token`);
        if (!stopped) stop = start();
      });
      return () => {
        stopped = true;
        stop();
      };
    };
    const deferPrivateDep = (t, start, onReady) => {
      if (!deferPrivateReads() || canReadWithoutSessionRequest(t)) return afterSession(start);
      if (publicRestore || !ensureWriteSession) return () => {};
      let stopped = false;
      let stop = () => {};
      const waiter = () => {
        if (stopped || !token()) return;
        stop = start();
        onReady?.();
      };
      visitorWaiters.add(waiter);
      return () => {
        stopped = true;
        visitorWaiters.delete(waiter);
        stop();
      };
    };
    const watchDep = (t, onWake) =>
      local[t] === undefined
        ? deferPrivateDep(t, () => watch(client.collections[t], onWake), onWake)
        : watch(client.collections[t], onWake);
    if (pendingSession && !token()) {
      const others = [
        ...embedDeps(opts.select, table, cfg.schema),
        ...accessDeps(table),
        ...foldSourceOf(table),
      ];
      if ([table, ...others].some((t) => local[t] === undefined)) {
        return afterSession(() => subscribe(table, fn, opts));
      }
    }
    // A maintained view's own changes ARE this region's input changing —
    // computed by the engine against the actual query rather than guessed
    // from a predicate over one table's raw change set. Nothing else needs
    // watching: a row leaving the filter, a row entering it, and a row moving
    // in the order all arrive here and nowhere else.
    const view = maintainedView(table, opts, true);
    const demands = view === null ? snapshotDemands(table, opts) : [];
    const releaseDemands = demands.map(lease);
    // While the view loads a subset — its own rows, or the lazy side of a join
    // fetching a row a change named — what it holds is partial: a row whose
    // embedded row has not arrived binds the embed blank. Its wakes wait for
    // the load to end, and go out together then.
    const loading = view === null ? demands : [view];
    const wakes = coalesce(fn, () => loading.some(entry => !entry.complete()));
    const loaded = () => {
      cfg.onPublicChange?.();
      if (stoodIn.has(recallKey(table, opts.order, opts))) wakes.widened();
      else wakes.released();
    };
    const unloads = demands.map(entry => {
      entry.waiters.add(loaded);
      const off = entry.view.on("loadingSubset:change", event => {
        if (!event.isLoadingSubset) loaded();
      });
      return () => { off(); entry.waiters.delete(loaded); };
    });
    if (view !== null) {
      // Through watch, for the same reason a raw collection is: a region
      // joining a view another already holds subscribes after the view has
      // its rows, and would otherwise never hear one of them go.
      const url = `${crud(table)}?${search(opts.order, opts)}`;
      let initialSubset = true;
      const settleServed = (v) => {
        if (!initialSubset) return false;
        initialSubset = false;
        const held = answered.get(memoKey(url));
        if (held?.servedAt) {
          dropHeldServed(url);
          const rows = v.toArray;
          recall(recallKey(table, opts.order, opts), table, opts, rows);
          if (unchanged(url, JSON.stringify(rows), held.body)) {
            wakes.discard();
            return true;
          }
          invalidate();
          return false;
        }
        return false;
      };
      const v = view.view;
      let changedDuringReload = false;
      const unwatch = watch(v, (changes) => {
        if (Array.isArray(changes)) wakes.named(changes);
        else wakes.widened();
        if (view.complete()) {
          if (!settleServed(v)) invalidate();
        } else if (view.reloading) changedDuringReload = true;
      });
      const settledView = () => {
        if (!view.complete()) return;
        const unchangedServed = settleServed(v);
        if (changedDuringReload && !unchangedServed) invalidate();
        changedDuringReload = false;
        if (!unchangedServed) loaded();
      };
      const unload = v.on("loadingSubset:change", settledView);
      view.waiters.add(settledView);
      if (!v.isLoadingSubset && view.complete()) {
        const hadServed = Boolean(answered.get(memoKey(url))?.servedAt);
        if (!settleServed(v) && hadServed) {
          wakes.widened();
        }
      }
      const stop = () => {
        unwatch();
        unload();
        view.waiters.delete(settledView);
      };
      // The engine maintains the view over the sink alone; the projection is
      // applied after it, so the source's changes have to arrive separately.
      const sourceTables = [...new Set([...foldSourceOf(table), ...syncedReadDeps])];
      const sourceStops = sourceTables
        .filter((t) => client.collections[t] !== undefined)
        .map((t) => watchDep(t, () => {
          invalidate();
          wakes.widened();
        }));
      const settle = (keys) => {
        dropHeldServed(url);
        wakes.settled(keys);
      };
      settleListeners.set(table, (settleListeners.get(table) ?? new Set()).add(settle));
      for (const t of readDeps) {
        settleListeners.set(t, (settleListeners.get(t) ?? new Set()).add(wakes.widened));
      }
      return () => {
        wakes.stop();
        stop();
        for (const s of sourceStops) s();
        settleListeners.get(table).delete(settle);
        for (const t of readDeps) settleListeners.get(t)?.delete(wakes.widened);
      };
    }
    const others = new Set([
      ...embedDeps(opts.select, table, cfg.schema),
      ...accessDeps(table),
      ...foldSourceOf(table),
      ...syncedReadDeps,
    ]);
    const deps = [...new Set([table, ...others])];
    const settleDeps = [...new Set([...deps, ...readDeps])];
    // The read's own table is judged by its filter only when the table is
    // nothing else to it: a self-embed or a folder whose parent is the same
    // table moves the result through rows outside the filter.
    const filtered = (t) => t === table && !others.has(table);
    // PostgREST can return rows no collection ever held. In particular,
    // deleting one must invalidate the result without loading its snapshot.
    // A change to the read's own table wakes it only when a row the change
    // names could pass its filter, as for a read decided here: the server
    // computes the result, but which rows it can hold is the filter's.
    // Another dependency's change, or one naming no rows, wakes it whole.
    if (snapshotTables(table, opts).length === 0) {
      const preds = serverPredicates(table, opts.filter);
      const own = (changes) => {
        if (touches(preds, changes)) wakes.widened();
      };
      let uncaught = deps.filter((t) => local[t] === undefined && (!deferPrivateReads() || canReadWithoutSessionRequest(t))).length;
      // Which tables a served read not yet asked for depends on is not known
      // here, so a change that would wake any server read drops them all.
      const mKey = memoKey(`${crud(table)}?${search(opts.order, opts)}`);
      const releaseBound = retainBoundReads(mKey, boundReadDeps);
      // Only a browser-local (tab/device) bound table re-runs over the answer
      // held; a bound server or synced table can move what the server returns.
      const inputs = new Set([
        table,
        ...embedDeps(opts.select, table, cfg.schema),
        ...accessDeps(table),
        ...foldSourceOf(table),
        ...boundReadDeps,
      ]);
      const moved = (wake, t) => inputs.has(t) ? (changes) => (invalidate(), wake(changes)) : wake;
      const stops = deps.map((t) => {
        const wake = filtered(t) ? own : wakes.widened;
        if (local[t] !== undefined) return watch(client.collections[t], moved(wake, t));
        if (deferPrivateReads() && !canReadWithoutSessionRequest(t)) {
          return deferPrivateDep(t, () => client.subscribeInvalidation(t, (changes) => moved(wake, t)(changes)));
        }
        let caughtUp = false;
        return afterSession(() => client.subscribeInvalidation(t, (changes) => {
          if (!caughtUp && changes === undefined) {
            caughtUp = true;
            if (--uncaught === 0) wake(changes);
            return;
          }
          moved(wake, t)(changes);
        }));
      });
      for (const t of settleDeps) {
        settleListeners.set(t, (settleListeners.get(t) ?? new Set()).add(wakes.widened));
      }
      return () => {
        wakes.stop();
        releaseBound();
        for (const stop of stops) stop();
        for (const t of settleDeps) settleListeners.get(t).delete(wakes.widened);
      };
    }
    // The region's own filter as predicates. A change to a row this region
    // could never show is not this region's input changing, so it must not
    // cost a re-read: without this every comment written anywhere re-queries
    // every comment region on the page.
    const preds = queryPredicates(table, opts.filter);
    // Whether a change to this table names exactly the rows whose rendering it
    // can move. That holds when nothing is joined, so a row the change did not
    // name is rendered from a value nothing touched; a join can move a row a
    // write never named, so it re-derives every row instead of patching the
    // named ones.
    const embeds = parseSelect(opts.select);
    const attributable = preds !== null && Array.isArray(embeds) && embeds.length === 0;
    // Anything the read cannot reason about — another dependency's table, an
    // untranslatable filter — is unconditionally the region's input changing.
    // Being unsure costs a re-read, never a miss.
    const url = `${crud(table)}?${search(opts.order, opts)}`;
    const wakeMatching = (changes) => {
      if (!touches(preds, changes)) return;
      invalidate();
      if (attributable && Array.isArray(changes)) wakes.named(changes);
      else wakes.widened();
    };
    const wakeAll = () => {
      invalidate();
      wakes.widened();
    };
    const settle = (keys) => {
      dropHeldServed(url);
      if (attributable) wakes.settled(keys);
      else wakes.widened();
    };
    const stops = deps
      .filter((t) => client.collections[t] !== undefined)
      .map((t) => watchDep(t, filtered(t) && preds !== null ? wakeMatching : wakeAll));
    for (const t of settleDeps) {
      settleListeners.set(t, (settleListeners.get(t) ?? new Set()).add(t === table ? settle : wakeAll));
    }
    return () => {
      wakes.stop();
      for (const stop of stops) stop();
      for (const off of unloads) off();
      for (const release of releaseDemands) release();
      for (const t of settleDeps) settleListeners.get(t).delete(t === table ? settle : wakeAll);
    };
  }

  // A server entity has no replicated snapshot or offline intent. Its command
  // completes when CRUD accepts it; a refusal must never be reported as queued.
  // Every write of a secret field (pronto's #Field.secret) leaves sealed,
  // whichever writer states it: a form, a handler, a machine. A value left
  // blank is not sent; one whose row the write does not name by its key has
  // no row to seal to, and is refused before anything leaves the page.
  async function sealedRows(table, method, values, filter) {
    const secret = (cfg.schema[table].fields ?? []).filter((f) => f.secret).map((f) => f.name);
    if (secret.length === 0 || values === undefined) return values;
    const key = keyOf(table);
    // The key as the database spells it back, which the airlock opens with: a
    // uuid in lowercase, whatever case the writer named it in.
    const uuid = (cfg.schema[table].fields ?? []).find((f) => f.name === key)?.type === "uuid";
    const canonical = (pk) => uuid ? String(pk).toLowerCase() : String(pk);
    const patched = method === "PATCH" ? /^eq\.(.*)$/.exec(new URLSearchParams(filter ?? "").get(key) ?? "")?.[1] : undefined;
    // One read of the published key for the whole write, never kept past it.
    let published;
    const sealRow = async (row) => {
      const out = { ...row };
      for (const field of secret) {
        if (!(field in out)) continue;
        if (out[field] === null || out[field] === undefined || out[field] === "") { delete out[field]; continue; }
        const pk = method === "PATCH" ? patched : out[key];
        if (pk === undefined || pk === null || pk === "") throw new ProgramError(`${table}.${field} is written to one row named by its ${key}, and this ${method} names none`);
        const { kid, encrypt } = await (published ??= publishedSealKey());
        out[field] = await sealWith(encrypt, kid, table, field, canonical(pk), String(out[field]));
      }
      return out;
    };
    return Array.isArray(values) ? await Promise.all(values.map(sealRow)) : await sealRow(values);
  }

  async function serverCommand(table, method, plain, filter, conditional = false) {
    const values = await sealedRows(table, method, plain, filter);
    const fields = cfg.schema[table].fields ?? [];
    const clean = row => {
      const command = Object.fromEntries(Object.entries(row)
        .filter(([key]) => !key.startsWith("$") && key !== "txid" && key !== "scope_id" && (method !== "PATCH" || key !== keyOf(table))));
      return fields.length === 0 ? command : carrier().normalizeRow(fields, command);
    };
    const body = values === undefined ? undefined : JSON.stringify(Array.isArray(values)
      ? values.map(clean) : clean(values));
    const res = await request(`${crud(table)}${filter === undefined ? "" : `?${filter}`}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
      },
      body,
    });
    let rows;
    try {
      rows = await res.json();
    } catch (cause) {
      // A body cut off after the status line is as unanswered as no reply.
      if (method === "POST" && cause instanceof TypeError) throw new UnansweredInsert(cause.message, { cause });
      throw cause;
    }
    if (!Array.isArray(rows)) throw new ProgramError(`${method} ${table}: CRUD returned no row array`);
    const identity = key => String(literal(table, keyOf(table), String(key)) ?? key);
    const keys = rows.map(row => {
      if (row?.[keyOf(table)] === undefined) throw new ProgramError(`${method} ${table}: CRUD returned a row without its key`);
      return identity(row[keyOf(table)]);
    });
    if (conditional) return { rows, txid: res.headers.get("x-txid") };
    if (keys.length > 0) notifySettled(table, keys);
    const submitted = method === "POST" ? (Array.isArray(values) ? values : [values]) : [];
    const expected = method === "POST" ? submitted.length : 1;
    const wanted = method === "POST"
      ? submitted.map(row => row[keyOf(table)]).filter(key => key !== undefined).map(identity)
      : [identity(new URLSearchParams(filter).get(keyOf(table)).slice(3))];
    const accepted = new Set(keys);
    if (rows.length !== expected || wanted.some(key => !accepted.has(key))) {
      const changed = rows.length === 0 ? "no rows" : `${rows.length} of ${expected} rows`;
      const err = new Error(`${method} ${table} changed ${changed}: the server refused the command`);
      err.name = "NonRetriableError";
      throw err;
    }
  }

  /* Every mutation below takes a batch, because the collection does its work
   * per CALL and not per row: it maintains the live queries each region reads
   * a table through, and that is what a write costs. A caller with a hundred
   * rows that writes them one at a time pays for the whole table a hundred
   * times, which is how building one becomes quadratic in its own size. There
   * is no singular form here, so there is none to reach for. */

  /** Rows stated by their own keys — inserted where absent, patched where
   * present. The caller derived each key from what its row identifies, so the
   * same row written twice is the same row, and fields a row does not name are
   * left alone: it states a row, it does not replace one. */
  // Each edit is {key, row, absent?}: the key beside the row it identifies, the
  // way patch and drop already take theirs. The row need not repeat it, and the
  // key wins where it does — a caller states identity in one place. `absent`
  // holds columns stated only if the row is inserted, judged against the
  // collection as the write lands: a machine's first write from its fallback.
  // `onApplied` is told when the rows stand in the tab's own collection, the
  // optimistic view every later read answers from, which is before the server
  // has said yes: a writer that reads its rows back waits for this and not
  // for the acceptance. A refusal before then is the write's rejection.
  async function write(table, edits, onRefused, onApplied) {
    if (edits.length === 0) return;
    await ensurePrepared(table);
    const key = keyOf(table);
    const rows = edits.map((e) => {
      if (e?.key === undefined) throw new Error(`write ${table}: an edit names no ${key}`);
      return { ...e.row, [key]: e.key };
    });
    const inserted = (row, i) => ({ ...edits[i].absent, ...row });
    if (requestOnly(table)) {
      const commands = [];
      const edgeIndex = new Map();
      for (const [i, row] of rows.entries()) {
        const filter = `${key}=eq.${encodeURIComponent(row[key])}`;
        const have = (await readServer(table, null, { filter }))[0];
        const stated = have === undefined ? behaved(table, inserted(row, i)) : behaved(table, row, have);
        await validate(table, have === undefined ? "insert" : "update", stated, have, edgeIndex);
        commands.push({ row: stated, method: have === undefined ? "POST" : "PATCH", filter: have === undefined ? undefined : filter });
      }
      for (const command of commands) await serverCommand(table, command.method, command.row, command.filter);
      onApplied?.();
      return;
    }
    const collection = await mutationCollection(table, "a write by key");
    // Asked once for the batch. Asked per row it is a scan of the table per
    // row, which is the quadratic term this whole shape exists to remove — and
    // the standing row itself, so the judge below does not scan for it either.
    // Stringified for the lookup and kept in its own type for the write: a key
    // the collection holds as a number is still that number when patched.
    const byKey = new Map(collection.toArray.map((r) => [String(r[key]), r]));
    const judged = rows.map((row, i) => {
      const have = byKey.get(String(row[key]));
      return have === undefined ? blank(table, subjected(table, behaved(table, inserted(row, i)))) : behaved(table, row, have);
    });
    await interactions.admit(table, judged);
    const edgeIndex = new Map();
    for (const [i, row] of rows.entries()) {
      const have = byKey.get(String(row[key]));
      await validate(table, have === undefined ? "insert" : "update", judged[i], have, edgeIndex);
    }
    // Judging awaits, so the collection may have moved under the snapshot the
    // verdicts were read from; the partition the client calls carry is the one
    // that stands now, or an insert would be aimed at a row that has arrived.
    const now = new Map(collection.toArray.map((r) => [String(r[key]), r]));
    const fresh = [];
    const standing = [];
    for (const [i, row] of rows.entries()) {
      const have = now.get(String(row[key]));
      if (have === undefined) fresh.push(blank(table, subjected(table, behaved(table, inserted(row, i)))));
      else standing.push({ key: have[key], changes: behaved(table, row, have) });
    }
    // Standing rows change before fresh ones arrive, so a batch that demotes one
    // row and promotes another never holds both in a unique's domain, not even
    // for the one change event between the two calls.
    if (standing.length > 0) {
      const updated = onSettled(client.update(table, standing), table, standing.map((e) => String(e.key)));
      if (fresh.length === 0) onApplied?.();
      await settle(updated, ACCEPT_MS, onRefused);
      // Another write may have created one of the fresh rows during that wait.
      const keys = new Set(fresh.map((r) => String(r[key])));
      if (keys.size > 0 && collection.toArray.some((r) => keys.has(String(r[key])))) {
        return write(table, edits.filter((e) => keys.has(String(e.key))), onRefused, onApplied);
      }
    }
    if (fresh.length > 0) {
      const inserted = onSettled(client.insert(table, fresh), table, fresh.map((r) => String(r[key])));
      onApplied?.();
      await settle(inserted, ACCEPT_MS, onRefused);
    }
  }

  /** Rows asserted to be new. A form's create says so, and saying so is what
   * makes a duplicate a refusal the reader can be told about rather than a
   * silent patch of somebody else's row. */
  async function add(table, rows, onRefused) {
    if (rows.length === 0) return;
    await ensurePrepared(table);
    const key = keyOf(table);
    const as = userId();
    const judged = rows.map((r) => {
      const row = uuidCreateRow(cfg.schema?.[table]?.fields, key, r, () => crypto.randomUUID());
      return blank(table, subjected(table, behaved(table, row)));
    });
    await interactions.admit(table, judged);
    const edgeIndex = new Map();
    for (const row of judged) await validate(table, "insert", row, undefined, edgeIndex);
    if (requestOnly(table)) return serverCommand(table, "POST", judged);
    const filled = restated(table, judged, as);
    await settle(
      onSettled(client.insert(table, filled), table, filled.map((r) => String(r[key]))),
      ACCEPT_MS,
      onRefused,
    );
  }

  // A write by key names its row, and a table read lazily holds only the
  // rows some view loaded; the key a form or an effect carries need not be one
  // of them. Each row the collection lacks is loaded as a view of its key, held
  // until the write has gone out. A row that does not exist stays missing;
  // the operation decides whether absence is a refusal.
  async function holding(table, keys, write, retain = false) {
    if (!lazy(table)) {
      const collection = client.collections[table];
      if (collection === undefined) throw new Error(`a write by key reads ${table}, which has no collection`);
      // Request-only reads leave even eager collections idle. Keep their
      // snapshot subscribed until the mutation has settled.
      const stop = watch(collection, () => {});
      try {
        await wholeCollection(table, "a write by key");
        return await write();
      } finally {
        stop();
      }
    }
    const collection = client.collections[table];
    const held = [];
    try {
      for (const k of new Set(keys.filter((k) => retain || !collection.has(k)))) {
        const entry = maintainedView(table, { filter: `${keyOf(table)}=eq.${k}` }, true);
        if (entry === null) throw new ProgramError(`${table} reads lazily, and a view of one row of it by ${keyOf(table)} is not one the engine maintains`);
        held.push({ entry, release: lease(entry) });
      }
      await Promise.all(held.map(({ entry }) => settled(entry)));
      return await write();
    } finally {
      for (const { release } of held) release();
    }
  }

  async function conditionalPatch(table, edit) {
    // Sent as a command whatever the table's durability: no outbox holds it
    // for a session to come.
    if (!token() && ensureWriteSession) await requireWriteSession();
    const key = keyOf(table);
    const filter = `${key}=eq.${encodeURIComponent(edit.key)}`;
    const write = async () => {
      const held = !requestOnly(table) && client.collections[table]._state.syncedData.has(edit.key);
      await validate(table, "update", { ...edit.changes, [key]: edit.key }, undefined, new Map());
      const result = await serverCommand(table, "PATCH", edit.changes, `${filter}&txid=eq.${edit.ifTxid}`, true);
      if (result.rows.length > 1 || (result.rows.length === 1 && String(result.rows[0][key]) !== String(edit.key))) {
        throw new ProgramError(`conditional patch ${table}: CRUD returned the wrong row`);
      }
      if (result.rows.length === 0) {
        const current = await requestRows(`${crud(table)}?${filter}`);
        if (!Array.isArray(current) || current.length > 1 || (current.length === 1 && String(current[0][key]) !== String(edit.key))) throw new ProgramError(`conditional patch ${table}: CRUD returned no unique row`);
        if (current[0]) current[0].txid = carrier().normalizeValue(TXID, current[0].txid, "postgres");
        if (current[0]?.txid === edit.ifTxid) {
          const err = new Error(`PATCH ${table} changed no rows: the server refused the matching revision`);
          err.name = "NonRetriableError";
          throw err;
        }
        if (!requestOnly(table)) await observeRevision(client.collections[table], key, edit.key, current[0], held);
      } else if (!requestOnly(table)) {
        if (result.txid === null || !/^[0-9]+$/.test(result.txid) || BigInt(result.txid) > 4294967295n) {
          throw new ProgramError(`conditional patch ${table}: response names no valid transaction (x-txid)`);
        }
        await client.collections[table].utils.awaitTxId(Number(result.txid), 60000);
      }
      clearRemoteServed();
      notifySettled(table, [String(edit.key)]);
    };
    // Conditional intent belongs to one observed revision, never the offline
    // outbox: replaying it as an ordinary optimistic edit loses its premise.
    if (requestOnly(table)) await write();
    else await holding(table, [edit.key], write, true);
  }

  function observeRevision(collection, keyColumn, key, current, held) {
    // The optimistic overlay may hide a committed change or deletion. Wait
    // on Electric's messages, not the visible collection's change events.
    const row = collection._state.syncedData.get(key);
    if ((row === undefined && (current === undefined || held)) || (current !== undefined && row?.txid != null && compareTxid(row.txid, current.txid) >= 0)) return Promise.resolve();
    return collection.utils.awaitMatch(message => {
      if (String(message.value?.[keyColumn]) !== String(key)) return false;
      if (message.headers?.operation === "delete") return true;
      return current !== undefined && message.value?.txid != null && compareTxid(message.value.txid, current.txid) >= 0;
    }, 60000);
  }

  /** Named fields of rows that are already there. */
  async function patch(table, edits, onRefused) {
    if (edits.length === 0) return;
    await ensurePrepared(table);
    const key = keyOf(table);
    // A server-read table's standing row is the server's to judge an
    // immutable change against; a held one is judged once it is held, below.
    edits = edits.map((e) => ({ ...e, changes: behaved(table, e.changes) }));
    for (const edit of edits) {
      if (edit.ifTxid === undefined) continue;
      if (typeof edit.ifTxid !== "string" || !/^[1-9][0-9]*$/.test(edit.ifTxid) || BigInt(edit.ifTxid) > 9223372036854775807n) {
        throw new ProgramError("patch ifTxid must be a positive int64 decimal string");
      }
      if (edit.key === undefined || local[table] !== undefined) throw new ProgramError("patch ifTxid requires a remote row key");
    }
    if (edits.some(edit => edit.ifTxid !== undefined)) {
      for (const edit of edits) {
        if (edit.ifTxid !== undefined) await conditionalPatch(table, edit);
        else await patch(table, [edit], onRefused);
      }
      return;
    }
    if (requestOnly(table)) {
      const edgeIndex = new Map();
      for (const e of edits) {
        if (e?.key === undefined) throw new Error(`patch ${table}: an edit names no ${key}`);
        await validate(table, "update", { ...e.changes, [key]: e.key }, undefined, edgeIndex);
      }
      for (const e of edits) await serverCommand(table, "PATCH", e.changes, `${key}=eq.${encodeURIComponent(e.key)}`);
      return;
    }
    await holding(table, edits.map((e) => e.key), async () => {
      await interactions.admit(table, edits.map(e => ({ ...e.changes, [key]: e.key })));
      for (const e of edits) behaved(table, e.changes, client.collections[table].get(e.key));
      // The key last: a `changes` naming the key cannot redirect the judgement
      // onto a row other than the one this edit identifies.
      const edgeIndex = new Map();
      for (const e of edits) await validate(table, "update", { ...e.changes, [key]: e.key }, undefined, edgeIndex);
      await settle(
        onSettled(client.update(table, edits), table, edits.map((e) => String(e.key))),
        ACCEPT_MS,
        onRefused,
      );
    });
  }

  // Write the row for a natural key, whether or not it exists yet.
  //
  // The decision is local and stays local: the collection holds every row this
  // reader may see, so "does my row exist" is a lookup rather than a round
  // trip, and the write leaves as an insert or an update accordingly. The
  // gateway injects resolution=ignore-duplicates on POST, so a create aimed at
  // a row that already exists would be swallowed in silence — which is exactly
  // what this resolves before anything reaches the wire.
  //
  // The owner column is filled from the session when the form omits it: it is
  // DEFAULT auth_uid() and materialises server-side, so the reader's own rows
  // carry it while the row they are about to write does not.
  async function upsertBy(table, values, onRefused) {
    await ensurePrepared(table);
    const owner = access[table]?.owner;
    const keys = upsertKey(cfg.uniques?.[table], keyOf(table), owner, values);
    if (keys === null) {
      throw new Error(`upsert ${table}: no natural key covers ${Object.keys(values).join(",")}`);
    }
    const at = (r, c) => String(r[c] ?? (c === owner ? userId() : ""));
    const wanted = keys.map((c) => at(values, c));
    if (requestOnly(table)) {
      const filter = keys.map((col, i) => values[col] === null ? `${col}=is.null` : `${col}=eq.${encodeURIComponent(wanted[i])}`).join("&");
      const rows = await readServer(table, null, { filter, confirmed: true });
      if (rows.length > 1) throw new ProgramError(`upsert ${table}: its natural key identifies ${rows.length} rows`);
      if (rows.length === 1) return patch(table, [{ key: rows[0][keyOf(table)], changes: values }], onRefused);
      const pk = keyOf(table);
      if (Object.hasOwn(values, pk)) return add(table, [values], onRefused);
      const id = crypto.randomUUID();
      const subject = userId();
      try {
        return await add(table, [{ ...values, [pk]: id }], onRefused);
      } catch (error) {
        if (!(error instanceof UnansweredInsert) || userId() !== subject) throw error;
        // Only this invocation minted the key. A natural-key match could be
        // another writer's row and cannot acknowledge our insert.
        const found = await requestRows(`${crud(table)}?${pk}=eq.${encodeURIComponent(id)}`, { cache: "no-store" });
        if (found.length !== 1 || found[0][pk] !== id || userId() !== subject) throw error;
        notifySettled(table, [id]);
        return;
      }
    }
    const collection = await mutationCollection(table, "an upsert by natural key");
    const existing = seeing(() => collection.toArray.find(
      (r) => visible(table, r) && keys.every((c, i) => at(r, c) === wanted[i]),
    ));
    if (existing === undefined) {
      // The key the row is found by next: the one the form gave it, else
      // minted here, since nothing else will supply it.
      const pk = keyOf(table);
      const id = values[pk] ?? crypto.randomUUID();
      return write(table, [{ key: id, row: { ...values, ...firstWriteEvidence(table, values), [pk]: id } }], onRefused);
    }
    return patch(table, [{ key: existing[keyOf(table)], changes: values }], onRefused);
  }

  // A reader's first row of a group, before the server acknowledges it. The
  // sink total this reader holds came from a read that counted them as
  // nothing, so it is their read of the others, and the row carries it until
  // the write's own replaces it (othersFor). Without it the sink can come to
  // count the committed write before its acknowledgement arrives, and the
  // total of that moment is no longer the reader's to add their intent to.
  // A synced sink that holds no row for the group counted no reader; one
  // read lazily holds only the rows its views loaded, so a group it lacks is
  // unknown and the row goes unstamped, for othersFor to take the total.
  function firstWriteEvidence(table, values) {
    const stamped = {};
    for (const p of foldSources.get(table) ?? []) {
      const sink = client.collections[p.to];
      if (sink === undefined || !sink.isReady()) continue;
      const row = sink.toArray.find((r) => String(r[p.key]) === String(values[p.key]));
      if (row !== undefined) stamped[p.evidence.column] = row[p.projects];
      else if (!lazy(p.to)) stamped[p.evidence.column] = 0;
    }
    return stamped;
  }

  async function drop(table, keys, onRefused, { reconcile = false } = {}) {
    if (keys.length === 0) return;
    await ensurePrepared(table);
    await interactions.admit(table, [], keys);
    const edgeIndex = new Map();
    for (const key of keys) {
      if (key === undefined) throw new Error(`drop ${table}: a key is undefined`);
      await validate(table, "delete", { [keyOf(table)]: key }, undefined, edgeIndex);
    }
    if (requestOnly(table)) {
      for (const key of keys) {
        await serverCommand(table, "DELETE", undefined, `${keyOf(table)}=eq.${encodeURIComponent(key)}`);
      }
      return;
    }
    await holding(table, keys, () => {
      // Reducers assert absence; another conclusion can retract the row while
      // preparation awaits. Direct deletes still require every named row.
      const present = reconcile ? [...new Set(keys)].filter((key) => client.collections[table].has(key)) : keys;
      if (present.length === 0) return;
      return settle(
        onSettled(client.remove(table, present), table, present.map((k) => String(k))),
        ACCEPT_MS,
        onRefused,
      );
    });
  }

  // Filter-scoped bulk delete (SPEC #Form.filter): resolve the matching keys,
  // then one durable per-row delete each — at-least-once row by row.
  //
  // The keys come from the local collection whenever the filter translates,
  // and that is a correctness requirement, not an optimisation. Resolving them
  // server-side returns rows the server still holds — including one whose
  // optimistic delete has already been applied here — and deleting a key the
  // collection no longer has throws, rolls the mutation back and aborts its
  // own DELETE in flight. A reader toggling quickly then gets a refusal on
  // every subsequent click while other sessions are unaffected. The collection
  // holds every row this reader may see (the shape is the whole table), so it
  // is the same set, read from where the optimistic state lives.
  async function dropWhere(table, filter, onRefused) {
    // A limit is a cap the parser reads apart from the predicates, and a
    // DELETE has no ordering to cap against — honoring the rest of the filter
    // would silently widen the deletion's scope.
    if (parseLimit(filter) !== undefined) throw new Error(`delete filter carries a limit: ${filter}`);
    if (requestOnly(table)) {
      const rows = await readServer(table, null, { filter });
      return drop(table, rows.map(row => row[keyOf(table)]), onRefused);
    }
    await ensurePrepared(table);
    const preds = parseFilter(filter, orderOf(table));
    // A precondition, not a branch: resolving these keys anywhere but the
    // collection reintroduces the divergence this comment block describes, so
    // an untranslatable delete filter is a program error rather than a quieter
    // path that works until it doesn't.
    if (preds === null) throw new Error(`delete filter is not translatable: ${filter}`);
    const collection = await mutationCollection(table, "a delete by filter");
    const rows = seeing(() => collection.toArray.filter((r) => visible(table, r) && preds.every((f) => f(r))));
    // Re-check presence at the moment of the delete: resolution and mutation
    // are separated by an await, and a concurrent settle can retire a row in
    // between.
    const keys = rows
      .map((r) => r[keyOf(table)])
      .filter((k) => collection.has?.(k) !== false);
    await drop(table, keys, onRefused);
  }

  async function tabSnapshot() {
    const saved = {};
    for (const [table, durability] of Object.entries(local)) {
      if (durability !== "tab") continue;
      await ensurePrepared(table);
      const collection = client.collections[table];
      if (!collection.isReady?.()) await collection.toArrayWhenReady?.();
      saved[table] = { schema: cfg.schema?.[table], rows: collection.toArray ?? [] };
    }
    return saved;
  }

  function restoreTabs(saved) {
    for (const [table, value] of Object.entries(saved ?? {})) {
      if (local[table] !== "tab" ||
          JSON.stringify(value.schema) !== JSON.stringify(cfg.schema?.[table])) continue;
      // A preparation that failed after its seed resumes past it (prepare), so
      // the saved rows would never be read: a started one refuses as a
      // finished one does.
      if (preparedAt.has(table) || preparedSteps.has(table)) throw new Error(`tab recovery after ${table} was prepared`);
      restoredTabs.set(table, value.rows);
    }
  }

  // A secret field's value (pronto's #Field.secret) sealed to the airlock's
  // public key, which the cluster publishes in airlock_seal, so only
  // ciphertext leaves the page, labelled with the row it was typed for, as
  // mecha's services/airlock/seal.ts opens it.
  // The key is read at each write, never kept past it: a rotation keeps the
  // replaced key five minutes, and a page open longer seals to the new one.
  async function publishedSealKey() {
    const res = await request(`${base}/crud/airlock_seal?select=kid,key`, { cache: "no-store" });
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length !== 1) throw new ProgramError("the cluster publishes no seal key: its airlock has not started");
    const [{ kid, key }] = rows;
    if (await sealKid(key) !== kid) throw new ProgramError("the published seal key is not the one its id names");
    return { kid, encrypt: await sealEncryptKey(key) };
  }

  async function seal(table, field, pk, value) {
    const { kid, encrypt } = await publishedSealKey();
    return await sealWith(encrypt, kid, table, field, pk, value);
  }

  async function upload(key, file) {
    if (pendingSession && !token()) await pendingSession();
    else if (ensureWriteSession && !token()) await requireWriteSession();
    if (!token()) throw new Error("an upload requires an authenticated session");
    await request(`${base}/blob-claim/${encodeURIComponent(key)}`, { method: "POST", body: "{}" });
    return request(`${base}/blobs/mecha-objects/${encodeURIComponent(key)}`, { method: "PUT", body: file });
  }

  async function pose(table, row) {
    await ensurePrepared(table);
    const key = keyOf(table);
    const collection = client.collections[table];
    if (collection && !collection.isReady?.() && local[table] !== undefined) {
      await collection.toArrayWhenReady?.();
    }
    const existingRows = [];
    const seenKeys = new Set();
    const pushRows = (rows) => seeing(() => {
      if (!Array.isArray(rows)) return;
      for (const r of rows) {
        if (!r || typeof r !== "object" || !visible(table, r)) continue;
        const k = r[key] !== undefined ? String(r[key]) : undefined;
        if (k !== undefined && seenKeys.has(k)) continue;
        if (k !== undefined) seenKeys.add(k);
        existingRows.push(r);
      }
    });
    if (posed.has(table)) pushRows([...posed.get(table).values()]);
    if (posedServerBase.has(table)) pushRows([...posedServerBase.get(table).values()]);
    if (collection) pushRows(collection.toArray ?? []);
    for (const entry of recalled.values()) {
      if (entry.tables.values().next().value === table) pushRows(entry.rows);
    }
    for (const entry of answered.values()) {
      if (entry.tables.values().next().value === table && entry.body) {
        pushRows(JSON.parse(entry.body));
      }
    }
    const cleanRow = {};
    for (const [k, v] of Object.entries(row ?? {})) {
      if (!k.startsWith("$")) cleanRow[k] = v;
    }
    if (cleanRow[key] === "") delete cleanRow[key];
    const baseRow = cleanRow[key] !== undefined
      ? (existingRows.find((r) => String(r[key]) === String(cleanRow[key])) ?? {})
      : (existingRows[0] ?? {});
    const baseClean = {};
    for (const [k, v] of Object.entries(baseRow)) {
      if (!k.startsWith("$")) baseClean[k] = v;
    }
    const targetKey = cleanRow[key] !== undefined
      ? cleanRow[key]
      : (baseClean[key] ?? `${table}_0001`);
    const nextRow = blank(table, { ...baseClean, ...cleanRow, [key]: targetKey });

    if ((requestOnly(table) || collection === undefined) && !posedServerBase.has(table)) {
      const serverBase = new Map();
      for (const r of existingRows) {
        if (r[key] !== undefined) {
          const copy = {};
          for (const [k, v] of Object.entries(r)) {
            if (!k.startsWith("$")) copy[k] = v;
          }
          serverBase.set(String(r[key]), copy);
        }
      }
      posedServerBase.set(table, serverBase);
    }

    let tableMap = posed.get(table);
    if (!tableMap) {
      tableMap = new Map();
      posed.set(table, tableMap);
    }
    tableMap.set(String(targetKey), nextRow);

    clearRemoteServed();
    forget(table);
    for (const [sink, spec] of foldSinks.entries()) {
      if (spec.from === table || spec.pair?.table === table) forget(sink);
    }

    if (collection?._state) {
      const state = collection._state;
      const actualKey = state.syncedData.has(targetKey)
        ? targetKey
        : state.syncedData.has(String(targetKey))
        ? String(targetKey)
        : (typeof targetKey === "string" && /^\d+$/.test(targetKey) && state.syncedData.has(Number(targetKey)))
        ? Number(targetKey)
        : targetKey;
      const opType = state.syncedData.has(actualKey) ? "update" : "insert";
      const rowWithKey = { ...nextRow, [key]: actualKey };
      const applied = Promise.withResolvers();
      state.pendingSyncedTransactions.push({
        committed: true,
        applicationStarted: false,
        layoutChanged: false,
        applied,
        operations: [{ type: opType, key: actualKey, value: rowWithKey }],
        rowMetadataWrites: new Map(),
        explicitRowMetadataWrites: new Map(),
        collectionMetadataWrites: new Map(),
      });
      state.commitPendingTransactions();
      await applied.promise;
      if (collection._lifecycle?.status === "loading") {
        collection._lifecycle.markReady();
      }
    }

    notifySettled(table, [String(targetKey)]);
    flushNotifications();
  }

  const writing = (fn) => async (table, ...rest) => {
    interactions.assertWritable(table);
    if (cfg.flags && ["flags", "pronto_client_flags"].includes(table)) throw new ProgramError(`${table} is read-only`);
    if (local[table] === undefined) {
      clearAllServed();
      // A server table's command has no outbox to wait in.
      if (!token() && ensureWriteSession) await (requestOnly(table) ? requireWriteSession() : requireWriteSubject());
      cfg.onRemoteWrite?.(table);
    }
    return await fn(table, ...rest);
  };
  return {
    flagSnapshot,
    waitForFlags,
    publicCheckpoint() {
      const snapshot = client.publicCheckpoint();
      for (const t of tables) {
        if (!visitCheckpointed(t)) continue;
        const collection = client.collections[t];
        if (collection.subscriberCount && (!snapshot[t] || collection.isLoadingSubset)) return;
      }
      for (const entry of views.values()) {
        if (entry.view.subscriberCount && !entry.complete()) return;
      }
      if (liveFlags && !flagSnapshot()) return;
      return snapshot;
    },
    query,
    answer,
    answers,
    syncing,
    wakes,
    orderOf,
    seedReads,
    readAhead,
    waitSeed,
    add: writing(add),
    write: writing(write),
    patch: writing(patch),
    drop: writing(drop),
    dropWhere: writing(dropWhere),
    upsertBy: writing(upsertBy),
    pose,
    subscribe,
    upload: async (...args) => {
      clearAllServed();
      if (!token() && ensureWriteSession) await requireWriteSession();
      cfg.onRemoteWrite?.();
      return await upload(...args);
    },
    seal,
    // A host-DOM hatch's authorized call, past the collections: it makes the
    // guest's session as every other write does.
    http: async (url, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD" && !token() && ensureWriteSession) {
        await requireWriteSession();
      }
      return await request(url, init);
    },
    sessionAvailable: notifySessionAvailable,
    adoptProvisionalSubject: (fromSubject, toSubject) => client.adoptProvisionalSubject(fromSubject, toSubject),
    async wipeAccountData(deletedSubject) {
      clearAllServed();
      await snapshots?.wipe(deletedSubject);
      if (sql) {
        const existing = new Set(
          (await Promise.resolve(sql.query("SELECT name FROM sqlite_master WHERE type = 'table'")))
            .map((r) => String(r?.name ?? "")),
        );
        if (existing.has("mecha_outbox")) await Promise.resolve(sql.exec("DELETE FROM mecha_outbox"));
        if (existing.has("mecha_shape_row")) {
          if (deletedSubject && deletedSubject !== "anon") {
            await Promise.resolve(sql.exec("DELETE FROM mecha_shape_row WHERE subject = ?", [deletedSubject]));
          } else {
            await Promise.resolve(sql.exec("DELETE FROM mecha_shape_row WHERE subject != '' AND subject != 'anon'"));
          }
        }
        if (existing.has("mecha_shape_meta")) {
          if (deletedSubject && deletedSubject !== "anon") {
            await Promise.resolve(sql.exec("DELETE FROM mecha_shape_meta WHERE subject = ?", [deletedSubject]));
          } else {
            await Promise.resolve(sql.exec("DELETE FROM mecha_shape_meta WHERE subject != '' AND subject != 'anon'"));
          }
        }
        if (existing.has("__omnishell_kv")) await Promise.resolve(sql.exec("DELETE FROM __omnishell_kv"));
      }
      if (hostStorage?.kv && typeof hostStorage.kv.clear === "function") {
        hostStorage.kv.clear();
      }
      if (typeof globalThis.localStorage !== "undefined") {
        globalThis.localStorage.clear();
      }
    },
    flushNotifications,
    tabSnapshot,
    restoreTabs,
    async close() {
      flagsClosed.abort();
      if (flagSubscription) stopper(flagSubscription)();
      for (const sub of groupSubscriptions.values()) stopper(sub)();
      groupSubscriptions.clear();
      if (liveFlags) {
        globalThis.removeEventListener?.("offline", disconnected);
        flags?.close();
      }
      clearAllServed();
      adoption = null;
      unwatchControl();
      activeSeed = null;
      notifyAllSeedWaiters();
      await client.ready;
      await interactions.close();
      await Promise.all([...views.values()].map(entry => entry.dispose()));
      mutatilazys.clear();
      client.dispose?.();
      await Promise.all(Object.values(owned.collections).map(c => c.cleanup()));
      await snapshots?.close();
      if (!shared) transport.close();
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}
