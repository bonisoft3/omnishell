import { describe, expect, it } from "@test/harness";
import { parseHTML } from "linkedom";
import { actionTrack, createEventSender, FLUSH_AT, FLUSH_MS, intentTrack, KEPT, MAX_BYTES, MAX_EVENTS, ownerOf, referrerOf } from "../interpreter/events.js";
import { interpretScreen } from "../interpreter/screen.js";
import { mintsGuests } from "../interpreter/signin.js";
import { batched } from "../interpreter/batched-store.js";

const NOW = Date.UTC(2026, 10, 27, 12);
const GUEST = { anonymous_id: JSON.stringify(["subject", "guest-1"]), user_id: null };

const memory = () => {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
};

const rig = (over: Record<string, unknown> = {}) => {
  const posted: Record<string, unknown>[][] = [];
  const beacons: { url: string; body: Blob }[] = [];
  const timers: { fire: () => void; ms: number }[] = [];
  let n = 0;
  const sender = createEventSender({
    post: async (batch: Record<string, unknown>[]) => void posted.push(batch),
    owner: async () => GUEST,
    now: () => NOW,
    uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    beacon: (url: string, body: Blob) => (beacons.push({ url, body }), true),
    storage: memory(),
    timers: {
      setTimeout: ((fire: () => void, ms: number) => timers.push({ fire, ms })) as unknown as typeof setTimeout,
      clearTimeout: (() => {}) as unknown as typeof clearTimeout,
    },
    ...over,
  });
  return { sender, posted, beacons, timers };
};

describe("events", () => {
  it("records the variant snapshot available at the event", async () => {
    let variants: Record<string, string> | undefined;
    const { sender, posted } = rig({ flags: () => variants });
    sender.page("/", "");
    variants = {};
    sender.track("empty", {});
    variants = { banner: "blue" };
    sender.track("assigned", {});
    await sender.flush();
    expect(posted.flat().map(event => event.flags)).toEqual([undefined, {}, { banner: "blue" }]);
  });

  it("a page sends path and referrer once flushed on the timer", async () => {
    const { sender, posted, timers } = rig();
    sender.page("/cart", "/home");
    expect(timers.map((t) => t.ms)).toEqual([FLUSH_MS]);
    timers[0].fire();
    await new Promise((r) => setTimeout(r, 0));
    expect(posted).toHaveLength(1);
    expect(posted[0]).toEqual([{
      message_id: "00000000-0000-4000-8000-000000000001",
      type: "page",
      name: "/cart",
      ...GUEST,
      at: new Date(NOW).toISOString(),
      properties: { path: "/cart", referrer: "/home" },
    }]);
  });

  it(`${FLUSH_AT} events flush immediately`, async () => {
    const { sender, posted } = rig();
    for (let i = 0; i < FLUSH_AT; i++) sender.page(`/p${i}`, "");
    await new Promise((r) => setTimeout(r, 0));
    expect(posted.map((b) => b.length)).toEqual([FLUSH_AT]);
  });

  // The door counts bytes, not characters: a multibyte payload is split by
  // its UTF-8 size, which a character count would let through.
  it("a batch over the byte bound is split by UTF-8 bytes before it is sent", async () => {
    const { sender, posted } = rig();
    const big = "\u20ac".repeat(7000);
    for (let i = 0; i < 4; i++) sender.track("big", { big });
    await sender.flush();
    expect(posted.length).toBeGreaterThan(1);
    expect(posted.flat()).toHaveLength(4);
    for (const batch of posted) expect(new TextEncoder().encode(JSON.stringify({ batch })).length).toBeLessThanOrEqual(MAX_BYTES);
  });

  it("pagehide takes what is buffered through sendBeacon", async () => {
    const target = new EventTarget();
    const { sender, posted, beacons } = rig({ target });
    sender.page("/cart", "");
    await new Promise((r) => setTimeout(r, 0));
    target.dispatchEvent(new Event("pagehide"));
    expect(posted).toEqual([]);
    expect(beacons.map((b) => b.url)).toEqual(["/e"]);
    expect(beacons[0].body.type).toBe("application/json");
    expect(JSON.parse(await beacons[0].body.text()).batch[0].name).toBe("/cart");
  });

  // Events are loss-tolerant by design, unlike consent: a collector that is
  // down (Vector or the writer) must never surface to the reader or stop the
  // app, so a failed send is counted and nothing else. This is the codebase's
  // one sanctioned swallow; owner and uuid failures are not swallowed.
  it("a failing post counts a dropped batch and never throws to the shell", async () => {
    const { sender } = rig({ post: async () => { throw new Error("collector down"); } });
    sender.page("/cart", "");
    await sender.flush();
    sender.page("/cart", "");
    await sender.flush();
    expect(sender.dropped).toBe(2);
  });

  // dropped counts events, as an owner failure does: a failed batch of three
  // once counted one.
  it("a failed batch counts each of its events dropped", async () => {
    const { sender } = rig({ post: async () => { throw new Error("collector down"); } });
    for (const path of ["/a", "/b", "/c"]) sender.page(path, "");
    await sender.flush();
    expect(sender.dropped).toBe(3);
    const target = new EventTarget();
    const hidden = rig({ target, beacon: () => false });
    for (const path of ["/a", "/b"]) hidden.sender.page(path, "");
    await new Promise((r) => setTimeout(r, 0));
    hidden.sender.hide();
    expect(hidden.sender.dropped).toBe(2);
  });

  // An owner failure is a bug, not a lost send: the siblings still go, the
  // lost one is counted, and the first error surfaces to the caller.
  it("a failing owner drops only its event and then surfaces", async () => {
    let n = 0;
    const { sender, posted } = rig({ owner: async () => { if (++n === 2) throw new Error("no session"); return GUEST; } });
    sender.page("/a", "");
    sender.page("/b", "");
    sender.page("/c", "");
    await expect(sender.flush()).rejects.toThrow("no session");
    expect(posted.flat().map((e) => e.name)).toEqual(["/a", "/c"]);
    expect(sender.dropped).toBe(1);
  });

  it("at pagehide a failing owner is counted, a pending one kept, the rest beaconed, the error thrown", async () => {
    const target = new EventTarget();
    const storage = memory();
    let n = 0;
    const never = new Promise<never>(() => {});
    const { sender, beacons } = rig({ target, storage, owner: () => (++n === 1 ? Promise.resolve(GUEST) : n === 2 ? Promise.reject(new Error("no session")) : never) });
    sender.page("/a", "");
    sender.page("/b", "");
    sender.page("/c", "");
    await new Promise((r) => setTimeout(r, 0));
    expect(() => sender.hide()).toThrow("no session");
    expect(JSON.parse(await beacons[0].body.text()).batch.map((e: { name: string }) => e.name)).toEqual(["/a"]);
    expect(sender.dropped).toBe(1);
    expect(JSON.parse(storage.getItem(KEPT)!).map((e: { name: string }) => e.name)).toEqual(["/c"]);
  });

  // A first-time reader who leaves right after the page loads hides it while
  // the guest minted at boot is still on its way, since the screen paints
  // before the mint settles; dropped there, that reader's page view was lost.
  // The owner cannot be waited for at pagehide, so the event is kept, as made,
  // and the next load names it.
  it("an event whose owner is pending at pagehide is sent by the next load, as it was made", async () => {
    const target = new EventTarget();
    const storage = memory();
    const left = rig({ target, storage, owner: () => new Promise<never>(() => {}) });
    left.sender.page("/kids", "");
    target.dispatchEvent(new Event("pagehide"));
    expect(left.beacons).toEqual([]);
    expect(left.sender.dropped).toBe(0);
    // The shell's owner reads a session declared after the sender is made, so
    // creating it asks no owner; the first flush does.
    let asked = 0;
    const next = rig({ storage, uuid: () => "ffffffff-ffff-4fff-8fff-ffffffffffff", owner: async () => (asked++, GUEST) });
    expect(asked).toBe(0);
    expect(storage.getItem(KEPT)).toBeNull();
    await next.sender.flush();
    expect(next.posted).toEqual([[{
      message_id: "00000000-0000-4000-8000-000000000001",
      type: "page",
      name: "/kids",
      ...GUEST,
      at: new Date(NOW).toISOString(),
      properties: { path: "/kids", referrer: "" },
    }]]);
  });

  // An event sent after a sign-in must not wear the person's ids if it
  // happened before it: the owner is snapshotted when the event is made.
  it("an event is from who the session was when it happened", async () => {
    let session: { user: { guest: boolean }; id: string } | null = { user: { guest: true }, id: "g" };
    const idOf = (s: { id: string } | null) => (s === null ? null : s.id);
    const { sender, posted } = rig({
      owner: () => ownerOf({ session, pending: null, opened: Promise.resolve(), current: async () => session, idOf }),
    });
    sender.track("cart.create", {});
    session = { user: { guest: false }, id: "u" };
    sender.track("cart.create", {});
    await sender.flush();
    expect(posted[0].map((e) => [e.anonymous_id, e.user_id])).toEqual([["g", null], ["u", "u"]]);
  });

  it("an owner still pending as a guest when the event happens is that guest", async () => {
    let session: { user: { guest: boolean }; id: string } | null = null;
    const guest = Promise.resolve({ user: { guest: true }, id: "g" });
    const { sender, posted } = rig({
      owner: () => ownerOf({ session, pending: guest, opened: guest, current: async () => session, idOf: (s: { id: string }) => s.id }),
    });
    sender.track("x", {});
    session = { user: { guest: false }, id: "u" };
    await sender.flush();
    expect(posted[0][0]).toMatchObject({ anonymous_id: "g", user_id: null });
  });

  it("uses visitorId when unminted visitor, and throws if visitorId is omitted", async () => {
    const withVisitor = await ownerOf({
      session: null,
      pending: null,
      opened: Promise.resolve(),
      current: async () => null,
      idOf: (s: { id: string } | null) => s?.id ?? null,
      visitorId: () => '["visitor","v1"]',
    });
    expect(withVisitor).toEqual({ anonymous_id: '["visitor","v1"]', user_id: null });
    await expect(ownerOf({
      session: null,
      pending: null,
      opened: Promise.resolve(),
      current: async () => null,
      idOf: (s: { id: string } | null) => s?.id ?? null,
    })).rejects.toThrow("an event needs a session to name its owner");
  });

  // A guest was minted only for an app syncing a table, so an app measuring
  // itself with auth alone, or with server entities its browser never reads,
  // left a visitor no session, and every event threw for want of an owner.
  it("an app that measures itself gives every visitor a guest session", () => {
    expect(mintsGuests({ tables: [], events: { actions: true } })).toBe(true);
    expect(mintsGuests({ events: { actions: false } })).toBe(true);
    expect(mintsGuests({ tables: ["deck"] })).toBe(true);
    expect(mintsGuests({ tables: [] })).toBe(false);
  });

  it("a referrer is origin and path, never the query or fragment", () => {
    expect(referrerOf("https://shop.example/cart?token=secret&gclid=x#frag")).toBe("https://shop.example/cart");
    expect(referrerOf("")).toBe("");
  });

  // An app's referrer has an opaque origin, which URL reports as "null", and a
  // A tab that left FLUSH_AT or more events pending flushed them inside
  // createEventSender(), whose owner read the shell's session before its
  // declaration: "Cannot access 'session' before initialization", and the
  // batch, already taken from storage, was lost.
  for (const count of [FLUSH_AT, FLUSH_AT + 5]) {
    it(`${count} kept events wait for start(), which the shell calls once its session exists`, async () => {
      const storage = memory();
      const made = Array.from({ length: count }, (_, i) => ({ message_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, type: "page", name: `/p${i}`, at: new Date(NOW).toISOString(), properties: {} }));
      storage.setItem(KEPT, JSON.stringify(made));
      const boot = () => {
        // The shell's order: the sender, then the session its owner reads.
        const r = rig({ storage, owner: () => Promise.resolve(session) });
        let session = GUEST;
        r.sender.start();
        return r;
      };
      const { posted } = boot();
      await new Promise((r) => setTimeout(r, 0));
      expect(posted.flat().map((e) => e.name)).toEqual(made.map((e) => e.name));
      expect(posted.flat().every((e) => e.anonymous_id === GUEST.anonymous_id)).toBe(true);
      expect(storage.getItem(KEPT)).toBeNull();
    });
  }

  // A kept event asked its owner at the flush, up to FLUSH_MS after start():
  // a guest who signed in meanwhile had it sent as the signed-in account's.
  it("a kept event is from the owner at start(), not at the flush", async () => {
    const storage = memory();
    storage.setItem(KEPT, JSON.stringify([{ message_id: "00000000-0000-4000-8000-000000000009", type: "page", name: "/kids", at: new Date(NOW).toISOString(), properties: {} }]));
    let who: { anonymous_id: string; user_id: string | null } = GUEST;
    const { sender, posted } = rig({ storage, owner: () => Promise.resolve(who) });
    sender.start();
    who = { anonymous_id: GUEST.anonymous_id, user_id: GUEST.anonymous_id };
    await sender.flush();
    expect(posted.flat().map((e) => e.user_id)).toEqual([null]);
  });

  // A guest left before its mint settled, another tab signed in account B,
  // and the tab's next load sent the guest's page view as B's.
  it("a kept event whose next owner is a person is dropped, never named as that person", async () => {
    const storage = memory();
    storage.setItem(KEPT, JSON.stringify([{ message_id: "00000000-0000-4000-8000-000000000009", type: "page", name: "/kids", at: new Date(NOW).toISOString(), properties: {} }]));
    const person = { anonymous_id: JSON.stringify(["subject", "b"]), user_id: JSON.stringify(["subject", "b"]) };
    const { sender, posted } = rig({ storage, owner: () => Promise.resolve(person) });
    sender.start();
    sender.page("/decks", "");
    await sender.flush();
    expect(posted.flat().map((e) => e.name)).toEqual(["/decks"]);
    expect(sender.dropped).toBe(1);
  });

  it("the shell starts the sender after it declares the session the owner reads", async () => {
    const shell = await Deno.readTextFile(new URL("../interpreter/shell.js", import.meta.url));
    const at = (needle: string) => {
      const i = shell.indexOf(needle);
      if (i < 0) throw new Error(`shell.js has no ${needle}`);
      return i;
    };
    expect(at("createEventSender({")).toBeLessThan(at("let session = null;"));
    expect(at("let guestSession = null;")).toBeLessThan(at("events?.start();"));
  });

  // Keeping the pending events first let a full storage throw before the
  // resolved ones were beaconed, losing them too.
  it("at pagehide the resolved events are beaconed before the pending ones are kept", () => {
    const target = new EventTarget();
    const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => {} };
    let n = 0;
    const { sender, beacons } = rig({ target, storage: full, owner: () => (++n === 1 ? Promise.resolve(GUEST) : new Promise<never>(() => {})) });
    sender.page("/a", "");
    sender.page("/b", "");
    return new Promise<void>((done) => setTimeout(() => {
      expect(() => sender.hide()).toThrow("QuotaExceededError");
      expect(beacons).toHaveLength(1);
      done();
    }, 0));
  });

  // A flush took the buffer and waited on the guest's mint; a pagehide then
  // found the buffer empty, and the page died with the flush still waiting.
  it("a pagehide during a flush that waits on owners beacons and keeps its events, which the flush then leaves", async () => {
    const target = new EventTarget();
    const storage = memory();
    let mint: (who: typeof GUEST) => void = () => {};
    const minted = new Promise<typeof GUEST>((r) => { mint = r; });
    let n = 0;
    const { sender, posted, beacons } = rig({ target, storage, owner: () => (++n === 1 ? Promise.resolve(GUEST) : minted) });
    sender.page("/a", "");
    sender.page("/kids", "");
    const flushing = sender.flush();
    await new Promise((r) => setTimeout(r, 0));
    target.dispatchEvent(new Event("pagehide"));
    expect(JSON.parse(await beacons[0].body.text()).batch.map((e: { name: string }) => e.name)).toEqual(["/a"]);
    expect(JSON.parse(storage.getItem(KEPT)!).map((e: { name: string }) => e.name)).toEqual(["/kids"]);
    mint(GUEST);
    await flushing;
    expect(posted).toEqual([]);
  });

  // WebView can hand over a referrer URL cannot parse, which threw at boot.
  it("a referrer with an opaque origin keeps its scheme and host, and one URL cannot parse is empty", () => {
    expect(referrerOf("android-app://com.google.android.googlequicksearchbox/")).toBe("android-app://com.google.android.googlequicksearchbox");
    expect(referrerOf("about:blank")).toBe("about:");
    expect(referrerOf("not a url")).toBe("");
  });

  it("writes no storage key: anonymous_id is the session owner's", async () => {
    const writes: string[] = [];
    const storage = { setItem: (k: string) => void writes.push(k), getItem: () => null };
    Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true });
    Object.defineProperty(globalThis, "sessionStorage", { value: storage, configurable: true });
    const person = { anonymous_id: JSON.stringify(["subject", "u1"]), user_id: JSON.stringify(["subject", "u1"]) };
    const { sender, posted } = rig({ owner: async () => person });
    sender.page("/cart", "");
    await sender.flush();
    expect(posted[0][0]).toMatchObject(person);
    expect(writes).toEqual([]);
  });

  it("names tracks <screen>.<action> and intent.<name>, with params and field names only", () => {
    expect(actionTrack({ screen: "cart", action: "create", fields: ["qty"], params: { id: "7" } }, "/cart/:id"))
      .toEqual({ name: "cart.create", properties: { params: { id: "7" }, fields: ["qty"] } });
    expect(intentTrack("intent:share", { id: "7" }, "/cart/:id")).toEqual({ name: "intent.share", properties: { params: { id: "7" } } });
  });

  // A route's params fold in the whole query, so /kids?email=…&token=… put both
  // in the lake with every action. A track keeps only the params the route's
  // path names, which the page event's path already holds.
  it("a track carries only the params its route's path names, never the query's", () => {
    const params = { id: "7", tab: "", email: "reader@example.com", token: "secret", locale: "pt" };
    expect(actionTrack({ screen: "kids", action: "save", fields: [], params }, "/kids/:id/:tab?").properties.params)
      .toEqual({ id: "7", tab: "" });
    expect(intentTrack("intent:share", params, "/kids").properties.params).toEqual({});
  });

  // The screen announces a submitted action as pronto:action, so the terminal
  // can measure it; a field's value must never ride along.
  it("a submitted form announces its action with field names and no values", async () => {
    const { document, Event } = parseHTML("<!doctype html><html><head></head><body><div id=shell></div></body></html>");
    // deno-lint-ignore no-explicit-any
    (globalThis as any).document = document;
    globalThis.fetch = ((url: unknown) => {
      const u = String(url);
      if (u.endsWith(".html")) return Promise.resolve(new Response(`<section class="screen" data-screen="cart"><form data-form="add" data-entity="line" data-action="create"><input name="qty" value="3 secret"><button type="submit">go</button></form></section>`));
      if (u.endsWith(".css")) return Promise.resolve(new Response(""));
      return Promise.reject(new Error(`unexpected fetch ${u}`));
    }) as typeof fetch;
    const store = batched({ query: async () => [], subscribe: () => () => {}, create: async () => {}, update: async () => {}, remove: async () => {} }) as never;
    const route = { screen: "cart", files: { html: "shell/screens/cart.html", css: "shell/screens/cart.css", handlers: [] }, states: ["loading", "empty", "populated"] };
    // deno-lint-ignore no-explicit-any
    await interpretScreen(document.getElementById("shell") as any, "http://localhost/", route as never, store, { id: "7" }, { handlers: false });
    const heard: unknown[] = [];
    document.addEventListener("pronto:action", (e: Event) => heard.push((e as CustomEvent).detail));
    // deno-lint-ignore no-explicit-any
    const form = document.querySelector("form") as any;
    form.checkValidity = () => true;
    form.reset = () => {};
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 5));
    expect(heard).toEqual([{ screen: "cart", action: "create", fields: ["qty"], params: { id: "7" } }]);
    expect(JSON.stringify(heard)).not.toContain("secret");
    await new Promise((r) => setTimeout(r, 700));
  });
});
