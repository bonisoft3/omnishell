// A bearer the app hands over: a token the app's own sign-in minted, which the
// shell carries in place of the device's session while it is held. It lives
// here, in memory, and nowhere else: never localStorage, never the native
// bridge, so a reload or another tab starts without it. data-sync.js asks this
// module before it asks the session; shell.js owns the store swap around it.

/** @type {{ token: string, base: string } | null} */
let held = null;

/** The bearer held, or null. */
export const bearer = () => held;

/** The base the held bearer's calls go to: "" is the page's own. */
export const bearerBase = () => held?.base ?? "";

/** Hold a bearer, replacing any held. `base` has no trailing slash. */
export function holdBearer(token, base = "") {
  if (typeof token !== "string" || token === "") throw new TypeError("setBearer: a token is required");
  if (typeof base !== "string") throw new TypeError("setBearer: base must be a string");
  held = { token, base: base.replace(/\/+$/, "") };
}

/** Drop the bearer held, if any. */
export function dropBearer() {
  held = null;
}

/** The token's `sub` claim, which keys what the store keeps per subject, so a
 * bearer's rows never mix with the guest's; "bearer" when it is not a JWT. */
export function bearerSubject(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const sub = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "="))).sub;
    return typeof sub === "string" && sub !== "" ? sub : "bearer";
  } catch {
    return "bearer";
  }
}

/** Announce a change on globalThis: `state` is "set", "cleared" or "refused". */
export function emitBearer(state) {
  globalThis.dispatchEvent?.(new CustomEvent("omnishell:bearer", { detail: { state } }));
}
