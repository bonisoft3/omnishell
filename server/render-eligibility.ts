export function publicSSR(cfg: { auth?: { required?: boolean } }, route: { ssr?: string; access?: string }): boolean {
  return !cfg.auth?.required && route.access !== 'private' && route.ssr === 'ssr'
}

/** A private screen whose frame is made at release and whose rows are drawn,
 * in the same response, for the person who opened it (person.ts). */
export function personSSR(cfg: { auth?: { required?: boolean } }, route: { ssr?: string }): boolean {
  return cfg.auth?.required === true && route.ssr === 'ppr'
}

export type SchemaReadMeta = {
  durability?: string;
  remote?: { sync?: string; lifecycle?: string };
};

/** Whether a read on `table` admits subscription-based HTML retention in M-SSR.
 * Request-only `durability: "server"` reads are never retained; `stream` mirrors
 * live in local Postgres and participate in native retention and invalidation. */
export function isCacheableRead(schema: Record<string, SchemaReadMeta> | undefined, table: string): boolean {
  return schema?.[table]?.durability !== "server";
}

export type NotifyDemandOptions = {
  throttleMs?: number;
  now?: () => number;
};

const lastSucceeded = new Map<string, number>();
const inFlight = new Map<string, Promise<void>>();

/** Clear demand-lease throttle state (for tests). */
export function resetDemandMirrorThrottle(): void {
  lastSucceeded.clear();
  inFlight.clear();
}

/** Renew an authenticated lease for a demand-lifecycle mirror before reading
 * (`?lease=1` avoids leaking viewer refcounts on repeated M-SSR checks).
 * Coalesces in-flight renewals, throttles only after success, and fails loudly. */
export function notifyDemandMirror(
  mirrorUrl: string | undefined,
  schema: Record<string, SchemaReadMeta> | undefined,
  table: string,
  serviceJwt?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
  opts: NotifyDemandOptions = {},
): Promise<void> {
  if (!mirrorUrl || schema?.[table]?.remote?.lifecycle !== "demand") return Promise.resolve();
  if (!serviceJwt) {
    return Promise.reject(new Error("MIRROR_URL is set without SERVICE_JWT"));
  }
  const base = mirrorUrl.replace(/\/$/, "");
  const key = `${base}\0${table}`;
  const throttleMs = opts.throttleMs ?? 5_000;
  const now = opts.now ?? Date.now;
  const prev = lastSucceeded.get(key);
  if (prev !== undefined && now() - prev < throttleMs) return Promise.resolve();
  const pending = inFlight.get(key);
  if (pending) return pending;
  const timeoutSignal = AbortSignal.timeout(2_000);
  const reqSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const req = (async () => {
    try {
      const res = await fetcher(`${base}/demand/${encodeURIComponent(table)}?lease=1`, {
        method: "POST",
        headers: { authorization: `Bearer ${serviceJwt}` },
        signal: reqSignal,
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`mirror demand renewal failed for ${table}: HTTP ${res.status}: ${body}`);
      }
      await res.body?.cancel();
      lastSucceeded.set(key, now());
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, req);
  return req;
}
