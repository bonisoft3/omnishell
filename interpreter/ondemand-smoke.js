// Deno smoke: a table read lazily, over the real store, the vendored
// client and a ShapeStream answered by an Electric in process. A view's rows
// are only the ones its subsets loaded, so the store must never answer before
// they are all there, never wake a region on a half-joined row, and refuse
// require explicit complete demand for a local snapshot.

import "./server-mutation-smoke.js";
import { FIXTURE_CARRIERS } from "./fixture-types.js";
import { parseInnerRead, ProgramError } from "./fragment.js";
import { assert, tick, until, withBrowser } from "./smoke-browser.js";
import { BasicIndex, BTreeIndex } from "./vendor/mecha-client.js";

// Electric's shape protocol as @electric-sql/client asks it: a lazy
// shape opens at `offset=now` with only changes logged, each view's rows come
// as a subset snapshot, and live polls hang until a change is pushed. A subset
// waits on the gate the test holds for its table.
let worlds = 0;
const servers = new Map();
function electric(server, schema, scopes = {}) {
  const base = `http://fake${++worlds}`;
  const subsets = [];
  const gates = new Map();
  const stalls = new Map();
  const failing = new Map();
  const live = new Map();
  const offsets = new Map();
  let transaction = 10;
  const headers = (table) => ({
    "content-type": "application/json",
    "electric-handle": `h-${table}`,
    "electric-offset": `0_${offsets.get(table) ?? 0}`,
    "electric-schema": JSON.stringify(schema[table]),
    "electric-cursor": String(offsets.get(table) ?? 0),
  });
  const message = (table, operation, value, txid) => ({
    key: `"public"."${table}"/"${value.id}"`,
    value,
    headers: { operation, relation: ["public", table], ...(txid === undefined ? {} : { txids: [txid] }) },
  });
  const upToDate = (table) => ({ headers: { control: "up-to-date", global_last_seen_lsn: String(offsets.get(table) ?? 0) } });
  // `"c" = $1` and `"c" = ANY($1)`, ANDed: what a view's eq clauses and a
  // join's lazy load compile to.
  const matches = (where, params) => {
    // A key that is null is a row that does not exist.
    if (where.trim() === "true = true") return () => true;
    if (/^"\w+" IS NULL$/.test(where.trim())) return () => false;
    if (/^"\w+" IS NOT NULL$/.test(where.trim())) return () => true;
    const clauses = where.split(" AND ").map((c) => /^"(\w+)" = (ANY\()?\$(\d+)\)?$/.exec(c.trim()));
    if (clauses.some((m) => m === null)) throw new Error(`the fake Electric cannot read: ${where}`);
    return (row) =>
      clauses.every(([, col, any, n]) => {
        const value = params[n];
        return any ? value.slice(1, -1).split(",").map((v) => v.replace(/^"|"$/g, "")).includes(String(row[col])) : String(row[col]) === value;
      });
  };
  const fetcher = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== base) return servers.get(url.origin)(input, init);
    if (url.pathname.includes("/crud/")) {
      const table = url.pathname.split("/").at(-1);
      const id = url.searchParams.get("id")?.slice(3);
      const rows = server[table];
      const current = rows.find((r) => r.id === id);
      if (!init.method || init.method === "GET") {
        // It states only keys, joining nothing, and any other answer would pass for the server's.
        const keyed = url.searchParams.get("id")?.startsWith("eq.") && !url.searchParams.get("select")?.includes("(") &&
          [...url.searchParams.keys()].every((k) => k === "id" || k === "select");
        if (!keyed) return new Response("{}", { status: 503 });
        return Response.json(current ? [current] : []);
      }
      const expected = url.searchParams.get("txid")?.slice(3);
      if (expected !== undefined && current?.txid !== expected) return Response.json([]);
      const txid = ++transaction;
      const operation = init.method === "DELETE" ? "delete" : init.method === "PATCH" ? "update" : "insert";
      const value = {
        ...current,
        ...(init.body ? JSON.parse(init.body) : {}),
        txid: String(txid),
      };
      if (operation === "delete") rows.splice(rows.indexOf(current), 1);
      else if (current) Object.assign(current, value);
      else rows.push(value);
      const queued = live.get(table) ?? { changes: [], wake: null };
      live.set(table, queued);
      queued.changes.push(message(table, operation, value, txid));
      queued.wake?.();
      queued.wake = null;
      // The transaction is named as mecha's pre-request hook names it.
      return new Response(JSON.stringify([value]), {
        headers: { "content-type": "application/json", "x-txid": String(txid) },
      });
    }
    // A shape keyed on a row (a grant's) is that column's equality; any other
    // is the table under its scope.
    if (url.pathname.endsWith("/auth/shape")) {
      const { table, key } = JSON.parse(init.body);
      const where = key ? `"${key.column}" = '${key.value}'` : `table ${table}`;
      return new Response(JSON.stringify({ token: "t", where, expires_in: 900 }));
    }
    const p = url.searchParams;
    const table = p.get("table");
    if (p.has("subset__where")) {
      const where = p.get("subset__where");
      const params = JSON.parse(p.get("subset__params") ?? "{}");
      subsets.push({ table, where, params });
      await (gates.get(table) ?? Promise.resolve());
      const failure = failing.get(table)?.shift();
      if (failure !== undefined) {
        return new Response(JSON.stringify(failure.body), { status: failure.status, headers: headers(table) });
      }
      const rows = (server[table] ?? []).filter(matches(where, params));
      return new Response(JSON.stringify({
        metadata: { xmin: "1", xmax: "1", xip_list: [], snapshot_mark: subsets.length, database_lsn: String(offsets.get(table) ?? 0) },
        data: rows.map((r) => message(table, "insert", r)),
      }), { headers: headers(table) });
    }
    if (p.get("live") !== "true") {
      const where = p.get("where") ?? "";
      await (stalls.get(where) ?? stalls.get(table) ?? Promise.resolve());
      const keyed = /^"(\w+)" = '(.*)'$/.exec(where);
      const admits = keyed ? (r) => String(r[keyed[1]]) === keyed[2] : (scopes[table] ?? (() => true));
      const rows = p.get("log") === "changes_only" ? [] : (server[table] ?? []).filter(admits).map((r) => message(table, "insert", r));
      return new Response(JSON.stringify([...rows, upToDate(table)]), { headers: headers(table) });
    }
    const queued = live.get(table) ?? { changes: [], wake: null };
    live.set(table, queued);
    if (queued.changes.length === 0) {
      await new Promise((resolve, reject) => {
        queued.wake = resolve;
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    const batch = queued.changes.splice(0);
    offsets.set(table, (offsets.get(table) ?? 0) + 1);
    return new Response(JSON.stringify([...batch, upToDate(table)]), { headers: headers(table) });
  };
  servers.set(base, fetcher);
  return {
    fetcher,
    // A host of its own: Electric's client remembers a shape's position by its
    // URL for the life of the module, and would resume one test's stream into
    // the next test's fake.
    base,
    subsets,
    /** Answers the next subsets of `table` with each `status` and `body` in
     * turn, one per subset. */
    fail(table, ...answers) {
      failing.set(table, [...(failing.get(table) ?? []), ...answers.map(([status, body]) => ({ status, body }))]);
    },
    /** Holds every subset of `table` until the returned release is called. */
    hold(table) {
      let release;
      gates.set(table, new Promise((r) => (release = r)));
      return () => {
        gates.delete(table);
        release();
      };
    },
    /** Holds the first snapshot of `table`, or of the one shape whose where
     * is `table`, until the returned release is called. */
    stall(table) {
      let release;
      stalls.set(table, new Promise((r) => (release = r)));
      return () => {
        stalls.delete(table);
        release();
      };
    },
    remove(table, id, txid) {
      transaction = Math.max(transaction, txid);
      const rows = server[table];
      const index = rows.findIndex(row => row.id === id);
      assert(index !== -1, `external delete finds ${table}/${id}`);
      const [row] = rows.splice(index, 1);
      const queued = live.get(table) ?? { changes: [], wake: null };
      live.set(table, queued);
      queued.changes.push(message(table, "delete", row, txid));
      queued.wake?.();
      queued.wake = null;
    },
    update(table, id, changes, txid) {
      transaction = Math.max(transaction, txid);
      const row = server[table].find(r => r.id === id);
      assert(row !== undefined, `external update finds ${table}/${id}`);
      const old = Object.fromEntries(Object.keys(changes).map(k => [k, row[k]]));
      Object.assign(row, changes, { txid: String(txid) });
      const queued = live.get(table) ?? { changes: [], wake: null };
      live.set(table, queued);
      queued.changes.push({ ...message(table, "update", { ...row }, txid), old_value: old });
      queued.wake?.();
      queued.wake = null;
    },
    push(table, row, txid) {
      transaction = Math.max(transaction, txid);
      (server[table] ??= []).push(row);
      const queued = live.get(table) ?? { changes: [], wake: null };
      live.set(table, queued);
      queued.changes.push(message(table, "insert", row, txid));
      queued.wake?.();
      queued.wake = null;
    },
  };
}

const SCHEMA = {
  player_game: { id: { type: "text" }, game_id: { type: "text" }, player_id: { type: "text" }, round: { type: "int4" }, done: { type: "bool" }, txid: { type: "int8" } },
  player: { id: { type: "text" }, name: { type: "text" }, txid: { type: "int8" } },
  stat: { id: { type: "text" }, player_id: { type: "text" }, games: { type: "int4" }, rate: { type: "numeric" }, ref: { type: "uuid" }, at: { type: "timestamptz" }, txid: { type: "int8" } },
};
const config = (extra = {}) => ({
  carriers: FIXTURE_CARRIERS,
  appBase: "http://fake/app/",
  tables: ["player_game", "player", "stat"],
  schema: {
    player_game: { fields: [{ name: "id", type: "string" }, { name: "game_id", type: "string" }, { name: "player_id", type: "string", ref: "player" }, { name: "round", type: "int32" }] },
    player: { fields: [{ name: "id", type: "string" }, { name: "name", type: "string" }] },
    stat: { fields: [
      { name: "id", type: "string" }, { name: "player_id", type: "string", ref: "player" }, { name: "games", type: "int32" },
      { name: "rate", type: "decimal", precision: 10, scale: 2 }, { name: "ref", type: "uuid" }, { name: "at", type: "timestamptz" },
    ] },
  },
  read: { player_game: "lazy", player: "lazy" },
  ...extra,
});
const world = () => ({
  player_game: [
    { id: "pg1", game_id: "g1", player_id: "p1", round: "3", done: "true", txid: "1" },
    { id: "pg2", game_id: "g1", player_id: "p2", round: "4", done: "false", txid: "1" },
    { id: "pg3", game_id: "g2", player_id: "p3", round: "3", done: "true", txid: "1" },
  ],
  player: [{ id: "p1", name: "Ana", txid: "1" }, { id: "p2", name: "Bia", txid: "1" }, { id: "p3", name: "Cris", txid: "1" }, { id: "p9", name: "Duda", txid: "1" }],
  stat: [
    { id: "s1", player_id: "p1", games: "2", rate: "1.50", ref: "0c000000-0000-4000-8000-0000000000aa", at: "2026-09-22 14:18:21.84623+00", txid: "1" },
    { id: "s2", player_id: "p2", games: "1", rate: "2", ref: "0c000000-0000-4000-8000-0000000000bb", at: "2026-09-23 09:00:00+00", txid: "1" },
  ],
});

for (const [table, id] of [["stat", "s1"], ["player", "p1"]]) {
  Deno.test({
    name: `a server-computed join refreshes after an external ${table} deletion`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      const fake = electric(rows, SCHEMA);
      await withBrowser({
        fetch: (input, init) => String(input).includes("/crud/stat?")
          ? Promise.resolve(Response.json(rows.stat.filter(row => rows.player.some(player => player.id === row.player_id))))
          : fake.fetcher(input, init),
      }, async createStore => {
        const cfg = config({ read: { stat: "lazy", player: "lazy", player_game: "lazy" } });
        cfg.schema.stat.durability = "live";
        cfg.schema.player.durability = "server";
        const store = createStore(fake.base, cfg);
        const opts = { select: "*,player!inner(name)" };
        const refreshes = [];
        let visible = [];
        const stop = store.subscribe("stat", () => {
          refreshes.push(store.query("stat", null, opts).then(value => { visible = value; }));
        }, opts);
        try {
          visible = await store.query("stat", null, opts);
          assert(visible.length === 2, "both server rows are initially visible");
          await until(() => refreshes.length > 0, "invalidation stream established");
          await tick(30);
          assert(["stat", "player"].every(name => globalThis.__mechaClient.collections[name].size === 0), "invalidation retains no rows");
          fake.remove(table, id, 20);
          await until(() => visible.length === 1, "external delete refreshes the server result");
          await Promise.all(refreshes);
          assert(visible[0].id === "s2", "the row removed by the server join is no longer rendered");
          assert(fake.subsets.length === 0, "server results do not load local query subsets");
        } finally {
          stop();
        }
      });
    },
  });
}

// A server-computed read re-runs when its own table changes in a row its
// filter could hold, and not for a write to any other row of that table: a
// backfill writing every team's matches otherwise re-reads one team's page
// on each batch. A row leaving the filter, a deleted row, a self-embed and a
// literal the client cannot state still wake it.
const serverRead = (name, setup, fn) =>
  Deno.test({
    name,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      const fake = electric(rows, SCHEMA);
      await withBrowser({
        fetch: (input, init) => String(input).includes("/crud/stat?")
          ? Promise.resolve(Response.json(rows.stat.filter(row => row.player_id === "p1")))
          : fake.fetcher(input, init),
      }, async createStore => {
        const cfg = config({ read: { stat: "lazy", player: "lazy", player_game: "lazy" } });
        cfg.schema.stat.durability = "live";
        cfg.schema.player.durability = "server";
        const opts = setup(cfg);
        const store = createStore(fake.base, cfg);
        const refreshes = [];
        const stop = store.subscribe("stat", () => {
          refreshes.push(store.query("stat", null, opts));
        }, opts);
        try {
          await store.query("stat", null, opts);
          await until(() => refreshes.length > 0, "invalidation stream established");
          await Promise.all(refreshes);
          await tick(30);
          const woke = async (change, expected, what) => {
            const before = refreshes.length;
            change();
            if (expected) await until(() => refreshes.length > before, what);
            else {
              await tick(100);
              assert(refreshes.length === before, `${what}: ${refreshes.length - before}`);
            }
            await Promise.all(refreshes);
          };
          await fn(fake, woke);
        } finally {
          stop();
        }
      });
    },
  });
const stat = (id, player_id, txid) =>
  ({ id, player_id, games: "1", rate: "1", ref: "0c000000-0000-4000-8000-0000000000cc", at: "2026-09-24 10:00:00+00", txid: String(txid) });

serverRead(
  "a server-computed read ignores its own table's changes outside its filter",
  () => ({ filter: "player_id=eq.p1", select: "*,player!inner(name)" }),
  async (fake, woke) => {
    await woke(() => fake.push("stat", stat("s3", "p2", 21), 21), false, "another player's stat does not re-read this one's");
    await woke(() => fake.push("stat", stat("s4", "p1", 22), 22), true, "this player's new stat re-reads the region");
    await woke(() => fake.update("stat", "s1", { player_id: "p2" }, 23), true, "a row leaving the filter re-reads the region");
    await woke(() => fake.remove("stat", "s4", 24), true, "a deleted row the filter held re-reads the region");
  },
);

for (const clause of ["rate=like.*1*", "games=gt.0", "at=eq.2026-09-24 10:00:00"]) {
  serverRead(
    `a server-computed conjunction retains its exact scope beside ${clause}`,
    () => ({ filter: `player_id=eq.p1&${clause}&offset=0&limit=40`, select: "*,player!inner(name)" }),
    async (fake, woke) => {
      await woke(() => fake.push("stat", stat("s3", "p2", 21), 21), false, "another player's backfill cannot enter this page");
      await woke(() => fake.push("stat", stat("s4", "p1", 22), 22), true, "a matching scope still asks Postgres to decide the remaining predicate");
      await woke(() => fake.update("stat", "s1", { player_id: "p2" }, 23), true, "a row leaving the scope must refresh");
      await woke(() => fake.remove("stat", "s4", 24), true, "deleting a row within the scope must refresh");
      await woke(() => fake.push("player", { id: "p3", name: "Other" }, 25), true, "embed dependencies retain conservative invalidation");
    },
  );
}

const scopeCases = [
  ["player_id=eq.p1", value => value === "p1"],
  ["player_id=neq.p1", value => value != null && value !== "p1"],
  ["player_id=is.null", value => value == null],
  ["player_id=not.is.null", value => value != null],
];
for (const [scope, matches] of scopeCases) {
  for (const residual of ["rate=like.*1*", "games=gt.0", "at=eq.2026-09-24 10:00:00", "or=(games.eq.1,games.eq.2)"]) {
    serverRead(
      `generated invalidation coverage: ${scope} AND ${residual}`,
      () => ({ filter: `${scope}&${residual}&offset=0&limit=40`, select: "*,player!inner(name)" }),
      async (fake, woke) => {
        let revision = 30;
        const domain = ["p1", "p2", null];
        const possible = value => residual.startsWith("or=") || matches(value);
        for (const before of domain) for (const after of domain) {
          const id = `generated-${revision}`;
          await woke(() => fake.push("stat", stat(id, before, ++revision), revision), possible(before), `insert ${before}`);
          await tick(30);
          await woke(() => fake.update("stat", id, { player_id: after }, ++revision), possible(before) || possible(after), `${before} → ${after}`);
          await tick(30);
          await woke(() => fake.remove("stat", id, ++revision), possible(after), `delete ${after}`);
          await tick(30);
        }
        await woke(() => fake.push("stat", { id: "partial", games: "1", txid: String(++revision) }, revision), true, "missing filtered column cannot exclude a row");
      },
    );
  }
}

serverRead(
  "a server-computed read whose own table is also its embed wakes for every change of it",
  (cfg) => {
    cfg.schema.stat.fields.push({ name: "parent_id", type: "string", ref: "stat" });
    return { filter: "player_id=eq.p1", select: "*,parent:parent_id(games)" };
  },
  async (fake, woke) => {
    await woke(() => fake.push("stat", stat("s3", "p2", 21), 21), true, "a row outside the filter can be an embedded parent");
  },
);

serverRead(
  "a server-computed read with a literal the client refuses wakes for every change",
  () => ({ filter: "at=eq.2026-09-24 10:00:00", select: "*,player!inner(name)" }),
  async (fake, woke) => {
    await woke(() => fake.push("stat", stat("s3", "p2", 21), 21), true, "Postgres may cast what the client refuses");
  },
);

// A guest's document carries the reads it was drawn from, one region's asked
// and another's not yet; a player renamed meanwhile wakes the first region,
// and the second, asked after, must read the rename rather than what the
// document was drawn from.
Deno.test({
  name: "a server read's invalidation drops the reads the document carries",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const rows = world();
    const fake = electric(rows, SCHEMA);
    const asked = [];
    const named = (player_id) => rows.stat.filter((row) => row.player_id === player_id)
      .map((row) => ({ ...row, player: { name: rows.player.find((p) => p.id === row.player_id).name } }));
    await withBrowser({
      fetch: (input, init) => {
        const url = new URL(String(input));
        if (url.pathname !== "/crud/stat") return fake.fetcher(input, init);
        asked.push(url.pathname + url.search);
        return Promise.resolve(Response.json(named(url.searchParams.get("player_id").slice(3))));
      },
    }, async (createStore) => {
      const cfg = config({ read: { stat: "lazy", player: "lazy", player_game: "lazy" } });
      cfg.schema.stat.durability = "live";
      cfg.schema.player.durability = "server";
      const first = { filter: "player_id=eq.p1", select: "*,player!inner(name)" };
      const second = { filter: "player_id=eq.p2", select: "*,player!inner(name)" };
      const probe = createStore(fake.base, cfg);
      await probe.query("stat", null, first);
      await probe.query("stat", null, second);
      const [firstKey, secondKey] = asked.splice(0);
      let inDocument = true;
      const textContent = JSON.stringify({ [firstKey]: JSON.stringify(named("p1")), [secondKey]: JSON.stringify(named("p2")) });
      const element = { textContent, remove: () => (inDocument = false) };
      globalThis.document.getElementById = (id) => id === "pronto-reads" && inDocument ? element : null;
      globalThis.location = new URL("http://localhost/jogador/p1");
      localStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1", guest: true } }));
      const store = createStore(fake.base, { ...cfg, mintedGuest: true });
      const refreshes = [];
      const stop = store.subscribe("stat", () => refreshes.push(store.query("stat", null, first)), first);
      try {
        await store.query("stat", null, first);
        assert(asked.length === 0, "the first region is answered from the document");
        await until(() => refreshes.length > 0, "invalidation stream established");
        await Promise.all(refreshes);
        await tick(30);
        const before = refreshes.length;
        fake.update("player", "p2", { name: "Bia Renomeada" }, 20);
        await until(() => refreshes.length > before, "the rename wakes the first region");
        await Promise.all(refreshes);
        const read = await store.query("stat", null, second);
        assert(read[0].player.name === "Bia Renomeada", `the second region reads the rename: ${read[0].player.name}`);
      } finally {
        stop();
        localStorage.removeItem("pronto-token");
        delete globalThis.location;
      }
    });
  },
});

for (const mode of ["eager", "lazy"]) {
  Deno.test({
    name: `a registered reverse embed stays server-computed with ${mode} collections`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      const fake = electric(rows, SCHEMA);
      await withBrowser({ fetch: (input, init) => {
        const url = new URL(String(input));
        if (url.pathname === "/crud/player") {
          assert(url.searchParams.get("id") === "eq.p1", "the server receives the region's predicate");
          return Promise.resolve(Response.json(rows.player.filter(p => p.id === "p1").map(p => ({
            ...p, player_game: rows.player_game.filter(g => g.player_id === p.id).map(g => ({ round: g.round })),
          }))));
        }
        return fake.fetcher(input, init);
      } }, async createStore => {
        const cfg = config({ read: { player: mode, player_game: mode, stat: mode } });
        cfg.schema.player.durability = "live";
        const store = createStore(fake.base, cfg);
        const opts = { filter: "id=eq.p1", select: "*,player_game(round)" };
        let visible = await store.query("player", null, opts);
        assert(Array.isArray(visible[0].player_game) && visible[0].player_game[0].round === "3", "reverse embeds preserve cardinality and values");
        const refreshes = [];
        const stop = store.subscribe("player", () => {
          refreshes.push(store.query("player", null, opts).then(value => { visible = value; }));
        }, opts);
        try {
          await until(() => refreshes.length > 0, "dependency invalidation established");
          await Promise.all(refreshes);
          fake.remove("player_game", "pg1", 20);
          await until(() => visible[0].player_game.length === 0, "child deletion refreshes the reverse embed");
          await Promise.all(refreshes);
          assert(fake.subsets.length === 0, "a reverse join loads no local subsets");
          assert(["player", "player_game"].every(t => globalThis.__mechaClient.collections[t].size === 0), "invalidation retains no snapshots");
        } finally {
          stop();
        }
      });
    },
  });
}

/** A test of the store over an Electric serving world(), handed both. */
const lazy = (name, fn, options = {}) =>
  Deno.test({
    name,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const fake = electric(options.server ?? world(), options.electricSchema ?? SCHEMA);
      const online = Object.getOwnPropertyDescriptor(navigator, "onLine");
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
      try {
        await withBrowser({ fetch: options.fetcher?.(fake) ?? fake.fetcher }, (createStore) => fn({ fake, store: createStore(fake.base, options.config ?? config()) }));
      } finally {
        if (online) Object.defineProperty(navigator, "onLine", online);
        else delete navigator.onLine;
      }
    },
  });

lazy("a lazy view answers only once its subset and its join's are in, and wakes on whole rows", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1", select: "*,player(name)" };
  const wakes = [];
  const view = () => [...globalThis.__prontoViews.values()][0].view;
  const releasePlayerGame = fake.hold("player_game");
  const releasePlayer = fake.hold("player");
  const stop = store.subscribe("player_game", (changes) => {
    wakes.push(view().toArray.map((r) => ({ id: r.id, player: r.player?.name ?? null })));
  }, opts);
  let answered = null;
  const read = store.query("player_game", null, opts).then((rows) => (answered = rows));
  await until(() => fake.subsets.some((s) => s.table === "player_game"), "asked for the view's subset");
  releasePlayerGame();
  await until(() => fake.subsets.some((s) => s.table === "player"), "asked for the join's rows");
  await tick(30);
  // Regression: toArrayWhenReady answers once the view holds any row, and
  // here it holds two whose players have not arrived, so the first read
  // rendered a list of games with blank players as if it were the whole.
  assert(view().size > 0, "the view holds the subset's rows while the join loads");
  let reread = null;
  const second = store.query("player_game", null, opts).then((rows) => (reread = rows));
  await tick(30);
  assert(answered === null && reread === null, "neither read answered before the join's rows");
  assert(wakes.length === 0, `no wake while the join loads, got ${JSON.stringify(wakes)}`);
  releasePlayer();
  await read;
  await second;
  assert(
    JSON.stringify(answered.map((r) => [r.id, r.player?.name]).sort()) === JSON.stringify([["pg1", "Ana"], ["pg2", "Bia"]]),
    `the read is the subset, joined: ${JSON.stringify(answered)}`,
  );

  // A row arriving on the live stream whose player no subset loaded: the
  // join fetches it, and the region hears of the row once it has.
  const releaseLate = fake.hold("player");
  wakes.length = 0;
  fake.push("player_game", { id: "pg4", game_id: "g1", player_id: "p9", round: "5", txid: "2" }, 2);
  await until(() => fake.subsets.some((s) => s.table === "player" && s.params["1"]?.includes("p9")), "fetched the late row's player");
  await tick(30);
  assert(wakes.length === 0, `the late row woke nobody before its player arrived: ${JSON.stringify(wakes)}`);
  releaseLate();
  await until(() => wakes.length > 0, "woke on the late row");
  for (const rows of wakes) {
    for (const r of rows) assert(r.player !== null, `a wake bound a row with a blank player: ${JSON.stringify(rows)}`);
  }
  stop();
});

const goalWorld = () => {
  const rows = world();
  rows.player = [
    { id: 1, name: "Ana", txid: "1" }, { id: 2, name: "Bia", txid: "1" },
    { id: 3, name: "Cris", txid: "1" }, { id: 9, name: "Duda", txid: "1" },
    { id: 99, name: "Unused", txid: "1" },
  ];
  rows.goal = [
    { id: "goal1", game_id: "match", player_id: 1, minute: "12", txid: "1" },
    { id: "goal2", game_id: "match", player_id: 2, minute: "31", txid: "1" },
    { id: "goal3", game_id: "match", player_id: 3, minute: "45", txid: "1" },
    { id: "goal4", game_id: "match", player_id: 9, minute: "90", txid: "1" },
  ];
  return rows;
};
const goalSchema = {
  ...SCHEMA,
  player: { id: { type: "int4" }, name: { type: "text" }, txid: { type: "int8" } },
  goal: { id: { type: "text" }, game_id: { type: "text" }, player_id: { type: "int4" }, minute: { type: "int4" }, txid: { type: "int8" } },
};
const baseGoalConfig = config();
const goalConfig = config({
  tables: ["goal", "player"],
  schema: {
    ...baseGoalConfig.schema,
    player: { fields: [{ name: "id", type: "int32" }, { name: "name", type: "string" }] },
    goal: { fields: [
      { name: "id", type: "string" }, { name: "game_id", type: "string" },
      { name: "player_id", type: "int32", ref: "player" }, { name: "minute", type: "int32" },
    ] },
  },
  read: { goal: "lazy", player: "lazy" },
});

lazy("join and order indexes on one key retain their distinct types", async ({ store }) => {
  await store.query("goal", "minute.asc", { filter: "game_id=eq.match", select: "*,player(name)" });
  await store.query("player", "id.asc", { filter: "id=eq.1&limit=1" });
  const indexes = [...globalThis.__mechaClient.collections.player.indexes.values()];
  assert(indexes.some(index => index instanceof BasicIndex), "the join key has its equality index");
  assert(indexes.some(index => index instanceof BTreeIndex), `the same key also has its ordered index: ${JSON.stringify(indexes.map(index => ({ id: index.id, type: index.constructor.name })))}`);
}, { server: goalWorld(), electricSchema: goalSchema, config: goalConfig });

lazy("a joined player index is recreated after on-demand collection cleanup", async ({ fake, store }) => {
  const readGoals = (opts = {}) => store.query("goal", "minute.asc", { filter: "game_id=eq.match", select: "*,player(name)", ...opts });
  const expected = [["goal1", "Ana"], ["goal2", "Bia"], ["goal3", "Cris"], ["goal4", "Duda"]];
  const checkRows = (rows, message) => {
    const actual = rows.map(row => [row.id, row.player?.name]).sort(([a], [b]) => a.localeCompare(b));
    assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)}`);
  };
  const checkPlayerSubsets = (subsets, message) => {
    const expectedIDs = ["1", "2", "3", "9"];
    assert(subsets.length > 0, `${message}: no player subset was requested`);
    for (const subset of subsets) {
      assert(subset.where.includes("ANY"), `${message}: player demand was not keyed: ${JSON.stringify(subset)}`);
      const ids = subset.params["1"].replace(/[{}\"]/g, "").split(",").sort();
      assert(JSON.stringify(ids) === JSON.stringify(expectedIDs), `${message}: requested ${JSON.stringify(ids)}`);
      assert(subset.where.trim() !== "true = true", `${message}: demanded every player`);
    }
  };
  const first = await readGoals();
  checkRows(first, "the first read joins the four goal scorers");
  const initialPlayerSubsets = fake.subsets.filter(subset => subset.table === "player");
  checkPlayerSubsets(initialPlayerSubsets, "the first read asks only for its four referenced players");
  await tick(5200);
  assert(globalThis.__mechaClient.collections.player.getIndexMetadata().length === 0, "collection garbage collection removed the join index");

  const second = await readGoals({ current: true });
  checkRows(second, "the repeated read still joins the four goal scorers");
  const repeatedPlayerSubsets = fake.subsets.filter(subset => subset.table === "player").slice(initialPlayerSubsets.length);
  checkPlayerSubsets(repeatedPlayerSubsets, "the repeated read stays scoped to referenced IDs");
}, { server: goalWorld(), electricSchema: goalSchema, config: goalConfig });

const trips = [];
lazy("a first read waits for its subset instead of racing a REST snapshot", async ({ fake, store }) => {
  const release = fake.hold("player_game");
  const opts = { filter: "game_id=eq.g1" };
  const stop = store.subscribe("player_game", () => {}, opts);
  let answered = false;
  const reading = store.query("player_game", null, opts).then(rows => { answered = true; return rows; });
  await until(() => fake.subsets.some(s => s.table === "player_game"), "the subset was requested");
  await tick(5);
  assert(!answered, "an uncached read must wait for the requested subset");
  assert(trips.length === 0, `no competing REST snapshot, got ${trips.length}`);
  release();
  const rows = await reading;
  assert(JSON.stringify(rows.map(r => r.id).sort()) === JSON.stringify(["pg1", "pg2"]), "the subset's rows");
  assert((await store.query("player_game", null, { ...opts, current: true })).length === 2, "the settled view serves current reads");
  stop();
}, {
  fetcher: (fake) => (input, init) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/crud/player_game") || (init?.method && init.method !== "GET")) return fake.fetcher(input, init);
    trips.push(url.search);
    return Promise.resolve(Response.json(world().player_game.filter(r => r.game_id === "g1")));
  },
});

const rereads = [];
lazy("concurrent uncached reads share the subset and release it after settlement", async ({ fake, store }) => {
  const release = fake.hold("player_game");
  const opts = { filter: "game_id=eq.g1", current: true };
  const readings = Array.from({ length: 4 }, () => store.query("player_game", null, opts));
  await until(() => fake.subsets.some(s => s.table === "player_game"), "the subset was requested");
  await tick(5);
  assert(rereads.length === 0, `no competing REST snapshot, got ${rereads.length}`);
  assert(fake.subsets.filter(s => s.table === "player_game").length === 1, "one subset for concurrent readers");
  const [view] = [...globalThis.__prontoViews.values()];
  assert(view !== undefined && !view.complete(), "the pending reads hold their view");
  release();
  for (const rows of await Promise.all(readings)) assert(rows.length === 2, "every reader receives the subset");
  await until(() => globalThis.__prontoViews.size === 0, "the completed reads let go of their view");
}, {
  fetcher: (fake) => (input, init) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/crud/player_game") || (init?.method && init.method !== "GET")) return fake.fetcher(input, init);
    rereads.push(url.search);
    return Promise.resolve(Response.json(world().player_game.filter(r => r.game_id === "g1")));
  },
});

lazy("membership reads use a maintained subset and follow live changes", async ({ fake, store }) => {
  const opts = { filter: 'game_id=in.("g1","g2")' };
  const stop = store.subscribe("player_game", () => {}, opts);
  try {
    const rows = await store.query("player_game", null, opts);
    assert(rows.length === 3, "both games are present");
    assert(fake.subsets.some(s => s.table === "player_game" && s.where.includes("ANY")), "membership reaches Electric");
    fake.push("player_game", { id: "pg4", game_id: "g2", player_id: "p1", round: "5", txid: "20" }, 20);
    await until(() => [...globalThis.__prontoViews.values()].some(e => e.view.toArray.length === 4), "a matching live row joins the view");
    assert((await store.query("player_game", null, opts)).length === 4, "the live query exposes the inserted member");
  } finally { stop(); }
});

lazy("prefetch and an active read share acquisition without waiting for their own seed", async ({ fake, store }) => {
  const release = fake.hold("player_game");
  const opts = { filter: "game_id=eq.g1" };
  const ahead = store.readAhead("player_game", null, opts, "http://localhost/deck");
  store.waitSeed(ahead);
  const stop = store.subscribe("player_game", () => {}, opts);
  const reading = store.query("player_game", null, opts);
  try {
    await until(() => fake.subsets.some(s => s.table === "player_game"), "prefetch starts the subset despite pending seed");
    release();
    await ahead;
    const acquired = fake.subsets.length;
    const rows = await reading;

    assert(rows.length === 2, "the reader receives both rows");
    assert(fake.subsets.length === acquired, "the waiting reader adds no acquisition after prefetch settles");
    assert(globalThis.__prontoViews.size === 1, "prefetch and the screen use the same maintained view");
  } finally { release(); stop(); }
}, {
  fetcher: fake => (input, init) => {
    if (new URL(String(input)).pathname.startsWith("/crud/") && (!init?.method || init.method === "GET")) throw Error("prefetch must not use REST");
    return fake.fetcher(input, init);
  },
});

lazy("an adopted SSR answer hands revalidation to the live view without REST", async ({ fake, store }) => {
  const previousLocation = globalThis.location;
  const previousToken = sessionStorage.getItem("pronto-token");
  globalThis.location = new URL("http://localhost/deck");
  sessionStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1", guest: true } }));
  const opts = { filter: "game_id=eq.g1" };
  const release = fake.hold("player_game");
  const stop = store.subscribe("player_game", () => {}, opts);
  try {
    store.seedReads(new Map([["/crud/player_game?select=*&game_id=eq.g1", JSON.stringify([{ id: "old", game_id: "g1" }])]]), { at: globalThis.location.href });
    assert((await store.query("player_game", null, opts))[0].id === "old", "SSR remains immediate while sync is held");
    assert((await store.query("player_game", null, opts))[0].id === "old", "a repeated render retains SSR without REST revalidation");
    release();
    const rows = await store.query("player_game", null, { ...opts, current: true });
    assert(rows.length === 2 && rows.every(r => r.id !== "old"), "settled sync replaces the stale snapshot");
  } finally {
    release(); stop(); globalThis.location = previousLocation;
    if (previousToken === null) sessionStorage.removeItem("pronto-token");
    else sessionStorage.setItem("pronto-token", previousToken);
  }
}, {
  config: { ...config(), mintedGuest: true },
  fetcher: fake => (input, init) => {
    if (new URL(String(input)).pathname.startsWith("/crud/") && (!init?.method || init.method === "GET")) throw Error("live SSR adoption must not revalidate through REST");
    return fake.fetcher(input, init);
  },
});

const perRow = [];
lazy("a read stamped per row leaves its load to the batched subset", async ({ store }) => {
  // A home screen's deck covers are a read per deck, and a trip each sent two hundred requests
  // where the store's subset loads batch them into one.
  const opts = { filter: "game_id=eq.g1", perRow: true };
  const stop = store.subscribe("player_game", () => {}, opts);
  assert((await store.query("player_game", null, opts)).length === 2, "the view answered");
  assert(perRow.length === 0, `no trip, got ${perRow.length}`);
  stop();
}, {
  fetcher: (fake) => (input, init) => {
    if (/\/crud\/player_game\?/.test(String(input)) && (!init?.method || init.method === "GET")) perRow.push(String(input));
    return fake.fetcher(input, init);
  },
});

lazy("a per-row list fills in behind the screen, and is woken when its load ends", async ({ fake, store }) => {
  // A reader waited on every row's read to see any of the screen: a deck's thumbnails held the whole page.
  const release = fake.hold("player_game");
  const opts = { filter: "game_id=eq.g1", perRow: true, fillsIn: true };
  let woke = false;
  const stop = store.subscribe("player_game", () => { woke = true; }, opts);
  assert((await store.query("player_game", null, opts)).length === 0, "nothing yet, without waiting");
  assert(!woke, "not woken while loading");
  release();
  await until(() => woke, "the load's end woke the reader");
  assert((await store.query("player_game", null, opts)).length === 2, "and it fills in");
  stop();
});

lazy("a stalled trip leaves a lazy read to its view", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1" };
  const stop = store.subscribe("player_game", () => {}, opts);
  const rows = await store.query("player_game", null, opts);
  assert(rows.length === 2, `the view answered: ${JSON.stringify(rows)}`);
  assert(fake.subsets.length > 0, "from its subset");
  stop();
}, {
  fetcher: (fake) => (input, init) =>
    /\/crud\/player_game\?/.test(String(input)) && (!init?.method || init.method === "GET") ? new Promise(() => {}) : fake.fetcher(input, init),
});

lazy("a typed column's equality is one literal of its type, and no `or`", async ({ fake, store }) => {
  const opts = { filter: "round=eq.3" };
  const stop = store.subscribe("player_game", () => {}, opts);
  const rows = await store.query("player_game", null, opts);
  const [subset] = fake.subsets;
  assert(subset.where === `"round" = $1` && JSON.stringify(subset.params) === `{"1":"3"}`, `the subset is ${JSON.stringify(subset)}`);
  assert(JSON.stringify(rows.map((r) => r.id).sort()) === JSON.stringify(["pg1", "pg3"]), `matched ${JSON.stringify(rows)}`);
  stop();
});

lazy("a read whose order is only positional joins the view its subscription opened", async ({ fake, store }) => {
  const stop = store.subscribe("player_game", () => {}, { filter: "game_id=eq.g1", order: "round.desc" });
  // Regression: read() looked the view up by opts.order alone, so a read
  // passing its order only as the positional argument missed the view and,
  // on a table read lazily, was refused as a whole read.
  const rows = await store.query("player_game", "round.desc", { filter: "game_id=eq.g1" });
  assert(JSON.stringify(rows.map((r) => r.id)) === `["pg2","pg1"]`, `the read is the view, ordered: ${JSON.stringify(rows)}`);
  stop();
});

for (const [kind, opts, indexedTable, column] of [
  ["joined", { filter: "game_id=eq.g1", select: "*,player(name)" }, "player", "id"],
  ["capped", { filter: "game_id=eq.g1&limit=1", order: "round.desc" }, "player_game", "round"],
]) {
  lazy(`a ${kind} demand stays bounded after its source collection is cleaned up`, async ({ fake, store }) => {
    let stop = store.subscribe("player_game", () => {}, opts);
    const first = await store.query("player_game", null, opts);
    const collections = globalThis.__mechaClient.collections;
    assert(collections[indexedTable].indexes.size === 1, "the first read installs its index");
    stop();
    // A renderer's last document can release every source reader. Its next
    // request reuses the collection after idle GC has discarded the indexes.
    await Promise.all([collections.player_game.cleanup(), collections.player.cleanup()]);
    assert(collections[indexedTable].indexes.size === 0, "source cleanup discarded the index");
    const warnings = [];
    const savedConsole = globalThis.console;
    globalThis.console = { ...savedConsole, warn: (...args) => warnings.push(args.join(" ")) };
    const before = fake.subsets.length;
    try {
      stop = store.subscribe("player_game", () => {}, opts);
      assert(collections[indexedTable].indexes.size === 1, `${column} index is recreated before the next query compiles`);
      const again = await store.query("player_game", null, opts);
      assert(JSON.stringify(again) === JSON.stringify(first), "the revisited query returns the same bounded rows");
      // The revisit answers what the view last held while its subset loads.
      await until(() => fake.subsets.slice(before).some(s => s.table === "player_game" && s.where === '"game_id" = $1'), "the revisit requests the game's subset");
      if (kind === "joined") await until(() => collections.player.size > 0, "the revisit loads the game's players");
      const subsets = fake.subsets.slice(before);
      assert(subsets.every(s => s.table === "player_game" ? (s.where === '"game_id" = $1' || (kind === "capped" && s.where === '"game_id" = $1 AND "round" = $2')) && s.params["1"] === "g1" : s.where === '"id" = ANY($1)'), `every reopened source requests only matching rows: ${JSON.stringify(subsets)}`);
      assert(collections.player_game.size === 2, "the unrelated game's row stays unloaded");
      if (kind === "joined") assert(collections.player.size === 2, "unrelated players stay unloaded");
      assert(warnings.length === 0, `no index fallback: ${warnings.join("; ")}`);
    } finally {
      stop();
      globalThis.console = savedConsole;
    }
  });
}

lazy("a literal its column cannot hold is a view of no rows, which Electric can state", async ({ fake, store }) => {
  // What a probe nested under a row with a null foreign key asks for: the
  // placeholder interpolates to the empty string. Regression: sent as the
  // literal, Electric refused to cast it ("invalid syntax for type uuid")
  // and every such probe on golaberto's catalogue failed instead of
  // showing its note.
  const opts = { filter: "round=eq." };
  const stop = store.subscribe("player_game", () => {}, opts);
  const rows = await store.query("player_game", null, opts);
  const [subset] = fake.subsets;
  assert(subset.where === `"id" IS NULL` && Object.keys(subset.params).length === 0, `the subset is ${JSON.stringify(subset)}`);
  assert(rows.length === 0, `matched ${JSON.stringify(rows)}`);
  stop();
});

Deno.test({
  name: "folds and validations cannot treat a partial collection as complete",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fake = electric(world(), SCHEMA);
    const fold = { fold: true, from: "player_game", to: "stat", key: "player_id", projects: "games", retracted: "retracted_at", watermark: "w", pair: { table: "player", total: "t", counted: "c" } };
    const validation = `({ context, event }) => context.rows.player_game.length >= 0;\n`;
    const fetch = (input, init) =>
      String(input).endsWith("/app/v.js") ? Promise.resolve(new Response(validation)) : fake.fetcher(input, init);
    await withBrowser({ fetch }, async (createStore) => {
      const store = createStore(fake.base, config({
        uniques: { player_game: [["game_id", "player_id"]] },
        pipelines: [fold],
        validations: { stat: { "counted": { src: "v.js", on: ["insert", "update"], order: {insert: [0, 0], update: [0, 0]}, edges: [{ table: "player_game", key: "player_id", from: "player_id" }] } } },
      }));
      const refused = async (site, run) => {
        try {
          await run();
        } catch (err) {
          assert(err instanceof ProgramError, `${site}: ${err}`);
          assert(/reads lazily/.test(err.message), `${site}: ${err.message}`);
          return;
        }
        throw new Error(`smoke failed: ${site} read a lazy table whole`);
      };
      await refused("a fold projection", () => store.query("stat", null, {}));
      await refused("a validation's edge", () => store.add("stat", [{ id: "s2", player_id: "p2", games: 1 }]));
    });
  },
});

Deno.test({
  name: "offset paging uses the server even when its other predicates can run locally",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fake = electric(world(), SCHEMA);
    const requests = [];
    await withBrowser({ fetch: (input, init) => {
      if (String(input).includes("/crud/player_game?")) {
        requests.push(new URL(input));
        return Promise.resolve(Response.json([{ id: "server-only" }]));
      }
      return fake.fetcher(input, init);
    } }, async createStore => {
      const store = createStore(fake.base, config());
      for (const filter of ["round=eq.3&offset=1&limit=1", "done=is.true&offset=1&limit=1", "player_id=like.p*&offset=1&limit=1"]) {
        const rows = await store.query("player_game", "id.asc", { filter });
        assert(rows[0].id === "server-only", "the server applied the page boundary");
        assert(requests.at(-1).searchParams.get("offset") === "1", "the offset reached the server");
      }
      assert(fake.subsets.length === 0, "paging required no local snapshot");
    });
  },
});

Deno.test({
  name: "an unordered cap reads the complete base and embedded collections",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fake = electric(world(), SCHEMA);
    await withBrowser({ fetch: fake.fetcher }, async createStore => {
      const store = createStore(fake.base, config({ read: {} }));
      const rows = await store.query("player_game", null, { filter: "game_id=eq.g1&limit=1", select: "*,player(name)" });
      assert(rows.length === 1 && rows[0].player.name === "Ana", "the cap keeps the joined row");
      assert(fake.subsets.length === 0, "both collections are eager");
    });
  },
});

for (const operation of ["write", "upsert", "delete"]) {
  lazy(
    `an opaque ${operation} waits for complete demand before touching an unseen row`,
    async ({ fake, store }) => {
      const opts = { filter: "game_id=eq.g1" };
      const stop = store.subscribe("player_game", () => {}, opts);
      await store.query("player_game", null, opts);
      const collection = globalThis.__mechaClient.collections.player_game;
      assert(!collection.has("pg3"), "the first screen loaded only its subset");
      const release = fake.hold("player_game");
      let done = false;
      const mutate = () =>
        operation === "write"
          ? store.write("player_game", [{ key: "pg3", row: { round: 9 } }])
          : operation === "upsert"
          ? store.upsertBy("player_game", { id: "pg3", round: 9 })
          : store.dropWhere("player_game", "game_id=eq.g2");
      const pending = mutate().then(() => {
        done = true;
      });
      await until(
        () => fake.subsets.some((s) => s.where.includes("IS NOT NULL")),
        "requested complete mutation demand",
      );
      await tick(30);
      assert(
        !done && !collection.has("pg3"),
        "the operation waits for the missing rows",
      );
      release();
      await pending;
      assert(
        operation === "delete" ? !collection.has("pg3") : collection.get("pg3").round === 9,
        `the unseen row was mutated: ${JSON.stringify(collection.get("pg3"))}`,
      );
      const before = fake.subsets.length;
      await mutate();
      assert(
        fake.subsets.length === before,
        "repeated mutations reuse complete demand",
      );
      stop();
    },
  );
}

lazy(
  "mutation demand survives a screen releasing its shared view",
  async ({ fake, store }) => {
    const opts = { filter: "id=not.is.null" };
    const stop = store.subscribe("player_game", () => {}, opts);
    await store.query("player_game", null, opts);
    await store.write("player_game", [{ key: "pg3", row: { round: 9 } }]);
    stop();
    // TanStack collects a view five seconds after its last real subscriber.
    await tick(5200);
    fake.push("player_game", {
      id: "pg4",
      game_id: "g2",
      player_id: "p9",
      round: "7",
      txid: "20",
    }, 20);
    const collection = globalThis.__mechaClient.collections.player_game;
    await until(
      () => collection.has("pg4"),
      "the retained demand received a later row",
    );
    await store.dropWhere("player_game", "id=eq.pg4");
    assert(collection.has("pg3") && !collection.has("pg4"), "the later row is available to a subsequent mutation");
  },
);

lazy(
  "concurrent mutations share complete demand and wait through a transport failure",
  async ({ fake, store }) => {
    fake.fail("player_game", [401, { error: "invalid shape token" }]);
    await Promise.all([
      store.write("player_game", [{ key: "pg1", row: { round: 8 } }]),
      store.write("player_game", [{ key: "pg3", row: { round: 9 } }]),
    ]);
    assert(
      globalThis.__prontoViews.size === 1 && fake.subsets.length >= 2,
      "both writes share the retained view across its retry",
    );
    const collection = globalThis.__mechaClient.collections.player_game;
    assert(
      collection.get("pg1").round === 8 && collection.get("pg3").round === 9,
      "both writes landed",
    );
  },
);

lazy(
  "a refused mutation subset leaves the collection untouched",
  async ({ fake, store }) => {
    fake.fail("player_game", [400, REFUSED_BY_ELECTRIC]);
    const error = await store.write("player_game", [{
      key: "pg1",
      row: { round: 9 },
    }]).then(() => null, (err) => err);
    assert(
      error instanceof ProgramError,
      `the subset refusal reaches the caller: ${error}`,
    );
    assert(
      !globalThis.__mechaClient.collections.player_game.has("pg1"),
      "no optimistic mutation preceded the refused read",
    );
  },
);

lazy("a write by key loads the row no view loaded, and a row that does not exist is the collection's own refusal", async ({ fake, store }) => {
  // Regression: the key a form or an effect carries need not be a row any
  // view on the screen loaded (a pick from a server-computed list), and
  // TanStack refuses to update a key it does not hold. Resolving is the
  // write accepted.
  await store.patch("player_game", [{ key: "pg3", changes: { round: 9 } }]);
  const [subset] = fake.subsets;
  assert(subset.where === `"id" = $1` && subset.params["1"] === "pg3", `the row was loaded by its key: ${JSON.stringify(subset)}`);
  assert(globalThis.__mechaClient.collections.player_game.has("pg3"), "the row the write named is held");
  assert(globalThis.__prontoViews.size === 0, "the view the write held is released");
  let refusal;
  try {
    await store.patch("player_game", [{ key: "nope", changes: { round: 9 } }]);
  } catch (err) {
    refusal = err;
  }
  assert(refusal?.name === "CollectionOperationError" && refusal?.message.includes('key="nope"'), `patch of a missing key: ${refusal}`);
});

lazy("a read waiting on a view its region released settles, and the region's next subscription reads afresh", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1" };
  const release = fake.hold("player_game");
  const stop = store.subscribe("player_game", () => {}, opts);
  let answer = "pending";
  store.query("player_game", null, opts).then((rows) => (answer = rows), (err) => (answer = err));
  await until(() => fake.subsets.length > 0, "asked for the view's subset");
  // Regression: a Back press mid-load released the view's last
  // reference, cleaned it up, and the read waiting on it never settled;
  // the region awaiting it held its refresh, and every parent's, so the
  // held screen never repainted again.
  stop();
  release();
  await until(() => answer !== "pending", "settled the read of a released view");
  assert(Array.isArray(answer) && JSON.stringify(answer.map((r) => r.id).sort()) === `["pg1","pg2"]`, `the read: ${answer}`);
  assert(globalThis.__prontoViews.size === 0, "the view went with its last reader");
  const again = store.subscribe("player_game", () => {}, opts);
  const rows = await store.query("player_game", null, opts);
  assert(JSON.stringify(rows.map((r) => r.id).sort()) === `["pg1","pg2"]`, `the next read: ${JSON.stringify(rows)}`);
  again();
});

// Electric's and the gate's refusals of a subset, as they answer them.
const REFUSED_BY_ELECTRIC = { message: "Invalid request", errors: { subset: { where: ["At location 0: unknown reference nope"] } } };
const REFUSED_BY_GATE = { message: "Invalid request", errors: { subset: { where: ["subset__where is not a predicate a subset may state"] } } };

lazy("public reload preserves query identity and live subscriptions", async ({ fake, store }) => {
  fake.fail("player_game", [401, { error: "invalid shape token" }]);
  const opts = { filter: "game_id=eq.g1" };
  const wakes = [];
  const stop = store.subscribe("player_game", () => {
    wakes.push([...globalThis.__prontoViews.values()][0].view.toArray.map(row => row.id));
  }, opts);
  const entry = [...globalThis.__prontoViews.values()][0];
  const original = entry.view;
  try {
    await store.query("player_game", null, opts);
    assert(entry.view === original, "retry preserves query identity");
    await until(() => wakes.length > 0, "the original observer saw the recovered snapshot");
    fake.push("player_game", { id: "pg4", game_id: "g1", player_id: "p1", round: "5", txid: "20" }, 20);
    await until(() => wakes.some(ids => ids.includes("pg4")), "the original observer still receives live changes");
  } finally { stop(); }
  assert(globalThis.__prontoViews.size === 0, "the query releases with its last observer");
});

lazy("public reload stops when a retry becomes a refused predicate", async ({ fake, store }) => {
  fake.fail("player_game", [403, { error: "where not authorized" }], [400, REFUSED_BY_ELECTRIC]);
  const opts = { filter: "game_id=eq.g1" };
  const stop = store.subscribe("player_game", () => {}, opts);
  try {
    const result = await store.query("player_game", null, opts).then(() => null, error => error);
    assert(result instanceof ProgramError, `the reload reports the current refusal: ${result}`);
    assert(fake.subsets.length === 2, "the permanent refusal is not retried");
  } finally { stop(); }
});

lazy("public reload holds joined observers and current reads until recovery settles", async ({ fake, store }) => {
  const previousLocation = globalThis.location;
  const previousToken = sessionStorage.getItem("pronto-token");
  globalThis.location = new URL("http://localhost/reload");
  sessionStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1", guest: true } }));
  const opts = { filter: "game_id=eq.g1", select: "*,player(name)" };
  const seen = [];
  const stop = store.subscribe("player_game", () => {
    seen.push([...globalThis.__prontoViews.values()][0].view.toArray.map(row => row.player?.name));
  }, opts);
  let release = () => {};
  try {
    await store.query("player_game", null, opts);
    await until(() => seen.length > 0, "the initial joined snapshot was delivered");
    store.seedReads(new Map([["/crud/player?select=*&id=eq.p9", JSON.stringify([{ id: "p9", name: "stale SSR" }])]]), { at: globalThis.location.href });
    fake.fail("player", [403, { error: "where not authorized" }]);
    fake.push("player_game", { id: "pg4", game_id: "g1", player_id: "p9", round: "5", txid: "20" }, 20);
    const entry = [...globalThis.__prontoViews.values()][0];
    await until(() => entry.failure, "the joined load failed");
    release = fake.hold("player");
    const before = seen.length;
    await until(() => entry.reloading, "public reload began");
    assert(!entry.complete(), "retained ready status is not settled recovery");
    let answered = false;
    const read = store.query("player_game", null, { ...opts, current: true, perRow: true }).then(rows => { answered = true; return rows; });
    await tick(30);
    assert(!answered && seen.length === before, "no current answer or observer wake while the join reloads");
    release();
    const rows = await read;
    assert(rows.find(row => row.id === "pg4")?.player.name === "Duda", "the current answer includes the recovered join");
    await until(() => seen.some(names => names.includes("Duda")), "the original observer wakes after recovery");
    assert(seen.every(names => names.every(Boolean)), "no partial joined snapshot was published");
    const other = await store.query("player", null, { filter: "id=eq.p9" });
    assert(other[0].name === "Duda", "recovery invalidates the other carried SSR read");
  } finally {
    release(); stop();
    globalThis.location = previousLocation;
    if (previousToken === null) sessionStorage.removeItem("pronto-token");
    else sessionStorage.setItem("pronto-token", previousToken);
  }
}, { config: config({ mintedGuest: true }) });

lazy("public reload cannot retry after the last observer leaves", async ({ fake, store }) => {
  fake.fail("player_game", [403, { error: "where not authorized" }]);
  const stop = store.subscribe("player_game", () => {}, { filter: "game_id=eq.g1" });
  await until(() => [...globalThis.__prontoViews.values()][0]?.failure, "the initial failure was observed");
  const release = fake.hold("player_game");
  const entry = [...globalThis.__prontoViews.values()][0];
  try {
    await until(() => fake.subsets.length === 2, "the reload requested its subset");
    assert(entry.reloading, "the reload is pending");
    fake.fail("player_game", [403, { error: "where not authorized" }]);
    stop();
  } finally { release(); }
  await until(() => !entry.reloading, "the released reload settled");
  assert(entry.retrying === undefined && globalThis.__prontoViews.size === 0, "retired work schedules no retry");
});

lazy("a ready join retries a later missing row and exhausts its bounded budget", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1", select: "*,player(name)" };
  const stop = store.subscribe("player_game", () => {}, opts);
  try {
    await store.query("player_game", null, opts);
    const before = fake.subsets.filter(s => s.table === "player").length;
    fake.fail("player", ...Array(7).fill([403, { error: "where not authorized" }]));
    fake.push("player_game", { id: "pg4", game_id: "g1", player_id: "p9", round: "5", txid: "20" }, 20);
    await until(() => [...globalThis.__prontoViews.values()][0].failure, "the ready join observed a later failure");
    const failed = await Promise.race([
      store.query("player_game", null, { ...opts, current: true }).then(() => null, error => error),
      tick(12000).then(() => "still waiting"),
    ]);
    assert(failed instanceof Error && /failed 7 times/.test(failed.message), `the later failure exhausts its budget: ${failed}`);
    assert(fake.subsets.filter(s => s.table === "player").length === before + 7, "exactly six retries followed the later failure");
  } finally { stop(); }
});

lazy("a subset that failed in transit is asked again while the read waits, and only a refusal of the subset itself is a program error", async ({ fake, store }) => {
  const ids = (rows) => JSON.stringify(rows.map((r) => r.id).sort());
  const failure = (p) => p.then(() => null, (err) => err);
  const asked = (filter) => fake.subsets.filter((s) => s.table === "player_game" && s.params["1"] === filter).length;
  // Regression: a transport failure rejected the region's first read, the
  // screen went to network-error and re-read on its own backoff (2s, 4s,
  // 8s), and two misses outlasted a reader's patience: /chances opens
  // some forty subsets, and one CI run of test-chances-live never saw it
  // populated. A token Electric's gate no longer takes (401), one minted
  // for a where the stream has since moved off (403), and a 409 loop the
  // client gave up on (its 502) are each answered on a retry.
  // What a view's load asks with nothing failing, which each failure
  // below adds one request to.
  const g2 = { filter: "game_id=eq.g2" };
  const stopG2 = store.subscribe("player_game", () => {}, g2);
  assert(ids(await store.query("player_game", null, g2)) === `["pg3"]`, "a view of the table loads");
  const clean = asked("g2");
  const g1 = { filter: "game_id=eq.g1" };
  const stopG1 = store.subscribe("player_game", () => {}, g1);
  const refetch = [409, [{ headers: { control: "must-refetch" } }]];
  fake.fail("player_game", [401, { error: "invalid shape token" }], [403, { error: "where not authorized" }], ...Array(6).fill(refetch));
  const read = await store.query("player_game", null, g1).then(ids, (err) => err);
  assert(read === `["pg1","pg2"]`, `the read waited out the failures: ${read}`);
  // Electric's client asks six times through a 409 before it gives up.
  assert(asked("g1") === clean + 8, `the subset was asked again after each failure: ${asked("g1")} against ${clean}`);
  // Regression: the failure was kept on the collection and never cleared,
  // so every later view of the table failed with it.
  assert(ids(await store.query("player_game", null, g2)) === `["pg3"]`, "another view of the table still reads");
  // A refusal of the subset itself is the program asking for a predicate
  // that cannot be stated, which no retry repairs.
  for (const [status, body, round] of [[400, REFUSED_BY_ELECTRIC, "3"], [400, REFUSED_BY_GATE, "4"]]) {
    const opts = { filter: `round=eq.${round}` };
    const stop = store.subscribe("player_game", () => {}, opts);
    fake.fail("player_game", [status, body]);
    const refused = await failure(store.query("player_game", null, opts));
    assert(refused instanceof ProgramError && /refused a subset of player_game/.test(refused.message), `a ${status} refusal: ${refused}`);
    stop();
  }
  assert(ids(await store.query("player_game", null, g2)) === `["pg3"]`, "a refusal fails no other view");
  stopG1();
  stopG2();
});

lazy("a subset that fails while the page is hidden is asked again once it shows", async ({ fake, store }) => {
  // Regression: a failure while the page was being left skipped its retry,
  // and a page the back-forward cache gave back held a view that never
  // rebuilt, its reads waiting for good.
  const ids = (rows) => JSON.stringify(rows.map((r) => r.id).sort());
  const opts = { filter: "game_id=eq.g1" };
  const stop = store.subscribe("player_game", () => {}, opts);
  globalThis.dispatchEvent(new Event("pagehide"));
  try {
    fake.fail("player_game", [401, { error: "invalid shape token" }]);
    const read = store.query("player_game", null, opts).then(ids);
    await until(() => fake.subsets.some((s) => s.table === "player_game" && s.params["1"] === "g1"), "the subset asked while hidden");
    await new Promise((r) => setTimeout(r, 50));
    globalThis.dispatchEvent(new Event("pageshow"));
    const late = new Promise((r) => setTimeout(() => r("never"), 4000));
    assert((await Promise.race([read, late])) === `["pg1","pg2"]`, "the read of a view that failed while hidden never settled");
  } finally {
    globalThis.dispatchEvent(new Event("pageshow"));
    stop();
  }
});

// Regression: every failure that was no refusal rebuilt the view without end,
// and the read waited on it all the while: an auth service minting nothing, a
// gate refusing what it minted, or the page's cluster answering in a body the
// store did not read as a refusal left the region loading for good, the cause
// on the console alone, where the screen used to say network-error.
lazy("a subset that keeps failing fails the read once its rebuilds run out, and the next read asks again", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1" };
  const stop = store.subscribe("player_game", () => {}, opts);
  const asked = () => fake.subsets.filter((s) => s.table === "player_game" && s.params["1"] === "g1").length;
  fake.fail("player_game", ...Array(7).fill([403, { error: "table not authorized" }]));
  const failed = await Promise.race([store.query("player_game", null, opts).then(() => null, (err) => err), tick(12000).then(() => "still waiting")]);
  assert(failed instanceof Error && !(failed instanceof ProgramError), `the read failed as an outage: ${failed}`);
  assert(/a subset of player_game failed 7 times in a row: .*403/.test(failed.message), `the read names the table and the failure: ${failed.message}`);
  assert(asked() === 7, `the subset was asked once and again six times: ${asked()}`);
  const rows = await store.query("player_game", null, opts);
  assert(JSON.stringify(rows.map((r) => r.id).sort()) === `["pg1","pg2"]`, `the next read asked again: ${JSON.stringify(rows)}`);
  stop();
});

lazy("a typed literal is read against its column's own field and compared in canonical form", async ({ fake, store }) => {
  const read = async (filter) => {
    const stop = store.subscribe("stat", () => {}, { filter });
    try {
      return JSON.stringify((await store.query("stat", null, { filter })).map((r) => r.id).sort());
    } finally {
      stop();
    }
  };
  // Regression: the literal was read against a field with no precision or
  // scale, which a decimal refuses, so every decimal literal counted as one
  // the column cannot hold: eq matched nothing and neq everything.
  assert(await read("rate=eq.1.50") === `["s1"]`, "a decimal's eq");
  assert(await read("rate=neq.1.5") === `["s2"]`, "a decimal's neq");
  assert(await read("rate=eq.1.555") === `[]`, "a decimal out of the column's profile is no row's");
  assert(await read("rate=in.(1.50,1.555)") === `["s1"]`, "membership canonicalizes each decimal and excludes unrepresentable members");
  assert(await read("ref=in.(0C000000-0000-4000-8000-0000000000AA,invalid)") === `["s1"]`, "membership canonicalizes UUIDs without widening invalid members");
  assert(await read("ref=eq.0C000000-0000-4000-8000-0000000000AA") === `["s1"]`, "a uuid in uppercase");
  // Regression: a column declared by a physical label (timestamptz) keeps
  // Electric's spelling in the row, since only a canonical type has a
  // canonical form, and the literal was canonicalized all the same:
  // `2026-09-22T14:18:21.846230Z` against a row holding Postgres's text
  // matched nothing.
  assert(await read("at=eq.2026-09-22 14:18:21.84623+00") === `["s1"]`, "a physical label's literal in the row's own spelling");
  assert(await read("at=neq.2026-09-22 14:18:21.84623+00") === `["s2"]`, "a physical label's neq");
});

lazy("a whole read demands its embeds while an eager base snapshot is pending", async ({ fake, store }) => {
  const release = fake.stall("stat");
  const releaseEmbed = fake.hold("player");
  let answered;
  const pending = store.query("stat", null, { select: "*,player(name)" }).then(rows => answered = rows);
  await until(() => fake.subsets.some(s => s.table === "player"), "demanded the embed concurrently");
  release();
  await tick(30);
  assert(answered === undefined, "the base alone cannot answer the join");
  releaseEmbed();
  await pending;
  assert(answered.length === 2 && answered[1].player.name === "Bia", "complete embedded rows arrived");
  assert(globalThis.__prontoViews.size === 0, "temporary complete demand released");
});

lazy("syncing counts an eager collection from its first reader until its snapshot is in", async ({ fake, store }) => {
  assert(store.syncing() === 0, `a collection nothing reads is not syncing, got ${store.syncing()}`);
  const release = fake.stall("stat");
  const releaseLazy = fake.hold("player");
  const stopEager = store.subscribe("stat", () => {});
  const stopLazy = store.subscribe("player", () => {});
  await until(() => store.syncing() === 1, "the eager collection began syncing");
  assert(store.answer("stat") === undefined, "the tab cannot answer it yet");
  release();
  await until(() => store.syncing() === 0, "the eager collection held its snapshot");
  assert(store.answer("stat")?.length === 2, `the tab answers it, got ${JSON.stringify(store.answer("stat"))}`);
  assert(fake.subsets.some((s) => s.table === "player"), "the lazy view is still loading its subset");
  releaseLazy();
  stopEager();
  stopLazy();
});

// A table a grant reaches is a union of its scope's shape and one shape per
// grant, and the union is ready with its scope: the reader's own notes may all
// be in while a note shared to them is still on its way.
// A table posed into is not counted, its grants' shapes loading or not.
for (const posing of [false, true]) Deno.test({
  name: posing
    ? "a shared table posed into is not syncing while a grant's shape loads"
    : "syncing counts a shared table until the shape of each grant it opened holds its snapshot",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const schema = {
      note: { id: { type: "text" }, owner_id: { type: "text" }, title: { type: "text" }, txid: { type: "int8" } },
      note_share: { id: { type: "text" }, note_id: { type: "text" }, user_id: { type: "text" }, txid: { type: "int8" } },
    };
    const fake = electric({
      note: [{ id: "n1", owner_id: "u2", title: "theirs", txid: "1" }],
      note_share: [{ id: "s1", note_id: "n1", user_id: "u1", txid: "1" }],
    }, schema, { note: (r) => r.owner_id === "u1", note_share: () => false });
    const online = Object.getOwnPropertyDescriptor(navigator, "onLine");
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    try {
      await withBrowser({ fetch: fake.fetcher, storage: { "pronto-token": { token: "t", user: { id: "u1" } } } }, async (createStore) => {
        const store = createStore(fake.base, {
          carriers: FIXTURE_CARRIERS,
          appBase: "http://fake/app/",
          tables: ["note", "note_share"],
          schema: {
            note: { fields: [{ name: "id", type: "string" }, { name: "owner_id", type: "string" }, { name: "title", type: "string" }] },
            note_share: { fields: [{ name: "id", type: "string" }, { name: "note_id", type: "string", ref: "note" }, { name: "user_id", type: "string" }] },
          },
          access: {
            note: { scope: "private", owner: "owner_id", shared: { via: "note_share", on: "note_id", user: "user_id" } },
            note_share: { scope: "folder", parent: "note", on: "note_id" },
          },
        });
        const release = fake.stall(`"id" = 'n1'`);
        const stops = [store.subscribe("note", () => {}), store.subscribe("note_share", () => {})];
        const note = globalThis.__mechaClient.collections.note;
        await until(() => note.isReady() && note.utils.sources().length === 2, "the scope is in and the grant opened its shape");
        assert(!note.has("n1"), "the shared note is still on its way");
        assert(store.syncing() === 1, `the shared table is syncing while its grant's shape loads, got ${store.syncing()}`);
        if (posing) {
          await store.pose("note", { id: "p1", owner_id: "u1", title: "posed" });
          assert(store.syncing() === 0, `a posed table is not syncing, got ${store.syncing()}`);
          assert(!note.has("n1"), "though the shared note is still on its way");
        }
        release();
        // Posed, zero is no news: the note's arrival is waited for itself.
        await until(() => store.syncing() === 0 && (!posing || note.has("n1")), "the grant's shape held its snapshot");
        assert(note.has("n1"), "and the shared note is in the tab");
        for (const stop of stops) stop();
      });
    } finally {
      if (online) Object.defineProperty(navigator, "onLine", online);
      else delete navigator.onLine;
    }
  },
});

lazy("a broad reader neither widens nor blocks a concurrent filtered reader", async ({ fake, store }) => {
  const opts = { filter: "game_id=eq.g1" };
  const stopSubset = store.subscribe("player_game", () => {}, opts);
  assert((await store.query("player_game", null, opts)).length === 2, "filtered screen loaded its subset");
  assert(!globalThis.__mechaClient.collections.player_game.has("pg3"), "unmounted broad screen costs no rows");
  const release = fake.hold("player_game");
  const stopWhole = store.subscribe("player_game", () => {});
  let answered;
  const pending = store.query("player_game", null).then(rows => answered = rows);
  await until(() => fake.subsets.some(s => s.where.includes("IS NOT NULL")), "requested complete snapshot");
  assert((await store.query("player_game", null, opts)).length === 2, "filtered read proceeds while full demand waits");
  assert(answered === undefined, "ready source is not proof of complete snapshot");
  release();
  await pending;
  assert(answered.length === 3, "broad read includes unseen row");
  stopWhole();
  assert(globalThis.__prontoViews.size === 1, "only the subset view remains");
  assert((await store.query("player_game", null, opts)).length === 2, "release preserves filtered reader");
  stopSubset();
  assert(globalThis.__prontoViews.size === 0, "all readers released");
});

for (const filter of ["game_id=eq.g1", "game_id=ilike.g1", undefined]) {
  lazy(`a pending ${filter ?? "whole"} read survives its screen leaving past view GC`, async ({ fake, store }) => {
    const opts = { filter };
    const release = fake.hold("player_game");
    const stop = store.subscribe("player_game", () => {}, opts);
    const pending = store.query("player_game", null, opts);
    await until(() => fake.subsets.length > 0, "subset pending");
    stop();
    await tick(5200);
    release();
    const rows = await pending;
    assert(rows.length === (filter ? 2 : 3), "pending read retained a real listener");
    assert(globalThis.__prontoViews.size === 0, "read lease released");
  });
}

for (const filter of ["game_id=eq.g1", "game_id=ilike.g1"]) {
  lazy(`a named ${filter} read releases its temporary demand on success and refusal`, async ({ fake, store }) => {
    fake.fail("player_game", [400, { errors: { subset: ["predicate rejected"] } }]);
    const error = await store.query("player_game", null, { filter }).then(() => null, err => err);
    assert(error instanceof ProgramError, "subset refusal reaches caller");
    assert(globalThis.__prontoViews.size === 0, "failed named demand released");
    assert((await store.query("player_game", null, { filter })).length === 2, "next named demand succeeds");
    assert(globalThis.__prontoViews.size === 0, "successful named demand released");
  });
}

// A boolean filter reads through the snapshot path, and a snapshot read of an
// lazy table once demanded the whole table: GolAberto's chances screen,
// filtered by group and current=is.true, pulled every position_chance row.
for (const filter of ["game_id=eq.g1&done=is.true", "done=is.true&game_id=eq.g1&limit=5"]) {
  lazy(`a boolean-filtered read ${filter} demands only the rows its stated clauses bound`, async ({ fake, store }) => {
    let wakes = 0;
    const stop = store.subscribe("player_game", () => wakes++, { filter });
    const rows = await store.query("player_game", null, { filter });
    assert(rows.length === 1 && rows[0].id === "pg1", `boolean predicate applied locally: ${JSON.stringify(rows)}`);
    assert(fake.subsets.length > 0 && fake.subsets.every(s => s.table === "player_game" && s.where.trim() === '"game_id" = $1'),
      `only the group's subset demanded: ${JSON.stringify(fake.subsets)}`);
    assert(globalThis.__mechaClient.collections.player_game.size === 2, "the other game's rows never loaded");
    stop();
  });
}

lazy("a snapshot subscription holds notifications until all embedded demand is complete", async ({ fake, store }) => {
  const release = fake.hold("player");
  const opts = { filter: "game_id=eq.g1&limit=1", select: "*,player(name)" };
  let wakes = 0;
  const stop = store.subscribe("player_game", () => wakes++, opts);
  let answered;
  const pending = store.query("player_game", null, opts).then(rows => answered = rows);
  await until(() => globalThis.__mechaClient.collections.player_game.size === 2, "the base's stated subset loaded");
  await tick(30);
  assert(wakes === 0 && answered === undefined, "no half-joined wake or answer");
  release();
  await pending;
  await until(() => wakes > 0, "complete snapshot wake released");
  assert(answered.length === 1 && answered[0].player.name === "Ana", "unordered cap keeps its joined row");
  // An unordered cap is a snapshot read, which once demanded both tables whole.
  assert(fake.subsets.every(s => s.table === "player" ? s.where.trim() === '"id" = ANY($1)' : s.where.trim() === '"game_id" = $1'),
    `the base demanded its stated subset and the embed only its joined rows: ${JSON.stringify(fake.subsets)}`);
  assert(globalThis.__mechaClient.collections.player.size === 2, "the unjoined players never loaded");
  stop();
});

lazy("a capped free-text order demands completeness before sorting locally", async ({ fake, store }) => {
  const rows = await store.query("player", "name.desc", { filter: "id=not.is.null&limit=1" });
  assert(rows.length === 1 && rows[0].name === "Duda", "local collation and cap applied");
  const optionOrder = await store.query("player", null, { order: "name.desc", filter: "id=not.is.null&limit=1" });
  assert(optionOrder.length === 1 && optionOrder[0].name === "Duda", "options order survives snapshot routing");
  assert(fake.subsets.length > 0 && fake.subsets.every(s => s.where.includes("IS NOT NULL")), `no server collation cursor: ${JSON.stringify(fake.subsets)}`);
});

Deno.test({
  name: "unsupported predicate carriers and joined keys demand complete snapshots without typed equality",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const rows = world();
    rows.player = [{ id: "1", name: "Ana", txid: "1" }, { id: "2", name: "Bia", txid: "1" }];
    rows.stat[0].player_id = "1";
    rows.stat[1].player_id = "2";
    const fake = electric(rows, { ...SCHEMA, player: { ...SCHEMA.player, id: { type: "int8" } } });
    const cfg = config({ read: { stat: "lazy", player: "lazy" } });
    cfg.schema.player.fields[0].type = "int64";
    await withBrowser({ fetch: fake.fetcher }, async createStore => {
      const store = createStore(fake.base, cfg);
      const selected = await store.query("stat", null, { filter: "rate=eq.1.5", select: "*,player(name)" });
      assert(selected.length === 1 && selected[0].player.name === "Ana", "domain predicate uses carrier comparison");
      const joined = await store.query("stat", null, { filter: "id=eq.s2", select: "*,player(name)" });
      assert(joined.length === 1 && joined[0].player.name === "Bia", "unsupported joined key uses complete embed");
      assert(fake.subsets.every(s => s.table === "stat" || s.where.includes("IS NOT NULL")), "no unsafe equality sent to Electric");
      assert(fake.subsets.every(s => !s.where.includes('"rate" =')), "no decimal equality sent to Electric");
      assert(globalThis.__prontoViews.size === 0, "snapshot demands released");
    });
  },
});

for (const mode of ["eager", "lazy"]) {
  Deno.test({
    name: `${mode} typed queries preserve canonical equality, nulls and invalid literals`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      rows.stat.push({ ...rows.stat[0], id: "null", rate: null, ref: null });
      const fake = electric(rows, SCHEMA);
      await withBrowser({ fetch: fake.fetcher }, async createStore => {
        const store = createStore(fake.base, config({ read: { stat: mode } }));
        // A decimal cannot be sent in an Electric subset: the complete
        // snapshot must compare its literals exactly as an eager view does.
        const cases = [
          ["rate=eq.1.50", ["s1"]],
          ["rate=neq.1.50", ["s2"]],
          ["rate=eq.1.555", []],
          ["rate=neq.1.555", ["s1", "s2"]],
          ["rate=neq.1.555&ref=eq.0C000000-0000-4000-8000-0000000000AA", ["s1"]],
          ["rate=neq.1.555&ref=eq.invalid", []],
          ["rate=neq.1.555&ref=neq.invalid", ["s1", "s2"]],
        ];
        for (const [filter, expected] of cases) {
          const opts = { filter };
          const stop = store.subscribe("stat", () => {}, opts);
          try {
            const ids = (await store.query("stat", null, opts)).map(row => row.id).sort();
            assert(JSON.stringify(ids) === JSON.stringify(expected), `${mode} ${filter}: ${JSON.stringify(ids)}`);
          } finally { stop(); }
        }
        let wakes = 0;
        const opts = { filter: "rate=eq.1.50" };
        const stop = store.subscribe("stat", () => { wakes++; }, opts);
        try {
          await store.query("stat", null, opts);
          await tick(30);
          wakes = 0;
          fake.push("stat", { ...rows.stat[0], id: "s3", rate: "1.50", txid: "20" }, 20);
          await until(() => wakes > 0, "a canonical-equivalent external row wakes the query");
          const ids = (await store.query("stat", null, opts)).map(row => row.id).sort();
          assert(JSON.stringify(ids) === '["s1","s3"]', `the refreshed query includes the new row: ${JSON.stringify(ids)}`);
        } finally { stop(); }
      });
    },
  });
}

for (const mode of ["eager", "lazy"]) {
  Deno.test({
    name: `${mode} JSON scalar snapshots preserve queries and external wakes`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      rows.stat[0].payload = "1";
      rows.stat[1].payload = "true";
      const fake = electric(rows, { ...SCHEMA, stat: { ...SCHEMA.stat, payload: { type: "json" } } });
      const cfg = config({ read: { stat: mode } });
      cfg.carriers = { ...FIXTURE_CARRIERS, types: { ...FIXTURE_CARRIERS.types, json: {
        pg: "json", column: "checked", subset: false, base: ["json", "jsonb"], json: "value", order: "none", beyond: ["scalar-values", "finite-numbers"],
      } } };
      cfg.schema.stat.fields.push({ name: "payload", type: "json" });
      await withBrowser({ fetch: fake.fetcher }, async createStore => {
        const store = createStore(fake.base, cfg);
        // A canonical JSON literal stays text; synced scalars are numbers
        // and booleans, so snapshot predicates keep their text comparison.
        for (const [filter, expected] of [
          ["payload=eq.1&id=like.*", ["s1"]],
          ["payload=eq.true&id=like.*", ["s2"]],
          ["payload=neq.1&id=like.*", ["s2"]],
        ]) {
          const ids = (await store.query("stat", null, { filter })).map(row => row.id).sort();
          assert(JSON.stringify(ids) === JSON.stringify(expected), `${mode} ${filter}: ${JSON.stringify(ids)}`);
        }
        const watches = [
          { filter: "payload=eq.1&id=like.*", payload: "1", source: rows.stat[0], id: "s3", expected: ["s1", "s3"], wakes: 0 },
          { filter: "payload=eq.true&id=like.*", payload: "true", source: rows.stat[1], id: "s4", expected: ["s2", "s4"], wakes: 0 },
        ];
        const stops = watches.map(w => store.subscribe("stat", () => { w.wakes++; }, { filter: w.filter }));
        try {
          await Promise.all(watches.map(w => store.query("stat", null, { filter: w.filter })));
          await tick(30);
          for (const w of watches) w.wakes = 0;
          for (const [i, w] of watches.entries()) fake.push("stat", { ...w.source, id: w.id, payload: w.payload, txid: String(20 + i) }, 20 + i);
          await until(() => watches.every(w => w.wakes > 0), "matching external JSON scalars wake their snapshot queries");
          for (const w of watches) {
            const ids = (await store.query("stat", null, { filter: w.filter })).map(row => row.id).sort();
            assert(JSON.stringify(ids) === JSON.stringify(w.expected), `${mode} refreshed ${w.filter}: ${JSON.stringify(ids)}`);
          }
        } finally { for (const stop of stops) stop(); }
      });
    },
  });
}

Deno.test({
  name: "server durability reads filtered joins on request without opening Electric",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const requests = [];
    let rows = [{ id: "pg1", game_id: "g1", player: { name: "Ana" } }];
    await withBrowser({ fetch: async (input, init) => {
      const url = new URL(String(input));
      if (servers.has(url.origin)) return servers.get(url.origin)(input, init);
      assert(url.origin === "http://request-only", `unexpected request origin: ${url.origin}`);
      requests.push(url);
      assert(url.pathname === "/crud/player_game", "a server read opened neither auth nor Electric");
      return Response.json(rows);
    } }, async createStore => {
      const cfg = config();
      cfg.schema.player_game.durability = "server";
      const store = createStore("http://request-only", cfg);
      const opts = { filter: "game_id=eq.g1&limit=40&offset=0", select: "*,player(name)", order: "round.desc" };
      let wakes = 0;
      const stop = store.subscribe("player_game", () => wakes++, opts);
      try {
        assert((await store.query("player_game", null, opts))[0].player.name === "Ana", "joined server result");
        assert(requests.length === 1, "only the requested read");
        assert(requests[0].searchParams.get("game_id") === "eq.g1", "filter reaches server");
        assert(requests[0].searchParams.get("order") === "round.desc", "order reaches server");
        rows = [];
        await tick(30);
        assert(wakes === 0 && requests.length === 1, `remote changes do not trigger a request-only read: ${wakes} wakes, ${requests.map(String).join(", ")}`);
        assert((await store.query("player_game", null, opts)).length === 1, "a read again answers what the tab read");
        await until(() => wakes === 1, "the rows the refresh behind it brought wake the reader");
        assert(requests.length === 2, `one refresh: ${requests.map(String).join(", ")}`);
        assert((await store.query("player_game", null, opts)).length === 0, "the woken read is what moved");
        assert(globalThis.__prontoViews.size === 0, "request-only reads create no local views");
        assert(globalThis.__mechaClient.collections.player_game.size === 0, "request-only reads retain no rows");
      } finally { stop(); }
    });
  },
});

Deno.test({
  name: "a completed local command refreshes a server read that began before it",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    let releaseRead;
    const reading = new Promise(resolve => { releaseRead = resolve; });
    let calls = 0;
    let committed = [];
    let finishWrite;
    await withBrowser({ fetch: async (input, init) => {
      assert(String(input).startsWith("http://settled/crud/player_game"), "server commands open no remote subscription");
      if (init?.method === "POST") {
        await new Promise(resolve => { finishWrite = resolve; });
        committed = JSON.parse(init.body);
        return Response.json(committed);
      }
      const snapshot = [...committed];
      if (++calls === 1) await reading;
      return Response.json(snapshot);
    } }, async createStore => {
      const cfg = config();
      cfg.schema.player_game.durability = "server";
      const store = createStore("http://settled", cfg);

      let refreshed;
      const stop = store.subscribe("player_game", () => { refreshed = store.query("player_game"); });
      try {
        const first = store.query("player_game");
        const write = store.add("player_game", [{ id: "pg1", game_id: "g1", player_id: "p1", round: 1 }]);
        await until(() => finishWrite !== undefined, "local command started");
        assert(calls === 1 && refreshed === undefined, "an unfinished command does not refresh");
        finishWrite();
        await write;
        await until(() => refreshed !== undefined, "command completion requests a new read");
        assert((await refreshed)[0].id === "pg1", "refresh includes committed result");
        releaseRead();
        assert((await first).length === 0, "the overlapping read held the old snapshot");
        assert(calls === 2, "one initial read and one completion refresh");
      } finally { releaseRead(); stop(); }
    });
  },
});

Deno.test({
  name: "server reads of absent optional references are empty without an invalid UUID request",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({ fetch: () => { throw new Error("an impossible typed equality reached the network"); } }, async createStore => {
      const cfg = config();
      cfg.schema.stat.durability = "server";
      cfg.carriers = { ...FIXTURE_CARRIERS, types: { ...FIXTURE_CARRIERS.types,
        uuid: { ...FIXTURE_CARRIERS.types.uuid, pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" },
      } };
      const store = createStore("http://optional-reference", cfg);
      for (const filter of ["ref=eq.", "ref=eq.not-a-uuid", "games=eq.invalid"]) {
        assert((await store.query("stat", null, { filter })).length === 0, filter);
      }
    });
  },
});

Deno.test({
  name: "conditional live patches bypass optimistic intent and settle against Electric before the next attempt",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const rows = world();
    const fake = electric(rows, SCHEMA);
    await withBrowser({ fetch: fake.fetcher }, async createStore => {
      const store = createStore(fake.base, config());
      const stop = store.subscribe("player", () => {}, { filter: "id=eq.p1" });
      try {
        const first = (await store.query("player", null, { filter: "id=eq.p1" }))[0];
        await store.patch("player", [{ key: "p1", ifTxid: first.txid, changes: { name: "winner" } }]);
        const current = (await store.query("player", null, { filter: "id=eq.p1" }))[0];
        assert(current.name === "winner" && current.txid !== first.txid, "accepted patch waits for the committed shape");
        await store.patch("player", [{ key: "p1", ifTxid: first.txid, changes: { name: "loser" } }]);
        const after = (await store.query("player", null, { filter: "id=eq.p1" }))[0];
        assert(after.name === "winner" && after.$hasPendingWrites !== true, "stale patch never overlays or leaves a pending write");
        Object.assign(rows.player[0], { name: "external", txid: "50" });
        let settled = false;
        const stale = store.patch("player", [{ key: "p1", ifTxid: current.txid, changes: { name: "late" } }]).then(() => { settled = true; });
        await tick(30);
        assert(!settled, "a stale intent does not wake handlers from the old snapshot");
        fake.update("player", "p1", { name: "external" }, 50);
        await stale;
        assert((await store.query("player", null, { filter: "id=eq.p1" }))[0].name === "external", "stale intent settles only after the newer stream revision");
        await store.patch("player", [{ key: "p1", changes: { name: "ordinary" } }]);
        assert((await store.query("player", null, { filter: "id=eq.p1" }))[0].name === "ordinary", "ordinary outbox writes retain their behavior");
        const beforeDelete = rows.player[0].txid;
        rows.player[0].txid = "70";
        settled = false;
        const deleted = store.patch("player", [{ key: "p1", ifTxid: beforeDelete, changes: { name: "late" } }]).then(() => { settled = true; });
        await tick(30);
        assert(!settled, "a missing future revision cannot settle before sync moves");
        fake.remove("player", "p1", 80);
        await deleted;
        assert(settled && !rows.player.some(row => row.id === "p1"), "a committed delete supersedes the fetched revision");
        assert((await store.query("player", null, { filter: "id=eq.p1" }))[0]?.name === "ordinary", "settling stale intent does not discard a newer optimistic edit");
      } finally {
        stop();
        for (const c of Object.values(globalThis.__mechaClient.collections)) await c.cleanup();
      }
    });
  },
});


const privateWrite = Promise.withResolvers();
lazy("private lazy acquisition keeps visibility, revocation and optimistic rows outside its view", async ({ fake, store }) => {
  const previous = localStorage.getItem("pronto-token");
  localStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1" } }));
  const opts = { filter: "player_id=eq.p1", order: "round.asc" };
  let wakes = 0;
  const stop = store.subscribe("player_game", () => { wakes++; }, opts);
  let transaction;
  try {
    const read = () => store.query("player_game", opts.order, opts);
    assert((await read())[0]?.id === "pg1", "an acquired foreign row is not a displayed row");
    const before = fake.subsets.length;
    assert((await read())[0]?.id === "pg1" && fake.subsets.length === before, "acquisition coverage is reused without becoming a display view");
    const priorWakes = wakes;
    fake.update("player_game", "pg1", { game_id: "g2" }, 50);
    await until(() => wakes > priorWakes, "visibility-changing row wakes its region");
    assert((await read()).length === 0, "revoked ownership hides an already acquired row");
    const collection = globalThis.__mechaClient.collections.player_game;
    transaction = globalThis.__mechaClient.insert("player_game", [{ id: "pending", player_id: "p1", round: 1 }]);
    await until(() => collection.get("pending")?.$hasPendingWrites === true, "optimistic insert is visible");
    assert((await read())[0]?.id === "pending", "own pending row remains visible before the database defaults its owner");
    privateWrite.resolve();
    await transaction;
    assert((await read()).length === 0, "pending visibility is not retained after the optimistic overlay disappears");
    assert(fake.subsets.every(s => s.where.includes('"player_id"')), "acquisition never widens to a whole-table request");
    let refused = false;
    try { await store.query("player_game", null); }
    catch (error) { if (!(error instanceof ProgramError)) throw error; refused = true; }
    assert(refused, "an unbounded private lazy read remains rejected");
    refused = false;
    try { await store.query("player_game", "round.asc", { filter: "player_id=eq.p1&limit=1" }); }
    catch (error) { if (!(error instanceof ProgramError)) throw error; refused = true; }
    assert(refused, "a capped private read must not silently become an uncapped acquisition");
    refused = false;
    try { await store.query("player_game", null, { filter: "player_id=eq.p1", select: "*,player(name)" }); }
    catch (error) { if (!(error instanceof ProgramError)) throw error; refused = true; }
    assert(refused, "acquisition does not bypass an embedded table's private visibility");
  } finally {
    privateWrite.resolve();
    if (transaction) await transaction;
    stop();
    for (const collection of Object.values(globalThis.__mechaClient.collections)) await collection.cleanup();
    if (previous === null) localStorage.removeItem("pronto-token");
    else localStorage.setItem("pronto-token", previous);
  }
}, {
  server: { ...world(), player_game: [...world().player_game, { id: "hidden", player_id: "p1", game_id: "g2", round: "0", txid: "1" }] },
  config: config({ access: { player_game: { scope: "private", owner: "game_id" }, player: { scope: "private", owner: "name" } } }),
  fetcher: fake => async (input, init) => {
    if (String(input).includes("/crud/")) {
      if (!init?.method || init.method === "GET") throw Error("private lazy acquisition must not read through REST");
      await privateWrite.promise;
    }
    return fake.fetcher(input, init);
  },
});


Deno.test("private lazy acquisition still refuses grant-family shapes", async () => {
  const fake = electric(world(), SCHEMA);
  await withBrowser({ fetch: fake.fetcher }, createStore => {
    let refused = false;
    try {
      createStore(fake.base, config({ access: { player_game: { scope: "private", owner: "game_id", shared: { via: "stat", on: "player_id", user: "id" } } } }));
    } catch (error) {
      if (!String(error.message).includes("cannot sync on demand")) throw error;
      refused = true;
    }
    assert(refused, "a grant-family union is not a single on-demand shape");
  });
});

for (const gameFilter of ["&game.slug=eq.current", ""]) {
  Deno.test({
    name: `qualified inner joins acquire bounded reverse demand and share maintained results ${gameFilter || "with unfiltered embed"}`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const rows = world();
      rows.game = [{ id: "g1", slug: "current", txid: "1" }, { id: "g2", slug: "other", txid: "1" }];
      const fake = electric(rows, { ...SCHEMA, game: { id: { type: "text" }, slug: { type: "text" }, txid: { type: "int8" } } });
      await withBrowser({ fetch: fake.fetcher }, async createStore => {
        const cfg = config();
        cfg.schema.player.fields.find(f => f.name === "name").unique = true;
        cfg.tables.push("game");
        cfg.read.game = "lazy";
        cfg.schema.game = { fields: [{ name: "id", type: "string" }, { name: "slug", type: "string", unique: true }] };
        cfg.schema.player_game.fields.find(f => f.name === "game_id").ref = "game";
        const store = createStore(fake.base, cfg);
        const opts = { select: "*,player!inner(name),game!inner(slug)", filter: `player.name=eq.Ana${gameFilter}` };
        const wakes = [0, 0];
        let release = fake.hold("game");
        const stops = wakes.map((_, n) => store.subscribe("player_game", () => { wakes[n]++; }, opts));
        const result = () => store.query("player_game", null, opts);
        const matchesServer = async () => {
          const expected = rows.player_game.flatMap(m => {
            const player = rows.player.find(p => p.id === m.player_id && p.name === "Ana");
            const game = rows.game.find(g => g.id === m.game_id && (!gameFilter || g.slug === "current"));
            return player && game ? [{ id: m.id, name: player.name, slug: game.slug, round: Number(m.round) }] : [];
          });
          for (let n = 0; n < 400; n++) {
            const actual = (await result()).map(m => ({ id: m.id, name: m.player.name, slug: m.game.slug, round: m.round }));
            if (JSON.stringify(actual.sort((a, b) => a.id.localeCompare(b.id))) === JSON.stringify(expected.sort((a, b) => a.id.localeCompare(b.id)))) return;
            await tick();
          }
          throw new Error(`maintained result never matched server relation: expected ${JSON.stringify(expected)}, got ${JSON.stringify(await result())}; base ${JSON.stringify(globalThis.__mechaClient.collections.player_game.toArray)}`);
        };
        try {
          let answered = false;
          const pending = result().then(value => { answered = true; return value; });
          await until(() => fake.subsets.some(s => s.table === "game"), "joined demand started");
          await tick(20);
          assert(!answered && wakes.every(n => n === 0), "partial join is neither returned nor published");
          release();
          const first = await pending;
          assert(first.length === 1 && first[0].id === "pg1" && first[0].player.name === "Ana", "joined initial result");
          assert(globalThis.__prontoViews.size === 1, "both readers share one maintained view");
          assert(fake.subsets.every(s => s.where && s.where !== "true = true" && !s.where.includes("IS NOT NULL")), "no whole-table demand");
          assert(globalThis.__mechaClient.collections.player_game.size === (gameFilter ? 2 : 1), "only memberships of the unique anchor acquired");
          assert(fake.subsets.filter(s => s.table === "player_game").every(s => s.where.includes(gameFilter ? "game_id" : "player_id")), "base demand stays FK scoped");
          await tick(30);
          const before = [...wakes];
          fake.update("player", "p2", { name: "Unrelated" }, 20);
          fake.update("player_game", "pg3", { round: "9" }, 21);
          fake.update("game", "g2", { slug: "elsewhere" }, 22);
          await tick(80);
          assert(wakes.every((n, i) => n === before[i]), "unrelated rows emit no result deltas");
          fake.update("player", "p1", { name: "Departed" }, 23);
          await matchesServer();
          fake.update("player", "p1", { name: "Ana" }, 24);
          await matchesServer();
          fake.update("player_game", "pg1", { game_id: "g2" }, 25);
          await matchesServer();
          fake.update("game", "g2", { slug: "current" }, 26);
          await matchesServer();
          fake.remove("game", "g2", 27);
          await matchesServer();
          fake.push("game", { id: "g2", slug: "current", txid: "28" }, 28);
          await matchesServer();
          const entry = [...globalThis.__prontoViews.values()][0];
          entry.reload();
          assert(!entry.complete(), "reload is not settled until the public promise resolves");
          await until(() => entry.complete(), "reloaded join settles");
          assert([...globalThis.__prontoViews.values()][0] === entry, "reload retains shared query identity");
          await matchesServer();
          fake.remove("player_game", "pg1", 29);
          await matchesServer();
          fake.push("player_game", { id: "new", game_id: "g2", player_id: "p1", round: "5", txid: "30" }, 30);
          await matchesServer();
          fake.remove("player", "p1", 31);
          await matchesServer();
          fake.push("player_game", { id: "entrant", game_id: "g1", player_id: "p9", round: "7", txid: "32" }, 32);
          fake.update("player", "p9", { name: "Ana" }, 33);
          await matchesServer();
        } finally {
          release();
          for (const stop of stops) stop();
        }
        await until(() => globalThis.__prontoViews.size === 0, "last reader retires the join");
      });
    },
  });
}

Deno.test("qualified inner eligibility preserves server semantics outside the supported grammar", () => {
  const select = "*,player!inner(name),game!inner(slug)";
  assert(parseInnerRead("player.name=eq.Ana&game.slug=eq.current", select)?.clauses.length === 2, "flat equality join accepted");
  for (const filter of [undefined, "round=eq.3", "player.name=like.A*", "player.name=eq.Ana&limit=1", "player.name=eq.Ana&offset=1", "missing.name=eq.Ana", "player.name=eq.Ana&row.id=eq.pg1", "player.team.name=eq.Ana", "player.name=eq.Ana&or=(round.eq.1,round.eq.2)"]) {
    assert(parseInnerRead(filter, select) === null, `cannot acquire ${filter}`);
  }
  for (const projection of ["*,player(name)", "*,player!inner(name),game(slug)", "*,player!inner(name,team(name))", "*,row:player!inner(name)", "*,player!inner(name),player!inner(id)"]) {
    assert(parseInnerRead("player.name=eq.Ana", projection) === null, `cannot translate ${projection}`);
  }
});

lazy("a qualified inner join acquires server-durability embeds only for its live parent", async ({ fake, store }) => {
  const opts = { filter: "player.name=eq.Ana", select: "*,player!inner(name)" };
  const stop = store.subscribe("player_game", () => {}, opts);
  try {
    const rows = await store.query("player_game", null, opts);
    assert(rows.length === 1 && rows[0].id === "pg1", "reverse join returns the matching membership");
    assert(fake.subsets.every(s => s.where.includes('"name"') || s.where.includes('"player_id"')), `both sides have scoped demand: ${JSON.stringify(fake.subsets)}`);
    assert(globalThis.__mechaClient.collections.player_game.size === 1, "one matching membership acquired");
  } finally { stop(); }
}, { config: (() => {
  const cfg = config();
  cfg.schema.player.durability = "server";
  cfg.schema.player.fields.find(f => f.name === "name").unique = true;
  return cfg;
})() });

for (const [label, change] of [
  ["non-unique anchor", cfg => { delete cfg.schema.player.fields.find(f => f.name === "name").unique; }],
  ["restricted embed", cfg => { cfg.access = { player: { scope: "private" } }; }],
  ["restricted base", cfg => { cfg.access = { player_game: { scope: "private" } }; }],
  ["unknown column", cfg => { cfg.schema.player.fields = cfg.schema.player.fields.filter(f => f.name !== "name"); }],
  ["incompatible carrier", cfg => { cfg.schema.player.fields.find(f => f.name === "name").type = "int64"; }],
  ["missing FK", cfg => { delete cfg.schema.player_game.fields.find(f => f.name === "player_id").ref; }],
]) {
  const cfg = config();
  cfg.schema.player.fields.find(f => f.name === "name").unique = true;
  change(cfg);
  lazy(`qualified inner eligibility refuses ${label}`, async ({ store }) => {
    const stop = store.subscribe("player_game", () => {}, { filter: "player.name=eq.Ana", select: "*,player!inner(name)" });
    try { assert(globalThis.__prontoViews.size === 0, "ineligible query stays server-computed"); }
    finally { stop(); }
  }, { config: cfg });
}

Deno.test({
  name: "SSR captures settled maintained answers at their query address, not collection loads",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fake = electric(world(), SCHEMA);
    await withBrowser({ fetch: fake.fetcher }, async createStore => {
      const captured = [];
      const cfg = config({ keepReads: false, captureRead: url => rows => captured.push({ url, ids: rows.map(row => row.id) }) });
      const store = createStore(fake.base, cfg);
      const opts = { filter: "game_id=eq.g1", select: "*,player(name)", order: "round.asc" };
      const release = fake.hold("player");
      const stop = store.subscribe("player_game", () => {}, opts);
      try {
        const pending = store.query("player_game", null, opts);
        await until(() => fake.subsets.some(s => s.table === "player"), "joined acquisition started");
        assert(captured.length === 0, "a partial result cannot seed SSR hydration");
        release();
        const result = await pending;
        assert(JSON.stringify(captured) === JSON.stringify([{
          url: `${fake.base}/crud/player_game?select=*,player(name)&order=round.asc&game_id=eq.g1`, ids: result.map(row => row.id),
        }]), "the complete selected answer is captured under the public query address");
        fake.update("player", "p1", { name: "changed" }, 20);
        await tick(30);
        assert(captured.length === 1, "background sync is not a read used by the render");
      } finally { release(); stop(); }
    });
  },
});

Deno.test({
  name: "SSR query capture excludes browser-local state",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await withBrowser({}, async createStore => {
      const captured = [];
      const store = createStore("", { carriers: FIXTURE_CARRIERS, local: { cursor: "tab" }, captureRead: (...args) => { captured.push(args); return () => {}; } });
      await store.add("cursor", [{ id: "one", page: 1 }]);
      assert((await store.query("cursor"))[0].page === 1, "local state is readable");
      assert(captured.length === 0, "browser-owned rows are not remote hydration seeds");
    });
  },
});

for (const opts of [{}, { filter: "id=eq.page" }]) {
  Deno.test({
    name: `browser-local ${opts.filter ? "maintained" : "snapshot"} changes preserve remote SSR answers`,
    sanitizeOps: false,
    sanitizeResources: false,
    async fn() {
      const fake = electric(world(), SCHEMA);
      await withBrowser({ fetch: fake.fetcher }, async createStore => {
        const previousLocation = globalThis.location;
        const previousToken = sessionStorage.getItem("pronto-token");
        globalThis.location = new URL("http://localhost/local-state");
        sessionStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1", guest: true } }));
        let inDocument = true;
        const element = {
          textContent: JSON.stringify({ "/crud/player?select=*&id=eq.p2": JSON.stringify([{ id: "p2", name: "carried" }]) }),
          remove() { inDocument = false; },
        };
        globalThis.document.getElementById = id => id === "pronto-reads" && inDocument ? element : null;
        const cfg = config({ mintedGuest: true, local: { cursor: "tab" } });
        cfg.schema.player.durability = "server";
        cfg.schema.cursor = { fields: [{ name: "id", type: "string" }, { name: "page", type: "int32" }] };
        const store = createStore(fake.base, cfg);
        let wakes = 0;
        const stop = store.subscribe("cursor", () => { wakes++; }, opts);
        try {
          await store.query("cursor", null, opts);
          await store.add("cursor", [{ id: "page", page: 1 }]);
          await until(() => wakes > 0, "local state was published");
          const answer = await store.query("player", null, { filter: "id=eq.p2" });
          assert(answer[0].name === "carried", "a local pager cannot make a remote answer stale");
        } finally {
          stop(); globalThis.location = previousLocation;
          if (previousToken === null) sessionStorage.removeItem("pronto-token");
          else sessionStorage.setItem("pronto-token", previousToken);
        }
      });
    },
  });
}

Deno.test({
  name: "a browser-local view with a remote embed still invalidates carried remote answers",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fake = electric(world(), SCHEMA);
    await withBrowser({ fetch: fake.fetcher }, async createStore => {
      const previousLocation = globalThis.location;
      const previousToken = sessionStorage.getItem("pronto-token");
      globalThis.location = new URL("http://localhost/local-join");
      sessionStorage.setItem("pronto-token", JSON.stringify({ token: "t", user: { id: "g1", guest: true } }));
      const cfg = config({ mintedGuest: true, local: { cursor: "tab" } });
      cfg.schema.stat.durability = "server";
      cfg.schema.cursor = { fields: [{ name: "id", type: "string" }, { name: "player_id", type: "string", ref: "player" }] };
      const store = createStore(fake.base, cfg);
      await store.add("cursor", [{ id: "page", player_id: "p1" }]);
      const opts = { filter: "id=eq.page", select: "*,player(name)" };
      let name;
      const stop = store.subscribe("cursor", () => { name = [...globalThis.__prontoViews.values()][0].view.toArray[0]?.player.name; }, opts);
      try {
        assert((await store.query("cursor", null, opts))[0].player.name === "Ana", "local row joins its remote dependency");
        await tick(20);
        store.seedReads(new Map([["/crud/stat?select=*&id=eq.s1", JSON.stringify([{ id: "s1", games: 999 }])]]), { at: globalThis.location.href });
        fake.update("player", "p1", { name: "Remote change" }, 20);
        await until(() => name === "Remote change", "remote embed changed the local view");
        const answer = await store.query("stat", null, { filter: "id=eq.s1" });
        assert(Number(answer[0].games) === 2, "a local base does not hide its remote dependency's invalidation");
      } finally {
        stop(); globalThis.location = previousLocation;
        if (previousToken === null) sessionStorage.removeItem("pronto-token");
        else sessionStorage.setItem("pronto-token", previousToken);
      }
    });
  },
});
