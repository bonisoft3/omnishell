// A bearer the app hands over: a token the app's own sign-in minted, which the
// shell carries in place of the device's session while it is held. It lives
// here, in memory, and nowhere else: never localStorage, never the native
// bridge, so a reload or another tab starts without it. data-sync.js asks this
// module before it asks the session; shell.js owns the store swap around it.

/** @type {{ token: string, base: string, key: string, sub: string, generation: number } | null} */
let held = null;

// Counts every hold and every drop. A request, or a store, made under one
// generation is not the next one's: a token string says nothing of that (the
// same token can be held again), and a refusal is the generation's.
let generation = 0;

/** The bearer held, or null. */
export const bearer = () => held;

/** The base the held bearer's calls go to: "" is the page's own. */
export const bearerBase = () => held?.base ?? "";

/** The generation now: it moves whenever a bearer is held or dropped. */
export const bearerGeneration = () => generation;

/** A base the app may name: the page's own (""), a path on the page's origin,
 * or an https origin. Returns it without trailing slash; throws TypeError. */
export function checkBase(base) {
  if (typeof base !== "string") throw new TypeError("setBearer: base must be a string");
  const trimmed = base.replace(/\/+$/, "");
  if (trimmed === "") return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new TypeError("setBearer: base must be a path on this page's origin or an https URL");
  }
  const own = globalThis.location?.origin;
  if (url.origin === own || url.protocol === "https:") return trimmed;
  throw new TypeError("setBearer: base must be a path on this page's origin or an https URL");
}

/** Check what setBearer was given, before anything is queued or changed. */
export function checkBearer(token, base = "") {
  if (typeof token !== "string" || token === "") throw new TypeError("setBearer: a token is required");
  return checkBase(base);
}

const claimsOf = (token) => {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return claims !== null && typeof claims === "object" ? claims : null;
  } catch {
    return null;
  }
};

/** What the store keeps per bearer, so its rows never mix with the guest's nor
 * with another bearer's: `bearer:<base||"self">:<iss>:<sub>` for a JWT, and
 * `bearer:<base||"self">:opaque:<sha-256 of the token>` for any other token,
 * never the token itself. `sub` is the subject the token names ("bearer" when
 * it names none), which is what a row's owner is compared against. */
export async function bearerKey(token, base) {
  const scope = base === "" ? "self" : base;
  const claims = claimsOf(token);
  if (typeof claims?.sub === "string" && claims.sub !== "") {
    return { key: `bearer:${scope}:${typeof claims.iss === "string" ? claims.iss : ""}:${claims.sub}`, sub: claims.sub };
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { key: `bearer:${scope}:opaque:${hex}`, sub: "bearer" };
}

/** Hold a bearer, replacing any held. `base` is what checkBearer returned;
 * `key` and `sub` are what bearerKey answered. */
export function holdBearer(token, base, key, sub) {
  held = { token, base, key, sub, generation: ++generation };
}

/** Drop the bearer held, if any, and return it. */
export function dropBearer() {
  const was = held;
  held = null;
  if (was) generation++;
  return was;
}

// The bearer a refusal dropped, until the shell has taken its rows away.
let refused = null;

/** The server refused the bearer held: drop it and announce it. */
export function refuseBearer() {
  const was = dropBearer();
  if (was) {
    refused = was;
    emitBearer("refused");
  }
  return was;
}

/** The bearer the last refusal dropped, once. */
export function takeRefused() {
  const was = refused;
  refused = null;
  return was;
}

/** Announce a change on globalThis: `state` is "set", "cleared" or "refused". */
export function emitBearer(state) {
  globalThis.dispatchEvent?.(new CustomEvent("omnishell:bearer", { detail: { state } }));
}
