import { strict as assert } from "node:assert";
import fc from "npm:fast-check@4.11.0";
import { sharedInputs } from "../battery-inputs.ts";
import { machineInputs, machineWitnesses } from "../machine-battery-inputs.ts";
import { type CallSite, callSites, checkApp, exercise } from "../check-battery.ts";
import type { EntityDef } from "../arbitrary.ts";

Deno.test("shared draws preserve seeded coverage and generate each input only once", () => {
  const inputs = fc.array(fc.integer(), { maxLength: 5 }).chain((rows) => fc.record({ rows: fc.constant(rows), extra: fc.integer() }));
  let draws = 0;
  const generate = inputs.generate.bind(inputs);
  inputs.generate = (rng, bias) => { draws++; return generate(rng, bias); };
  const propertyFor = sharedInputs(inputs);
  for (const seed of [0, 42]) {
    const expected: unknown[] = [];
    fc.check(fc.property(inputs, (input) => { expected.push(input); return true; }), { seed, numRuns: 25 });
    const actual: unknown[] = [];
    fc.check(propertyFor((input) => { actual.push(input); return true; }), { seed, numRuns: 25 });
    assert.deepEqual(actual, expected);
    const before = draws;
    const repeated: unknown[] = [];
    fc.check(propertyFor((input) => { repeated.push(input); return true; }), { seed, numRuns: 25 });
    assert.equal(draws, before);
    assert.deepEqual(repeated, expected);
  }
});

Deno.test("shared draws retain shrinking and counterexample replay across predicates", () => {
  const inputs = fc.array(fc.integer({ min: -100, max: 100 }), { minLength: 1, maxLength: 8 })
    .chain((rows) => fc.record({ rows: fc.constant(rows), divisor: fc.integer({ min: 1, max: 10 }) }));
  const propertyFor = sharedInputs(inputs);
  fc.check(propertyFor(() => true), { seed: 0, numRuns: 100 });
  for (const predicate of [
    (input: { rows: number[]; divisor: number }) => input.rows.every((row) => row < 20),
    (input: { rows: number[]; divisor: number }) => input.rows.length < input.divisor,
  ]) {
    const expected = fc.check(fc.property(inputs, predicate), { seed: 0, numRuns: 100 });
    const actual = fc.check(propertyFor(predicate), { seed: 0, numRuns: 100 });
    assert.equal(expected.failed, true);
    assert.notEqual(expected.counterexamplePath, null);
    for (const key of ["failed", "counterexample", "counterexamplePath", "numShrinks", "numRuns", "numSkips"] as const) {
      assert.deepEqual(actual[key], expected[key], key);
    }
    const replay = fc.check(propertyFor(predicate), { seed: 0, path: expected.counterexamplePath!, numRuns: 100 });
    assert.deepEqual(replay.counterexample, expected.counterexample);
  }
});

Deno.test("shared draws retain each property's hooks", () => {
  const previous = fc.readConfigureGlobal();
  let before = 0, after = 0;
  try {
    fc.configureGlobal({ beforeEach: () => { before++; }, afterEach: () => { after++; } });
    const propertyFor = sharedInputs(fc.integer());
    fc.check(propertyFor(() => true), { seed: 0, numRuns: 10 });
    fc.check(propertyFor(() => true), { seed: 0, numRuns: 10 });
    assert.equal(before, 20);
    assert.equal(after, 20);
  } finally {
    fc.resetConfigureGlobal();
    fc.configureGlobal(previous);
  }
});

Deno.test("call sites keep separate compartments, parameters and immutable inputs", async () => {
  const inputs = fc.record({ state: fc.constant({ items: [{ id: "original" }] }), event: fc.constant({ type: "click" }) });
  const propertyFor = sharedInputs(inputs);
  const source = `let calls = 0;
({ context, event }, params) => {
  calls += 1;
  if (calls > 8) throw new Error("shared compartment");
  if (context.items[0].id !== "original") throw new Error("shared mutation");
  if (params.mutate) context.items[0].id = "changed";
  return {updates: []};
};`;
  const options = { numRuns: 4 };
  const first = await exercise("first", "handler", source, inputs, { params: { mutate: false } }, options, propertyFor);
  const mutating = await exercise("mutating", "handler", source, inputs, { params: { mutate: true } }, options, propertyFor);
  const last = await exercise("last", "handler", source, inputs, { params: { mutate: false } }, options, propertyFor);
  assert.equal(first.error, undefined);
  assert.match(mutating.error ?? "", /read only|readonly|Cannot assign/);
  assert.equal(last.error, undefined);
  assert.equal(last.runs, first.runs);
  assert.equal(last.maxFuel, first.maxFuel);
});

Deno.test("exercise catches a handler that breaks or throws when context.rows order is reversed", async () => {
  const inputs = fc.record({
    state: fc.constant({
      items: [{ id: "1" }],
      rows: { cards: [{ id: "a" }, { id: "b" }] },
    }),
    event: fc.constant({ type: "mutation" }),
  });
  const propertyFor = sharedInputs(inputs);
  const orderFragile = `({ context }) => {
    if (context.rows.cards[0].id !== "a") return { updates: "bad" };
    return { updates: [] };
  };`;
  const res = await exercise("fragile", "handler", orderFragile, inputs, { params: {} }, { numRuns: 1 }, propertyFor);
  assert.match(res.error ?? "", /on reversed row order/);

  const orderThrow = `({ context }) => {
    if (context.rows.cards[0].id !== "a") throw new Error("unexpected first row");
    return { updates: [] };
  };`;
  const resThrow = await exercise("thrower", "handler", orderThrow, inputs, { params: {} }, { numRuns: 1 }, propertyFor);
  assert.match(resThrow.error ?? "", /on reversed row order: unexpected first row/);
});

Deno.test("battery honors each module's declared Statechart grant", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/shell/handlers`, { recursive: true });
    await Deno.mkdir(`${dir}/shell/validations`, { recursive: true });
    await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
    const body = `const step = Statechart({initial: "a", states: {a: {final: false, on: {GO: {target: "b"}}}, b: {final: true, on: {}}}}, {guard: () => true, reduce: (row, arrow) => ({...row, phase: arrow.target})});
      if (step({phase: "a"}, {kind: "GO"}).phase !== "b") throw new Error("wrong phase");`;
    for (const name of ["allowed", "denied"]) await Deno.writeTextFile(`${dir}/shell/handlers/${name}.js`, `({ context, event }) => { ${body} return {updates: []}; }`);
    await Deno.writeTextFile(`${dir}/shell/validations/allowed.js`, `({ context, event }) => { ${body} return true; }`);
    await Deno.writeTextFile(`${dir}/shell/screens/home.html`, '<main data-live="note"><button data-on-click="allowed"></button><button data-on-click="denied"></button></main>');
    await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify({
      schema: { note: { durability: "device", fields: [{ name: "id", type: "text", pk: true }] } },
      routes: [{ screen: "home", files: { html: "shell/screens/home.html", handlers: ["shell/handlers/allowed.js", "shell/handlers/denied.js"] } }],
      validations: { note: { allowed: { src: "shell/validations/allowed.js" } } },
      endowments: { "shell/handlers/allowed.js": ["Statechart"], "shell/validations/allowed.js": ["Statechart"] },
    }));
    const checked = await checkApp(new URL(`file://${dir}/`), { numRuns: 2 });
    const allowed = checked.exercised.find((run) => run.path === "shell/handlers/allowed.js");
    const validation = checked.exercised.find((run) => run.path === "shell/validations/allowed.js");
    const denied = checked.exercised.find((run) => run.path === "shell/handlers/denied.js");
    assert.equal(allowed?.error, undefined);
    assert.ok((allowed?.maxFuel ?? 0) > 0);
    assert.equal(validation?.error, undefined);
    assert.match(denied?.error ?? "", /Statechart is not endowed/);
    assert.equal(checked.findings.length, 1);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("machine effect inputs retain call-site context throughout nested actions", () => {
  const leaf = (name: string) => ({ type: name, params: { column: "topic" } });
  const effect = (name: string) => ({ op: "create", entity: "job", values: { input: leaf(name), value: { type: "event", params: { field: "value" } } } });
  const chart = { field: "status", initial: "editing", states: { editing: {
    initial: "ready", states: { ready: {
      entry: { effect: effect("entry-input") }, exit: [{ effect: [effect("exit-input")] }],
      on: { submit: { effect: effect("submit-input"), actions: [{ effect: [effect("action-input")] }] } },
      onDone: { effect: effect("done-input") },
    } },
  } } };
  const sites = callSites(`<div data-live="form" data-machine='${JSON.stringify(chart)}'></div>`);
  for (const name of ["entry-input", "exit-input", "submit-input", "action-input", "done-input"]) {
    assert.deepEqual(sites.get(name), [{ table: "form", leaf: true, ...(["submit-input", "action-input"].includes(name) ? { event: "submit", guards: [] } : name === "done-input" ? { event: undefined, guards: [] } : {}), params: { column: "topic" } }]);
  }
  assert.equal(sites.has("event"), false);
  const shared = { field: "status", initial: "a", states: { a: {
    on: { go: { guard: "shared", target: "a" } }, after: { shared: "a" },
  } } };
  assert.deepEqual(callSites(`<div data-live="form" data-machine='${JSON.stringify(shared)}'></div>`).get("shared"), [
    { table: "form", leaf: true, event: "go", guards: [] }, { table: "form", delay: true },
  ]);
});

Deno.test("battery exercises a module referenced only by an effect input", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/shell/handlers`, { recursive: true });
    await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
    await Deno.writeTextFile(`${dir}/shell/handlers/input.js`, `({ context, event }, params) => {
      if (params.column !== "ready") throw new Error("missing literal parameters");
      if (context.items.length !== 1 || "rows" in context) throw new Error("wrong leaf world");
      for (const row of context.items) if (typeof row[params.column] !== "boolean") throw new Error("wrong row domain");
      return context.items.length;
    }`);
    await Deno.writeTextFile(`${dir}/shell/handlers/world.js`, `({ context }) => context.rows.form.length`);
    const chart = { field: "status", initial: "editing", states: { editing: { on: { submit: {
      effect: { op: "create", entity: "job", values: { input: { type: "input", params: { column: "ready" } }, invalid: { type: "world" } } },
    } } } } };
    await Deno.writeTextFile(`${dir}/shell/screens/home.html`, `<main data-live="form" data-machine='${JSON.stringify(chart)}'></main>`);
    await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify({
      schema: { form: { durability: "device", fields: [{ name: "id", type: "text", pk: true }, { name: "ready", type: "bool" }] } },
      routes: [{ screen: "home", files: { html: "shell/screens/home.html", handlers: ["shell/handlers/input.js", "shell/handlers/world.js"] } }],
    }));
    const checked = await checkApp(new URL(`file://${dir}/`), { numRuns: 10 });
    assert.equal(checked.findings.length, 1);
    assert.equal(checked.findings[0].path, "shell/handlers/world.js");
    assert.equal(checked.exercised.length, 2);
    assert.equal(checked.exercised[0].error, undefined);
    assert.equal(checked.exercised[0].table, "form");
    assert.equal(checked.exercised[0].runs, 10);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("named delays receive only the held row and after event", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/shell/handlers`, { recursive: true });
    await Deno.mkdir(`${dir}/shell/screens`, { recursive: true });
    await Deno.writeTextFile(`${dir}/shell/handlers/delay.js`, `({ context, event }) => {
      if ("rows" in context || context.items.length > 1 || event.type !== "after") throw new Error("wrong delay input");
      return 10;
    }`);
    const chart = {field:"phase",initial:"a",states:{a:{after:{delay:"a"}}}};
    await Deno.writeTextFile(`${dir}/shell/screens/home.html`, `<div data-live="form" data-machine='${JSON.stringify(chart)}'></div>`);
    await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify({schema:{form:{durability:"device",fields:[{name:"id",type:"text",pk:true}]}},routes:[{screen:"home",files:{html:"shell/screens/home.html",handlers:["shell/handlers/delay.js"]}}]}));
    const result = await checkApp(new URL(`file://${dir}/`), { numRuns: 20 });
    assert.deepEqual(result.findings, []);
    assert.equal(result.exercised[0].delay, true);
  } finally { await Deno.remove(dir, { recursive: true }); }
});

Deno.test("guarded leaf calls test partial functions only after the chart guard and expose empty coverage", async () => {
  const inputs = fc.constant({ state: { items: [{ enabled: [{ id: "a", label: "A" }] }] }, event: { type: "click", from: "a" } });
  const site = { leaf: true, guards: [{ ref: { type: "has" }, accepts: true }] };
  const guards = new Map([["has", { source: '({context,event}) => context.items[0].enabled.some(item => item.id === event.from)', endowments: [] }]]);
  const source = '({context,event}) => context.items[0].enabled.find(item => item.id === event.from).label';
  const run = await exercise("label", "handler", source, inputs, site, { numRuns: 10, guardSources: guards });
  assert.equal(run.error, undefined);
  assert.equal(run.admittedCalls, 20);
  const rejected = fc.constant({ state: { items: [{ enabled: [] }] }, event: { type: "click", from: "a" } });
  const empty = await exercise("label", "handler", source, rejected, site, { numRuns: 10, guardSources: guards });
  assert.match(empty.error ?? "", /coverage gap/);
  const broken = await exercise("label", "handler", '() => { throw new Error("broken action"); }', inputs, site, { numRuns: 10, guardSources: guards });
  assert.match(broken.error ?? "", /broken action/);
});

Deno.test("chart call sites retain event selectors, fixed read filters and ordered candidate guards", () => {
  const chart = { field: "phase", initial: "ready", states: { ready: { on: { "keydown@picker": [
    { guard: "first", assign: { value: "one" } },
    { guard: { type: "second", params: { key: "Enter" } }, assign: { value: "two" } },
  ] } } } };
  const sites = callSites(`<div data-live="ui" data-filter="id=eq.the" data-machine='${JSON.stringify(chart)}'><input id="picker"></div>`);
  const second = sites.get("two")![0];
  assert.equal(second.filter, "id=eq.the");
  assert.equal(second.event, "keydown@picker");
  assert.deepEqual(second.guards, [{ ref: { type: "first" }, accepts: false }, { ref: { type: "second", params: { key: "Enter" } }, accepts: true }]);
});

Deno.test("machine domains preserve fixed singleton reads and derive origins and relational witnesses from markup", () => {
  const entity = { table: "ui", durability: "tab", fields: [{ name: "id", type: "string" }, { name: "active", type: "string" }, { name: "all", type: "json", bounds: { kind: "array" as const, maxItems: 2, items: { kind: "object" as const, fields: { id: { kind: "string" as const, sizeMax: 8 } } } } }], seed: [{ id: "wrong", active: "", all: [{ id: "chosen" }] }] };
  const site = { table: "ui", leaf: true, filter: "id=eq.singleton", event: "click", origins: ["pick-{id}"] };
  const base = fc.constant({ state: { items: [entity.seed[0]] }, event: { type: "input" } });
  const samples = fc.sample(machineInputs(base, entity, site), { seed: 0, numRuns: 100 });
  assert.ok(samples.every((sample) => (sample.state as { items: { id: string }[] }).items[0].id === "singleton"));
  assert.ok(samples.some((sample) => (sample.event as { from: string }).from === "pick-chosen"));
  const witnesses = machineWitnesses(entity, site);
  let found = false;
  for (const sample of witnesses) {
    const row = (sample.state as { items: { id: string; active: string }[] }).items[0];
    assert.equal(row.id, "singleton");
    if (row.active === "chosen" && (sample.event as { from: string }).from === "pick-chosen") { found = true; break; }
  }
  assert.ok(found);
  const keyboard = fc.sample(machineInputs(base, entity, { ...site, event: "keydown@list" }), { seed: 0, numRuns: 100 });
  assert.ok(keyboard.every((sample) => (sample.event as { from: string }).from === "list"));
  assert.ok(keyboard.some((sample) => (sample.event as { shiftKey: boolean }).shiftKey));
});

Deno.test("literal read equality uses numeric values and rejects unsupported or out-of-domain literals and seeds", () => {
  const entity = { table: "ui", durability: "tab", fields: [{ name: "amount", type: "double", bounds: { intMin: -1, intMax: 2 } }, { name: "enabled", type: "bool" }] };
  const base = fc.constant({ state: { items: [{ amount: 0, enabled: true }] }, event: { type: "click" } });
  const input = fc.sample(machineInputs(base, entity, { filter: "amount=eq.1.5&enabled=eq.false" }), 1)[0];
  assert.deepEqual((input.state as { items: unknown[] }).items, [{ amount: 1.5, enabled: false }]);
  for (const filter of ["amount=eq.NaN", "amount=eq.1.50", "amount=eq.3", "enabled=eq.maybe", "missing=eq.a", "amount=eq.1&amount=eq.2"]) {
    assert.throws(() => machineInputs(base, entity, { filter }), /literal|declared/);
  }
  assert.throws(() => machineInputs(base, { ...entity, fields: [{ name: "amount", type: "json" }] }, { filter: "amount=eq.1" }), /unsupported/);
  assert.throws(() => machineWitnesses({ ...entity, seed: [{ amount: 5, enabled: true }] }, {}).next(), /seed\[0\].amount.*outside declared/);
  const shaped = { table: "ui", durability: "tab", fields: [{ name: "options", type: "json", bounds: { kind: "array" as const, maxItems: 2, items: { kind: "string" as const, sizeMax: 4 } } }], seed: [{ options: [null] }] };
  assert.throws(() => machineWitnesses(shaped, {}).next(), /seed\[0\].options\[0\].*outside declared/);
});

Deno.test("guard witness search has a per-call budget and cannot turn exhaustion into coverage", async () => {
  const input = { state: { items: [{}] }, event: { type: "click" } };
  const site = { leaf: true, guards: [{ ref: { type: "never" }, accepts: true }] };
  const guards = new Map([["never", { source: '() => false', endowments: [] }]]);
  function* witnesses() { while (true) yield input; }
  const run = await exercise("action", "handler", '() => 1', fc.constant(input), site, { numRuns: 3, witnessLimit: 5, guardSources: guards, witnesses: witnesses() });
  assert.equal(run.witnessesTried, 5);
  assert.equal(run.witnessBudgetExhausted, true);
  assert.equal(run.admittedCalls, 0);
  assert.match(run.error ?? "", /coverage gap.*witness budget exhausted/);
  const accepts = new Map([["never", { source: '({event}) => event.type === "accept"', endowments: [] }]]);
  const accepted = await exercise("action", "handler", '() => 1', fc.constant({ ...input, event: { type: "accept" } }), site, { numRuns: 3, witnessLimit: 5, guardSources: accepts, witnesses: witnesses() });
  assert.equal(accepted.error, undefined);
  assert.equal(accepted.witnessBudgetExhausted, true);
  assert.equal(accepted.admittedCalls, 6);
});

Deno.test("schema witnesses cover both matching and distinct scalar references and singleton string lists", () => {
  const entity = { table: "ui", durability: "tab", fields: [
    { name: "id", type: "string" }, { name: "active", type: "string" }, { name: "choice", type: "string" },
    { name: "selected", type: "json", bounds: { kind: "array" as const, maxItems: 2, items: { kind: "string" as const, sizeMax: 8 } } },
    { name: "all", type: "json", bounds: { kind: "array" as const, maxItems: 2, items: { kind: "object" as const, fields: { id: { kind: "string" as const, sizeMax: 8 } } } } },
  ], seed: [{ id: "the", active: "", choice: "before", selected: [], all: [{ id: "after" }] }] };
  let same = false, different = false, selected = false;
  for (const input of machineWitnesses(entity, { filter: "id=eq.the", event: "keydown@list" })) {
    const row = (input.state as { items: { active: string; choice: string; selected: string[] }[] }).items[0];
    same ||= row.active === "after" && row.choice === "after";
    different ||= row.active === "after" && row.choice === "before";
    selected ||= row.active === "after" && row.selected.includes("after");
    if (same && different && selected) break;
  }
  assert.ok(same && different && selected);
});

Deno.test("a long projection cannot exhaust witnesses before a sibling projection supplies a matching key", () => {
  const bounds = { kind: "array" as const, maxItems: 100, items: { kind: "object" as const, fields: { id: { kind: "string" as const, sizeMax: 8 } } } };
  const entity = { table: "ui", durability: "tab", fields: [{ name: "id", type: "string" }, { name: "choiceKey", type: "string" }, { name: "all", type: "json", bounds }, { name: "enabled", type: "json", bounds }],
    seed: [{ id: "the", choiceKey: "", all: Array.from({ length: 100 }, (_, i) => ({ id: `item${i}` })), enabled: [{ id: "target" }] }] };
  let tried = 0, found = false;
  for (const input of machineWitnesses(entity, { filter: "id=eq.the", event: "click", origins: ["option-{id}"] })) {
    if (++tried > 4096) break;
    if ((input.state as { items: { choiceKey: string }[] }).items[0].choiceKey === "target" && (input.event as { from?: string }).from === "option-target") { found = true; break; }
  }
  assert.ok(found, `no correlated witness within ${tried} attempts`);
});

Deno.test("pointer gestures exercise the normalized chart bounds and interior", () => {
  const entity = { table: "ui", durability: "tab", fields: [{ name: "id", type: "string" }] };
  const site = { event: "pointermove@chart" };
  const base = fc.constant({ state: { items: [{ id: "one" }] }, event: {} });
  const samples = fc.sample(machineInputs(base, entity, site), 32);
  for (const { event } of samples) {
    const { pointerX, pointerY } = event as Record<string, number>;
    for (const value of [pointerX, pointerY]) assert.ok(Number.isInteger(value) && value >= 0 && value <= 1000);
  }
  const witnesses = machineWitnesses(entity, site);
  for (const x of [0, 500, 1000]) {
    assert.deepEqual(witnesses.next().value?.event, { type: "pointermove", from: "chart", pointerX: x, pointerY: x });
  }
});

Deno.test("scroll inputs and witnesses stay within normalized bounds", () => {
  const entity: EntityDef = { table: "item", durability: "tab", fields: [{ name: "id", type: "string" }] };
  for (const event of ["scroll", "scrollend"]) {
    const site: CallSite = { role: "guard", event: `${event}@list` } as CallSite;
    const samples = fc.sample(
      machineInputs(fc.constant({ state: { items: [{ id: "a" }] }, event: { type: event } }), entity, site),
      { seed: 7, numRuns: 20 },
    );
    for (const sample of samples) {
      const ev = sample.event as Record<string, unknown>;
      assert.equal(ev.type, event);
      assert.equal(ev.from, "list");
      assert.ok(Number.isInteger(ev.scrollY) && (ev.scrollY as number) >= 0 && (ev.scrollY as number) <= 1000);
      assert.ok(Number.isInteger(ev.scrollX) && (ev.scrollX as number) >= 0 && (ev.scrollX as number) <= 1000);
      assert.equal(typeof ev.atEnd, "boolean");
      assert.equal(typeof ev.atStart, "boolean");
    }
    const witnesses = [...machineWitnesses(entity, site)].map((w) => w.event as Record<string, unknown>);
    assert.ok(witnesses.some((e) => e.atStart === true && e.atEnd === false && e.scrollY === 0));
    assert.ok(witnesses.some((e) => e.atStart === false && e.atEnd === false && e.scrollY === 500));
    assert.ok(witnesses.some((e) => e.atStart === false && e.atEnd === true && e.scrollY === 1000));
    assert.ok(witnesses.some((e) => e.atStart === true && e.atEnd === true && e.scrollY === 0));
  }
});

Deno.test("typeahead witnesses distinguish matching initials without overriding filters or field bounds", () => {
  const entity = { table: "menu", durability: "tab", fields: [{ name: "prefix", type: "string", bounds: { sizeMax: 1 } }], seed: [{ prefix: "" }] };
  const sample = (keys: string, filter?: string) => machineWitnesses(entity, {
    event: "keydown@item", filter, guards: [{ accepts: true, ref: { type: "starts-with", params: { keys } } }],
  }).next().value;
  assert.deepEqual(sample("to"), {
    state: { items: [{ prefix: "t" }] },
    event: { type: "keydown", from: "item", key: "o", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, modified: false },
  });
  assert.deepEqual(sample("to", "prefix=eq.x")?.state, { items: [{ prefix: "x" }] });
  assert.deepEqual(sample("too")?.state, { items: [{ prefix: "" }] });
});

Deno.test("input witnesses include the guard's example value", () => {
  const site = { event: "input@code", params: { value: "148x" } };
  const input = machineWitnesses({ table: "otp", durability: "tab", fields: [] }, site).next().value;
  assert.deepEqual(input?.event, { type: "input", from: "code", value: "148x" });
});

Deno.test("a sample ending in a continuation cannot hide every mutation comparison", async () => {
  const dir = await Deno.makeTempDir();
  try {
    await Deno.mkdir(`${dir}/shell/handlers`, { recursive: true });
    await Deno.writeTextFile(`${dir}/shell/home.html`,
      '<main data-live="item" data-on-mutation="count" data-mutation-writes="summary"></main>');
    await Deno.writeTextFile(`${dir}/shell/handlers/count.js`, `({ context }) =>
      context.items.length ? { updates: [], then: { type: "later" } } : { updates: [] }`);
    const entity = { durability: "device", fields: [{ name: "id", type: "text", pk: true }] };
    await Deno.writeTextFile(`${dir}/shell/shell.json`, JSON.stringify({
      schema: { item: entity, summary: entity },
      routes: [{ screen: "home", files: { html: "shell/home.html", handlers: ["shell/handlers/count.js"] } }],
    }));
    const checked = await checkApp(new URL(`file://${dir}/`), { numRuns: 1, seed: 0 });
    const fold = checked.exercised.find((r) => r.role === "fold");
    assert.equal(fold?.error, undefined);
    assert.equal(fold?.runs, 100);
    assert.ok(fold.compared && fold.compared > 0);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
