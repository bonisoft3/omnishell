import { describe, expect, it } from "@test/harness";
import { http } from "../interpreter/data-sync.js";

// The auth service as mecha's core.ts answers POST /auth/refresh: a token it
// knows and has not spent is traded for a new one; an unknown, spent (a replay
// revokes the family), revoked or expired one is the same 401, `invalid refresh
// token`. crud answers an expired bearer 401 like PostgREST, and applies a
// write only under a valid one.
function world(outage: (call: number) => number | "network" | null, during: () => void = () => {}) {
  const log = { refreshes: 0, reloads: 0, applied: [] as string[], bearers: [] as string[] };
  let refreshToken = "r1";
  const rotate = () => { refreshToken = "r2"; };
  const reloaded = Promise.withResolvers<void>();
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (url.endsWith("/auth/refresh")) {
      const call = ++log.refreshes;
      const down = outage(call);
      if (down !== null) during();
      if (down === "network") throw new TypeError("fetch failed");
      if (down !== null) return new Response("", { status: down });
      if (JSON.parse(String(init.body)).refresh_token !== refreshToken) {
        return Response.json({ error: "invalid refresh token" }, { status: 401 });
      }
      refreshToken = "r2";
      return Response.json({ token: "new", refresh_token: "r2", user: { id: "u1", guest: false } });
    }
    const bearer = new Headers(init.headers).get("authorization")!;
    log.bearers.push(bearer);
    if (bearer !== "Bearer new") return Response.json({ code: "PGRST301", message: "JWT expired" }, { status: 401 });
    if (init.method === "POST") log.applied.push(String(init.body));
    return Response.json([{ id: "1" }]);
  }) as typeof fetch;
  return { log, fetcher, reloaded, rotate, reload: () => { log.reloads++; reloaded.resolve(); } };
}

async function within(run: () => Promise<void>, w: ReturnType<typeof world>, refreshToken = "r1") {
  const names = ["fetch", "location"] as const;
  const global = globalThis as unknown as Record<string, unknown>;
  const ambient = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
  const before = localStorage.getItem("pronto-token");
  localStorage.setItem("pronto-token", JSON.stringify({ token: "old", refresh_token: refreshToken, user: { id: "u1", guest: false } }));
  global.fetch = w.fetcher;
  Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://door.invalid", reload: w.reload } });
  try {
    await run();
  } finally {
    for (const [n, d] of ambient) {
      if (d === undefined) delete global[n];
      else Object.defineProperty(globalThis, n, d);
    }
    if (before === null) localStorage.removeItem("pronto-token");
    else localStorage.setItem("pronto-token", before);
  }
}

const stored = () => JSON.parse(localStorage.getItem("pronto-token")!);
const read = () => http("/crud/game", { method: "GET" });
const move = (id: string) => http("/crud/move", { method: "POST", body: JSON.stringify({ id }) });
/** What a request does while the page reloads: it never ends. */
const ended = (p: Promise<unknown>, w: ReturnType<typeof world>) =>
  Promise.race([p.then(() => "ended", () => "failed"), w.reloaded.promise.then(() => "reloaded")]);

describe("a token that expired while the auth service blinked", () => {
  for (const blink of [502, 408, 429, "network"] as const) {
    it(`keeps the session through ${blink} and ends the read well`, async () => {
      const w = world((call) => (call === 1 ? blink : null));
      await within(async () => {
        expect(await ended(read(), w)).toBe("ended");
        expect(w.log.reloads).toBe(0);
        expect(w.log.refreshes).toBe(2);
        expect(stored()).toEqual({ token: "new", refresh_token: "r2", user: { id: "u1", guest: false } });
      }, w);
    });
  }

  it("shares one refresh among reads and a write, and applies the write once", async () => {
    const w = world((call) => (call === 1 ? 502 : null));
    await within(async () => {
      const all = Promise.all([read(), read(), move("e2e4")]);
      expect(await ended(all, w)).toBe("ended");
      expect(w.log.refreshes).toBe(2);
      expect(w.log.applied).toEqual(['{"id":"e2e4"}']);
      expect(w.log.bearers.filter((b) => b === "Bearer old").length).toBe(3);
      expect(w.log.reloads).toBe(0);
    }, w);
  });

  it("does not send a spent refresh token again when another transport renewed the session during the pause", async () => {
    // Another tab or transport's refresh succeeds while this one waits: the service holds r2 now, and r1 is a replay.
    let renewed: () => void = () => {};
    const w = world((call) => (call === 1 ? 502 : null), () => renewed());
    renewed = () => {
      w.log.refreshes++; // its own refresh
      localStorage.setItem("pronto-token", JSON.stringify({ token: "new", refresh_token: "r2", user: { id: "u1", guest: false } }));
      w.rotate();
    };
    await within(async () => {
      expect(await ended(read(), w)).toBe("ended");
      expect(w.log.refreshes).toBe(2); // this one's 502 and the other transport's renewal, none resent
      expect(w.log.reloads).toBe(0);
      expect(stored()).toEqual({ token: "new", refresh_token: "r2", user: { id: "u1", guest: false } });
    }, w);
  });

  it("does not send an account's write under another account's token, for a bridge session that names its account userId", async () => {
    let switched: () => void = () => {};
    const w = world((call) => (call === 1 ? 502 : null), () => switched());
    switched = () => localStorage.setItem("pronto-token", JSON.stringify({ token: "tok-b", refresh_token: "rb", userId: "B" }));
    await within(async () => {
      localStorage.setItem("pronto-token", JSON.stringify({ token: "old", refresh_token: "r1", userId: "A" }));
      const failure = await Promise.race([move("e2e4").then(() => null, (err: Error) => err), w.reloaded.promise.then(() => "reloaded")]);
      expect((failure as Error).name).toBe("AbortError");
      expect(w.log.bearers).not.toContain("Bearer tok-b");
      expect(w.log.applied).toEqual([]);
      expect(w.log.reloads).toBe(0);
    }, w);
  });

  it("fails a write retriably when the outage lasts, and the retry applies it once", async () => {
    let down = true;
    const w = world(() => (down ? 502 : null));
    await within(async () => {
      const first = move("e2e4").then(() => null, (err: Error) => err);
      const err = await Promise.race([first, w.reloaded.promise.then(() => "reloaded")]);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain("502");
      expect((err as Error).name).not.toBe("NonRetriableError");
      expect(w.log.applied).toEqual([]);
      expect(w.log.reloads).toBe(0);
      expect(stored()).toEqual({ token: "old", refresh_token: "r1", user: { id: "u1", guest: false } });
      down = false;
      await move("e2e4");
      expect(w.log.applied).toEqual(['{"id":"e2e4"}']);
      expect(stored().token).toBe("new");
    }, w);
  });

  // mecha answers one 401 for an expired, a revoked and a reused refresh token: the page's is not the one it holds.
  for (const why of ["expired", "revoked", "reused"]) {
    it(`still signs the player out when the refresh token is ${why}`, async () => {
      const w = world(() => null);
      await within(async () => {
        expect(await ended(move("e2e4"), w)).toBe("reloaded");
        expect(w.log.refreshes).toBe(1);
        expect(localStorage.getItem("pronto-token")).toBe(null);
        expect(w.log.applied).toEqual([]);
      }, w, `${why}-token`);
    });
  }
});
