import { describe, expect, it } from "@test/harness";
import { fakeDataSync } from "./data-sync-fake.ts";
import { selectWithFields } from "./seed-query.ts";
import type { Cluster, Schema } from "./screen-harness.ts";

const schema: Schema = {
  game_card: { fields: [{ name: "id", type: "uuid", ref: "game" }, { name: "state", type: "string" }] },
  game: { fields: [{ name: "id", type: "uuid" }, { name: "slug", type: "string" }, { name: "phase_id", type: "uuid", ref: "phase" }] },
  phase: { fields: [{ name: "id", type: "uuid" }, { name: "championship_id", type: "uuid", ref: "championship" }] },
  championship: { fields: [{ name: "id", type: "uuid" }, { name: "slug", type: "string" }] },
};
const tables = {
  game_card: [{ id: "other", state: "off" }, { id: "match", state: "off" }, { id: "missing", state: "off" }],
  game: [{ id: "other", slug: "other-game", phase_id: "p2" }, { id: "match", slug: "chosen&game", phase_id: "p1" }],
  phase: [{ id: "p1", championship_id: "c1" }, { id: "p2", championship_id: "c2" }],
  championship: [{ id: "c1", slug: "chosen-season" }, { id: "c2", slug: "other-season" }],
};

describe("seed queries use declared relationships", () => {
  it("filters aliased joins before projecting and applies inner joins before paging", async () => {
    const store = fakeDataSync(tables, { schema });
    expect(await store.query("game_card", "id.asc", {
      select: "id,game:id!inner(slug)", filter: "game.slug=eq.chosen%26game&limit=1",
    })).toEqual([{ id: "match", game: { slug: "chosen&game" } }]);
    expect(await store.query("game_card", "id.asc", {
      select: "id,game:id!inner()", filter: "game.slug=eq.chosen%26game",
    })).toEqual([{ id: "match", game: {} }]);
    expect(await store.query("game_card", "id.asc", {
      select: "id,game:id!inner(slug)", filter: "offset=1&limit=1",
    })).toEqual([{ id: "other", game: { slug: "other-game" } }]);
  });

  it("keeps a base row when an outer join's predicate leaves the embed null", async () => {
    const store = fakeDataSync(tables, { schema });
    expect(await store.query("game_card", "id.asc", {
      select: "id,game:id(slug)", filter: "game.slug=eq.chosen%26game",
    })).toEqual([
      { id: "match", game: { slug: "chosen&game" } },
      { id: "missing", game: null },
      { id: "other", game: null },
    ]);
  });

  it("propagates nested inner joins and filters through aliases", async () => {
    const store = fakeDataSync(tables, { schema });
    expect(await store.query("game_card", null, {
      select: "id,game:id!inner(stage:phase!inner(championship!inner(slug)))",
      filter: "game.stage.championship.slug=eq.chosen-season",
    })).toEqual([{ id: "match", game: { stage: { championship: { slug: "chosen-season" } } } }]);
  });

  it("accepts membership filters for both empty and populated seeds", async () => {
    const empty = fakeDataSync(Object.fromEntries(Object.keys(tables).map((t) => [t, []])), { schema });
    expect(await empty.query("game_card", null, { filter: "state=in.(off,on)" })).toEqual([]);
    const store = fakeDataSync(tables, { schema });
    expect((await store.query("game_card", null, { filter: "state=in.(off,on)" })).length).toBe(3);
    expect(await store.query("game_card", null, { filter: "state=in.(on)" })).toEqual([]);
  });

  it("answers PostgREST's logic trees, nested, negated and quoted", async () => {
    const store = fakeDataSync({ advance: [
      { id: "own", company: "x", solicitor: "a", centre: null, note: "a,b" },
      { id: "centre", company: "x", solicitor: "z", centre: "c", note: "(c d)" },
      { id: "neither", company: "x", solicitor: "z", centre: "d", note: null },
      { id: "elsewhere", company: "y", solicitor: "a", centre: "c", note: null },
    ] }, { schema: { advance: { fields: ["id", "company", "solicitor", "centre", "note"].map((name) => ({ name, type: "string" })) } } });
    const ids = async (filter: string) => (await store.query("advance", null, { filter })).map((r) => r.id);
    const mine = "company.eq.x,or(solicitor.in.(a,b),centre.in.(c))";
    expect(await ids(`and=(${mine})&limit=20&offset=0`)).toEqual(["own", "centre"]);
    // A tree a placeholder filled arrives encoded whole.
    expect(await ids(`and=(${encodeURIComponent(mine)})`)).toEqual(["own", "centre"]);
    expect(await ids("company=eq.x&or=(solicitor.eq.a,centre.eq.d)")).toEqual(["own", "neither"]);
    expect(await ids('or=(note.eq."a,b",note.in.("(c+d)"))')).toEqual(["own", "centre"]);
    expect(await ids("or=(solicitor.not.eq.z,note.not.is.null)")).toEqual(["own", "centre", "elsewhere"]);
    // SQL's third value: a comparison with null is unknown, and so is its negation.
    expect(await ids("not.or=(centre.eq.c,solicitor.eq.q)")).toEqual(["neither"]);
    expect(await ids("and=(not.and(centre.eq.c,company.eq.y))")).toEqual(["own", "centre", "neither"]);
    expect(await ids("or=(centre.neq.c,centre.not.in.(c))")).toEqual(["neither"]);
  });

  it("filters an embed by a logic tree", async () => {
    const store = fakeDataSync(tables, { schema });
    expect(await store.query("game_card", null, {
      select: "id,game:id!inner(slug)", filter: "game.or=(slug.like.chosen*,slug.is.null)",
    })).toEqual([{ id: "match", game: { slug: "chosen&game" } }]);
  });

  it("refuses invalid queries before inspecting an empty seed", async () => {
    const store = fakeDataSync(Object.fromEntries(Object.keys(tables).map((t) => [t, []])), { schema });
    const cases = [
      [{ select: "*,championship(slug)" }, /0 declared relationships/],
      [{ select: "*,game:id!inner(slug)", filter: "game.misspelled=eq.x" }, /unknown column game.misspelled/],
      [{ select: "*,game:id!inner(misspelled)" }, /unknown column game.misspelled/],
      [{ select: "*,game:id!inner(slug)", filter: "wrong.slug=eq.x" }, /not selected/],
      [{ filter: "misspelled=eq.x" }, /unknown column game_card.misspelled/],
      [{ filter: "state=in.off,on" }, /outside the grammar/],
      ...[
        "or=()", "or=state.eq.off", "or=(state.eq.off", "or=(state.eq.off))", "or=(state.eq.off,)", "or=(state)",
        'or=(state.in."(off)")', `or=(${encodeURIComponent("{oops},state.eq.off")})`,
        "and=(or(state.eq.off)x)", "or=(state.fts.off)", "or=(state.in.off)", 'or=(state.eq."off)', "xor=(state.eq.off)",
        'and=(or(state.eq."off"xstate.eq.on)',
      ].map((filter) => [{ filter }, /outside the grammar/] as const),
      [{ filter: "and=(state.eq.off,or(misspelled.eq.x,state.is.null))" }, /unknown column game_card.misspelled/],
      [{ filter: "wrong.or=(slug.eq.x)" }, /not selected/],
      [{ filter: "state=eq.off&" }, /outside the grammar/],
      [{ select: "*,game:id!unsupported(slug)" }, /outside the grammar/],
      [{ select: "state::text" }, /outside the grammar/],
      [{ order: "misspelled.asc" }, /unknown column game_card.misspelled/],
      [{ filter: "offset=-1" }, /outside the grammar/],
      [{ select: "*,...game:id(slug)" }, /outside the grammar/],
    ] as const;
    for (const [query, error] of cases) await expect(store.query("game_card", null, query)).rejects.toThrow(error);
    const brokenTarget = fakeDataSync(tables, { schema: { ...schema, game: { fields: [{ name: "slug", type: "string" }] } } });
    await expect(brokenTarget.query("game_card", null, { select: "*,game:id(slug)" })).rejects.toThrow(/unknown column game.id/);
    const ambiguous = fakeDataSync(tables, { schema: { ...schema, game_card: { fields: [
      ...schema.game_card.fields, { name: "another_game_id", type: "uuid", ref: "game" },
    ] } } });
    await expect(ambiguous.query("game_card", null, { select: "*,game(slug)" })).rejects.toThrow(/2 declared relationships/);
  });
});

describe("seed queries resolve cluster.relations", () => {
  const relCluster: Cluster = {
    keys: { home_feed: "id", game_archive: "id", team_lookup: "code" },
    schema: {
      home_feed: { fields: [{ name: "id", type: "uuid" }, { name: "home_code", type: "string" }, { name: "rank", type: "int" }] },
      game_archive: { fields: [{ name: "id", type: "uuid" }, { name: "slug", type: "string" }, { name: "played", type: "boolean" }] },
      team_lookup: { fields: [{ name: "code", type: "string" }, { name: "title", type: "string" }] },
    },
    relations: {
      home_feed: {
        game_archive: { target: "game_archive", from: "id", to: "id" },
        home: { target: "team_lookup", from: "home_code" },
      },
    },
  };
  const relTables = {
    home_feed: [
      { id: "g1", home_code: "FLA", rank: 1 },
      { id: "g2", home_code: "PAL", rank: 2 },
      { id: "g3", home_code: null, rank: 3 },
    ],
    game_archive: [
      { id: "g1", slug: "flamengo-x-vasco", played: false },
      { id: "g2", slug: "palmeiras-x-santos", played: true },
    ],
    team_lookup: [{ code: "FLA", title: "Flamengo" }],
  };

  it("joins view/computed relations, applies !inner and nested filters, and falls back to target pk", async () => {
    const store = fakeDataSync(relTables, relCluster);
    expect(await store.query("home_feed", "rank.asc", {
      select: "id,game:game_archive(slug),home(title)",
    })).toEqual([
      { id: "g1", game: { slug: "flamengo-x-vasco" }, home: { title: "Flamengo" } },
      { id: "g2", game: { slug: "palmeiras-x-santos" }, home: null },
      { id: "g3", game: null, home: null },
    ]);
    expect(await store.query("home_feed", "rank.asc", {
      select: "id,game:game_archive!inner(slug)",
      filter: "game.played=is.true&limit=1",
    })).toEqual([{ id: "g2", game: { slug: "palmeiras-x-santos" } }]);
    expect(await store.query("home_feed", "rank.asc", {
      select: "id,home!inner(title)",
      filter: "offset=0&limit=5",
    })).toEqual([{ id: "g1", home: { title: "Flamengo" } }]);
  });

  it("wakes subscriptions when a cluster.relations target table mutates", async () => {
    const store = fakeDataSync(relTables, relCluster);
    let wakes = 0;
    const unsub = store.subscribe("home_feed", () => { wakes++; }, { select: "id,home(title)" });
    await store.put("team_lookup", { code: "PAL", title: "Palmeiras" });
    await new Promise((r) => setTimeout(r, 10));
    unsub();
    expect(wakes).toBe(1);
  });

  it("refuses bad cluster.relations endpoints and undeclared embeds on empty seeds", async () => {
    const empty = { home_feed: [], game_archive: [], team_lookup: [] };
    await expect(fakeDataSync(empty, {
      ...relCluster,
      relations: { home_feed: { bad_from: { target: "game_archive", from: "missing_col", to: "id" } } },
    }).query("home_feed", null, { select: "id,bad_from(slug)" })).rejects.toThrow(/unknown column home_feed.missing_col/);
    await expect(fakeDataSync(empty, {
      ...relCluster,
      relations: { home_feed: { bad_to: { target: "game_archive", from: "id", to: "missing_col" } } },
    }).query("home_feed", null, { select: "id,bad_to(slug)" })).rejects.toThrow(/unknown column game_archive.missing_col/);
    await expect(fakeDataSync(empty, {
      ...relCluster,
      relations: { home_feed: { bad_target: { target: "missing_tbl", from: "id", to: "id" } } },
    }).query("home_feed", null, { select: "id,bad_target(id)" })).rejects.toThrow(/no table "missing_tbl"/);
    await expect(fakeDataSync(empty, relCluster).query("home_feed", null, { select: "id,unknown_rel(slug)" }))
      .rejects.toThrow(/0 declared relationships/);
    await expect(fakeDataSync({
      ...relTables,
      team_lookup: [
        { code: "FLA", title: "Flamengo" },
        { code: "FLA", title: "CR Flamengo" },
      ],
    }, relCluster).query("home_feed", "rank.asc", { select: "id,home(title)" }))
      .rejects.toThrow(/matched 2 rows/);
    const scoped = fakeDataSync({
      ...relTables,
      team_lookup: [
        { code: "FLA", title: "Flamengo (Alice)", owner: "alice" },
        { code: "FLA", title: "Flamengo (Bob)", owner: "bob" },
      ],
    }, {
      ...relCluster,
      me: "alice",
      access: { team_lookup: { scope: "group", user: "owner" } },
    });
    expect(await scoped.query("home_feed", "rank.asc", { select: "id,home(title)" })).toEqual([
      { id: "g1", home: { title: "Flamengo (Alice)" } },
      { id: "g2", home: null },
      { id: "g3", home: null },
    ]);
  });
});

describe("seed queries compute PostgREST aggregate selects", () => {
  const statSchema: Schema = {
    player_stat: {
      fields: [
        { name: "id", type: "uuid" },
        { name: "player_id", type: "uuid", ref: "player" },
        { name: "team_id", type: "string" },
        { name: "played", type: "int" },
        { name: "goals", type: "int" },
        { name: "minutes", type: "int" },
      ],
    },
    player: { fields: [{ name: "id", type: "uuid" }, { name: "name", type: "string" }] },
  };
  const statTables = {
    player_stat: [
      { id: "s1", player_id: "p1", team_id: "t1", played: 10, goals: 4, minutes: 800 },
      { id: "s2", player_id: "p1", team_id: "t1", played: null, goals: 2, minutes: 100 },
      { id: "s3", player_id: "p2", team_id: "t2", played: 5, goals: null, minutes: 450 },
      { id: "s4", player_id: "p2", team_id: null, played: 3, goals: 1, minutes: 200 },
      { id: "s5", player_id: "p3", team_id: "1", played: 2, goals: 0, minutes: 90 },
      { id: "s6", player_id: "p4", team_id: 1, played: 7, goals: 3, minutes: 600 },
    ],
    player: [{ id: "p1", name: "Ada" }],
  };

  it("evaluates ungrouped aggregates over populated and empty filter matches", async () => {
    const store = fakeDataSync(statTables, { schema: statSchema });
    expect(await store.query("player_stat", null, {
      select: "played:played.sum(),goals:goals.sum()",
      filter: "player_id=eq.p1&limit=1",
    })).toEqual([{ played: 10, goals: 6 }]);
    expect(await store.query("player_stat", null, {
      select: "played:played.sum(),goals:goals.sum(),total:count(),non_null_goals:goals.count(),avg_min:minutes.avg(),min_min:minutes.min(),max_min:minutes.max()",
      filter: "player_id=eq.none&limit=1",
    })).toEqual([{ played: null, goals: null, total: 0, non_null_goals: 0, avg_min: null, min_min: null, max_min: null }]);
    expect(await store.query("player_stat", null, {
      select: "count(),minutes.sum(),minutes.avg(),minutes.min(),minutes.max()",
      filter: "player_id=eq.p1",
    })).toEqual([{ count: 2, sum: 900, avg: 450, min: 100, max: 800 }]);
    expect(await store.query("player_stat", null, {
      select: "count()",
      filter: "player_id=eq.p1&offset=1",
    })).toEqual([]);
    const stringNumeric = fakeDataSync({
      player_stat: [
        { id: "s7", player_id: "p9", team_id: "9", played: "9", goals: 1, minutes: 10 },
        { id: "s8", player_id: "p9", team_id: "10", played: "10", goals: 2, minutes: 20 },
      ],
      player: [],
    }, { schema: statSchema });
    expect(await stringNumeric.query("player_stat", null, {
      select: "min_played:played.min(),max_played:played.max(),min_team:team_id.min(),max_team:team_id.max()",
    })).toEqual([{ min_played: "9", max_played: "10", min_team: "10", max_team: "9" }]);
  });

  it("groups aggregates by plain columns, preserves distinct key types, and orders by grouping columns", async () => {
    const store = fakeDataSync(statTables, { schema: statSchema });
    const grouped = await store.query("player_stat", null, {
      select: "team_id,total:minutes.sum(),n:count()",
    });
    expect(grouped).toEqual([
      { team_id: "t1", total: 900, n: 2 },
      { team_id: "t2", total: 450, n: 1 },
      { team_id: null, total: 200, n: 1 },
      { team_id: "1", total: 90, n: 1 },
      { team_id: 1, total: 600, n: 1 },
    ]);
    expect(await store.query("player_stat", null, {
      select: "team_id,total:minutes.sum()",
      filter: "player_id=eq.missing",
    })).toEqual([]);
    const expanded = selectWithFields("played:played.sum(),goals:goals.sum()", ["player_id"]);
    expect(await store.query("player_stat", "player_id.asc", { select: expanded, filter: "offset=1&limit=2" })).toEqual([
      { player_id: "p2", played: 8, goals: 1 },
      { player_id: "p3", played: 2, goals: 0 },
    ]);
  });

  it("refuses malformed, ambiguous, or invalid aggregate queries", async () => {
    const empty = fakeDataSync({ player_stat: [], player: [] }, { schema: statSchema });
    const bad = [
      [{ select: "*,count()" }, /outside the grammar/],
      [{ select: "*,minutes.sum()" }, /outside the grammar/],
      [{ select: "played:played.sum(),missing.sum()" }, /unknown column player_stat.missing/],
      [{ select: "team_id.sum()" }, /non-numeric column player_stat.team_id/],
      [{ select: "team_id.avg()" }, /non-numeric column player_stat.team_id/],
      [{ select: "minutes.sum(),goals.sum()" }, /duplicate select alias player_stat.sum/],
      [{ select: "minutes.sum()::int" }, /outside the grammar/],
      [{ select: "state::text" }, /outside the grammar/],
      [{ select: "minutes.median()" }, /outside the grammar/],
      [{ select: "count(),player:player_id(name)" }, /outside the grammar/],
      [{ select: "id,player:player_id(count())" }, /outside the grammar/],
      [{ select: "played:played.sum()", order: "minutes.desc" }, /order outside aggregate query/],
      [{ select: "team_id,total:minutes.sum()", order: "total.desc" }, /order outside aggregate query/],
      [{ select: "played:played.sum()", filter: "player.name=eq.Ada" }, /filter relationship "player" is not selected/],
    ] as const;
    for (const [query, error] of bad) await expect(empty.query("player_stat", null, query)).rejects.toThrow(error);

    const dirty = fakeDataSync({
      player_stat: [{ id: "bad", player_id: "p1", team_id: "t1", played: "abc", goals: 1, minutes: 10 }],
      player: [],
    }, { schema: statSchema });
    await expect(dirty.query("player_stat", null, { select: "played.sum()" })).rejects.toThrow(/non-numeric value/);
  });
});
