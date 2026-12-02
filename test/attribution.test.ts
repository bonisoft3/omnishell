import { describe, expect, it } from "@test/harness";
import { createRecorder, landingClicks, LANDING_CLICKS_KEY, persistLandingClicks, RECORDED_KEY } from "../interpreter/attribution.js";
import { CONSENT_KEY } from "../interpreter/consent.js";

const NOW = Date.UTC(2026, 10, 26);
const fake = () => {
  const calls: { url: string; body: any }[] = [];
  return { calls, http: async (url: string, init: { body: string }) => void calls.push({ url, body: JSON.parse(init.body) }) };
};
const clicksOf = (search: string) => landingClicks(new URL(`https://shop.example/p${search}`), NOW);
const rpcs = (calls: { url: string }[]) => calls.map(c => c.url.split("/").pop());
// The device's storage, holding the bar's answer as consent.js stores it.
const device = (answer?: object) => {
  const map = new Map<string, string>(answer ? [[CONSENT_KEY, JSON.stringify(answer)]] : []);
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
};

describe("attribution", () => {
  it("landingClicks reads all four ids and keeps fbclid's case", () => {
    const two = clicksOf("?fbclid=IwAR2F4aB&gclid=x");
    expect(two.map(c => c.kind).sort()).toEqual(["fbclid", "gclid"]);
    expect(two.find(c => c.kind === "fbclid")!.click_id).toBe("IwAR2F4aB");
    expect(two[0].clicked_at).toBe(new Date(NOW).toISOString());
    expect(two[0].landing).toBe("https://shop.example/p");
    expect(landingClicks(new URL("https://shop.example/kids?gclid=x&utm_source=y"), NOW)[0].landing).toBe("https://shop.example/kids");
    expect(clicksOf("?gclid=a&gbraid=b&wbraid=c&fbclid=d")).toHaveLength(4);
    expect(clicksOf("?utm=1")).toEqual([]);
    // An empty id is no click: the row would be a click_id of "". Nor is one
    // longer than the server takes (512), whose refusal would be the page's error.
    expect(clicksOf("?gclid=&fbclid=B").map(c => c.kind)).toEqual(["fbclid"]);
    expect(clicksOf(`?gclid=${"x".repeat(513)}&fbclid=${"y".repeat(512)}`).map(c => c.kind)).toEqual(["fbclid"]);
    expect(landingClicks(new URL(`https://shop.example/${"p".repeat(2048)}?gclid=x`), NOW)).toEqual([]);
    // A control character is no id Postgres takes as text (%00 is 22P05).
    expect(clicksOf("?gclid=a%00b&fbclid=B").map(c => c.kind)).toEqual(["fbclid"]);
  });

  it("no clicks are sent while advertising is denied, and all are sent on a later grant", async () => {
    const { calls, http } = fake();
    const storage = device({ advertising: "denied", version: "1" });
    const recorder = createRecorder({ http, clicks: clicksOf("?gclid=a&fbclid=B"), storage });
    await recorder.choice({ advertising: "denied", version: "1" }, "bar");
    await recorder.sessionOpened();
    expect(rpcs(calls)).toEqual(["record_consent"]);
    storage.setItem(CONSENT_KEY, JSON.stringify({ advertising: "granted", version: "1" }));
    await recorder.choice({ advertising: "granted", version: "1" }, "bar");
    expect(rpcs(calls)).toEqual(["record_consent", "record_consent", "record_attribution", "record_attribution"]);
    expect(calls[0].body).toEqual({ advertising: "denied", version: "1", source: "bar" });
  });

  it("a new owner after promotion re-sends the choice once", async () => {
    const { calls, http } = fake();
    let who = "guest";
    const recorder = createRecorder({ http, clicks: clicksOf("?gclid=a"), owner: async () => who, storage: device({ advertising: "granted", version: "1" }) });
    await recorder.choice({ advertising: "granted", version: "1" }, "bar");
    await recorder.sessionOpened();
    await recorder.sessionOpened();
    expect(rpcs(calls)).toEqual(["record_consent", "record_attribution"]);
    who = "person";
    await recorder.sessionOpened();
    await recorder.sessionOpened();
    expect(rpcs(calls)).toEqual(["record_consent", "record_attribution", "record_consent", "record_attribution"]);
  });

  // Meta's website events need the browser's user agent and a page address
  // even without an ad click; the consent row is where the server finds them.
  it("record_consent carries the page and user agent at the time it is sent", async () => {
    const { calls, http } = fake();
    let page = "https://shop.example/kids";
    const recorder = createRecorder({ http, clicks: [], context: () => ({ user_agent: "Mozilla/5.0 test", page }) });
    await recorder.choice({ advertising: "granted", version: "1" }, "bar");
    page = "https://shop.example/checkout";
    await recorder.choice({ advertising: "denied", version: "1" }, "bar");
    expect(calls.map(c => c.body)).toEqual([
      { advertising: "granted", version: "1", source: "bar", user_agent: "Mozilla/5.0 test", page: "https://shop.example/kids" },
      { advertising: "denied", version: "1", source: "bar", user_agent: "Mozilla/5.0 test", page: "https://shop.example/checkout" },
    ]);
  });

  it("a renewal's denial is recorded once per owner and version, not per load", async () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const { calls, http } = fake();
    await createRecorder({ http, clicks: [], storage }).choice({ advertising: "denied", version: "2", at: "t1" }, "renewal");
    await createRecorder({ http, clicks: [], storage }).choice({ advertising: "denied", version: "2", at: "t2" }, "renewal");
    expect(calls.map(c => c.body.source)).toEqual(["renewal"]);
  });

  it("an http failure throws to the caller", async () => {
    const recorder = createRecorder({ http: async () => { throw new Error("401"); }, clicks: [] });
    await expect(recorder.choice({ advertising: "denied", version: "1" }, "bar")).rejects.toThrow("401");
  });

  // Regression: the queue's own catch handled the very promise the shell
  // discards, so a failed record_consent was never an unhandled rejection and
  // the shell's error surface never heard it; the server kept the earlier grant.
  it("a failure nobody awaits is an unhandled rejection, and the queue still serves the next write", async () => {
    let failing = true;
    const calls: string[] = [];
    const http = async (url: string) => {
      if (failing) throw new Error("503");
      calls.push(url.split("/").pop()!);
    };
    const heard = new Promise<unknown>((resolve) => {
      globalThis.addEventListener("unhandledrejection", (event) => { event.preventDefault(); resolve(event.reason); }, { once: true });
    });
    const recorder = createRecorder({ http, clicks: [] });
    void recorder.choice({ advertising: "denied", version: "1" }, "bar");
    expect(((await heard) as Error).message).toBe("503");
    failing = false;
    await recorder.choice({ advertising: "denied", version: "1" }, "bar");
    expect(calls).toEqual(["record_consent"]);
  });

  // pronto_consent is insert-only evidence: a reload re-announcing the stored
  // choice must not add a row per page load.
  it("a reload with the same stored choice and owner sends nothing, a new answer sends one", async () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const answered = { advertising: "granted", version: "1", at: "2026-11-01T00:00:00.000Z" };
    const first = fake();
    await createRecorder({ http: first.http, clicks: [], storage }).choice(answered, "bar");
    expect(rpcs(first.calls)).toEqual(["record_consent"]);
    expect(map.has(RECORDED_KEY)).toBe(true);
    const reload = fake();
    const again = createRecorder({ http: reload.http, clicks: [], storage });
    await again.choice(answered, "bar");
    await again.choice({ advertising: "denied", version: "1", at: "" }, "gpc");
    await createRecorder({ http: reload.http, clicks: [], storage }).choice({ advertising: "denied", version: "1", at: "t1" }, "gpc");
    await createRecorder({ http: reload.http, clicks: [], storage }).choice({ advertising: "denied", version: "1", at: "t2" }, "gpc");
    expect(rpcs(reload.calls)).toEqual(["record_consent"]);
    await createRecorder({ http: reload.http, clicks: [], storage }).choice({ ...answered, advertising: "denied", at: "2026-11-02T00:00:00.000Z" }, "bar");
    expect(rpcs(reload.calls)).toEqual(["record_consent", "record_consent"]);
  });

  it("a failed record is not remembered as recorded", async () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    await expect(createRecorder({ http: async () => { throw new Error("500"); }, clicks: [], storage })
      .choice({ advertising: "denied", version: "1", at: "t" }, "bar")).rejects.toThrow("500");
    expect(map.size).toBe(0);
  });

  it("a promotion to a new owner on a later load sends once", async () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const answered = { advertising: "denied", version: "1", at: "t" };
    const { calls, http } = fake();
    await createRecorder({ http, clicks: [], storage, owner: async () => "guest" }).choice(answered, "bar");
    const promoted = createRecorder({ http, clicks: [], storage, owner: async () => "person" });
    await promoted.choice(answered, "bar");
    await promoted.sessionOpened();
    expect(rpcs(calls)).toEqual(["record_consent", "record_consent"]);
  });

  // Regression: a tab held the grant it started with; after the reader
  // rejected in another tab, a sign-out here recorded that stale grant for
  // the new guest, and its conversions were sent.
  it("records the choice stored now, not the one this tab started with", async () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const grant = { advertising: "granted", version: "1", at: "t1" };
    const reject = { advertising: "denied", version: "1", at: "t2" };
    map.set(CONSENT_KEY, JSON.stringify(grant));
    const { calls, http } = fake();
    let who = "person";
    const a = createRecorder({ http, clicks: clicksOf("?gclid=a"), storage, owner: async () => who });
    await a.choice(grant, "bar");
    map.set(CONSENT_KEY, JSON.stringify(reject));
    await createRecorder({ http, clicks: [], storage, owner: async () => who }).choice(reject, "bar");
    who = "guest";
    await a.sessionOpened();
    expect(calls.map(c => [c.url.split("/").pop(), c.body.advertising])).toEqual([
      ["record_consent", "granted"],
      ["record_attribution", undefined],
      ["record_consent", "denied"],
      ["record_consent", "denied"],
    ]);
  });

  // The consent row is evidence of when the reader chose, as the device said.
  it("every choice carries the time the device stamped it", async () => {
    const { calls, http } = fake();
    const at = "2026-11-26T10:00:00.000Z";
    await createRecorder({ http, clicks: [] }).choice({ advertising: "granted", version: "1", at }, "bar");
    await createRecorder({ http, clicks: [] }).choice({ advertising: "denied", version: "1", at }, "gpc");
    expect(calls.map(c => c.body.chosen_at)).toEqual([at, at]);
  });

  it("mode none's statement stands over a stored answer", async () => {
    const map = new Map<string, string>([[CONSENT_KEY, JSON.stringify({ advertising: "denied", version: "1", at: "t" })]]);
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const { calls, http } = fake();
    await createRecorder({ http, clicks: [], storage }).choice({ advertising: "granted", version: "1", at: "t" }, "none");
    expect(calls.map(c => [c.body.advertising, c.body.source])).toEqual([["granted", "none"]]);
  });

  // Regression: consent was read once, before the clicks went out one by one,
  // so a rejection while the first was in flight still let the rest leave.
  // Owner's rule: consent holds at the moment each click leaves.
  it("another tab's rejection, stored before this tab hears it, stops the next click", async () => {
    const storage = device();
    const map = storage.map;
    const grant = { advertising: "granted", version: "1", at: "t1" };
    map.set(CONSENT_KEY, JSON.stringify(grant));
    const calls: string[] = [];
    const http = async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      calls.push(body.kind ?? body.advertising);
      if (body.kind === "gclid") map.set(CONSENT_KEY, JSON.stringify({ advertising: "denied", version: "1", at: "t2" }));
    };
    await createRecorder({ http, clicks: clicksOf("?gclid=a&fbclid=B"), storage }).choice(grant, "bar");
    expect(calls).toEqual(["granted", "gclid"]);
  });

  // A grant this tab holds that the device no longer stores is no grant.
  it("a bar grant missing from the device's storage sends no click", async () => {
    const { calls, http } = fake();
    const storage = device();
    await createRecorder({ http, clicks: clicksOf("?gclid=a"), storage }).choice({ advertising: "granted", version: "1", at: "t" }, "bar");
    expect(rpcs(calls)).toEqual(["record_consent"]);
  });

  // Regression: a grant heard while this run's denial was in flight let the
  // run's own clicks out before the grant was recorded, and the server, whose
  // latest row was still the denial, refused them.
  it("a run that recorded a denial sends no click, the grant's own run does", async () => {
    const storage = device({ advertising: "denied", version: "1", at: "t1" });
    const sent: string[] = [];
    let release = () => {};
    const http = (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      sent.push(body.kind ?? body.advertising);
      return body.advertising === "denied" ? new Promise<void>((resolve) => { release = resolve; }) : Promise.resolve();
    };
    const recorder = createRecorder({ http, clicks: clicksOf("?gclid=a"), storage });
    const denied = recorder.choice({ advertising: "denied", version: "1", at: "t1" }, "bar");
    await Promise.resolve();
    await Promise.resolve();
    const grant = { advertising: "granted", version: "1", at: "t2" };
    storage.setItem(CONSENT_KEY, JSON.stringify(grant));
    const granted = recorder.choice(grant, "bar");
    release();
    await denied;
    await granted;
    expect(sent).toEqual(["denied", "granted", "gclid"]);
  });

  // The server's "advertising is not granted" is the consent not holding for
  // the session that sent the click: nothing to send, not a failure. Any
  // other refusal is one.
  it("a click refused as not granted ends quietly; another refusal throws", async () => {
    const storage = device({ advertising: "granted", version: "1", at: "t1" });
    const notGranted = async (url: string) => {
      if (url.endsWith("record_attribution")) throw new Error(`403 POST ${url}: {"code":"PT403","message":"advertising is not granted"}`);
    };
    await createRecorder({ http: notGranted, clicks: clicksOf("?gclid=a"), storage }).choice({ advertising: "granted", version: "1", at: "t1" }, "bar");
    const refused = async (url: string) => { if (url.endsWith("record_attribution")) throw new Error(`403 POST ${url}: permission denied`); };
    await expect(createRecorder({ http: refused, clicks: clicksOf("?gclid=a"), storage })
      .choice({ advertising: "granted", version: "1", at: "t1" }, "bar")).rejects.toThrow("permission denied");
  });

  // Regression: a sign-out mid-run sent the run's next click under the new
  // guest's token, whose choice was not recorded yet; the server refused it
  // and the fresh screen degraded to network-error.
  it("a sign-out mid-run stops the run; the new session's run records first", async () => {
    const storage = device({ advertising: "granted", version: "1", at: "t1" });
    let who = "person";
    const sent: string[] = [];
    const http = async (url: string) => {
      const rpc = url.split("/").pop()!;
      sent.push(`${rpc} ${who}`);
      if (rpc === "record_attribution" && who === "person") who = "guest";
    };
    const recorder = createRecorder({ http, clicks: clicksOf("?gclid=a&fbclid=B"), storage, owner: async () => who });
    const first = recorder.choice({ advertising: "granted", version: "1", at: "t1" }, "bar");
    const next = recorder.sessionOpened();
    await first;
    await next;
    expect(sent).toEqual([
      "record_consent person", "record_attribution person",
      "record_consent guest", "record_attribution guest", "record_attribution guest",
    ]);
  });

  it("defers posting while owner returns null until sessionOpened fires with a real session", async () => {
    const storage = device({ advertising: "granted", version: "1", at: "t1" });
    let who: string | null = null;
    const { calls, http } = fake();
    const recorder = createRecorder({ http, clicks: clicksOf("?gclid=a"), owner: async () => who as any, storage });
    await recorder.choice({ advertising: "granted", version: "1", at: "t1" }, "bar");
    expect(rpcs(calls)).toEqual([]);
    who = "minted-guest";
    await recorder.sessionOpened();
    expect(rpcs(calls)).toEqual(["record_consent", "record_attribution"]);
  });

  it("persistLandingClicks keeps ad clicks across queryless navigations and merges repeated kinds", async () => {
    const tabStorage = device();
    const consentStorage = device({ advertising: "granted", version: "1", at: "t1" });
    const landed = persistLandingClicks(new URL("https://shop.example/kids?gclid=TEST-GCLID&fbclid=AbC"), NOW, tabStorage);
    expect(landed.map(c => ({ kind: c.kind, click_id: c.click_id, landing: c.landing }))).toEqual([
      { kind: "gclid", click_id: "TEST-GCLID", landing: "https://shop.example/kids" },
      { kind: "fbclid", click_id: "AbC", landing: "https://shop.example/kids" },
    ]);
    expect(tabStorage.map.has(LANDING_CLICKS_KEY)).toBe(true);

    // Navigating to /print drops URL params; persistLandingClicks recovers the prior clicks intact.
    const nextPage = persistLandingClicks(new URL("https://shop.example/print"), NOW + 1000, tabStorage);
    expect(nextPage).toEqual(landed);

    // Later landing with a new gclid replaces gclid while preserving fbclid from /kids.
    const updated = persistLandingClicks(new URL("https://shop.example/en?gclid=NEW-GCLID"), NOW + 2000, tabStorage);
    expect(updated.map(c => ({ kind: c.kind, click_id: c.click_id, landing: c.landing }))).toEqual([
      { kind: "gclid", click_id: "NEW-GCLID", landing: "https://shop.example/en" },
      { kind: "fbclid", click_id: "AbC", landing: "https://shop.example/kids" },
    ]);

    // Flushing after a late first write sends record_consent then record_attribution with preserved landing & case.
    let who: string | null = null;
    const { calls, http } = fake();
    const recorder = createRecorder({ http, clicks: nextPage, owner: async () => who as any, storage: consentStorage });
    await recorder.choice({ advertising: "granted", version: "1", at: "t1" }, "bar");
    expect(calls).toEqual([]);
    who = "late-guest";
    await recorder.sessionOpened();
    expect(calls.map(c => ({ rpc: c.url.split("/").pop(), kind: c.body.kind, click_id: c.body.click_id, landing: c.body.landing }))).toEqual([
      { rpc: "record_consent", kind: undefined, click_id: undefined, landing: undefined },
      { rpc: "record_attribution", kind: "gclid", click_id: "TEST-GCLID", landing: "https://shop.example/kids" },
      { rpc: "record_attribution", kind: "fbclid", click_id: "AbC", landing: "https://shop.example/kids" },
    ]);
  });

  it("record_consent keeps the landing page captured at choice() even if sessionOpened() runs after navigation", async () => {
    const storage = device({ advertising: "granted", version: "1", at: "t1" });
    let who: string | null = null;
    let page = "https://shop.example/kids";
    const { calls, http } = fake();
    const recorder = createRecorder({ http, clicks: [], owner: async () => who as any, storage, context: () => ({ user_agent: "Mozilla/5.0 test", page }) });
    await recorder.choice({ advertising: "granted", version: "1", at: "t1" }, "bar");
    expect(calls).toEqual([]);
    page = "https://shop.example/";
    who = "late-guest";
    await recorder.sessionOpened();
    expect(calls.map(c => c.body)).toEqual([
      { advertising: "granted", version: "1", source: "bar", chosen_at: "t1", user_agent: "Mozilla/5.0 test", page: "https://shop.example/kids" },
    ]);
  });
});
