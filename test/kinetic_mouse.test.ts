// The mouse as the kinetic input mapper's fourth source (kinetic.js
// attachMouse): its buttons are keys and its motion a number an action polls,
// so a frame's command carries both and nothing else tells the engine of it.
import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { attachMouse, createKineticHost, createKineticInput } from "../interpreter/kinetic.js";
import { kineticChild } from "../interpreter/kinetic-mount.js";
import { packInputs, unpackInputs } from "../interpreter/kinetic-milestones.js";
import { screen } from "./touch_screen.ts";

const bindings = { fire: ["KeyF", "mouse:button:0"], alt: ["mouse:button:2"], look: ["mouse:motion:x"], pitch: ["mouse:motion:y"] };

/** Whether the browser may still scroll by a button's mousedown. */
const scrolls = (t: ReturnType<typeof table>, button = 1) => {
  const ev = Object.assign(new Event("mousedown", { cancelable: true }), { button });
  t.el.dispatchEvent(ev);
  return !ev.defaultPrevented;
};

// Regression: a middle button the game binds began the browser's autoscroll.
Deno.test("a middle press over a game that is read scrolls no page", () => {
  const t = table({ grants: false });
  let reads = true;
  const mouse = attachMouse(t.el, { reads: () => reads });
  assertEquals([scrolls(t), scrolls(t, 0)], [false, true]);
  reads = false;
  assertEquals(scrolls(t), true, "the page's own while a menu is up");
  reads = true;
  mouse.detach();
  assertEquals(scrolls(t), true);
});

type Move = { x?: number; y?: number; dx?: number; dy?: number; buttons?: number; pointerType?: string };

/** A mount under a mouse, in a document of its own. The lock is granted at
 * once, or refused, or when the test says `grant`, and each request for it is
 * counted. */
function table({ grants = true, active = true, late = false } = {}) {
  const win = Object.assign(new EventTarget(), { CustomEvent, matchMedia: () => ({ matches: false }), navigator: { userActivation: { isActive: active } } });
  const doc = Object.assign(new EventTarget(), {
    defaultView: win,
    hidden: false,
    pointerLockElement: null as unknown,
    exitPointerLock() {
      doc.pointerLockElement = null;
      doc.dispatchEvent(new Event("pointerlockchange"));
    },
  });
  const asked = { count: 0 };
  const grant = () => {
    doc.pointerLockElement = el;
    doc.dispatchEvent(new Event("pointerlockchange"));
  };
  const s = screen();
  const el = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    dataset: { kinetic: "race" } as Record<string, string>,
    closest: (selector: string) => (selector === "[data-screen]" ? s.root : null),
    requestPointerLock() {
      asked.count++;
      if (!grants) {
        doc.dispatchEvent(new Event("pointerlockerror"));
        return Promise.reject(new DOMException("refused", "NotAllowedError"));
      }
      if (!late) grant();
      return Promise.resolve();
    },
  });
  const fire = (target: EventTarget, type: string, { x = 0, y = 0, dx = 0, dy = 0, buttons = 0, pointerType = "mouse" }: Move = {}) => {
    const ev = Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, movementX: dx, movementY: dy, buttons, pointerType, button: 0 });
    target.dispatchEvent(ev);
    return ev;
  };
  return {
    el: el as unknown as HTMLElement,
    doc,
    win,
    asked,
    grant,
    down: (m: Move = {}) => fire(el, "pointerdown", { buttons: 1, ...m }),
    move: (m: Move) => fire(win, "pointermove", m),
    up: () => fire(win, "pointerup"),
    fire,
  };
}

function mapper(options: Parameters<typeof table>[0] = {}, reads?: () => boolean) {
  const t = table(options);
  const mouse = attachMouse(t.el, { reads });
  return { t, mouse, input: createKineticInput({ bindings, gamepad: false, mouse }) };
}

Deno.test("mouse: a press on the mount takes the lock, holds its button's action, and every move is then motion", () => {
  const { t, input } = mapper();
  t.move({ dx: 40 });
  assertEquals(input.poll().look, 0, "a mouse passing over reads as nothing");
  t.down();
  assertEquals(t.asked.count, 1);
  assertEquals([input.poll().fire, input.poll().fire], [true, true]);
  t.move({ dx: 12, dy: -3, buttons: 1 });
  t.move({ dx: 5, buttons: 1 });
  const p = input.poll();
  assertEquals([p.look, p.pitch], [17, -3], "the moves between two polls add up");
  assertEquals([input.poll().look, input.poll().pitch], [0, 0], "and are polled once");
  t.up();
  t.move({ dx: 7 });
  const after = input.poll();
  assertEquals([after.fire, after.look], [false, 7], "the lock looks with no button down");
  t.down();
  assertEquals(t.asked.count, 1, "a held lock is not asked for again");
  input.destroy();
});

Deno.test("mouse: with the lock refused a drag is the motion, from where it went down until it lifts", () => {
  const { t, input } = mapper({ grants: false });
  t.move({ x: 90 });
  t.down({ x: 100, y: 50 });
  t.move({ x: 110, y: 50, buttons: 1 });
  t.move({ x: 104, y: 58, buttons: 1 });
  const p = input.poll();
  assertEquals([p.fire, p.look, p.pitch], [true, 4, 8]);
  t.up();
  t.move({ x: 300 });
  assertEquals(input.poll().look, 0);
  input.destroy();
});

// Regression: a press where there is no lock to ask for was counted as asking,
// and the document kept every such mount's listeners.
Deno.test("mouse: a browser with no pointer lock drags, and a detached tracker leaves nothing behind", () => {
  const t = table();
  delete (t.el as { requestPointerLock?: unknown }).requestPointerLock;
  const heard: string[] = [];
  const { addEventListener, removeEventListener } = t.doc;
  t.doc.addEventListener = (type: string, fn: EventListener) => {
    heard.push(type);
    addEventListener.call(t.doc, type, fn);
  };
  t.doc.removeEventListener = (type: string, fn: EventListener) => {
    heard.splice(heard.indexOf(type), 1);
    removeEventListener.call(t.doc, type, fn);
  };
  const mouse = attachMouse(t.el);
  const input = createKineticInput({ bindings, gamepad: false, mouse });
  t.down({ x: 10 });
  t.move({ x: 16, buttons: 1 });
  assertEquals(input.poll().look, 6);
  mouse.detach();
  assertEquals(heard, []);
  input.destroy();
});

// Regression: only a pointer's first button is a pointerdown; the second is a
// pointermove, and read off `pointerdown` alone was never pressed.
Deno.test("mouse: a second button is held and let go beside the first", () => {
  const { t, input } = mapper();
  t.down({ buttons: 1 });
  t.move({ buttons: 3 });
  let p = input.poll();
  assertEquals([p.fire, p.alt], [true, true]);
  t.move({ buttons: 2 });
  p = input.poll();
  assertEquals([p.fire, p.alt], [false, true]);
  input.destroy();
});

Deno.test("mouse: a fraction of a pixel waits for the next poll and is never lost", () => {
  const { t, input } = mapper();
  t.down();
  const polled = [];
  for (let i = 0; i < 8; i++) {
    t.move({ dx: -0.375, buttons: 1 });
    polled.push(input.poll().look);
  }
  assertEquals(polled.reduce((a, b) => a + b), -3);
  assert(polled.every((n) => Number.isInteger(n) && !Object.is(n, -0)), "a command encodes whole pixels");
  input.destroy();
});

Deno.test("mouse: the window's blur and the document going hidden let go of the buttons and the drag", () => {
  const { t, input } = mapper({ grants: false });
  t.down({ x: 10 });
  t.move({ x: 25, buttons: 1 });
  t.win.dispatchEvent(new Event("blur"));
  t.move({ x: 60, buttons: 1 });
  let p = input.poll();
  assertEquals([p.fire, p.look], [false, 0], "blur lets go");
  t.down({ x: 10 });
  t.doc.dispatchEvent(new Event("visibilitychange"));
  input.poll();
  assertEquals(input.poll().fire, true, "a visible document keeps it");
  t.doc.hidden = true;
  t.move({ x: 25, buttons: 1 });
  t.doc.dispatchEvent(new Event("visibilitychange"));
  p = input.poll();
  assertEquals([p.fire, p.look], [false, 0], "a hidden one lets go");
  input.destroy();
});

// Regression: only the buttons were let go, so a lock outlived the focus, or
// came after it, and a drag let go outside the window went on as it returned.
Deno.test("mouse: losing the focus gives the lock back, held or still to come", () => {
  for (const lose of [(t: ReturnType<typeof table>) => t.win.dispatchEvent(new Event("blur")), (t: ReturnType<typeof table>) => {
    t.doc.hidden = true;
    t.doc.dispatchEvent(new Event("visibilitychange"));
  }]) {
    const { t, input } = mapper({ late: true });
    t.down();
    t.grant();
    assertEquals(t.doc.pointerLockElement, t.el);
    lose(t);
    assertEquals(t.doc.pointerLockElement, null);
    t.down();
    lose(t);
    t.grant();
    assertEquals(t.doc.pointerLockElement, null);
    input.destroy();
  }
});

// Regression: a second press asked again, and the first answer ended the wait
// for both, so a detached tracker never gave back the second's lock.
Deno.test("mouse: a lock asked for is not asked for again until it is answered", () => {
  const { t, mouse, input } = mapper({ late: true });
  t.down();
  t.up();
  t.down();
  assertEquals(t.asked.count, 1);
  mouse.detach();
  t.grant();
  assertEquals(t.doc.pointerLockElement, null);
  input.destroy();
});

Deno.test("mouse: a drag whose button went up out of sight has ended", () => {
  const { t, input } = mapper({ grants: false });
  t.down({ x: 10 });
  t.move({ x: 20, buttons: 1 });
  input.poll();
  t.move({ x: 60, buttons: 0 });
  t.move({ x: 90, buttons: 0 });
  const p = input.poll();
  assertEquals([p.fire, p.look], [false, 0]);
  input.destroy();
});

// Regression: a held race read no move, and a second button's release is one.
Deno.test("mouse: a button let go while nothing is read is let go, and one pressed is not", () => {
  let reads = true;
  const { t, input } = mapper({}, () => reads);
  t.down({ buttons: 1 });
  t.move({ buttons: 3 });
  input.poll();
  reads = false;
  t.move({ dx: 9, buttons: 1 });
  let p = input.poll();
  assertEquals([p.fire, p.alt, p.look], [true, false, 0]);
  t.move({ buttons: 3 });
  p = input.poll();
  assertEquals([p.fire, p.alt], [true, false]);
  reads = true;
  t.move({ buttons: 3 });
  assertEquals(input.poll().alt, false, "nor is it a press once reading goes on");
  t.move({ buttons: 1 });
  t.move({ buttons: 3 });
  assertEquals(input.poll().alt, true);
  t.up();
  t.move({});
  input.poll();
  reads = false;
  t.down();
  reads = true;
  t.move({ buttons: 1 });
  assertEquals(input.poll().fire, false, "the first button as any other");
  input.destroy();
});

// Regression: a clear left the count of an action's held keys, so the dropped
// key held the action after its other key was let go, and its own release let
// go of that other.
Deno.test("mouse: a key held through a clear counts for nothing until it is pressed again", () => {
  const { t, input } = mapper();
  const key = (down: boolean) => input.inputs._handleKeyEvent("KeyF", down, undefined);
  key(true);
  input.clear();
  t.down();
  input.poll();
  t.up();
  assertEquals(input.poll().fire, false);
  t.down();
  input.poll();
  key(false);
  assertEquals(input.poll().fire, true);
  t.up();
  key(true);
  assertEquals(input.poll().fire, true);
  input.destroy();
});

Deno.test("mouse: a finger is the touch tracker's, and a detached tracker reads nothing", () => {
  const { t, mouse, input } = mapper();
  t.down({ pointerType: "touch" });
  assertEquals([t.asked.count, input.poll().fire], [0, false]);
  t.down();
  mouse.detach();
  assertEquals(t.doc.pointerLockElement, null, "the lock goes with it");
  input.poll();
  t.down();
  t.move({ dx: 9, buttons: 1 });
  const p = input.poll();
  assertEquals([p.fire, p.look], [false, 0]);
  input.destroy();
});

Deno.test("mouse: a mapper told to leave the keys their defaults does, whatever it reads", () => {
  const input = createKineticInput({ bindings, gamepad: false, preventDefaults: false, reads: () => true });
  assertEquals(input.inputs.preventDefaults, false);
  input.destroy();
});

Deno.test("mouse: an action that polls a motion is bound to nothing else", () => {
  assertThrows(() => createKineticInput({ bindings: { look: ["mouse:motion:x", "ArrowLeft"] }, gamepad: false }), Error, "look is bound to mouse:motion:x");
  const input = createKineticInput({ bindings, gamepad: false });
  assertThrows(() => input.bind("look", "ArrowLeft"), Error, "look is bound to mouse:motion:x");
  assertThrows(() => input.bind("fire", "mouse:motion:x"), Error, "fire is bound to");
  assertEquals(input.getBindings().look, ["mouse:motion:x"]);
  input.unbind("look");
  input.bind("look", "ArrowLeft");
  assert(input.getBindings().look.includes("ArrowLeft"));
  input.destroy();
});

type State = { tick: number; angle: number; shots: number };
type Cmd = { fire: boolean; look: number };
/** A gun that turns: its look is an int16 of pixels. */
const engine = {
  rateHz: 60,
  initState: (): State => ({ tick: 0, angle: 0, shots: 0 }),
  advanceFrame: (s: State, c: Cmd): State => ({ tick: s.tick + 1, angle: (s.angle + c.look * 52 + 65536 * 8) % 65536, shots: s.shots + (c.fire ? 1 : 0) }),
  saveState: (s: State) => structuredClone(s),
  loadState: (s: State) => structuredClone(s),
  optionsOf: () => ({}),
  viewOf: (s: State) => s,
  commandOf: (poll: { fire?: boolean; look?: number }): Cmd => ({ fire: !!poll.fire, look: Math.max(-32768, Math.min(32767, poll.look ?? 0)) }),
  commandWidth: 3,
  encodeCommand: (c: Cmd) => Uint8Array.of(c.fire ? 1 : 0, c.look & 255, (c.look >> 8) & 255),
  decodeCommand: (b: Uint8Array): Cmd => ({ fire: b[0] === 1, look: ((b[1] | (b[2] << 8)) << 16) >> 16 }),
  milestones: (s: State) => (s.tick % 10 === 0 ? [{ kind: "tenth" }] : []),
  milestoneSnapshots: [],
};

Deno.test("mouse: motion reaches the engine as the frame's command, so the sync test, the lift and a replay hold it", () => {
  const { t, input } = mapper();
  const lifted: { inputs: string; frame: number }[] = [];
  const host = createKineticHost({
    engine,
    syncTest: 5,
    getInput: () => engine.commandOf(input.poll()),
    onFault: (err: Error) => {
      throw err;
    },
    milestones: { width: 3, encode: engine.encodeCommand, decode: engine.decodeCommand, snapshots: [], onLift: (row: { inputs: string; frame: number }) => lifted.push(row) },
  });
  t.down();
  for (let i = 0; i < 30; i++) {
    t.move({ dx: (i * 37) % 23 - 11.5, buttons: i % 4 === 0 ? 1 : 0 });
    host.stepTick();
  }
  const head = host.getState() as State;
  assert(head.angle !== 0 && head.shots > 0);
  assertEquals(lifted.length, 3);
  let replayed = engine.initState();
  for (const row of lifted) for (const bytes of unpackInputs(row.inputs, 3)) replayed = engine.advanceFrame(replayed, engine.decodeCommand(bytes));
  assertEquals(replayed, head, "the lifted bytes alone make the same state");
  assertEquals(unpackInputs(packInputs([engine.encodeCommand({ fire: true, look: -300 })], 3), 3).map(engine.decodeCommand), [{ fire: true, look: -300 }]);
  input.destroy();
});

function child(t: ReturnType<typeof table>, declared: Record<string, string[]>, schedule: (fn: FrameRequestCallback) => number = () => 0) {
  const made: unknown[] = [];
  const mount = kineticChild(t.el, {
    decl: { bindings: declared, menu: { confirm: ["Enter"] }, pause: ["Escape"] },
    engine,
    sound: null,
    presenter: { reading: 0, settled: () => Promise.resolve(), frame() {}, destroy() {} },
    makeInput: (opts: Parameters<typeof createKineticInput>[0]) => createKineticInput({ ...opts, gamepad: false }),
    follow: (el: HTMLElement, opts: Parameters<typeof attachMouse>[1]) => {
      made.push(el);
      return attachMouse(el, opts);
    },
    schedule,
    cancel: () => {},
  });
  return { mount, made };
}

Deno.test("mouse: the mount reads it only while the row hands the car the input and the clock runs", () => {
  const t = table();
  const { mount } = child(t, bindings);
  const props = { seed: "7", input: "menu", clock: "hold" };
  mount.update(props);
  t.down();
  assertEquals([t.asked.count, t.doc.pointerLockElement], [0, null], "a click on a menu's backdrop takes no lock");
  t.up();
  // The click on a menu's Resume is the gesture the lock is asked on.
  mount.update({ ...props, input: "car", clock: "play" });
  assertEquals([t.asked.count, t.doc.pointerLockElement], [1, t.el]);
  t.move({ dx: 20, buttons: 1 });
  mount.host.pump(20);
  const { angle, shots } = mount.host.getState() as State;
  assertEquals([angle, shots], [20 * 52, 1]);
  t.move({ dx: 30, buttons: 1 });
  mount.update(props);
  assertEquals(t.doc.pointerLockElement, null, "the menu gives the pointer back");
  t.move({ dx: 30, buttons: 1 });
  mount.host.stepTick();
  mount.update({ ...props, input: "car", clock: "play" });
  mount.host.pump(20);
  const after = mount.host.getState() as State;
  assertEquals([after.angle, after.shots], [angle, shots], "nothing moved or held before or under the menu reaches the car after it");
  mount.destroy();
  assertEquals(t.doc.pointerLockElement, null);
});

// Regression: only the row's turning gave the pointer back, so the host's own
// controls paused a game whose player had no pointer to use them with.
Deno.test("mouse: a race its host's controls pause gives the pointer back until it plays", () => {
  const t = table();
  let due: FrameRequestCallback[] = [];
  const { mount } = child(t, bindings, (fn) => due.push(fn));
  const frame = () => {
    const now = due;
    due = [];
    for (const fn of now) fn(0);
  };
  mount.update({ seed: "7", input: "car", clock: "play" });
  assertEquals(t.doc.pointerLockElement, t.el);
  t.move({ dx: 20, buttons: 1 });
  mount.host.pause();
  frame();
  assertEquals(t.doc.pointerLockElement, null);
  mount.host.play();
  frame();
  assertEquals([t.doc.pointerLockElement, t.asked.count], [t.el, 2], "the click that plays it takes it again");
  mount.host.pump(20);
  const { angle, shots } = mount.host.getState() as State;
  assertEquals([angle, shots], [0, 0], "what was done before the pause is dropped");
  mount.destroy();
});

Deno.test("mouse: a row that turns with no gesture behind it asks for no lock", () => {
  const t = table({ active: false });
  const { mount } = child(t, bindings);
  mount.update({ seed: "7", input: "car", clock: "play" });
  assertEquals(t.asked.count, 0);
  mount.destroy();
});

// Regression: a browser grants the lock some time after it is asked, and one
// granted once the game had stopped reading kept the pointer.
Deno.test("mouse: a lock granted after the menu came up, or after the mount went, is given back", () => {
  const t = table({ late: true });
  const { mount } = child(t, bindings);
  const props = { seed: "7", input: "car", clock: "play" };
  mount.update(props);
  t.grant();
  assertEquals(t.doc.pointerLockElement, t.el, "a grant the game still wants is kept");
  mount.update({ ...props, input: "menu", clock: "hold" });
  mount.update(props);
  mount.update({ ...props, input: "menu", clock: "hold" });
  t.grant();
  assertEquals(t.doc.pointerLockElement, null);
  mount.update(props);
  mount.destroy();
  t.grant();
  assertEquals(t.doc.pointerLockElement, null);
});

Deno.test("mouse: a hot-seat race, which its seats' keys drive, leaves the pointer free", () => {
  const t = table();
  const { mount } = child(t, bindings);
  const props = { seed: "7", input: "car", clock: "play" };
  mount.update(props);
  assertEquals(t.doc.pointerLockElement, t.el);
  mount.update({ ...props, seed: "8", mode: "hotseat" });
  assertEquals(t.doc.pointerLockElement, null);
  t.down();
  assertEquals([t.asked.count, t.doc.pointerLockElement], [1, null]);
  mount.destroy();
});

// Regression: a race turned hot-seat as it ran still read the car's keys, so
// what the mouse had done waited there for the next race of one.
Deno.test("mouse: what was moved or pressed before a hot-seat race is not the next race's", () => {
  const t = table();
  const { mount } = child(t, bindings);
  const props = { seed: "7", input: "car", clock: "play" };
  mount.update(props);
  t.down();
  t.move({ dx: 30, buttons: 1 });
  mount.update({ ...props, seed: "8", mode: "hotseat" });
  mount.update({ ...props, seed: "9" });
  mount.host.pump(20);
  const { angle, shots } = mount.host.getState() as State;
  assertEquals([angle, shots], [0, 0]);
  mount.destroy();
});

// Regression: a new seed under a running clock kept what the last race had not
// polled. A key still held is the new race's too, as on a restart at speed.
Deno.test("mouse: a race replaced as it runs starts with what is held, not with what was done", () => {
  const t = table();
  const { mount } = child(t, bindings);
  const props = { seed: "7", input: "car", clock: "play" };
  mount.update(props);
  t.down();
  t.up();
  t.move({ dx: 30 });
  mount.update({ ...props, seed: "8" });
  mount.host.pump(20);
  let state = mount.host.getState() as State;
  assertEquals([state.angle, state.shots], [0, 0]);
  t.down();
  mount.update({ ...props, seed: "9" });
  mount.host.pump(20);
  state = mount.host.getState() as State;
  assertEquals(state.shots, 1);
  mount.destroy();
});

Deno.test("mouse: a car that binds only its buttons leaves the pointer free", () => {
  const t = table();
  const { mount } = child(t, { fire: ["mouse:button:0"] });
  mount.update({ seed: "7", input: "car", clock: "play" });
  t.down();
  mount.host.pump(20);
  assertEquals([t.asked.count, (mount.host.getState() as State).shots], [0, 1]);
  mount.destroy();
});

Deno.test("mouse: a car that binds no mouse key has none attached", () => {
  const { mount, made } = child(table(), { up: ["ArrowUp"] });
  assertEquals(made, []);
  mount.destroy();
});

Deno.test("mouse: a mount whose screen is left lets go of the button and the lock, and reads neither until the return", () => {
  const t = table();
  const { mount } = child(t, bindings);
  mount.update({ seed: "7", input: "car", clock: "play" });
  t.down();
  mount.host.pump(20);
  const { angle, shots } = mount.host.getState() as State;
  assertEquals(shots, 1, "the button is held as the screen is left");
  mount.suspend();
  assertEquals(t.doc.pointerLockElement, null);
  const { count } = t.asked;
  t.down();
  t.move({ dx: 30, buttons: 1 });
  assertEquals([t.asked.count, t.doc.pointerLockElement], [count, null], "a press meanwhile takes no lock");
  mount.resume();
  mount.host.stepTick();
  const after = mount.host.getState() as State;
  assertEquals([after.angle, after.shots], [angle, shots]);
  mount.destroy();
});

Deno.test("mouse: the return takes the lock on a gesture, and only for a race that reads its car", () => {
  for (const [active, clock, asked] of [[true, "play", 1], [false, "play", 0], [true, "hold", 0]] as const) {
    const t = table({ active });
    const { mount } = child(t, bindings);
    mount.suspend();
    mount.update({ seed: "7", input: "car", clock });
    assertEquals(t.asked.count, 0);
    mount.resume();
    assertEquals(t.asked.count, asked, `gesture ${active}, clock ${clock}`);
    mount.destroy();
  }
});

Deno.test("mouse: a race its host's controls paused stands on the return, with the pointer free", () => {
  const t = table();
  const { mount } = child(t, bindings);
  mount.update({ seed: "7", input: "car", clock: "play" });
  mount.host.pause();
  mount.suspend();
  const { count } = t.asked;
  mount.resume();
  assertEquals([mount.host.isPlaying(), t.doc.pointerLockElement, t.asked.count], [false, null, count]);
  mount.destroy();
});
