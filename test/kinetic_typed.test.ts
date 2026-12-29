// What is typed as the kinetic input mapper's fifth source (kinetic.js
// KEYBOARD_TYPED): an action polls the next character, one a frame.
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { createKineticInput } from "../interpreter/kinetic.js";

function mapper(bindings: Record<string, string[]> = { typed: ["keyboard:typed"], fire: ["KeyD", "d"] }) {
  const win = new EventTarget();
  const read = { now: true };
  const element = { ownerDocument: { defaultView: win } } as unknown as HTMLElement;
  const input = createKineticInput({ element, bindings, gamepad: false, reads: () => read.now });
  const type = (...keys: (string | Record<string, unknown>)[]) =>
    keys.forEach((k) => win.dispatchEvent(Object.assign(new Event("keydown"), typeof k === "string" ? { key: k } : k)));
  return { input, read, type, polled: (n: number) => Array.from({ length: n }, () => input.poll().typed) };
}

// Regression: letters as held keys lost their order within a frame, and a
// letter doubled within one was a single press.
Deno.test("typed: characters are polled one a frame, in the order they were typed", () => {
  const { input, type, polled } = mapper();
  type("q", "d");
  assertEquals(polled(3), ["q", "d", ""], "two letters in one frame");
  type("d", "d");
  assertEquals(polled(3), ["d", "d", ""], "a letter doubled in one frame");
  type("Q", "7");
  assertEquals(polled(1), ["Q"]);
  type("x");
  assertEquals(polled(3), ["7", "x", ""], "one typed later waits its turn");
  input.destroy();
});

Deno.test("typed: a shortcut, a key that types nothing and a held key's repeats are no characters", () => {
  const { input, type, polled } = mapper();
  type({ key: "l", metaKey: true }, { key: "f", ctrlKey: true }, { key: "a", altKey: true }, "Shift", "ArrowUp", { key: "w", repeat: true }, { key: "e", isComposing: true }, "x");
  assertEquals(polled(2), ["x", ""]);
  input.destroy();
});

Deno.test("typed: nothing is heard while the input is not read, nor kept past a clear or the mapper's end", () => {
  const { input, read, type, polled } = mapper();
  read.now = false;
  type("a");
  read.now = true;
  type("b");
  input.forget();
  type("c");
  assertEquals(polled(2), ["c", ""], "a race replaced as it runs drops what the last one had not polled");
  type("d");
  input.clear();
  assertEquals(polled(1), [""]);
  input.destroy();
  type("c");
  assertEquals(polled(1), [""]);
});

Deno.test("typed: an action that polls characters binds nothing else", () => {
  assertThrows(() => mapper({ typed: ["keyboard:typed", "KeyT"] }), Error, "typed is bound to keyboard:typed");
  const { input } = mapper();
  assertThrows(() => input.bind("typed", "KeyT"), Error, "typed is bound to keyboard:typed");
  assertThrows(() => input.bind("fire", "keyboard:typed"), Error, "fire is bound to keyboard:typed");
  input.destroy();
});

// Regression: the binding was not listed, and unbound it went on listening,
// kept what it had heard and refused the next action.
Deno.test("typed: it is listed, unbound and bound again as any other binding", () => {
  const { input, type } = mapper();
  assertEquals(input.getBindings().typed, ["keyboard:typed"]);
  type("a");
  input.unbind("typed");
  type("b");
  assertEquals([input.getBindings().typed, input.poll().typed], [undefined, undefined]);
  input.bind("code", "keyboard:typed");
  assertEquals(input.poll().code, "");
  type("c");
  assertEquals([input.getBindings().code, input.poll().code], [["keyboard:typed"], "c"]);
  input.bind("code", "keyboard:typed");
  type("d");
  assertEquals([input.poll().code, input.poll().code], ["d", ""], "bound twice is heard once");
  input.destroy();
});
