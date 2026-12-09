import { describe, expect, it } from "@test/harness";
import { parseHTML } from "npm:linkedom@0.18.15";
import { CONSENT_DISMISSED_KEY, CONSENT_KEY, CONSENT_SHOW_DELAY_MS, signalsOf, startConsent } from "../interpreter/consent.js";
import { chromeText } from "../interpreter/chrome.js";

const bar = { mode: "bar", policy: { url: "https://shop.example/privacy", version: "2" }, tag: true };
const granted = signalsOf("granted");
const denied = signalsOf("denied");

const makeStorage = (initial: Record<string, string> = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    api: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    },
  };
};

const start = async ({
  consent = bar as Record<string, unknown>,
  stored = {} as Record<string, string>,
  session = {} as Record<string, string>,
  gpc = false,
  onChoice = undefined as undefined | ((...a: unknown[]) => void),
} = {}) => {
  const { document } = parseHTML("<!doctype html><html><body><nav><button type='button' class='shell-privacy'></button></nav><main><button id='go'>Go</button></main></body></html>");
  const local = makeStorage(stored);
  const tab = makeStorage(session);
  const told: unknown[][] = [];
  const events = new EventTarget();
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let nextId = 1;
  const screen = await startConsent({
    consent,
    doc: document,
    storage: local.api,
    sessionStorage: tab.api,
    events,
    navigator: gpc ? { globalPrivacyControl: true } : {},
    gtag: (...args: unknown[]) => told.push(args),
    text: (key: string) => chromeText(key, { messages: {}, locale: "en" }),
    ready: Promise.resolve(),
    now: () => Date.UTC(2026, 10, 22),
    onChoice,
    schedule: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    cancel: (id: number) => void timers.delete(id),
  });
  const interact = (trusted = true, target: EventTarget = document.querySelector("#go")!) => {
    const ev = document.createEvent("Event");
    ev.initEvent("pointerdown", true, true);
    Object.defineProperty(ev, "isTrusted", { value: trusted });
    target.dispatchEvent(ev);
  };
  const flushTimers = () => {
    for (const [id, entry] of [...timers.entries()]) {
      timers.delete(id);
      entry.fn();
    }
  };
  // Another tab's write, as the browser reports it: the value already stored.
  const otherTab = (key: string, value: string) => {
    local.map.set(key, value);
    events.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: value }));
  };
  const choices = document.querySelector("body > nav > .shell-privacy") as unknown as HTMLElement;
  return { document, held: local.map, sessionHeld: tab.map, told, screen, timers, interact, flushTimers, otherTab, choices };
};
const record = (advertising: string, version = "2") => ({ [CONSENT_KEY]: JSON.stringify({ version, advertising, at: "" }) });

describe("startConsent", () => {
  it("lets Google store nothing, analytics included, unless advertising is granted", () => {
    expect(denied).toEqual({ ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied" });
  });

  it("stays hidden until first trusted interaction + delay, then shows and stores the answer", async () => {
    const { document, held, sessionHeld, told, screen, timers, interact, flushTimers, choices } = await start();
    expect(told).toEqual([["consent", "update", denied]]);
    expect(screen!.bar.hidden).toBe(true);
    expect(document.body.firstElementChild).toBe(screen!.bar);

    // Untrusted script events never trigger the banner.
    interact(false);
    expect(timers.size).toBe(0);
    expect(screen!.bar.hidden).toBe(true);

    // First trusted interaction schedules with delay, leaving banner hidden until timer fires.
    interact(true);
    expect(timers.size).toBe(1);
    expect([...timers.values()][0].ms).toBe(CONSENT_SHOW_DELAY_MS);
    expect(screen!.bar.hidden).toBe(true);

    flushTimers();
    expect(screen!.bar.hidden).toBe(false);
    expect(screen!.bar.querySelector(".shell-consent-head .shell-consent-title")!.textContent).toBe("Advertising cookies");
    expect(screen!.bar.querySelector(".shell-consent-head .shell-consent-close svg")).not.toBe(null);
    const [reject, accept] = [...screen!.bar.querySelectorAll("button[data-consent]")];
    expect([reject.textContent, accept.textContent]).toEqual(["Reject", "Accept"]);
    expect(screen!.bar.querySelector("a")!.getAttribute("href")).toBe("https://shop.example/privacy");

    sessionHeld.set(CONSENT_DISMISSED_KEY, "2");
    accept.click();
    expect(told.at(-1)).toEqual(["consent", "update", granted]);
    expect(JSON.parse(held.get(CONSENT_KEY)!)).toEqual({ version: "2", advertising: "granted", at: "2026-11-22T00:00:00.000Z" });
    expect(sessionHeld.has(CONSENT_DISMISSED_KEY)).toBe(false);
    expect(screen!.bar.hidden).toBe(true);

    choices.click();
    expect(screen!.bar.hidden).toBe(false);
    expect(accept.getAttribute("aria-pressed")).toBe("true");
    reject.click();
    expect(told.at(-1)).toEqual(["consent", "update", denied]);
  });

  it("never prompts a reader who answered until a new policy version", async () => {
    const rejected = await start({ stored: record("denied") });
    expect(rejected.told).toEqual([["consent", "update", denied]]);
    rejected.interact(true);
    rejected.flushTimers();
    expect(rejected.screen!.bar.hidden).toBe(true);

    const accepted = await start({ stored: record("granted") });
    expect(accepted.told).toEqual([["consent", "update", granted]]);
    accepted.interact(true);
    accepted.flushTimers();
    expect(accepted.screen!.bar.hidden).toBe(true);

    const bumped = await start({ stored: record("granted", "1") });
    expect(bumped.told).toEqual([["consent", "update", denied]]);
    bumped.interact(true);
    bumped.flushTimers();
    expect(bumped.screen!.bar.hidden).toBe(false);
  });

  it("takes Global Privacy Control as a Reject, without showing the bar", async () => {
    const { told, screen, timers, interact, flushTimers } = await start({ gpc: true });
    expect(told).toEqual([["consent", "update", denied]]);
    interact(true);
    flushTimers();
    expect(timers.size).toBe(0);
    expect(screen!.bar.hidden).toBe(true);
  });

  // Global Privacy Control is a standing default; a reader who accepted on this
  // site has answered for it, as California's rules let a site honour.
  it("lets an explicit Accept stand under Global Privacy Control", async () => {
    const { told } = await start({ gpc: true, stored: record("granted") });
    expect(told).toEqual([["consent", "update", signalsOf("granted")]]);
  });

  it("asks nobody under mode none, and states what it declares", async () => {
    for (const advertising of ["denied", "granted"]) {
      const { document, told, screen } = await start({ consent: { ...bar, mode: "none", none: { advertising } } });
      expect(screen).toBe(null);
      expect(told).toEqual([["consent", "update", signalsOf(advertising)]]);
      expect(document.querySelector(".shell-consent")).toBe(null);
    }
  });

  // The bar drew only on the Google tag's hosts, so an app whose sole
  // destination is Meta's server-side conversions, or a launch on localhost,
  // never asked and never recorded a choice.
  it("draws the bar on any host, the tag's or not, and records the answer", async () => {
    const answers: unknown[][] = [];
    const { screen, held, interact, flushTimers } = await start({ consent: { ...bar, tag: false }, onChoice: (...a) => answers.push(a) });
    interact(true);
    flushTimers();
    expect(screen!.bar.hidden).toBe(false);
    const [, accept] = [...screen!.bar.querySelectorAll("button[data-consent]")] as HTMLElement[];
    accept.click();
    expect(JSON.parse(held.get(CONSENT_KEY)!).advertising).toBe("granted");
    expect(answers.map(([record, source]) => [(record as { advertising: string }).advertising, source])).toEqual([["granted", "bar"]]);
  });

  it("persists dismissal for the browser tab via × or Escape without storing a choice, and cancels scheduled timers when Privacy choices opens", async () => {
    const first = await start();
    first.interact(true);
    expect(first.timers.size).toBe(1);
    first.choices.click();
    expect(first.timers.size).toBe(0);
    expect(first.screen!.bar.hidden).toBe(false);

    first.screen!.close.click();
    expect(first.screen!.bar.hidden).toBe(true);
    expect(first.held.has(CONSENT_KEY)).toBe(false);
    expect(first.sessionHeld.get(CONSENT_DISMISSED_KEY)).toBe("2");
    expect(first.told).toEqual([["consent", "update", denied]]);

    // Reloading in the same tab keeps the bar suppressed even after interaction.
    const sameTab = await start({ session: Object.fromEntries(first.sessionHeld) });
    sameTab.interact(true);
    sameTab.flushTimers();
    expect(sameTab.screen!.bar.hidden).toBe(true);

    // Opening via the shield still works and Escape re-dismisses for the tab.
    sameTab.choices.click();
    expect(sameTab.screen!.bar.hidden).toBe(false);
    const esc = sameTab.document.createEvent("Event");
    esc.initEvent("keydown", true, true);
    (esc as unknown as { key: string }).key = "Escape";
    sameTab.screen!.bar.dispatchEvent(esc);
    expect(sameTab.screen!.bar.hidden).toBe(true);
    expect(sameTab.sessionHeld.get(CONSENT_DISMISSED_KEY)).toBe("2");

    // Bumping the policy version re-enables the prompt on interaction.
    const bumpedTab = await start({
      consent: { ...bar, policy: { url: bar.policy.url, version: "3" } },
      session: { [CONSENT_DISMISSED_KEY]: "2" },
    });
    bumpedTab.interact(true);
    bumpedTab.flushTimers();
    expect(bumpedTab.screen!.bar.hidden).toBe(false);
  });

  it("onChoice receives the held choice at start and each answer", async () => {
    const heard: unknown[][] = [];
    const held = { version: "2", advertising: "granted", at: "2026-11-01T00:00:00.000Z" };
    const first = await start({ stored: { [CONSENT_KEY]: JSON.stringify(held) }, onChoice: (...a: unknown[]) => heard.push(a) });
    expect(heard).toEqual([[held, "bar"]]);
    first.screen!.bar.querySelector("button[data-consent=denied]")!.click();
    expect(heard[1]).toEqual([{ version: "2", advertising: "denied", at: "2026-11-22T00:00:00.000Z" }, "bar"]);
    expect(heard).toHaveLength(2);

    const quiet: unknown[][] = [];
    await start({ onChoice: (...a: unknown[]) => quiet.push(a) });
    expect(quiet).toEqual([]);

    const privacy: unknown[][] = [];
    await start({ gpc: true, onChoice: (...a: unknown[]) => privacy.push(a) });
    expect(privacy).toEqual([[{ version: "2", advertising: "denied", at: "2026-11-22T00:00:00.000Z" }, "gpc"]]);

    const none: unknown[][] = [];
    await start({
      consent: { mode: "none", none: { advertising: "granted" }, policy: bar.policy, tag: true },
      onChoice: (...a: unknown[]) => none.push(a),
    });
    expect(none).toEqual([[{ version: "2", advertising: "granted", at: "2026-11-22T00:00:00.000Z" }, "none"]]);
  });

  // A grant stored under an older policy version is no consent to the current
  // one: the server holds the old grant until the reader's effective denial
  // under the new version is recorded too.
  it("a choice stored under an older policy version is heard as a renewal's denial", async () => {
    const heard: unknown[][] = [];
    const { told } = await start({ stored: record("granted", "1"), onChoice: (...a: unknown[]) => heard.push(a) });
    expect(told).toEqual([["consent", "update", denied]]);
    expect(heard).toEqual([[{ version: "2", advertising: "denied", at: "2026-11-22T00:00:00.000Z" }, "renewal"]]);

    const private_: unknown[][] = [];
    await start({ stored: record("granted", "1"), gpc: true, onChoice: (...a: unknown[]) => private_.push(a) });
    expect(private_).toEqual([[{ version: "2", advertising: "denied", at: "2026-11-22T00:00:00.000Z" }, "gpc"]]);
  });

  // Regression: each tab held the choice it started with, so a tab left open
  // kept telling Google "granted" after the reader rejected in another tab.
  it("follows another tab's answer: signals, held choice and the bar", async () => {
    const heard: unknown[][] = [];
    const a = await start({ stored: record("granted"), onChoice: (...x: unknown[]) => heard.push(x) });
    a.otherTab(CONSENT_KEY, JSON.stringify({ version: "2", advertising: "denied", at: "t" }));
    expect(a.told.at(-1)).toEqual(["consent", "update", denied]);
    a.choices.click();
    expect(a.screen!.bar.querySelector("button[data-consent=denied]")!.getAttribute("aria-pressed")).toBe("true");
    // Regression: the recorder never heard it, so a tab holding the landing's
    // clicks never sent them after the reader accepted in another tab.
    expect(heard.at(-1)).toEqual([{ version: "2", advertising: "denied", at: "t" }, "bar"]);
    expect(heard).toHaveLength(2);

    // An answer to another policy version, or another key, is not this tab's choice.
    a.otherTab(CONSENT_KEY, JSON.stringify({ version: "1", advertising: "granted", at: "t" }));
    a.otherTab("pronto-token", "{}");
    expect(a.told.at(-1)).toEqual(["consent", "update", denied]);
    expect(heard).toHaveLength(2);

    // A tab still waiting to ask stops waiting, and hides a bar it shows.
    const b = await start();
    b.interact(true);
    b.otherTab(CONSENT_KEY, JSON.stringify({ version: "2", advertising: "granted", at: "t" }));
    expect(b.told.at(-1)).toEqual(["consent", "update", granted]);
    expect(b.timers.size).toBe(0);
    const c = await start();
    c.choices.click();
    c.otherTab(CONSENT_KEY, JSON.stringify({ version: "2", advertising: "denied", at: "t" }));
    expect(c.screen!.bar.hidden).toBe(true);
  });
});

// The bar was reopened from a floating shield in the page's corner, which lay
// over an app's own controls (a card's fullscreen Next); Privacy choices is
// the nav's, in its flow, and an app that draws no nav still gets one for it.
describe("Privacy choices in the nav", () => {
  const routes = [{ screen: "home", path: "/", nav: { label: "Home" } }, { screen: "about", path: "/about", nav: { label: "About" } }];
  it("is drawn after the strip's links wherever the bar asks, and named in the page's language", async () => {
    const { drawStrip, hasStrip, localizeStrip } = await import("../interpreter/chrome.js");
    const { document } = parseHTML("<!doctype html><html><body></body></html>");
    const cfg = { routes, consent: bar };
    const nav = drawStrip(document, cfg);
    expect([...nav.children].map((el) => el.className || el.getAttribute("data-route"))).toEqual(["home", "about", "shell-privacy"]);
    localizeStrip(nav, cfg, { here: "/", locale: "pt-BR", messages: { "pt-BR": { chrome_consent_choices: "Escolhas de privacidade" } } });
    const choices = nav.querySelector(".shell-privacy")!;
    expect([choices.getAttribute("aria-label"), choices.getAttribute("title")]).toEqual(["Escolhas de privacidade", "Escolhas de privacidade"]);
    expect(hasStrip({ routes: routes.slice(0, 1), consent: bar }, null)).toBe(true);
    expect(drawStrip(document, { routes, consent: { ...bar, mode: "none", none: { advertising: "denied" } } }).querySelector(".shell-privacy")).toBe(null);
  });

  it("is a strip of its own where the app draws no nav", async () => {
    const { drawStrip, hasStrip } = await import("../interpreter/chrome.js");
    const { document } = parseHTML("<!doctype html><html><body></body></html>");
    const cfg = { nav: "none", routes, consent: bar };
    expect(hasStrip(cfg, null)).toBe(true);
    expect([...drawStrip(document, cfg).children].map((el) => el.className)).toEqual(["shell-privacy"]);
    expect(hasStrip({ nav: "none", routes }, null)).toBe(false);
  });
});
