// The kinetic child's wiring (kinetic-mount.js) over a counting engine, a
// presenter that draws nothing and the terminal's own input mappers: what the
// row hands in (seed, input, clock) and what the race hands out (milestones,
// menu presses) as events on the mount.
import { assert, assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { kineticChild } from "../interpreter/kinetic-mount.js";
import { ProgramError } from "../interpreter/fragment.js";
import { createKineticHost, createKineticInput } from "../interpreter/kinetic.js";
import { packInputs } from "../interpreter/kinetic-milestones.js";
import { screen } from "./touch_screen.ts";
import { parseHTML } from "linkedom";

type Cmd = { up: boolean };
type State = { tick: number; seed: number; ups: number; laps: number; events: { type: string }[] };

const engine = {
  rateHz: 60,
  initState: (seed: number, options: { laps: number }): State => ({ tick: 0, seed, ups: 0, laps: options.laps, events: [] }),
  advanceFrame: (s: State, cmd: Cmd): State => ({ ...s, tick: s.tick + 1, ups: s.ups + (cmd.up ? 1 : 0), events: s.tick + 1 === 3 ? [{ type: "go" }] : [] }),
  saveState: (s: State) => structuredClone(s),
  loadState: (s: State) => structuredClone(s),
  optionsOf: (props: Record<string, string>) => ({ laps: Number(props.laps) }),
  viewOf: (s: State) => s,
  commandOf: (poll: Record<string, boolean>): Cmd => ({ up: !!poll.up }),
  commandWidth: 1,
  encodeCommand: (cmd: Cmd) => Uint8Array.of(cmd.up ? 1 : 0),
  decodeCommand: (bytes: Uint8Array): Cmd => ({ up: bytes[0] === 1 }),
  milestones: (s: State) => s.events.map(() => ({ kind: "start" })),
  milestoneSnapshots: ["start"],
};

const decl = {
  bindings: { up: ["ArrowUp", "gamepad:axis:1:-"] },
  menu: { up: ["ArrowUp", "gamepad:axis:1:-"], confirm: ["Enter"] },
  pause: ["Escape"],
};

/** A mount: an element whose events are recorded, and a frame clock the test
 * turns by hand, in `win` and on the screen `within` (none: no screen). */
const quietWindow = { CustomEvent, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} };
function mount(overrides: Record<string, unknown> = {}, { win = quietWindow as object, within = screen().root as Element | null } = {}) {
  const raised: { type: string; detail: Record<string, unknown> }[] = [];
  const target = new EventTarget();
  target.addEventListener("milestone", (e) => raised.push({ type: "milestone", detail: (e as CustomEvent).detail }));
  target.addEventListener("menu", (e) => raised.push({ type: "menu", detail: (e as CustomEvent).detail }));
  target.addEventListener("replayed", (e) => raised.push({ type: "replayed", detail: (e as CustomEvent).detail }));
  const frames: FrameRequestCallback[] = [];
  const el = {
    dataset: { kinetic: "race" } as Record<string, string>,
    closest: () => within,
    ownerDocument: { defaultView: win },
    dispatchEvent: (e: Event) => target.dispatchEvent(e),
  };
  const presenter = { reading: 0, settled: () => Promise.resolve(), frame() {}, destroy() {} };
  const child = kineticChild(el as unknown as HTMLElement, {
    decl,
    engine,
    sound: null,
    presenter,
    schedule: (fn: FrameRequestCallback) => frames.push(fn),
    cancel: () => {},
    ...overrides,
  });
  // deno-lint-ignore no-explicit-any
  const key = (input: any, code: string, down: boolean) => input.inputs._handleKeyEvent(code, down, { code });
  /** Runs the menu's frame poll once. */
  const pollMenu = () => frames.shift()!(0);
  return { child, el, raised, key, pollMenu };
}

/** The terminal's own mappers, each kept as it is made: the car's first, the
 * menu's last. */
const recording = (made: ReturnType<typeof createKineticInput>[]) => (opts: Parameters<typeof createKineticInput>[0]) => {
  const input = createKineticInput(opts);
  made.push(input);
  return input;
};

Deno.test("a new seed on the row is a new race, from the row's options", () => {
  const { child } = mount();
  child.update({ seed: "7", laps: "3", input: "car", clock: "hold" });
  for (let i = 0; i < 5; i++) child.host.stepTick();
  assertEquals(child.host.getState().tick, 5);
  child.update({ seed: "7", laps: "3", input: "car", clock: "hold" });
  assertEquals(child.host.getState().tick, 5, "the same seed keeps the race");
  child.update({ seed: "8", laps: "2", input: "car", clock: "hold" });
  assertEquals(child.host.getState(), { tick: 0, seed: 8, ups: 0, laps: 2, events: [] });
});

Deno.test("what the row changes mid-race reaches the engine in the frame's command", () => {
  const seen: unknown[] = [];
  const { child } = mount({
    engine: {
      ...engine,
      commandOf: (poll: Record<string, boolean>, props: Record<string, string>) => {
        seen.push([props.input, props.laps]);
        return engine.commandOf(poll);
      },
    },
  });
  child.update({ seed: "7", laps: "3", input: "car", clock: "hold" });
  child.host.stepTick();
  child.update({ seed: "7", laps: "4", input: "car", clock: "hold" });
  child.host.stepTick();
  child.update({ seed: "7", laps: "4", input: "menu", clock: "hold" });
  child.host.stepTick();
  assertEquals(seen, [["car", "3"], ["car", "4"], ["menu", "4"]]);
});

Deno.test("an engine with a large state keeps the history it names", () => {
  const { child } = mount({ engine: { ...engine, historyLimit: 10 } });
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  for (let i = 0; i < 30; i++) child.host.stepTick();
  assert(child.host.getMinTick() >= 20, "older frames are let go");
});

Deno.test("a lifted milestone is a milestone event on the mount, naming its race", () => {
  const { child, raised } = mount();
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  for (let i = 0; i < 4; i++) child.host.stepTick();
  const lifted = raised.filter((r) => r.type === "milestone");
  assertEquals(lifted.length, 1);
  assertEquals(lifted[0].detail.race, "7");
  assertEquals(lifted[0].detail.kind, "start");
  assertEquals(lifted[0].detail.frame, 3);
  assert(Object.isFrozen(lifted[0].detail), "a reduce reads the terminal's record, frozen");
});

// Regression: the car and the initials read one keyboard; a press after the
// race reached the car's ring as well as the letters.
Deno.test("once the row takes the input, nothing pressed reaches the car, then or after", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { child, key } = mount({ makeInput: recording(inputs) });
  const [car] = inputs;
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  key(car, "ArrowUp", true);
  child.host.pump(17);
  assertEquals(child.host.getState().ups, 1);
  child.update({ seed: "7", laps: "1", input: "menu", clock: "play" });
  for (let i = 0; i < 3; i++) child.host.pump(17);
  key(car, "ArrowUp", false);
  key(car, "ArrowUp", true);
  key(car, "ArrowUp", false);
  child.host.pump(17);
  assertEquals(child.host.getState().ups, 1, "a held key and a tap under the menu are no throttle");
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  child.host.pump(17);
  assertEquals(child.host.getState().ups, 1, "the tap under the menu does not latch into the next race");
});

// Regression: only the input turning dropped what had been pressed, so a tap
// just before a pause fired as the clock ran again.
Deno.test("what was pressed before the clock was held is dropped once it runs", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { child, key } = mount({ makeInput: recording(inputs) });
  const [car] = inputs;
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  key(car, "ArrowUp", true);
  key(car, "ArrowUp", false);
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  child.host.pump(17);
  assertEquals(child.host.getState().ups, 0);
});

// Regression: readiness waits for a second frame, and a race held from its
// start drew one, so its screen stayed on the loading line.
Deno.test("a race held from its start is ready once it is drawn with nothing loading", () => {
  const presenter = { reading: 0, settled: () => Promise.resolve(), destroy() {}, frame() {} };
  const { child, el, pollMenu } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  assertEquals(el.dataset.kineticReady, undefined);
  presenter.reading = 1;
  pollMenu();
  assertEquals(el.dataset.kineticReady, undefined, "art the first frame asked for is still loading");
  presenter.reading = 0;
  pollMenu();
  assertEquals(el.dataset.kineticReady, "");
  assertEquals([child.host.getState().tick, child.host.isPlaying()], [0, false], "it stays held");
  const drawn = child.frames;
  pollMenu();
  assertEquals(child.frames, drawn, "and is drawn no more");
});

// Regression: a presenter's worker asks for art after the frame that needs it,
// by when the second draw had made the race ready, on a stage half drawn.
Deno.test("a held race is drawn again with the art that came after its frame", () => {
  const presenter = { reading: 0, loaded: 0, settled: () => Promise.resolve(), destroy() {}, frame() {} };
  const { child, el, pollMenu } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  pollMenu();
  assertEquals(el.dataset.kineticReady, "");
  presenter.reading = 1;
  pollMenu();
  assertEquals(el.dataset.kineticReady, undefined, "it waits for the art");
  presenter.reading = 0;
  presenter.loaded = 1;
  let drawn = child.frames;
  pollMenu();
  assertEquals([child.frames, el.dataset.kineticReady], [drawn + 1, ""]);
  presenter.loaded = 2;
  drawn = child.frames;
  pollMenu();
  assertEquals(child.frames, drawn + 1, "art read between two polls counts too");
  pollMenu();
  assertEquals(child.frames, drawn + 1, "and is drawn no more");
  assertEquals([child.host.getState().tick, child.host.isPlaying()], [0, false], "it stays held");
});

// Regression: that draw was of the race's head, which took back a rewind.
Deno.test("art that arrives over a rewound race leaves it where it was rewound to", () => {
  const presenter = { reading: 0, loaded: 0, settled: () => Promise.resolve(), destroy() {}, frame() {} };
  const { child, pollMenu } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  for (let n = 0; n < 5; n++) child.host.stepTick();
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  child.host.seek(2);
  presenter.loaded = 1;
  const drawn = child.frames;
  pollMenu();
  assertEquals([child.frames, child.host.getDisplayTick(), child.host.getCurrentTick()], [drawn + 1, 2, 5]);
});

// Regression: a game bound to Enter and Space kept both from the focused
// button of its own menu, which no keyboard could then press.
Deno.test("a car's key keeps its default while the row holds the input or the clock", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { child } = mount({ makeInput: recording(inputs) });
  const prevented = () => {
    const ev = new Event("keydown", { cancelable: true });
    inputs[0].inputs._handleKeyEvent("ArrowUp", true, ev);
    inputs[0].inputs._handleKeyEvent("ArrowUp", false, new Event("keyup", { cancelable: true }));
    return ev.defaultPrevented;
  };
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  assertEquals(prevented(), true);
  child.update({ seed: "7", laps: "1", input: "menu", clock: "play" });
  assertEquals(prevented(), false);
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  assertEquals(prevented(), false);
});

// Regression: a game that binds Tab or Space kept them while its timeline had
// it paused, so no keyboard reached the timeline's other buttons.
Deno.test("a car's key keeps its default while the host's own controls pause the race", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { child } = mount({ makeInput: recording(inputs) });
  const prevented = () => {
    const ev = new Event("keydown", { cancelable: true });
    inputs[0].inputs._handleKeyEvent("ArrowUp", true, ev);
    inputs[0].inputs._handleKeyEvent("ArrowUp", false, new Event("keyup", { cancelable: true }));
    return ev.defaultPrevented;
  };
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  child.host.pause();
  assertEquals(prevented(), false);
  child.host.play();
  assertEquals(prevented(), true);
});

// Regression: Space on the timeline's focused NEXT also fired in the frame it
// stepped to, as the race's row still handed the car its input.
Deno.test("a frame stepped to while the host's controls hold the race gets a released stick", () => {
  const pads = [{ connected: true, buttons: [], axes: [0, 0] }];
  Object.defineProperty(navigator, "getGamepads", { value: () => pads, configurable: true });
  try {
    for (const mode of ["solo", "hotseat"]) {
      const inputs: ReturnType<typeof createKineticInput>[] = [];
      const seated = { ...engine, commandOf: (poll: Record<string, boolean>): Cmd => ({ up: !!poll.up }), advanceFrame: (s: State, cmd: Cmd | Cmd[]) => engine.advanceFrame(s, [cmd].flat()[0]) };
      const { child, key, pollMenu } = mount({ makeInput: recording(inputs), engine: seated, decl: { ...decl, seats: [decl.bindings, { up: ["KeyW"] }] } });
      const { press } = controlsOf(child.host);
      const car = inputs[mode === "hotseat" ? 1 : 0];
      const ups = () => child.host.getState().ups;
      child.update({ seed: "7", laps: "1", input: "car", clock: "play", mode });
      pollMenu();
      press("play");
      pollMenu();
      key(car, "ArrowUp", true);
      press("next");
      pads[0].axes[1] = -1;
      press("next");
      assertEquals([child.host.getCurrentTick(), ups()], [2, 0], `${mode}: a key, then a gamepad`);
      pads[0].axes[1] = 0;

      press("play");
      pollMenu();
      child.host.pump(17);
      assertEquals([child.host.getCurrentTick(), ups()], [3, 0], `${mode}: held since the pause, it is let go of first`);
      key(car, "ArrowUp", false);
      child.host.pump(17);
      key(car, "ArrowUp", true);
      child.host.pump(17);
      assertEquals(ups(), 1, `${mode}: pressed as the race plays`);
      child.destroy();
    }
  } finally {
    Object.defineProperty(navigator, "getGamepads", { value: () => [], configurable: true });
  }
});

Deno.test("a pad's stick or button pushed during a pause counts as the race plays, and one held since before it once it moves", () => {
  const pads = [{ connected: true, buttons: [{ pressed: false }], axes: [0, 0] }];
  Object.defineProperty(navigator, "getGamepads", { value: () => pads, configurable: true });
  try {
    const parts: [string, (down: boolean) => unknown][] = [
      ["gamepad:axis:1:-", (down) => pads[0].axes[1] = down ? -1 : 0],
      ["gamepad:button:0", (down) => pads[0].buttons[0].pressed = down],
    ];
    for (const [code, push] of parts) {
      for (const by of ["row", "controls"]) {
        const { child, pollMenu } = mount({ decl: { ...decl, bindings: { up: [code] } } });
        const row = { seed: "7", laps: "1", input: "car", clock: "play" };
        // The mount's poll and the host's loop share the queue: both run.
        const turn = () => [1, 2, 3, 4].forEach(pollMenu);
        const pause = () => (by === "row" ? child.update({ ...row, input: "menu", clock: "hold" }) : child.host.pause(), turn());
        const play = () => (by === "row" ? child.update(row) : child.host.play(), turn());
        // A frame's poll reads the pad for the next one, so the last few tell.
        const driven = () => {
          for (let i = 0; i < 4; i++) child.host.pump(17);
          return child.host.getInputLog(child.host.getCurrentTick()).up;
        };
        child.update(row);
        turn();
        assertEquals(driven(), false);
        pause();
        push(true);
        play();
        assertEquals(driven(), true, `${code}, ${by}: pushed during the pause`);
        pause();
        play();
        assertEquals(driven(), false, `${code}, ${by}: held since before the pause`);
        push(false);
        assertEquals(driven(), false);
        push(true);
        assertEquals(driven(), true, `${code}, ${by}: moved`);
        push(false);
        child.destroy();
      }
    }
  } finally {
    Object.defineProperty(navigator, "getGamepads", { value: () => [], configurable: true });
  }
});

Deno.test("between races a key and a gamepad axis are both menu presses; during one only pause is", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { child, raised, key, pollMenu } = mount({ makeInput: recording(inputs) });
  const menu = inputs.at(-1);
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  key(menu, "ArrowUp", true);
  key(menu, "ArrowUp", false);
  key(menu, "Escape", true);
  key(menu, "Escape", false);
  assertEquals(raised.map((r) => r.detail.action), ["pause"]);
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  key(menu, "ArrowUp", true);
  key(menu, "ArrowUp", false);
  const pads = [{ connected: true, buttons: [], axes: [0, -1] }];
  Object.defineProperty(navigator, "getGamepads", { value: () => pads, configurable: true });
  try {
    pollMenu();
  } finally {
    Object.defineProperty(navigator, "getGamepads", { value: () => [], configurable: true });
  }
  assertEquals(raised.map((r) => [r.detail.action, r.detail.n]), [["pause", "1"], ["up", "2"], ["up", "3"]]);
});

Deno.test("the row's clock holds the race and plays it", () => {
  const scheduled: FrameRequestCallback[] = [];
  const { child } = mount({ schedule: (fn: FrameRequestCallback) => scheduled.push(fn) });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  assert(child.host.isPlaying());
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  assert(!child.host.isPlaying());
});

// Time travel across the planes: the row hands the race windows of itself,
// each a lifted milestone that carries its frame's state and the commands
// lifted after it, and the child plays them back to the presenter on a host
// of its own, so the race's head stands and is drawn again after.
Deno.test("a replay plays windows of the race from their rows, each frame with its cut, and the race's head stands", () => {
  const queued: FrameRequestCallback[] = [];
  const drawn: { frame: number; state: State; cut: unknown }[] = [];
  const presenter = { reading: 0, settled: () => Promise.resolve(), destroy() {}, frame: (f: { frame: number; state: State; cut?: unknown }) => drawn.push({ frame: f.frame, state: f.state, cut: f.cut ?? null }) };
  const { child, raised } = mount({ presenter, schedule: (fn: FrameRequestCallback) => queued.push(fn) });
  const turn = (now: number) => queued.splice(0).forEach((fn) => fn(now));
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  const ups = [false, true, true, false, true, true, true, false, true, false];
  const forward: State[] = ups.map((up) => child.host.stepTick({ up }));
  const [start] = raised.filter((r) => r.type === "milestone").map((r) => r.detail);
  assertEquals([start.kind, start.frame, (start.snapshot as State).ups], ["start", 3, 2], "the start's row carries its frame's state");
  const commands = packInputs(ups.slice(3, 8).map((up) => engine.encodeCommand({ up })), 1);
  const replay = JSON.stringify({ windows: [{ at: { ...start, inputs: "" }, commands, frames: 5 }] });
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold", replay });
  for (let t = 1; t < 40 && !raised.some((r) => r.type === "replayed"); t++) turn(t * 1000 / 60);
  const cut = drawn.filter((d) => d.cut !== null);
  assertEquals(cut.at(-1)!.frame, 8, "the window plays to its end");
  for (const d of cut) assertEquals(d.state, forward[d.frame - 1], `frame ${d.frame} is the race's own`);
  assertEquals(cut[0].cut, { index: 0, count: 1, from: 3, frames: 5 });
  assertEquals(raised.at(-1), { type: "replayed", detail: { race: "7" } });
  assertEquals(child.host.getCurrentTick(), 10, "the race's head stands");
  assertEquals([drawn.at(-1)!.frame, drawn.at(-1)!.cut], [10, null], "and is drawn again");
});

// Regression: sound resumed only on a key or a pointer's down, and WebKit
// grants a gesture at a touch's end, so a player on touch alone heard nothing.
Deno.test("the sound resumes on a key, a pointer's down and up, and a click", () => {
  const win = Object.assign(new EventTarget(), { CustomEvent, matchMedia: () => ({ matches: false }) });
  let resumed = 0;
  const sound = { frame() {}, props() {}, levels: () => [], resume: () => resumed++ };
  const { child } = mount({ sound }, { win });
  for (const type of ["keydown", "pointerdown", "pointerup", "click"]) win.dispatchEvent(new Event(type));
  assertEquals(resumed, 4);
  child.destroy();
  win.dispatchEvent(new Event("pointerup"));
  assertEquals(resumed, 4, "a destroyed child resumes nothing");
});

Deno.test("a mount outside every [data-screen] is refused: its touch zones are a screen's", () => {
  assertThrows(() => mount({}, { within: null }), ProgramError, "sits in no [data-screen]");
});

Deno.test("an engine without the child's exports is refused, naming them", () => {
  const { optionsOf: _o, viewOf: _v, ...bare } = engine;
  assertThrows(() => mount({ engine: bare }), ProgramError, "its engine exports no optionsOf, viewOf");
});

// Two seats of one duel, each counting its own throttle; a frame's command is
// both seats' inputs as decodeInputs makes them.
type Duel = { tick: number; seed: number; ups: number[]; events: { type: string }[] };
const duelEngine = {
  ...engine,
  initState: (seed: number): Duel => ({ tick: 0, seed, ups: [0, 0], events: [] }),
  advanceFrame: (s: Duel, cmd: Cmd | Cmd[]): Duel => {
    const both = Array.isArray(cmd) ? cmd : [cmd, { up: false }];
    return { ...s, tick: s.tick + 1, ups: s.ups.map((n, seat) => n + (both[seat].up ? 1 : 0)), events: s.tick + 1 === 30 ? [{ type: "go" }] : [] };
  },
  encodeInput: (input: Cmd) => (input.up ? 1 : 0),
  decodeInputs: (bytes: Uint8Array, gone: boolean[]) => [...bytes].map((byte, seat) => ({ up: !gone[seat] && byte === 1 })),
};
const ggrs = await Deno.readFile(new URL("../interpreter/vendor/ggrs/ggrs_wasm_bg.wasm", import.meta.url));
const { createRollbackHost } = await import("../interpreter/kinetic-session.js");

/** Two ends of a data channel that opens once each side has heard the other's
 * description, every message delivered as it is sent. */
function wire(asked: unknown[] = []) {
  const ends: { handlers: ((bytes: Uint8Array) => void)[]; opened: () => void }[] = [];
  return ({ initiator, signal, iceServers }: { initiator: boolean; iceServers: unknown; signal: { send: (d: unknown) => void; onDescription: (h: (d: { type: string }) => void) => void } }) => {
    asked.push(iceServers);
    const me = initiator ? 0 : 1;
    let opened = () => {};
    const open = new Promise<void>((resolve) => (opened = resolve));
    ends[me] = { handlers: [], opened };
    signal.onDescription((d) => {
      if (!initiator) return signal.send({ type: "answer" });
      if (d.type === "answer") for (const end of ends) end.opened();
    });
    if (initiator) signal.send({ type: "offer" });
    return {
      open,
      send: (bytes: Uint8Array) => ends[1 - me].handlers.forEach((h) => h(bytes.slice())),
      onMessage: (h: (bytes: Uint8Array) => void) => ends[me].handlers.push(h),
      close() {},
    };
  };
}

Deno.test("an online race signals through the row, races GGRS over the channel, and both seats lift the same milestones", async () => {
  const asked: unknown[] = [];
  const connect = wire(asked);
  const iceServers = [{ urls: "stun:stun.example:3478" }];
  const frames: FrameRequestCallback[][] = [[], []];
  const raised: { type: string; detail: Record<string, unknown> }[][] = [[], []];
  const props = [0, 1].map((seat) => ({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: String(seat), peer: "" }));
  const children = [0, 1].map((seat) => {
    const target = new EventTarget();
    for (const type of ["milestone", "describe"]) target.addEventListener(type, (e) => raised[seat].push({ type, detail: (e as CustomEvent).detail }));
    const el = {
      dataset: { kinetic: "race" } as Record<string, string>,
      closest: () => screen().root,
      ownerDocument: { defaultView: { CustomEvent, matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} } },
      dispatchEvent: (e: Event) => target.dispatchEvent(e),
    };
    return kineticChild(el as unknown as HTMLElement, {
      decl,
      engine: duelEngine,
      sound: null,
      presenter: { reading: 0, settled: () => Promise.resolve(), frame() {}, destroy() {} },
      schedule: (fn: FrameRequestCallback) => frames[seat].push(fn),
      cancel: () => {},
      iceServers,
      connect,
      rollback: (options: Record<string, unknown>) => createRollbackHost({ ...options, module: ggrs }),
    });
  });
  // What one side describes reaches the other as the row's `peer`, as the
  // duel machine's rows carry it.
  const relay = (from: number) => {
    const said = raised[from].filter((r) => r.type === "describe").at(-1);
    if (said === undefined) return;
    assertEquals(said.detail.race, "41");
    props[1 - from] = { ...props[1 - from], peer: said.detail.description as string };
    children[1 - from].update(props[1 - from]);
  };
  children[0].update(props[0]);
  children[1].update(props[1]);
  relay(0);
  relay(1);
  for (let t = 1; t <= 240; t++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (const seat of [0, 1]) for (const fn of frames[seat].splice(0)) fn(t * 1000 / 60);
  }
  const lifted = raised.map((r) => r.filter((e) => e.type === "milestone").map((e) => [e.detail.race, e.detail.frame, e.detail.kind, e.detail.checksum, e.detail.width]));
  assertEquals(lifted[0].length, 1, "the start, lifted once its frame was confirmed");
  assertEquals(lifted[0], lifted[1], "both seats lift one row");
  assertEquals(lifted[0][0].slice(0, 3), ["41", 30, "start"]);
  assertEquals(lifted[0][0][4], 2, "a frame's two seats' bytes");
  assertEquals(asked, [iceServers, iceServers], "each seat's channel gathers over the terminal config's ICE servers");
  for (const child of children) child.destroy();
});

// The resume once a held race's art arrives used to belong to the race that
// held: a duel replaced by an offline race while it held left the new race
// frozen, since the duel's resume plays only its own session.
Deno.test("a race that replaced a held duel plays once the art arrives", async () => {
  let settle = () => {};
  const presenter = { reading: 1, settled: () => new Promise<void>((resolve) => (settle = resolve)), frame() {}, destroy() {} };
  let duel: { onCommit: (state: unknown) => void } | null = null;
  const stopped: string[] = [];
  const { child } = mount({
    engine: duelEngine,
    presenter,
    iceServers: [],
    connect: () => ({ open: Promise.resolve(), send() {}, onMessage() {}, close() {} }),
    rollback: (options: { onCommit: (state: unknown) => void }) => {
      duel = options;
      return Promise.resolve({ start() {}, stop: () => stopped.push("duel"), dispose() {} });
    },
  });
  child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  duel!.onCommit(duelEngine.initState(41));
  assertEquals(stopped, ["duel"], "the duel holds while the art loads");
  child.update({ seed: "42", laps: "1", input: "car", clock: "play" });
  assert(!child.host.isPlaying(), "the new race waits for the art too");
  presenter.reading = 0;
  settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert(child.host.isPlaying());
});

Deno.test("a failed connection raises one numbered abort and closes the channel", async () => {
  let closed = 0;
  const { child, raised } = mount({
    engine: duelEngine,
    iceServers: [],
    connect: () => ({ open: Promise.reject(new Error("connection failed")), close: () => closed++, send() {}, onMessage() {} }),
  });
  try {
    child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(raised.filter((e) => e.type === "menu").map((e) => e.detail), [{ action: "duel-abort", n: "1" }]);
    assertEquals(closed, 1);
  } finally {
    child.destroy();
  }
});

Deno.test("a timed out connection raises a numbered abort only once", async () => {
  const realTimeout = globalThis.setTimeout;
  let timeout!: () => void;
  let reject!: (error: Error) => void;
  const open = new Promise<void>((_, fail) => { reject = fail; });
  const { child, raised } = mount({
    engine: duelEngine,
    iceServers: [],
    connect: () => ({ open, close: () => reject(new Error("closed")), send() {}, onMessage() {} }),
  });
  try {
    globalThis.setTimeout = ((callback: () => void, delay: number) => {
      if (delay === 15000) timeout = callback;
      return realTimeout(callback, delay);
    }) as typeof setTimeout;
    child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
  } finally {
    globalThis.setTimeout = realTimeout;
  }
  try {
    timeout();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(raised.filter((e) => e.type === "menu").map((e) => e.detail), [{ action: "duel-abort", n: "1" }]);
  } finally {
    child.destroy();
  }
});

Deno.test("a replaced connection cannot abort the current race", async () => {
  let reject!: (error: Error) => void;
  const open = new Promise<void>((_, fail) => { reject = fail; });
  const { child, raised } = mount({
    engine: duelEngine,
    iceServers: [],
    connect: () => ({ open, close() {}, send() {}, onMessage() {} }),
  });
  try {
    child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
    child.update({ seed: "42", laps: "1", input: "car", clock: "hold" });
    reject(new Error("old connection failed"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assertEquals(raised.filter((e) => e.type === "menu"), []);
  } finally {
    child.destroy();
  }
});

// A terminal config without the list would race over host candidates alone,
// which connects in every dev and CI stack and fails only past a NAT.
Deno.test("an online race refuses a terminal config that carries no ICE servers", () => {
  const { child } = mount({ engine: duelEngine, connect: wire() });
  assertThrows(
    () => child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" }),
    ProgramError,
    "an online race needs the terminal config's iceServers",
  );
  child.destroy();
});

Deno.test("an online race uses dynamic ICE servers from /rtc-ice when available", async () => {
  const dynamic = [{ urls: "turn:turn.example:3478", username: "u", credential: "c" }];
  const originalFetch = globalThis.fetch;
  // deno-lint-ignore no-explicit-any
  (globalThis as any).fetch = (url: string) => {
    if (url === "/rtc-ice") return Promise.resolve(new Response(JSON.stringify(dynamic), { status: 200 }));
    return Promise.reject(new Error("not found"));
  };
  try {
    const asked: unknown[] = [];
    const connect = ({ iceServers }: { iceServers: unknown }) => {
      asked.push(iceServers);
      return { open: Promise.resolve(), send() {}, onMessage() {}, close() {} };
    };
    const { child } = mount({
      engine: duelEngine,
      iceServers: [{ urls: "stun:stun.example:3478" }],
      // deno-lint-ignore no-explicit-any
      connect: connect as any,
      rollback: () => Promise.resolve({ start() {}, stop() {}, dispose() {} }),
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
    assertEquals(asked, [dynamic], "channel used dynamic ICE servers fetched from /rtc-ice");
    child.destroy();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("kinetic waits distinguish a committed tick from a draw and expire with the race", async () => {
  const { child } = mount();
  child.update({ seed: "7", laps: "3", input: "car", clock: "hold" });
  const signal = AbortSignal.timeout(1000);
  const tick = child.whenTick(1, signal);
  let drawn = false;
  const draw = child.whenDrawn(child.frames + 1, signal).then(() => drawn = true);
  child.host.stepTick({ up: false }, { render: false });
  await tick;
  assert(!drawn);
  child.host.stepTick();
  await draw;
  await child.whenDrawn(child.frames, signal);
  const controller = new AbortController();
  const aborted = child.whenTick(3, controller.signal);
  controller.abort(new Error("deadline"));
  await assertRejects(() => aborted, Error, "deadline");
  const replaced = child.whenTick(3, signal);
  child.update({ seed: "8", laps: "3", input: "car", clock: "hold" });
  await assertRejects(() => replaced, Error, "race replaced");
  const stopped = child.whenDrawn(child.frames + 1, signal);
  child.destroy();
  await assertRejects(() => stopped, Error, "child destroyed");
});

/** `host`'s own controls, by class, pressed as a pointer presses them: a
 * disabled one hears nothing. */
// deno-lint-ignore no-explicit-any
function controlsOf(host: any) {
  const { document, Event: DomEvent } = parseHTML("<main></main>");
  const root = document.querySelector("main")!;
  host.mountControls(root);
  // deno-lint-ignore no-explicit-any
  const at = (name: string) => root.querySelector(`.kc-${name}`) as any;
  return {
    at,
    press: (name: string) => at(name).disabled || at(name).dispatchEvent(new DomEvent("click")),
    scrub: (tick: number) => {
      at("scrubber").value = String(tick);
      at("scrubber").dispatchEvent(new DomEvent("input"));
    },
  };
}

// Regression: PLAY ran a game its row had paused, behind the pause menu.
Deno.test("PLAY waits while the row holds the clock, and the scrubber and steps do not", () => {
  const { child } = mount();
  child.update({ seed: "7", laps: "1", input: "car", clock: "hold" });
  for (let i = 0; i < 5; i++) child.host.stepTick();
  const { at, press, scrub } = controlsOf(child.host);
  assert(at("play").disabled);
  press("play");
  assert(!child.host.isPlaying());
  scrub(2);
  assertEquals(child.host.getDisplayTick(), 2);
  press("prev");
  assertEquals(child.host.getDisplayTick(), 1);
  press("next");
  assertEquals(child.host.getDisplayTick(), 2);
  assert(at("play").disabled);

  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  assert(!at("play").disabled);
  press("play");
  assertEquals([child.host.isPlaying(), at("play").disabled], [false, false], "PAUSE, and PLAY after it");
  press("play");
  assert(child.host.isPlaying());
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  assert(at("play").disabled);
});

Deno.test("PLAY waits too when the row holds a race its stage's art had stopped", () => {
  const presenter = { reading: 0, settled: () => new Promise<void>(() => {}), frame() {}, destroy() {} };
  const { child } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  const { at } = controlsOf(child.host);
  presenter.reading = 1;
  child.host.pump(20);
  assert(!child.host.isPlaying());
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  assert(at("play").disabled);
});

/** A presenter whose reads the test begins and ends. */
function artist() {
  let settle = () => {};
  const presenter = { reading: 0, loaded: 0, settled: () => new Promise<void>((resolve) => settle = resolve), frame() {}, destroy() {} };
  return {
    presenter,
    begin: () => presenter.reading++,
    end: async () => {
      presenter.reading--;
      presenter.loaded++;
      settle();
      await Promise.resolve();
    },
  };
}

// Regression: a race stopped for its stage's art ran on unseen from its own
// controls, and nothing stopped it again.
Deno.test("PLAY and a step past the newest frame wait for the art a running race stopped for", async () => {
  const { presenter, begin, end } = artist();
  const { child } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  const { at, press, scrub } = controlsOf(child.host);
  child.host.pump(60);
  begin();
  child.host.pump(20);
  const head = child.host.getCurrentTick();
  const waits = () => assertEquals([child.host.isPlaying(), at("play").disabled, at("next").disabled, child.host.getCurrentTick()], [false, true, true, head]);
  waits();
  press("play");
  press("next");
  waits();
  scrub(1);
  assertEquals([child.host.getDisplayTick(), at("play").disabled, at("next").disabled], [1, true, false], "what was drawn is looked back at");
  press("play");
  assertEquals(child.host.isPlaying(), false, "PLAY after a scrub");
  scrub(head);
  press("next");
  waits();
  await end();
  assertEquals([child.host.isPlaying(), at("play").disabled, at("next").disabled], [true, false, false]);
});

// Regression: the art a step asked for played the race its player had paused.
Deno.test("a race paused by its controls stays paused once the art a step asked for is there", async () => {
  const { presenter, begin, end } = artist();
  const { child } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  const { at, press } = controlsOf(child.host);
  press("play");
  begin();
  press("next");
  assert(at("play").disabled);
  await end();
  assertEquals([child.host.isPlaying(), at("play").disabled, at("next").disabled], [false, false, false]);
  press("play");
  assert(child.host.isPlaying());

  press("play");
  begin();
  press("next");
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  await end();
  assert(child.host.isPlaying(), "the row played it meanwhile");
});

Deno.test("a host no row drives plays from its own controls", () => {
  const host = createKineticHost({ engine, getInput: () => ({ up: false }), schedule: () => 1, cancel: () => {} });
  const { at, press } = controlsOf(host);
  assert(!at("play").disabled);
  press("play");
  assert(host.isPlaying());
  press("play");
  assert(!host.isPlaying());
});

// The shell keeps a screen it leaves mounted, so its race lives on behind the
// next screen: what each of these left running played, sounded or wrote the
// row there.
const turning = () => {
  const queued: FrameRequestCallback[] = [];
  let now = 0;
  return {
    schedule: (fn: FrameRequestCallback) => queued.push(fn),
    turn: (n = 1) => {
      for (let i = 0; i < n; i++) {
        now += 1000 / 60 + 0.01;
        queued.splice(0).forEach((fn) => fn(now));
      }
    },
  };
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("a race whose screen was left while it loaded waits for the return", () => {
  const { schedule, turn } = turning();
  const { child } = mount({ schedule });
  child.suspend();
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  turn(10);
  assertEquals([child.host.isPlaying(), child.host.getCurrentTick()], [false, 0]);
  child.resume();
  turn(10);
  assert(child.host.getCurrentTick() > 0);
});

Deno.test("a race held from its start is drawn again for its readiness only on show", () => {
  const { child, el, pollMenu } = mount();
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  child.suspend();
  const drawn = child.frames;
  pollMenu();
  assertEquals([child.frames, el.dataset.kineticReady], [drawn, undefined]);
  child.resume();
  pollMenu();
  assertEquals(el.dataset.kineticReady, "");
});

Deno.test("a race held for art that arrives while its screen is away waits for the return", async () => {
  let settle = () => {};
  const presenter = { reading: 0, settled: () => new Promise<void>((resolve) => (settle = resolve)), frame() {}, destroy() {} };
  const { schedule, turn } = turning();
  const { child } = mount({ schedule, presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  presenter.reading = 1;
  turn(5);
  const at = child.host.getCurrentTick();
  child.suspend();
  presenter.reading = 0;
  settle();
  await settled();
  turn(5);
  assertEquals([child.host.isPlaying(), child.host.getCurrentTick()], [false, at]);
  child.resume();
  assert(child.host.isPlaying());
});

Deno.test("art that arrives after the return plays the race then", async () => {
  let settle = () => {};
  const presenter = { reading: 0, settled: () => new Promise<void>((resolve) => (settle = resolve)), frame() {}, destroy() {} };
  const { schedule, turn } = turning();
  const { child } = mount({ schedule, presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  presenter.reading = 1;
  turn(5);
  child.suspend();
  child.resume();
  assert(!child.host.isPlaying());
  presenter.reading = 0;
  settle();
  await settled();
  assert(child.host.isPlaying());
});

Deno.test("a race its player paused stays paused when the art a step asked for arrives behind another screen", async () => {
  const { presenter, begin, end } = artist();
  const { child } = mount({ presenter });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  const { press } = controlsOf(child.host);
  press("play");
  begin();
  press("next");
  child.suspend();
  await end();
  child.resume();
  assert(!child.host.isPlaying());
});

Deno.test("a race held by its row stays held through a leave and a return, whenever the row held it", () => {
  const { child } = mount();
  const row = { seed: "7", laps: "1", input: "menu", clock: "hold" };
  child.update(row);
  child.suspend();
  child.resume();
  assert(!child.host.isPlaying(), "held before the leave");
  child.update({ ...row, clock: "play" });
  child.suspend();
  child.update(row);
  child.resume();
  assert(!child.host.isPlaying(), "held while away");
  child.suspend();
  child.update({ ...row, clock: "play" });
  assert(!child.host.isPlaying(), "the row's play waits for the return");
  child.resume();
  assert(child.host.isPlaying());
});

Deno.test("a timeline scrubbed before the leave stands where the reader left it", () => {
  const { schedule, turn } = turning();
  const { child } = mount({ schedule });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  turn(10);
  child.host.stepBackward(3);
  const at = child.host.getDisplayTick();
  child.suspend();
  child.resume();
  turn(5);
  assertEquals([child.host.isPlaying(), child.host.getDisplayTick()], [false, at]);
});

Deno.test("a key or a gamepad button on another screen is no press on the mount, and is left to that screen", () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const { schedule, turn } = turning();
  const { child, raised } = mount({ makeInput: recording(inputs), schedule });
  const [car, menu] = [inputs[0], inputs.at(-1)!];
  child.update({ seed: "7", laps: "1", input: "menu", clock: "hold" });
  const press = (code: string) => {
    const evs = [true, false].map((down) => {
      const ev = new Event(down ? "keydown" : "keyup", { cancelable: true });
      for (const input of [car, menu]) input.inputs._handleKeyEvent(code, down, ev);
      return ev;
    });
    return evs[0].defaultPrevented;
  };
  const pads = [{ connected: true, buttons: [], axes: [0, -1] }];
  child.suspend();
  try {
    assertEquals(["Escape", "Enter", "ArrowUp"].map(press), [false, false, false], "the next screen's own keys");
    Object.defineProperty(navigator, "getGamepads", { value: () => pads, configurable: true });
    turn(3);
    assertEquals(raised, []);
    child.resume();
    turn(3);
    assertEquals(raised, [], "a stick already held on the return is no press");
  } finally {
    Object.defineProperty(navigator, "getGamepads", { value: () => [], configurable: true });
  }
  assert(press("Enter"), "back on show the mount's keys are its own");
  assertEquals(raised.map((r) => r.detail.action), ["confirm"]);
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  child.suspend();
  press("ArrowUp");
  child.resume();
  child.host.stepTick();
  assertEquals(child.host.getState().ups, 0, "nor does a tap there latch into the race");
});

Deno.test("the sound is silent while the screen is away, and no gesture there starts it", () => {
  const win = Object.assign(new EventTarget(), { CustomEvent, matchMedia: () => ({ matches: false }) });
  const { schedule, turn } = turning();
  const heard: string[] = [];
  const sound = { frame: () => heard.push("frame"), props() {}, levels: () => [], resume: () => heard.push("gesture") };
  const { child } = mount({ schedule, sound, suspendSound: () => heard.push("suspend"), resumeSound: () => heard.push("resume") }, { win });
  child.update({ seed: "7", laps: "1", input: "car", clock: "play" });
  turn(5);
  heard.length = 0;
  child.suspend();
  turn(5);
  win.dispatchEvent(new Event("keydown"));
  assertEquals(heard, ["suspend"]);
  child.resume();
  turn(5);
  win.dispatchEvent(new Event("keydown"));
  assertEquals([heard[1], heard.at(-1), heard.includes("frame")], ["resume", "gesture", true]);
});

Deno.test("a replay waits for the return and then plays to its end", () => {
  const { schedule, turn } = turning();
  const drawn: number[] = [];
  const presenter = { reading: 0, settled: () => Promise.resolve(), destroy() {}, frame: (f: { frame: number; cut?: unknown }) => f.cut && drawn.push(f.frame) };
  const { child, raised } = mount({ presenter, schedule });
  const row = { seed: "7", laps: "1", input: "menu", clock: "hold" };
  child.update(row);
  for (let i = 0; i < 40; i++) child.host.stepTick({ up: false });
  const [start] = raised.filter((r) => r.type === "milestone").map((r) => r.detail);
  const window = { at: { ...start, inputs: "" }, commands: packInputs(Array.from({ length: 20 }, () => Uint8Array.of(0)), 1), frames: 20 };
  const replay = JSON.stringify({ windows: [window, window] });
  child.update({ ...row, replay });
  turn(8);
  const at = drawn.length;
  assert(at > 0);
  child.suspend();
  turn(60);
  assertEquals(drawn.length, at, "no frame is played unseen");
  child.resume();
  turn(80);
  assertEquals(raised.at(-1)!.type, "replayed");
  child.suspend();
  child.update({ ...row, replay: replay + " " });
  const before = drawn.length;
  turn(60);
  assertEquals(drawn.length, before, "one asked for while away waits too");
  child.resume();
  turn(80);
  assertEquals(raised.filter((r) => r.type === "replayed").length, 2);
});

Deno.test("a duel plays on while its screen is away, on a released stick", async () => {
  const inputs: ReturnType<typeof createKineticInput>[] = [];
  const calls: string[] = [];
  let duel: { getInput: () => Cmd } | null = null;
  const { child, key } = mount({
    makeInput: recording(inputs),
    engine: duelEngine,
    iceServers: [],
    connect: () => ({ open: Promise.resolve(), send() {}, onMessage() {}, close() {} }),
    rollback: (options: { getInput: () => Cmd }) => {
      duel = options;
      return Promise.resolve({ start: () => calls.push("start"), stop: () => calls.push("stop"), dispose() {} });
    },
  });
  child.update({ seed: "41", laps: "1", input: "car", clock: "play", mode: "online", seat: "0", peer: "" });
  await settled();
  child.suspend();
  key(inputs[0], "ArrowUp", true);
  assertEquals(duel!.getInput(), { up: false });
  child.resume();
  assertEquals(duel!.getInput(), { up: false }, "a key held since the other screen is not the car's");
  key(inputs[0], "ArrowUp", false);
  key(inputs[0], "ArrowUp", true);
  assertEquals(duel!.getInput(), { up: true });
  assertEquals(calls, ["start"], "the session is neither held nor started again");
  child.destroy();
});
