// When a retained screen's kinetic mount hears its return: once the rows that
// decide its props have been read again. The child's half, what it holds back
// while away, is kinetic_mount.test.ts.
import { assertEquals } from "jsr:@std/assert@1";
import { parseHTML } from "npm:linkedom@0.18.15";
import { kineticChild } from "../interpreter/kinetic-mount.js";
import { interpretScreen } from "../interpreter/screen.js";
import { screen } from "./touch_screen.ts";

type Row = Record<string, unknown>;

const HTML = `<section class="screen" data-screen="arena">
  <div data-live="lobby" data-filter="id=eq.the">
    <div data-live="race" data-filter="id=eq.{pick}">
      <div data-kinetic="run" data-prop-seed="{seed}" data-prop-clock="{clock}"></div>
    </div>
  </div>
</section>`;

const ROUTE = { screen: "arena", files: { html: "arena.html", css: "arena.css", handlers: [] }, states: ["loading", "populated"] };

const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

/** The arena on show, its reads answered at once until `hold(table)`, whose
 * release answers them with the rows as they stood when they were asked. */
async function arena(tables: Record<string, Row[]>) {
  const { document } = parseHTML("<!doctype html><html><head></head><body><div id=shell></div></body></html>");
  Object.assign(globalThis, {
    document,
    // The engine never arrives: what is asked is when the mount is told.
    fetch: (url: unknown) =>
      String(url).endsWith(".html")
        ? Promise.resolve(new Response(HTML))
        : String(url).endsWith(".css")
        ? Promise.resolve(new Response(""))
        : new Promise(() => {}),
  });
  const gates = new Map<string, Promise<void>>();
  const wakes = new Map<string, Set<() => unknown>>();
  const store = {
    query: async (table: string, _order: unknown, { filter }: { filter: string }) => {
      const rows = tables[table].filter((row) => `id=eq.${row.id}` === filter).map((row) => ({ ...row }));
      await gates.get(table);
      return rows;
    },
    subscribe: (table: string, wake: () => unknown) => {
      const on = wakes.get(table) ?? new Set();
      wakes.set(table, on.add(wake));
      return () => on.delete(wake);
    },
  };
  const handle = await interpretScreen(document.getElementById("shell"), "http://localhost/", ROUTE, store, {}, {
    handlers: false,
    units: { stage: { isolation: "realm", src: "stage.html", ports: { reads: ["race"], raises: {} } } },
    kinetic: { run: { presenter: "stage", engine: "engine.json" } },
  });
  // deno-lint-ignore no-explicit-any
  const mount = (document.querySelector("[data-kinetic]") as any)._prontoKinetic;
  const heard: string[] = [];
  let props: Row = {};
  const { update, resume } = mount;
  mount.update = (next: Row) => (props = next, update(next));
  mount.resume = () => (heard.push(`${props.seed} ${props.clock}`), resume());
  return {
    handle,
    heard,
    mount,
    wake: (table: string) => [...wakes.get(table) ?? []].forEach((wake) => wake()),
    hold(table: string) {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      gates.set(table, promise);
      return (failure?: Error) => (gates.delete(table), failure ? reject(failure) : resolve());
    },
  };
}

const rows = () => ({
  lobby: [{ id: "the", pick: "a" }],
  race: [{ id: "a", seed: "1", clock: "run" }, { id: "b", seed: "2", clock: "run" }],
});

Deno.test("a race in a nested region returns on that region's row, and the screen does not wait for it", async () => {
  // Regression: the outer region's return resumed every race under it, so one
  // whose own row was slow to load stepped and lifted on the row it had left.
  const tables = rows();
  const app = await arena(tables);
  app.handle.pause();
  Object.assign(tables.race[0], { seed: "9", clock: "hold" });
  const answer = app.hold("race");
  await app.handle.resume();
  await settled();
  assertEquals(app.heard, []);
  answer();
  await settled();
  assertEquals(app.heard.at(-1), "9 hold");
  assertEquals(new Set(app.heard).size, 1);
  app.handle.stop();
});

// Regression: with the screen back on show and its row still being read, the
// timeline's own controls ran the race the row was about to replace.
Deno.test("the timeline's PLAY and a step past the newest frame wait for a slow row", async () => {
  const tables = rows();
  const app = await arena(tables);
  const el = Object.assign(new EventTarget(), {
    dataset: { kinetic: "run" },
    closest: () => screen().root,
    ownerDocument: { defaultView: { CustomEvent, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} } },
  });
  type State = { tick: number };
  const child = kineticChild(el as unknown as HTMLElement, {
    decl: { bindings: {}, menu: {}, pause: [] },
    engine: {
      initState: (): State => ({ tick: 0 }),
      advanceFrame: (s: State) => ({ tick: s.tick + 1 }),
      saveState: (s: State) => ({ ...s }),
      loadState: (s: State) => ({ ...s }),
      optionsOf: () => ({}),
      viewOf: (s: State) => s,
      commandOf: () => ({}),
      commandWidth: 1,
      encodeCommand: () => Uint8Array.of(0),
      decodeCommand: () => ({}),
      milestones: () => [],
      milestoneSnapshots: [],
    },
    sound: null,
    presenter: { reading: 0, settled: () => Promise.resolve(), frame() {}, destroy() {} },
    schedule: () => 1,
    cancel: () => {},
  });
  for (const verb of ["update", "suspend", "resume"] as const) {
    const told = app.mount[verb];
    // deno-lint-ignore no-explicit-any
    app.mount[verb] = (next?: any) => (told(next), child[verb](next));
  }
  child.update({ seed: "1", clock: "run" });
  const { document, Event } = parseHTML("<main></main>");
  const main = document.querySelector("main")!;
  child.host.mountControls(main);
  // deno-lint-ignore no-explicit-any
  const at = (name: string) => main.querySelector(`.kc-${name}`) as any;
  const press = (name: string) => at(name).disabled || at(name).dispatchEvent(new Event("click"));
  child.host.pump(20);

  app.handle.pause();
  tables.race[0].seed = "9";
  const answer = app.hold("race");
  await app.handle.resume();
  await settled();
  const waits = () => assertEquals([at("play").disabled, at("next").disabled, child.host.isPlaying(), child.host.getCurrentTick()], [true, true, false, 1]);
  waits();
  press("play");
  press("next");
  waits();
  answer();
  await settled();
  assertEquals([at("play").disabled, at("next").disabled, child.host.isPlaying(), child.host.getCurrentTick()], [false, false, true, 0], "the new race plays");

  press("play");
  app.handle.pause();
  assertEquals([at("play").disabled, at("next").disabled], [true, true], "a paused race's controls hear the leave too");
  await app.handle.resume();
  await settled();
  assertEquals([at("play").disabled, at("next").disabled, child.host.isPlaying()], [false, false, false], "one its player paused is the player's again");
  child.destroy();
  app.handle.stop();
});

Deno.test("a race whose nested read is moved by the row around it returns on the row it moved to", async () => {
  const tables = rows();
  const app = await arena(tables);
  app.handle.pause();
  tables.lobby[0].pick = "b";
  const answer = app.hold("lobby");
  const returned = app.handle.resume();
  await settled();
  assertEquals(app.heard, []);
  answer();
  await returned;
  await settled();
  assertEquals(new Set(app.heard), new Set(["2 run"]));
  app.handle.stop();
});

Deno.test("a race waits on when the read it was moved to fails, though the one before it answered", async () => {
  const tables = rows();
  const app = await arena(tables);
  app.handle.pause();
  tables.lobby[0].pick = "b";
  const lobby = app.hold("lobby");
  const returned = app.handle.resume();
  await settled();
  const race = app.hold("race");
  lobby();
  await settled();
  race(new Error("the store is down"));
  await returned;
  await settled();
  assertEquals(app.heard, []);
  app.handle.stop();
});

Deno.test("a read asked before the leave does not return the race", async () => {
  const tables = rows();
  const app = await arena(tables);
  const answer = app.hold("race");
  app.wake("race");
  await settled();
  app.handle.pause();
  tables.race[0].seed = "9";
  await app.handle.resume();
  answer();
  await settled();
  assertEquals(new Set(app.heard), new Set(["9 run"]));
  app.handle.stop();
});

Deno.test("a screen left again before its rows answer keeps its race waiting", async () => {
  const app = await arena(rows());
  app.handle.pause();
  const answer = app.hold("race");
  await app.handle.resume();
  app.handle.pause();
  answer();
  await settled();
  assertEquals(app.heard, []);
  app.handle.stop();
});
