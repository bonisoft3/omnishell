import { describe, expect, it } from "@test/harness";
import { mountScreen } from "./screen-harness.ts";

describe("keyboard modifier observations", () => {
  it("distinguishes modifiers without passing the native event to a machine leaf", async () => {
    const chart = { field: "phase", initial: "ready", states: { ready: { on: { keydown: { assign: { observed: "observe" } } } } } };
    const m = await mountScreen({
      route: { screen: "keys", files: { html: "keys.html", css: "keys.css", handlers: ["observe.js"] } },
      files: {
        "keys.html": `<section data-screen="keys"><div data-live="ui" data-filter="id=eq.the" data-machine='${JSON.stringify(chart)}'><button id="key">Key</button></div></section>`,
        "keys.css": "",
        "observe.js": `({event}) => JSON.stringify({shift:event.shiftKey,alt:event.altKey,ctrl:event.ctrlKey,meta:event.metaKey,modified:event.modified,authority:typeof event.target + '/' + typeof event.preventDefault})`,
      },
      tables: { ui: [{ id: "the", phase: "ready", observed: "" }] }, seed: 1,
    });
    try {
      for (const modifier of ["shiftKey", "altKey", "ctrlKey", "metaKey", "none"]) {
        const Event = (globalThis as any).document.defaultView.Event;
        const event = new Event("keydown", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "key", { value: "ArrowDown" });
        for (const name of ["shiftKey", "altKey", "ctrlKey", "metaKey"]) Object.defineProperty(event, name, { value: name === modifier });
        (m.one("#key") as any).dispatchEvent(event);
        await m.settle();
        expect(JSON.parse(m.rows("ui")[0].observed as string)).toEqual({ shift: modifier === "shiftKey", alt: modifier === "altKey", ctrl: modifier === "ctrlKey", meta: modifier === "metaKey", modified: modifier !== "none", authority: "undefined/undefined" });
      }
    } finally { await m.stop(); }
  });
});
