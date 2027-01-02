// Sign-in for the terminal: the session a page holds and how it came by it —
// the device's session taken up from its cookie, a guest minted or adopted,
// the passkey ceremonies, the accounts this device signed in to — and the
// nav's chip and panel that offer them. shell.js wires them to the page.
import { parseMarkup } from "./markup.js";
import { ACCOUNT_ICONS, accountBox, nameOf, offersSignin, ownName, providerHref, providerKey, providerName, signinBox, stroke, supportsPasskeys, worded } from "./chrome.js";
import { authPosture } from "./cortex-navigation.js";
import { signal, signalName } from "./passkey-signals.js";
import { unanswered, unreached } from "./reach.js";

export const recoveryKey = "pronto-release-recovery";
export const sessionOwner = (session) => {
  if (session === null) return null;
  const subject = claimsOf(session.token)?.sub ?? session.user?.id;
  return JSON.stringify(subject === undefined ? ["token", session.token] : ["subject", subject]);
};
export function admitsSession(auth, session) {
  if (auth?.guests !== false) return true;
  const claims = claimsOf(session?.token);
  return Boolean(claims?.sub && claims.role === "app_user" && claims.iss === "mecha:stack" &&
    claims.acr !== "0" && claims.guest !== true && !session.user?.guest);
}

/** A guest that wrote, whose work a sign-in elsewhere would leave behind. */
export const keepsWork = (session) => Boolean(session?.user?.guest && session.committed);
/** The subject a write is queued under while no guest can be minted: an id
 * the device makes, kept so the outbox still finds its writes after a
 * reload, and replaced by the guest's once the auth service answers. */
export const provisionalKey = "pronto-provisional";
/** Set where a gesture's write is among those queued: the guest that takes them keeps its work. */
export const provisionalWorkKey = "pronto-provisional-work";
export const forgetSession = () => {
  sessionStorage.removeItem(recoveryKey);
  localStorage.removeItem("pronto-token");
  localStorage.removeItem(provisionalKey);
  localStorage.removeItem(provisionalWorkKey);
};

// Subscriptions survive cookie deletion. An opt-in must recheck the stored
// account under this same lock, including in tabs awaiting a storage event.
export async function revokePush(nav = globalThis.navigator, timeoutMs = 5000) {
  if (!nav?.serviceWorker?.getRegistrations) return;
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(new Error("Push revocation timed out")), timeoutMs);
  const revoke = async () => {
    const registrations = await nav.serviceWorker.getRegistrations();
    const results = await Promise.allSettled(registrations.map(async (registration) => {
      const subscription = await registration.pushManager?.getSubscription();
      signal.throwIfAborted();
      if (subscription && !(await subscription.unsubscribe())) throw new Error("Push subscription refused to unsubscribe");
    }));
    const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failures.length) throw new AggregateError(failures, "Could not revoke all push subscriptions");
  };
  // A suspended tab holding the lock or a stalled push service must not
  // keep the previous account on screen indefinitely.
  const run = () => Promise.race([revoke(), new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  })]);
  try {
    await (nav.locks ? nav.locks.request("omnishell:push", { signal }, run) : run());
  } finally {
    clearTimeout(timer);
  }
}

export const storedSessionOwner = () => {
  try {
    return sessionOwner(JSON.parse(localStorage.getItem("pronto-token") ?? "null"));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    forgetSession();
    return undefined;
  }
};

/** Whether the account a stored token names still exists.
 *
 * Deliberately fails OPEN: a cluster that cannot be reached is a cluster that
 * cannot answer the question, and signing somebody out because their wifi
 * dropped would be a worse bug than the one this prevents. Only a definite
 * empty answer — the request succeeded and the row is not there — ends the
 * session.
 */
export async function accountLives(session, unknown = true) {
  const sub = claimsOf(session.token)?.sub;
  if (!sub) return unknown;
  try {
    const res = await fetch(`/crud/app_user?id=eq.${encodeURIComponent(sub)}&select=id&limit=1`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    // A refused token is a dead session, however live its account.
    if (res.status === 401) return false;
    if (!res.ok) return unknown;
    return (await res.json()).length > 0;
  } catch {
    return unknown;
  }
}

// The auth service leaves this readable cookie beside the HttpOnly session
// one (mecha's services/auth/README.md), so a tab that has none never asks
// for a session it does not have.
const SESSION_HINT = "mecha_session_hint";
const sessionHinted = () => (globalThis.document?.cookie ?? "").split(";").some((c) => c.trim().startsWith(`${SESSION_HINT}=`));

/** The device's session from its cookie, or null. A redirect cannot write
 * localStorage, so a provider's return lands here, and a bearer expired or
 * cleared is taken up again without a ceremony. Accounts-only apps confirm
 * the cookie even when a previous bearer still names a live account. A guest's sign-in whose account is another's comes
 * back `{taken}`, that account, for the reader to take or leave. Fails open
 * as accountLives does: offline, the tab boots as it would have. `signedIn`
 * hears the session the device held and the one it takes up. */
/** The ways in the program offers that this deployment turns on, as the auth
 * service says: a release its program's, a local stack none, each signing in
 * by redirect or, `credential` naming its client, by its own button; and what
 * a passkey may do there, a local stack's signing up where a release's may
 * only be enrolled. With the server unreached none can be, so none is drawn;
 * otherwise a lookup that fails is a fault. */
export async function providersOffered(cfg) {
  const declared = cfg.auth.providers ?? [];
  if (declared.length === 0) return { providers: declared, credential: {} };
  let res;
  try {
    res = await fetch(`${cfg.auth.service}/oidc`, { credentials: "same-origin" });
  } catch (error) {
    if (!(error instanceof TypeError) || !await unreached()) throw error;
    return { providers: [], credential: {} };
  }
  if (!res.ok) throw new Error(`${res.status} GET ${cfg.auth.service}/oidc`);
  const { providers, credential, passkeys } = await res.json();
  // An auth service of the release before, mid-rollout, says no mode and
  // still holds the one the shell was built with.
  if (passkeys === undefined) return { providers: declared.filter((p) => providers.includes(p)), credential };
  if (passkeys !== "signup" && passkeys !== "enrolled" && passkeys !== "step-up" && passkeys !== "off") {
    throw new Error(`GET ${cfg.auth.service}/oidc says passkeys ${JSON.stringify(passkeys)}, not signup, enrolled, step-up, or off`);
  }
  return { providers: declared.filter((p) => providers.includes(p)), credential, passkeys };
}

export async function adoptDeviceSession(cfg, signedIn = () => {}, lives = accountLives) {
  const accountsOnly = cfg.auth?.required && cfg.auth.guests === false;
  if (!cfg.auth?.service || (!sessionHinted() && (!accountsOnly || localStorage.getItem("pronto-token") === null))) return null;
  let held = null;
  try {
    held = JSON.parse(localStorage.getItem("pronto-token") ?? "null");
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const syncedReturn = (globalThis.location?.hash ?? "") === "#ways=synced";
  if (!accountsOnly && held !== null && !held.user?.guest && !syncedReturn && await lives(held)) return null;
  let res;
  let endpoint = `${cfg.auth.service}/session`;
  try {
    res = await fetch(endpoint, { method: "POST", credentials: "same-origin" });
    if (res.status === 401 && !accountsOnly && held?.user?.guest) {
      await res.body?.cancel();
      endpoint = `${cfg.auth.service}/session/adopt`;
      res = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers: { Authorization: `Bearer ${held.token}` } });
      // A sign-in in another tab wins the race with adoption.
      if (res.status === 409) {
        await res.body?.cancel();
        endpoint = `${cfg.auth.service}/session`;
        res = await fetch(endpoint, { method: "POST", credentials: "same-origin" });
      }
    }
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    if (accountsOnly && !(cfg.auth.offline && await unreached())) throw await unanswered(error);
    return null;
  }
  // Signed out elsewhere, or the link revoked: the hint is stale, and the
  // next boot need not ask.
  if (res.status === 401) {
    if (storedSessionOwner() !== sessionOwner(held)) {
      if (accountsOnly) throw new Error("Account changed during sign-in");
      return null;
    }
    if (accountsOnly) forgetSession();
    document.cookie = `${SESSION_HINT}=; Path=/; Max-Age=0`;
    return null;
  }
  if (res.status === 409) {
    const { user, offer } = await res.json();
    if (!accountsOnly) return { taken: { user, offer } };
    if (storedSessionOwner() !== sessionOwner(held)) throw new Error("Account changed during sign-in");
    endpoint = `${cfg.auth.service}/session/switch`;
    res = await fetch(endpoint, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ offer }) });
  }
  if (!res.ok) throw new Error(`${res.status} POST ${endpoint}`);
  const fresh = await res.json();
  if (storedSessionOwner() !== sessionOwner(held)) {
    if (accountsOnly) throw new Error("Account changed during sign-in");
    return null;
  }
  const same = sessionOwner(fresh) === sessionOwner(held);
  if (!same) {
    if (accountsOnly) forgetSession();
    else sessionStorage.removeItem(recoveryKey);
  }
  if (syncedReturn) globalThis.history?.replaceState?.(globalThis.history.state, "", `${location.pathname}${location.search}`);
  // What the device knows of its own guest — that it wrote, that it was
  // shown — is no claim the cookie carries, and outlives a fresh token.
  const session = same ? { ...fresh, ...(held.committed ? { committed: true } : {}), ...(held.shown ? { shown: true } : {}) } : fresh;
  localStorage.setItem("pronto-token", JSON.stringify(session));
  signedIn(held, session);
  return session;
}

/** adoptDeviceSession, and whether the stored session's account lives, asked
 * once: a session the auth service has just issued answers for its account,
 * which it reads to issue it. `alive` is null where nothing could say. */
export async function adoptLiveSession(cfg, signedIn) {
  let asked;
  const lives = async (session) => {
    asked = { stored: localStorage.getItem("pronto-token"), alive: await accountLives(session, null) };
    return asked.alive !== false;
  };
  const adopted = await adoptDeviceSession(cfg, signedIn, lives);
  return {
    adopted,
    alive: async (stored) => {
      // Another tab may have stored another session since.
      if (stored === JSON.stringify(adopted)) return true;
      return asked?.stored === stored ? asked.alive : accountLives(JSON.parse(stored), null);
    },
  };
}

const prepared = new WeakMap();

/** Takes out of `doc` what was drawn for the account it was sent to. */
function discard(doc) {
  doc.querySelector("#app > [data-served]")?.remove();
  doc.querySelector("body > nav")?.remove();
  // The answers the page was drawn from go with it: whoever signs in here
  // next need not be who they were read for.
  doc.getElementById("pronto-reads")?.remove();
}

export async function requiredSession(cfg, signedIn) {
  const { service, guests, entry, offline } = cfg.auth;
  const early = prepared.get(globalThis.document);
  if (early) {
    prepared.delete(globalThis.document);
    if ("error" in early) throw early.error;
    if (early.policy === JSON.stringify({ service, guests, entry, offline }) && early.stored === localStorage.getItem("pronto-token")) {
      if (early.change) signedIn?.(...early.change);
      return early.result;
    }
    // Another tab changed the account before this one's shell could listen for it.
    if (sessionOwner(JSON.parse(early.stored)) !== storedSessionOwner()) discard(globalThis.document);
  }
  if (guests === false) sessionStorage.removeItem("pronto-token");
  else await upgradeEarlierGuest(cfg);
  const { adopted, alive: lives } = await adoptLiveSession(cfg, signedIn);
  const stored = localStorage.getItem("pronto-token");
  const session = stored && JSON.parse(stored);
  // A valid bearer can outlive its account after a database rebuild.
  const alive = session && admitsSession(cfg.auth, session) && await lives(stored);
  if (alive === false && session) {
    if (localStorage.getItem("pronto-token") !== stored) throw new Error("Account changed during sign-in");
    forgetSession();
    return { adopted, session: null };
  }
  const role = entry && session ? await postJson(`/crud/rpc/${entry.rpc}`, {}, session.token).catch(async (error) => { throw await unanswered(error); }) : undefined;
  if (localStorage.getItem("pronto-token") !== stored) throw new Error("Account changed during sign-in");
  return { adopted, session, role, confirmed: alive === true };
}

/** The account a document's rows were read for (server/person.ts), on the
 * first region that holds them: what stands before it is the same for everyone.
 * `prepareDocument` takes it off before the shell adopts the screen. */
const DRAWN_FOR = "data-drawn-for";

/** `region`'s markup, its element naming `account`. */
export function nameDrawn(region, account) {
  const tag = /^<[a-z][\w-]*/.exec(region)?.[0];
  if (tag === undefined) throw new Error("a region starts with its element");
  const value = account.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return `${tag} ${DRAWN_FOR}="${value}"${region.slice(tag.length)}`;
}

export async function prepareDocument(doc, policy) {
  const named = doc.querySelector(`[${DRAWN_FOR}]`);
  const drawnFor = named?.getAttribute(DRAWN_FOR) ?? null;
  named?.removeAttribute(DRAWN_FOR);
  // A page sent to a reader holding a session hides nothing (server/person.ts).
  const reveal = () => doc.getElementById("pronto-gate")?.remove();
  if (new URLSearchParams(location.search).has("storybook")) {
    discard(doc);
  } else {
    let change;
    let result;
    try {
      result = await requiredSession({ auth: { ...policy, required: true } }, (...args) => { change = args; });
    } catch (error) {
      // Boot owns the visible error surface. Never reveal on a failed check.
      prepared.set(doc, { error });
      discard(doc);
      reveal();
      return;
    }
    const stored = localStorage.getItem("pronto-token");
    if (!result.confirmed || (policy.entry && result.role !== policy.entry.admit) || (drawnFor !== null && drawnFor !== result.session.user.id)) discard(doc);
    // The answers a page carries are the account's it names, and only the boot
    // that takes this decision over may start from them.
    else result.drawn = drawnFor !== null;
    prepared.set(doc, { policy: JSON.stringify(policy), stored, change, result });
  }
  reveal();
}

/** A guest an earlier release kept in this tab's sessionStorage, from before
 * sessions said how they were signed in, taken up once as the device's
 * session, so moving the session to localStorage leaves no guest's work
 * behind. Offline, it waits for the next boot. */
export async function upgradeEarlierGuest(cfg) {
  const kept = sessionStorage.getItem("pronto-token");
  if (kept === null || !cfg.auth?.service) return;
  let earlier = null;
  try {
    earlier = JSON.parse(kept);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const token = earlier?.user?.guest ? earlier.token : null;
  if (token === null || claimsOf(token)?.acr !== undefined || localStorage.getItem("pronto-token") !== null) {
    sessionStorage.removeItem("pronto-token");
    return;
  }
  let res;
  try {
    res = await fetch(`${cfg.auth.service}/session/adopt`, { method: "POST", credentials: "same-origin", headers: { Authorization: `Bearer ${token}` } });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return;
  }
  if (res.status >= 500) throw new Error(`${res.status} POST ${cfg.auth.service}/session/adopt`);
  sessionStorage.removeItem("pronto-token");
  // A guest that outlived a release has had the time to write.
  if (res.ok) localStorage.setItem("pronto-token", JSON.stringify({ ...(await res.json()), committed: true }));
}

/** A guest minted ahead of the reader made the device's session, unless the
 * device has one: a sign-in that finished first. */
export async function adoptGuest(cfg, s) {
  if (!cfg.auth?.service) return;
  const res = await fetch(`${cfg.auth.service}/session/adopt`, { method: "POST", credentials: "same-origin", headers: { Authorization: `Bearer ${s.token}` } });
  await res.text();
  if (!res.ok && res.status !== 409) throw new Error(`${res.status} POST ${cfg.auth.service}/session/adopt`);
}

/** Whether a visitor is given a guest session: an app whose terminal syncs a
 * table, whose writes need an owner, and an app that measures itself, whose
 * events name the session as their owner. */
export const mintsGuests = (cfg) => (cfg.tables?.length ?? 0) > 0 || cfg.events !== undefined;

/** A guest session from the auth service. While no answer can arrive the mint
 * is asked again once the browser is back online, or a backoff has passed;
 * `waiting` hears each time it is left unanswered, so what asked for the
 * guest can go on under a provisional subject meanwhile. */
export async function mintGuest(cfg, device = true, waiting = /** @type {(() => void) | undefined} */ (undefined)) {
  for (let wait = 2000; ; wait = Math.min(wait * 2, 15000)) {
    let res;
    try {
      res = await fetch(`${cfg.auth?.service ?? "/auth"}/guest`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(device ? {} : { cookie: false }),
      });
    } catch (err) {
      // fetch rejects with a TypeError when no answer arrived at all.
      if (!(err instanceof TypeError)) throw err;
      waiting?.();
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, wait);
        addEventListener("online", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
      continue;
    }
    if (!res.ok) throw new Error(`Guest auth failed with status ${res.status}: ${await res.text()}`);
    return res.json();
  }
}

/** The JWT payload, or null if it is not one. */
function claimsOf(token) {
  try {
    const part = String(token).split(".")[1];
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

/** The accounts this device signed in to with a passkey, the most recent
 * first: what Passkey shows as faces, each asked for by its own passkey so
 * no browser list opens. A list the device keeps for itself — Forget takes an
 * account off it, never the account or its passkey, which the browser's list
 * still offers. */
const DEVICE_ACCOUNTS = "pronto-device-accounts";
const DEVICE_ACCOUNTS_KEPT = 8;
export function deviceAccounts() {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_ACCOUNTS) ?? "[]");
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    localStorage.removeItem(DEVICE_ACCOUNTS);
    return [];
  }
}
const keepDeviceAccounts = (accounts) => localStorage.setItem(DEVICE_ACCOUNTS, JSON.stringify(accounts.slice(0, DEVICE_ACCOUNTS_KEPT)));
/** A person's passkey session puts its account first; a guest is no face. */
export function rememberAccount(session, credential) {
  if (session.user.guest || !credential) return;
  keepDeviceAccounts([{ id: session.user.id, handle: session.user.handle, credential }, ...deviceAccounts().filter((a) => a.id !== session.user.id)]);
}
export const renameAccount = (id, handle) => keepDeviceAccounts(deviceAccounts().map((a) => (a.id === id ? { ...a, handle } : a)));
export const forgetAccount = (pred) => keepDeviceAccounts(deviceAccounts().filter((a) => !pred(a)));

// WebAuthn wire format: the auth service speaks @simplewebauthn JSON
// (base64url strings) while navigator.credentials wants ArrayBuffers.
const bufFromB64u = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)).buffer;
const b64uFromBuf = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export async function postJson(url, body, token) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text();
    const error = new Error(`${res.status} POST ${url}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    error.status = res.status;
    if (res.headers.get("content-type")?.startsWith("application/json")) error.body = JSON.parse(detail);
    throw error;
  }
  return res.json();
}

const rpIdOf = (options) => options?.rpId ?? options?.rp?.id ?? globalThis.location?.hostname;

// Both ceremonies are usernameless by terminal doctrine (identity is generated
// server-side): POST {service}/<kind>/start {} → the WebAuthn options object
// flat, plus `state` (the server's stateless challenge JWT, echoed back
// verbatim); then POST {service}/<kind>/verify {state, response} →
// {token, user, passkey}. A register started with a guest's token gives that
// guest's identity the passkey rather than minting a new one. A sign-in sent
// with a guest's token finds the passkey another account's as 409
// `login_required`, carrying that account's session for the reader to take or
// leave; one on a device with nothing saved says so (`empty`), and the device's
// way in goes on to create the account there (the session chart).
export async function registerCeremony(service, token, name) {
  const { state, ...options } = await postJson(`${service}/register/start`, name ? { name } : {}, token);
  const { cred, response } = await createPasskey(options);
  const session = await postJson(`${service}/register/verify`, { state, response });
  signalName(session, nameOf(session.user.handle));
  rememberAccount(session, cred.id);
  return session;
}

export async function enrollPasskey(service) {
  const { state, ...options } = await postJson(`${service}/ways/passkey`, {});
  const { response } = await createPasskey(options);
  return postJson(`${service}/ways/passkey/verify`, { state, response });
}

function isFramed() {
  const win = globalThis.window;
  if (!win) return false;
  try {
    return win.top !== undefined && (win.self ?? win) !== win.top;
  } catch {
    return true;
  }
}

function isCrossOriginFramed() {
  const win = globalThis.window;
  if (!win) return false;
  let cur = win.self ?? win;
  let top;
  try {
    top = win.top;
  } catch {
    return true;
  }
  if (top === undefined || cur === top) return false;
  try {
    while (cur !== top) {
      const parent = cur.parent;
      if (!parent || parent === cur) return true;
      if (parent.location.origin !== cur.location.origin) return true;
      cur = parent;
    }
    return false;
  } catch {
    return true;
  }
}

function passkeyPolicyAllowed(feature) {
  const doc = globalThis.document;
  const policy = typeof doc?.permissionsPolicy?.allowsFeature === "function"
    ? doc.permissionsPolicy
    : typeof doc?.featurePolicy?.allowsFeature === "function"
      ? doc.featurePolicy
      : null;
  if (!policy) return null;
  if (typeof policy.features === "function" && !policy.features().includes(feature)) return null;
  return policy.allowsFeature(feature);
}

function isPasskeyBlockedByFrame(feature) {
  if (!isFramed()) return false;
  const allowed = passkeyPolicyAllowed(feature);
  if (allowed === false) return true;
  if (allowed === true) return false;
  return isCrossOriginFramed();
}

export const passkeyGetDenied = () => passkeyPolicyAllowed("publickey-credentials-get") === false;
export const passkeyGetFrameDenied = () => isFramed() && passkeyGetDenied();

function classifyPasskeyError(err, feature) {
  if (!err || typeof err !== "object") return err;
  if (err.name === "NotAllowedError" || err.name === "SecurityError") {
    if (isPasskeyBlockedByFrame(feature)) {
      err.framed = true;
      return err;
    }
    if (passkeyPolicyAllowed(feature) === false) return err;
  }
  if (err.name === "NotAllowedError" || err.name === "AbortError") {
    err.cancelled = true;
  }
  return err;
}

export const passkeyFramed = (err) => err?.framed === true;
export const passkeyCancelled = (err) =>
  err?.framed !== true && err?.empty !== true && err?.cancelled === true;

function openInNewTabLink(chrome) {
  const a = document.createElement("a");
  a.className = "shell-auth-open-tab";
  a.href = globalThis.location?.href ?? "";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = chrome("chrome_passkey_open_tab");
  return a;
}

export function renderAuthError(el, chrome, key, framed = false) {
  el.textContent = chrome(key);
  if (framed) el.append(" ", openInNewTabLink(chrome));
  el.hidden = false;
}

/** A passkey the authenticator makes from a start's options, and the answer
 * its verify takes. */
async function createPasskey(options) {
  let cred;
  try {
    cred = await navigator.credentials.create({
      publicKey: {
        ...options,
        // The browser leads with this device rather than first asking where
        // to keep the passkey; a phone or a security key is still offered.
        hints: ["client-device"],
        challenge: bufFromB64u(options.challenge),
        user: { ...options.user, id: bufFromB64u(options.user.id) },
        excludeCredentials: (options.excludeCredentials ?? []).map((c) => ({
          ...c,
          id: bufFromB64u(c.id),
        })),
      },
    });
  } catch (err) {
    throw classifyPasskeyError(err, "publickey-credentials-create");
  }
  return {
    cred,
    response: {
      id: cred.id,
      rawId: b64uFromBuf(cred.rawId),
      type: cred.type,
      clientExtensionResults: cred.getClientExtensionResults(),
      authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
      response: {
        clientDataJSON: b64uFromBuf(cred.response.clientDataJSON),
        attestationObject: b64uFromBuf(cred.response.attestationObject),
        transports: cred.response.getTransports?.() ?? [],
      },
    },
  };
}

/** What the device is called, for a reader who gives no name of their own:
 * the kind of device, as its browser says it. None where it says nothing
 * known, and the account keeps the name it has. */
export function deviceName() {
  const said = `${globalThis.navigator?.userAgentData?.platform ?? ""} ${globalThis.navigator?.userAgent ?? ""}`;
  // A phone's agent names the desktop it imitates too, so it is asked first.
  for (const [test, name] of [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/CrOS|Chrome OS/, "Chromebook"], [/Mac/, "Mac"], [/Win/, "Windows"], [/Linux/, "Linux"]]) {
    if (test.test(said)) return name;
  }
  return "";
}

/** The name the account is made under, asked once the device answered that
 * it holds nothing of this app's: one field the browser fills with the
 * reader's first name in a tap, and Continue, which makes the account and is
 * the click the device's dialog needs. An empty field takes the device's
 * name. `answer` resolves with the name, `back` returns to the ways in. */
export function nameForm(chrome) {
  const form = document.createElement("form");
  form.className = "shell-name-form";
  form.append(parseMarkup(document, `<button type="button" class="shell-name-back"><svg class="shell-back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
    <label class="shell-name-label" for="shell-name-input"></label>
    <input id="shell-name-input" name="given-name" autocomplete="given-name">
    <p class="shell-auth-error" role="alert" hidden></p>
    <button type="submit" class="shell-name-continue"><svg class="shell-device-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg><span></span></button>`));
  form.querySelector(".shell-name-back").setAttribute("aria-label", chrome("chrome_back"));
  form.querySelector(".shell-name-label").textContent = chrome("chrome_name_title");
  form.querySelector("input").setAttribute("placeholder", chrome("chrome_name_label"));
  form.querySelector(".shell-name-continue span").textContent = chrome("chrome_continue");
  const error = form.querySelector(".shell-auth-error");
  return {
    form,
    name: () => form.querySelector("input").value.trim() || deviceName() || undefined,
    say(key, { framed = false } = {}) {
      renderAuthError(error, chrome, key, framed);
    },
    clear() {
      error.textContent = "";
      error.hidden = true;
    },
  };
}
export const nameTaken = (err) => err?.status === 409 && err.body?.error === "name taken";

/** Whether this browser asks the device alone, answering at once and with no
 * dialog when nothing is saved on it (WebAuthn's immediate UI mode). Learnt
 * when the page starts (learnDeviceAlone): immediate mode needs the click's
 * activation still live when it asks, so the click spends none of it here. */
let deviceAlone = false;
let deviceAloneLearnt = Promise.resolve(false);
export function learnDeviceAlone() {
  deviceAlone = false;
  const asked = globalThis.PublicKeyCredential?.getClientCapabilities?.();
  if (asked === undefined) deviceAloneLearnt = Promise.resolve(false);
  else deviceAloneLearnt = asked.then((capabilities) => (deviceAlone = capabilities?.immediateGet === true));
}

/** A sign-in's challenge, asked for as soon as a way in is on screen
 * (askAhead). One challenge serves one ceremony, so taking it asks for the
 * next; one older than the server's 300 s state is asked for again. An answer
 * that failed fails the sign-in that takes it, and the next asks afresh. */
const CHALLENGE_FRESH_MS = 240_000;
let ahead = null;
/** A challenge is the shell's that asked for it, against its own service. */
export const dropAhead = () => {
  ahead = null;
};
export function askAhead(service) {
  const at = Date.now();
  const entry = { settled: null };
  entry.answer = postJson(`${service}/login/start`, {}).then(
    (options) => (entry.settled = { options, at }),
    (error) => (entry.settled = { error, at }),
  );
  ahead = entry;
}
/** Whether a fresh challenge is in hand this moment, with no wait before the
 * device is asked. */
const challengeInHand = () =>
  ahead?.settled?.options !== undefined && Date.now() - ahead.settled.at < CHALLENGE_FRESH_MS;
export async function challenge(service) {
  const taken = ahead;
  askAhead(service);
  const got = taken === null ? null : await taken.answer;
  if (got?.error) throw got.error;
  if (got !== null && Date.now() - got.at < CHALLENGE_FRESH_MS) return got.options;
  return postJson(`${service}/login/start`, {});
}

// `how` "device" asks the device alone where the browser can, so a device
// with nothing saved says so without a dialog offering other devices;
// `{credential}` asks for that one passkey, a face of Passkey's;
// `{conditional}` (an AbortSignal) waits on the browser's autofill of the
// field marked `webauthn` for whichever passkey the reader picks there; any
// other sign-in reaches a phone too. Asking alone needs the click's
// activation live when the device is asked, so it is asked alone only with a
// challenge already in hand; one still on its way is waited for, and the
// device is then asked as usual, which needs no activation and offers a
// phone besides — never read as a device with nothing saved.
export const loginCeremony = (service, how, hint = null) => assertionCeremony(service, how, hint, false);
export const stepUpCeremony = (service) => assertionCeremony(service, undefined, null, true);

/** Retry only a refusal made before the operation ran, and only once. */
export async function withStepUp(service, operation, upgraded, { allowStepUp = true } = {}) {
  try {
    return await operation();
  } catch (error) {
    if (!allowStepUp || error?.status !== 401 || error.body?.error !== "insufficient_user_authentication") throw error;
  }
  const session = await stepUpCeremony(service);
  await upgraded(session);
  return operation();
}

export async function requireIdentity(service, policy, upgraded, opts) {
  const required = { maxAge: "10m", ...policy };
  const session = await withStepUp(service, () => postJson(`${service}/step-up/check`, required), upgraded, opts);
  await upgraded(session);
}

async function assertionCeremony(service, how, hint, stepUp) {
  const immediate = how === "device" && deviceAlone && challengeInHand();
  const { state, ...options } = stepUp ? await postJson(`${service}/step-up/start`, {}) : await challenge(service);
  const rpId = rpIdOf(options);
  let cred;
  try {
    cred = await navigator.credentials.get({
      ...(immediate ? { uiMode: "immediate" } : {}),
      ...(how?.conditional ? { mediation: "conditional", signal: how.conditional } : {}),
      publicKey: {
        ...options,
        challenge: bufFromB64u(options.challenge),
        allowCredentials: (how?.credential ? [{ type: "public-key", id: how.credential }] : options.allowCredentials ?? []).map((c) => ({
          ...c,
          id: bufFromB64u(c.id),
        })),
      },
    });
  } catch (err) {
    classifyPasskeyError(err, "publickey-credentials-get");
    // Asked alone, the device refuses at once when nothing is saved on it;
    // asked otherwise, a refusal is the reader's dismissal, and says nothing
    // about the device. Inside a blocked frame, the refusal is the frame policy.
    if (err?.cancelled && immediate && err?.name === "NotAllowedError") {
      err.empty = true;
      delete err.cancelled;
    }
    throw err;
  }
  try {
    const session = await postJson(`${service}/${stepUp ? "step-up" : "login"}/verify`, {
      state,
      response: {
        id: cred.id,
        rawId: b64uFromBuf(cred.rawId),
        type: cred.type,
        clientExtensionResults: cred.getClientExtensionResults(),
        response: {
          clientDataJSON: b64uFromBuf(cred.response.clientDataJSON),
          authenticatorData: b64uFromBuf(cred.response.authenticatorData),
          signature: b64uFromBuf(cred.response.signature),
          userHandle: cred.response.userHandle ? b64uFromBuf(cred.response.userHandle) : undefined,
        },
      },
    }, hint);
    signalName(session, nameOf(session.user.handle));
    rememberAccount(session, cred.id);
    return session;
  } catch (err) {
    // A passkey the server no longer holds — its account or database gone —
    // is dropped from the device, so it is not offered first next time, and
    // the device holds nothing of this app's.
    if (err?.status === 401 && err.body?.unknownCredential === true) {
      signal("signalUnknownCredential", { rpId, credentialId: cred.id });
      forgetAccount((a) => a.credential === cred.id);
      err.empty = true;
    }
    if (err?.status === 409 && err.body?.error === "login_required") {
      err.taken = { user: err.body.user, credential: cred.id, offer: err.body.offer };
    }
    throw err;
  }
}

/** A step form that signs in with a single-use recovery code via
 * POST {service}/recovery/code. Reused by both nav panels and login gates.
 * @param {(key: string) => string} chrome
 * @param {string} service
 * @param {{ hint?: (() => string | null) | null, onSession?: (session: any) => any, onHeld?: (held: { user: any, offer: string }, form: Element) => any, onBack?: (form: Element) => void }} [opts] */
export function recoveryCodeStep(chrome, service, { hint = null, onSession, onHeld, onBack } = {}) {
  const form = parseMarkup(document, `<form class="shell-recovery-code-form"><div class="shell-accounts-head"><button type="button" class="shell-recovery-code-back"><svg class="shell-back-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button><span class="shell-accounts-title"></span></div><input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false"><button type="submit" class="shell-recovery-code-submit"></button><p class="shell-auth-error" role="alert" hidden></p></form>`).firstElementChild;
  const back = form.querySelector(".shell-recovery-code-back");
  back.setAttribute("aria-label", chrome("chrome_back"));
  form.querySelector(".shell-accounts-title").textContent = chrome("chrome_recovery_code_use");
  const input = form.querySelector("input");
  input.setAttribute("placeholder", chrome("chrome_recovery_code_label"));
  input.setAttribute("aria-label", chrome("chrome_recovery_code_label"));
  form.querySelector(".shell-recovery-code-submit").textContent = chrome("chrome_recovery_code_submit");
  const errorEl = form.querySelector(".shell-auth-error");
  back.addEventListener("click", () => onBack?.(form));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!code) return;
    errorEl.hidden = true;
    try {
      const session = await postJson(`${service}/recovery/code`, { code }, hint ? hint() : null);
      await onSession(session);
    } catch (err) {
      if (err?.status === 409 && err.body?.error === "login_required" && onHeld) {
        await onHeld({ user: err.body.user, offer: err.body.offer }, form);
        return;
      }
      if (err?.status === 400 || err?.status === 401) {
        errorEl.textContent = chrome("chrome_recovery_code_invalid");
        errorEl.hidden = false;
        return;
      }
      console.error(err);
      errorEl.textContent = chrome("chrome_recovery_failed");
      errorEl.hidden = false;
    }
  });
  return form;
}

// Resolves {token, user} once a ceremony succeeds; failures surface inline
// and leave the form live for another attempt. `chrome` answers the terminal's
// own copy in the reader's language; `made` hears an account its passkey made.
export function renderLogin(mount, cfg, chrome, made = () => {}) {
  const wrap = document.createElement("div");
  wrap.className = "shell-login";
  const noPasskeyLogin = cfg.auth.passkeys === "step-up" || cfg.auth.passkeys === "off";
  // Every word is written in after the template rather than interpolated into
  // it: a catalogue is app data, and data spliced into markup is an injection
  // seam where a literal was none.
  wrap.append(parseMarkup(document, `<header class="login-intro">
    <span class="login-mark" aria-hidden="true"></span>
    <h1 id="shell-login-title"></h1>
    ${noPasskeyLogin ? "" : '<p class="login-hint" id="shell-login-hint"></p>'}
  </header><form aria-labelledby="shell-login-title"${noPasskeyLogin ? "" : ' aria-describedby="shell-login-hint"'}>
    <div class="login-error" role="alert" hidden>
      <p class="login-error-text"></p>
    </div>
    <div class="login-actions">
      ${noPasskeyLogin ? "" : '<button type="submit" class="login-passkey"></button>'}
      ${cfg.auth?.guests === false ? "" : '<button type="button" class="login-guest"></button>'}
    </div>
  </form>`));
  // A provider's way in leaves the page, so it is a link, not a button: the
  // provider brings the reader back to this address, where the boot adopts
  // the session (adoptDeviceSession).
  const here = `${location.pathname ?? "/"}${location.search ?? ""}`;
  const actions = wrap.querySelector(".login-actions");
  const before = actions.querySelector(".login-passkey, .login-guest");
  const insertAction = (node) => before ? before.before(node) : actions.append(node);
  const loginOverlays = [];
  for (const provider of cfg.auth.providers ?? []) {
    const a = document.createElement("a");
    a.className = "login-provider";
    a.dataset.provider = provider;
    a.href = providerHref(cfg.auth.service, provider, here);
    a.textContent = chrome(providerKey(provider));
    if (cfg.auth.credential?.[provider] !== undefined && "IdentityCredential" in globalThis) {
      const container = document.createElement("span");
      container.className = "shell-provider-wrap";
      container.dataset.provider = provider;
      const frame = providerFrame(cfg, provider, "active-prompt", a.textContent);
      container.append(a, frame);
      insertAction(container);
      loginOverlays.push({ control: a, frame, provider });
    } else {
      insertAction(a);
    }
  }
  if (loginOverlays.length > 0) {
    const onMessage = (e) => {
      if (!wrap.isConnected) {
        globalThis.removeEventListener?.("message", onMessage);
        return;
      }
      if (e.origin !== location.origin || typeof e.data?.provider !== "string") return;
      for (const o of loginOverlays) {
        if (o.provider !== e.data.provider) continue;
        if (o.frame.contentWindow && e.source && e.source !== o.frame.contentWindow) continue;
        if (e.data.ready === true) markOverlayReady(o.frame, o.control);
        else if (e.data.fallback === "redirect") location.href = o.control.href;
      }
    };
    globalThis.addEventListener?.("message", onMessage);
  }
  wrap.querySelector("h1").textContent = cfg.title ?? cfg.app;
  wrap.querySelector(".login-mark").textContent = [...(cfg.title ?? cfg.app)][0]?.toLocaleUpperCase() ?? "";
  const hint = wrap.querySelector(".login-hint");
  if (hint) hint.textContent = chrome("chrome_signin_hint");
  const passkeySubmit = wrap.querySelector(".login-passkey");
  if (passkeySubmit) passkeySubmit.textContent = chrome("chrome_signin");
  const guest = wrap.querySelector(".login-guest");
  if (guest) guest.textContent = chrome("chrome_signin_guest");
  let codeToggle = null;
  if (cfg.auth?.recovery !== undefined && cfg.auth.recovery.codes !== false) {
    codeToggle = document.createElement("button");
    codeToggle.type = "button";
    codeToggle.className = "login-recovery-code";
    codeToggle.textContent = chrome("chrome_recovery_code_use");
    wrap.querySelector(".login-actions").append(codeToggle);
  }
  mount.replaceChildren(wrap);
  if (!noPasskeyLogin) askAhead(cfg.auth.service);
  return new Promise((resolve) => {
    const form = wrap.querySelector("form");
    const error = wrap.querySelector(".login-error");
    const errorText = wrap.querySelector(".login-error-text");
    const clearError = () => {
      error.setAttribute("hidden", "");
      error.querySelector(".shell-auth-open-tab")?.remove();
    };
    const showError = (key, framed = false) => {
      error.querySelector(".shell-auth-open-tab")?.remove();
      errorText.textContent = chrome(key);
      if (framed) error.append(openInNewTabLink(chrome));
      error.removeAttribute("hidden");
    };
    // A device with nothing saved is where the account is made, under the
    // name the reader gives.
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (noPasskeyLogin) return;
      clearError();
      loginCeremony(cfg.auth.service, "device").then(resolve, (err) => {
        if (passkeyFramed(err)) {
          console.error(err);
          showError("chrome_passkey_framed", true);
          return;
        }
        if (passkeyCancelled(err)) return;
        if (err?.empty !== true) {
          // What failed is the platform's own sentence, in whatever language
          // the browser threw it in and about a ceremony the reader did not
          // ask to know the shape of. It goes to the console, where it is
          // diagnosable; the reader is told, in theirs, that it did not work.
          console.error(err);
          showError("chrome_signin_failed");
          return;
        }
        // A passkey enrolled from an account alone makes none here.
        if (cfg.auth.passkeys === "enrolled") {
          showError("chrome_passkey_enrolled_only");
          return;
        }
        const named = nameForm(chrome);
        form.hidden = true;
        form.after(named.form);
        named.form.querySelector("input").focus();
        named.form.querySelector(".shell-name-back").addEventListener("click", () => {
          named.form.remove();
          form.hidden = false;
        });
        named.form.addEventListener("submit", async (submitted) => {
          submitted.preventDefault();
          named.clear();
          let session;
          try {
            session = await registerCeremony(cfg.auth.service, null, named.name());
          } catch (failed) {
            if (passkeyFramed(failed)) {
              console.error(failed);
              named.say("chrome_passkey_framed", { framed: true });
              return;
            }
            if (passkeyCancelled(failed)) return;
            console.error(failed);
            named.say(nameTaken(failed) ? "chrome_name_taken" : "chrome_signin_failed");
            return;
          }
          made(session);
          resolve(session);
        });
      });
    });
    guest?.addEventListener("click", async () => {
      clearError();
      try {
        const s = await postJson(`${cfg.auth.service}/guest`, {});
        s.committed = true;
        resolve(s);
      } catch (err) {
        console.error(err);
        showError("chrome_signin_failed");
      }
    });
    if (codeToggle) {
      codeToggle.addEventListener("click", () => {
        const step = recoveryCodeStep((k) => chrome(k), cfg.auth.service, {
          onSession: resolve,
          onBack: (el) => {
            el.remove();
            form.hidden = false;
          },
        });
        form.hidden = true;
        form.after(step);
        step.querySelector("input").focus();
      });
    }
  });
}

export function syncAuthDOM(nav, session, opts = {}) {
  if (opts.lifecycle && opts.lifecycle.session() !== session) {
    opts.lifecycle.setSession(session);
  }
  const auth = opts.lifecycle ? opts.lifecycle.posture() : authPosture(session);
  if (document.body) document.body.dataset.auth = auth;
  const box = nav?.querySelector(":scope > .shell-me");
  if (box) box.dataset.auth = auth;
  for (const el of document.querySelectorAll("[data-auth-field]")) {
    const field = el.dataset.authField;
    if (auth === "anonymous") {
      delete el._prontoAuthOverride;
      if (el._prontoAuthAnonymous !== undefined) {
        el.textContent = el._prontoAuthAnonymous;
        delete el._prontoAuthAnonymous;
      }
    } else if (field === "handle" || field === "name") {
      if (el._prontoAuthAnonymous === undefined) el._prontoAuthAnonymous = el.textContent ?? "";
      const val = field === "name" ? (session?.user?.name ?? session?.user?.handle ?? "") : (session?.user?.handle ?? "");
      el._prontoAuthOverride = val;
      el.textContent = val;
    }
  }
}

/** The nav's Sign in, or a kept guest's chip, bound to the panel it opens
 * and closes in place. A served document's nav already holds a visitor's box
 * (document.js), and it is the one bound. Passkey shows where the browser
 * has passkeys. A visitor offered no way in at all has nothing to open. */
export function renderSignin(cfg, served = null, session = null) {
  const auth = authPosture(session);
  const guest = auth === "guest" ? session.user : null;
  // A document another deploy rendered may hold an older box: only one
  // with this panel and its Passkey is this box.
  const box = guest === null && served?.querySelector(':scope > .shell-signin-panel [data-auth-action="accounts"]') ? served : signinBox(document, cfg, guest);
  box.dataset.auth = auth;
  if (document.body) document.body.dataset.auth = auth;
  const open = box.querySelector(":scope > .shell-signin");
  const panel = box.querySelector(":scope > .shell-signin-panel");
  // A served panel was drawn with every way the program offers; this
  // deployment's are those its auth service names (providersOffered).
  for (const link of panel.querySelectorAll(".shell-provider")) {
    if (!(cfg.auth.providers ?? []).includes(link.dataset.provider)) link.remove();
  }
  const device = panel.querySelector('[data-auth-action="accounts"]');
  // Keep Passkey ahead of "More options" even on older cached documents.
  const waysEl = panel.querySelector(".shell-signin-ways");
  const emailLink = waysEl?.querySelector('a.shell-provider[data-provider="email"]');
  if (emailLink && device && waysEl) waysEl.append(emailLink);
  // Credential providers keep their styled link in place and overlay an invisible
  // FedCM frame once the panel opens, avoiding any button rendering flip.
  const credential = cfg.auth.credential ?? {};
  const overlays = [];
  if ("IdentityCredential" in globalThis) {
    for (const link of panel.querySelectorAll("a.shell-provider")) {
      const provider = link.dataset.provider;
      if (credential[provider] === undefined) continue;
      const container = document.createElement("span");
      container.className = "shell-provider-wrap";
      container.dataset.provider = provider;
      link.replaceWith(container);
      container.append(link);
      overlays.push({ container, link, provider, frame: null });
    }
  }
  const noPasskeyLogin = cfg.auth.passkeys === "step-up" || cfg.auth.passkeys === "off";
  device.hidden = noPasskeyLogin || !supportsPasskeys();
  open.hidden = guest === null && panel.querySelector(".shell-provider, .shell-provider-wrap, .shell-passkey:not([hidden]), .shell-recovery-code-toggle:not([hidden])") === null;
  // A device asked alone needs a challenge already in hand, for this way in
  // and any an app places in its own markup.
  deviceAloneLearnt.then((alone) => {
    if (alone && !device.hidden) askAhead(cfg.auth.service);
  });
  const clearOverlays = () => {
    for (const o of overlays) {
      o.frame?.remove();
      o.frame = null;
      restoreControl(o.link);
    }
  };
  wirePanel(box, () => {
    for (const frame of document.querySelectorAll("body > iframe.shell-provider-prompt")) frame.remove();
    for (const o of overlays) {
      o.frame?.remove();
      const label = o.link.getAttribute("aria-label") || o.link.textContent || "";
      o.frame = providerFrame(cfg, o.provider, "active-prompt", label);
      o.container.append(o.frame);
    }
  }, clearOverlays);
  if (overlays.length > 0) {
    const onMessage = (e) => {
      if (!box.isConnected) {
        globalThis.removeEventListener?.("message", onMessage);
        return;
      }
      if (e.origin !== location.origin || e.data?.ready !== true || typeof e.data.provider !== "string") return;
      for (const o of overlays) {
        if (o.provider !== e.data.provider || !o.frame) continue;
        if (o.frame.contentWindow && e.source && e.source !== o.frame.contentWindow) continue;
        markOverlayReady(o.frame, o.link);
      }
    };
    globalThis.addEventListener?.("message", onMessage);
  }
  promptOnce(cfg);
  return box;
}

function markOverlayReady(frame, control) {
  frame.removeAttribute("data-pending");
  control.setAttribute("tabindex", "-1");
  control.setAttribute("aria-hidden", "true");
}

function restoreControl(control) {
  control.removeAttribute("tabindex");
  control.removeAttribute("aria-hidden");
}

/** A provider's FedCM frame — active+prompt overlay on a panel/login control,
 * passive top-right prompt, or `add` overlay in Ways in — running under the
 * auth service's policy, never in this realm. */
export function providerFrame(cfg, provider, mode, label = "") {
  const frame = document.createElement("iframe");
  frame.className = mode === "prompt" ? "shell-provider-prompt" : "shell-provider-active";
  frame.title = label || provider;
  // FedCM asks from the frame, which the page must allow.
  frame.allow = "identity-credentials-get";
  const q = new URLSearchParams();
  if (mode === "prompt" || mode === "active-prompt") q.set("prompt", "");
  else if (mode === "add") q.set("add", "");
  if (label) q.set("label", label);
  if (frame.className === "shell-provider-active") frame.setAttribute("data-pending", "");
  frame.src = `${cfg.auth.service}/oidc/${encodeURIComponent(provider)}/button${q.size ? `?${q}` : ""}`;
  return frame;
}

/** When opted in (`auth.prompt: true`), a page not signed in offers each
 * button provider's prompt once via FedCM after the first human key or press. */
let prompted = false;
function promptOnce(cfg) {
  if (cfg.auth?.prompt !== true) return;
  if (prompted || !("IdentityCredential" in globalThis)) return;
  prompted = true;
  const providers = Object.keys(cfg.auth.credential ?? {}).filter((p) => (cfg.auth.providers ?? []).includes(p));
  if (providers.length === 0) return;
  const human = (e) => {
    // The panel's own button serves a press on its way there; the next press
    // elsewhere may still bring the prompt.
    if (!e.isTrusted || e.target?.closest?.(".shell-signin, .shell-signin-panel")) return;
    for (const type of ["pointerdown", "keydown"]) document.removeEventListener(type, human, true);
    if (document.querySelector("body > nav .shell-signin") === null) return;
    for (const provider of providers) document.body.append(providerFrame(cfg, provider, "prompt"));
  };
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, human, { capture: true, passive: true });
}

/** A step the panel goes on to — Passkey's accounts, the name a new one
 * is made under — in place of what it showed, which `uncover` brings back. */
export function cover(panel, step) {
  step.dataset.step = "";
  step._covered = [...panel.children].filter((el) => !el.hidden);
  for (const el of step._covered) el.hidden = true;
  panel.append(step);
}
export function uncover(step) {
  step._release?.();
  step.remove();
  for (const el of step._covered) el.hidden = false;
}

/** The chip opens its panel in place and closes it again, as do the panel's
 * close button and Escape; closed, it opens next on its first step. Answers
 * the panel's opening and closing, for a step that opens it itself. */
function wirePanel(box, opened = () => {}, closed = () => {}) {
  const open = box.querySelector(":scope > :is(.shell-signin, .shell-person)");
  const panel = box.querySelector(":scope > .shell-signin-panel");
  const show = (expanded) => {
    open.setAttribute("aria-expanded", String(expanded));
    panel.hidden = !expanded;
    if (expanded) opened();
    else {
      closed();
      panel.querySelector(".shell-delete")?.removeAttribute("data-confirm");
      for (const step of [...panel.querySelectorAll(":scope > [data-step]")].reverse()) uncover(step);
    }
  };
  open.addEventListener("click", () => show(panel.hidden));
  panel.querySelector(".shell-signin-close")?.addEventListener("click", () => {
    show(false);
    open.focus();
  });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || panel.hidden) return;
    show(false);
    open.focus();
  });
  return show;
}

/** The account's ways to sign in, in its panel, read afresh as it opens:
 * Remove beside each while another stays, never beside the way this device
 * came in by; Add a way below, on a sign-in recent enough to change them;
 * Set up recovery above when the auth service asks it, which opens the
 * panel once (mecha's services/auth/README.md#ways-in). A device with no
 * session cookie (a native host) has nothing here to change. */
function waysSection(cfg, chrome, show, upgraded, { holdRevealed = false, autoRemind = true, onStatus } = {}) {
  const service = cfg.auth.service;
  const word = (key) => chrome(key, document.documentElement.lang || cfg.i18n?.default);
  // Worded as made, and again by the strip's own pass on every navigation.
  const said = (tag, cls, key) => {
    const el = worded(document, tag, cls, key);
    el.textContent = word(key);
    return el;
  };
  const section = document.createElement("section");
  section.className = "shell-ways";
  section.hidden = true;
  const recovery = document.createElement("div");
  recovery.className = "shell-recovery";
  recovery.hidden = true;
  const later = said("button", "shell-later", "chrome_later");
  later.type = "button";
  const toAdd = said("button", "shell-recovery-add", "chrome_way_add");
  toAdd.type = "button";
  const nudgeText = document.createElement("span");
  nudgeText.className = "shell-recovery-text";
  nudgeText.append(said("strong", "", "chrome_recovery"), said("span", "", "chrome_recovery_hint"));
  const nudgeActions = document.createElement("span");
  nudgeActions.className = "shell-recovery-actions";
  nudgeActions.append(toAdd, later);
  recovery.append(stroke(document, "shell-recovery-icon", ACCOUNT_ICONS.alert), nudgeText, nudgeActions);
  const pendingBanner = document.createElement("div");
  pendingBanner.className = "shell-pending-recovery";
  pendingBanner.hidden = true;
  const pendingText = document.createElement("span");
  pendingText.className = "shell-pending-recovery-text";
  const cancelPending = said("button", "shell-recovery-cancel", "chrome_recovery_cancel");
  cancelPending.type = "button";
  pendingBanner.append(pendingText, cancelPending);
  const list = document.createElement("ul");
  list.className = "shell-way-list";
  const add = document.createElement("div");
  add.className = "shell-way-add";
  const reauthBtn = said("button", "shell-way-reauth", "chrome_way_reauth");
  reauthBtn.type = "button";
  reauthBtn.hidden = true;
  const requestDelay = said("button", "shell-recovery-start", "chrome_recovery_start");
  requestDelay.type = "button";
  requestDelay.hidden = true;
  const recoveryEnabled = cfg.auth?.recovery !== undefined;
  const recoveryCodesEnabled = recoveryEnabled && cfg.auth.recovery.codes !== false;
  const codesBox = document.createElement("div");
  codesBox.className = "shell-recovery-codes";
  codesBox.hidden = !recoveryCodesEnabled;
  const codesHeading = said("h4", "shell-recovery-codes-title", "chrome_recovery_codes");
  const codesStatus = document.createElement("p");
  codesStatus.className = "shell-recovery-codes-status";
  codesStatus.hidden = true;
  const revealedBox = document.createElement("div");
  revealedBox.className = "shell-recovery-codes-revealed";
  revealedBox.hidden = true;
  const revealedHint = said("p", "shell-recovery-codes-hint", "chrome_recovery_codes_save_hint");
  const revealedList = document.createElement("ul");
  revealedList.className = "shell-recovery-codes-list";
  const copyCodes = said("button", "shell-recovery-codes-copy", "chrome_recovery_codes_copy");
  copyCodes.type = "button";
  const downloadCodes = said("button", "shell-recovery-codes-download", "chrome_recovery_codes_download");
  downloadCodes.type = "button";
  revealedBox.append(revealedHint, revealedList, copyCodes, downloadCodes);
  const genCodes = said("button", "shell-recovery-codes-generate", "chrome_recovery_codes_generate");
  genCodes.type = "button";
  const revokeCodes = said("button", "shell-recovery-codes-revoke", "chrome_recovery_codes_revoke");
  revokeCodes.type = "button";
  revokeCodes.hidden = true;
  const codesRow = document.createElement("div");
  codesRow.className = "shell-recovery-codes-row";
  const codesText = document.createElement("div");
  codesText.className = "shell-recovery-codes-text";
  codesText.append(codesStatus, said("span", "shell-recovery-codes-about", "chrome_recovery_codes_hint"));
  const codesActions = document.createElement("span");
  codesActions.className = "shell-recovery-codes-actions";
  codesActions.append(genCodes, revokeCodes);
  codesRow.append(codesText, codesActions);
  codesBox.append(codesHeading, codesRow, revealedBox);
  const note = document.createElement("p");
  note.className = "shell-ways-note";
  note.setAttribute("role", "status");
  note.hidden = true;
  section.append(recovery, pendingBanner, said("h3", "shell-ways-title", "chrome_ways"), list, add, reauthBtn, requestDelay, codesBox, note);
  const say = (key) => {
    note.textContent = word(key);
    note.hidden = false;
  };
  const changed = async (res, what) => {
    if (!res.ok) throw new Error(`${res.status} POST ${service}/ways${what}`);
    await load();
  };
  const at = (what, body = {}) =>
    fetch(`${service}/ways${what}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  let revealedCodes = null;
  let recoveryWaiters = [];
  let openEpoch = 0;
  let isOpen = false;
  let recoverySatisfied = false;
  const settleRecovery = (ok) => {
    const waiters = recoveryWaiters.splice(0);
    for (const w of waiters) {
      if (ok) w.resolve();
      else w.reject(new DOMException("cancelled", "AbortError"));
    }
  };
  let changing = false;
  const change = async (operation) => {
    if (changing) return;
    changing = true;
    section.setAttribute("aria-busy", "true");
    note.hidden = true;
    try {
      await withStepUp(service, operation, upgraded, { allowStepUp: cfg.auth?.passkeys !== "off" });
      await load();
    } catch (error) {
      if (passkeyFramed(error)) {
        console.error(error);
        renderAuthError(note, word, "chrome_passkey_framed", true);
        return;
      }
      if (passkeyCancelled(error)) return;
      // An app admitting passkeys by the account's links keeps the link that
      // admits them: signing in again changes nothing.
      if (error?.status === 409 && error.body?.error === "the link that admits this account's passkeys") {
        say("chrome_way_admits_passkeys");
        return;
      }
      if (error?.status === 401 || error?.status === 409) {
        say("chrome_ways_stale");
        return;
      }
      console.error(error);
      say("chrome_recovery_failed");
      return;
    } finally {
      changing = false;
      section.removeAttribute("aria-busy");
    }
  };

  const addOverlays = new Map();
  const addFallbacks = new Map();
  function paintRevealed() {
    if (revealedCodes && revealedCodes.length > 0) {
      revealedBox.hidden = false;
      revealedList.replaceChildren(...revealedCodes.map((code) => {
        const li = document.createElement("li");
        const el = document.createElement("code");
        el.textContent = code;
        li.append(el);
        return li;
      }));
    } else {
      revealedBox.hidden = true;
      revealedList.replaceChildren();
    }
  }
  function paint({ ways, recent, recovery: ask, recoverable, recoveryPrerequisite, canRequestRecovery, recoveryCodes, pendingRecovery }) {
    const codesLeft = recoveryCodesEnabled && (recoveryCodes?.remaining ?? 0) > 0;
    section.hidden = false;
    recovery.hidden = !ask;
    note.hidden = true;
    if (recoveryEnabled && pendingRecovery) {
      pendingBanner.hidden = false;
      const readyAtText = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(pendingRecovery.readyAt));
      pendingText.textContent = pendingRecovery.ready ? word("chrome_recovery_ready") : `${word("chrome_recovery_pending")} (${readyAtText})`;
    } else {
      pendingBanner.hidden = true;
    }
    const passkeysSignIn = cfg.auth?.passkeys !== "step-up" && cfg.auth?.passkeys !== "off";
    const passkeyCount = ways.filter((w) => w.kind === "passkey").length;
    const canRemove = (way) => typeof way.removable === "boolean"
      ? way.removable
      : (!way.current && ways.some((w) => w !== way && (w.kind === "passkey" ? passkeysSignIn : true)));
    const canRemoveViaStepUp = (way) => !(way.kind === "passkey" && passkeyCount === 1);
    const canStepUp = cfg.auth?.passkeys !== "off" && supportsPasskeys() && passkeyCount > 0;
    const here = `${location.pathname ?? "/"}${location.search ?? ""}`;
    const when = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: "medium" });
    list.replaceChildren(...ways.map((way) => {
      const item = document.createElement("li");
      item.className = "shell-way";
      item.dataset.kind = way.kind;
      const tile = document.createElement("span");
      tile.className = "shell-way-icon";
      tile.setAttribute("aria-hidden", "true");
      if (way.kind === "passkey") tile.append(stroke(document, "", ACCOUNT_ICONS.key));
      else tile.textContent = [...providerName(way.provider)][0]?.toLocaleUpperCase() ?? "";
      const name = document.createElement("span");
      name.className = "shell-way-name";
      name.textContent = way.kind === "passkey" ? word("chrome_device") : providerName(way.provider);
      // The only way in, unused recovery codes aside, says why it has no
      // Remove; otherwise what the ways answer knows of it, and a passkey
      // with nothing known says what one is.
      const detail = document.createElement("span");
      detail.className = "shell-way-detail";
      detail.textContent = ways.length === 1 && !codesLeft
        ? word("chrome_way_only")
        : (way.email ?? way.name ?? (way.added ? when.format(new Date(way.added)) : way.kind === "passkey" ? word("chrome_passkey_hint") : ""));
      const text = document.createElement("span");
      text.className = "shell-way-text";
      text.append(name, detail);
      item.append(tile, text);
      if (way.current) {
        const pill = document.createElement("span");
        pill.className = "shell-way-current";
        pill.textContent = word("chrome_this_device");
        item.append(pill);
      }
      if (way.kind === "provider" && typeof way.manageUrl === "string" && way.manageUrl.startsWith("/auth/")) {
        const manage = document.createElement("a");
        manage.className = "shell-way-manage";
        manage.href = `${way.manageUrl}${way.manageUrl.includes("?") ? "&" : "?"}return=${encodeURIComponent(here)}`;
        manage.textContent = word("chrome_way_manage");
        item.append(manage);
      }
      if ((recent || (canStepUp && canRemoveViaStepUp(way))) && canRemove(way)) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "shell-way-remove";
        remove.textContent = word("chrome_way_remove");
        remove.setAttribute("aria-label", `${word("chrome_way_remove")} ${name.textContent} ${detail.textContent}`.trim());
        const { kind, id, provider, issuer, sub } = way;
        remove.addEventListener("click", () => change(() => postJson(`${service}/ways/remove`, { kind, id, provider, issuer, sub })));
        item.append(remove);
      }
      return item;
    }));
    const brokeredWay = ways.find((w) => w.kind === "provider" && typeof w.manageUrl === "string");
    if (!recent && !canStepUp && brokeredWay) {
      reauthBtn.hidden = false;
      reauthBtn.onclick = async () => {
        if (changing) return;
        changing = true;
        section.setAttribute("aria-busy", "true");
        note.hidden = true;
        try {
          const res = await fetch(`${service}/oidc/${encodeURIComponent(brokeredWay.provider)}/start`, {
            method: "POST",
            credentials: "same-origin",
            headers: { accept: "application/json" },
            body: new URLSearchParams({ reauth: "", return: here }),
          });
          if (!res.ok) throw new Error(`${res.status} POST ${service}/oidc/${brokeredWay.provider}/start`);
          location.href = (await res.json()).to;
        } catch (err) {
          console.error(err);
          say("chrome_recovery_failed");
        } finally {
          changing = false;
          section.removeAttribute("aria-busy");
        }
      };
    } else {
      reauthBtn.hidden = true;
      reauthBtn.onclick = null;
    }
    requestDelay.hidden = !recoveryEnabled || !canRequestRecovery;
    if (recoveryCodesEnabled) {
      codesBox.hidden = false;
      const total = recoveryCodes?.total ?? 0;
      const remaining = recoveryCodes?.remaining ?? 0;
      if (total > 0) {
        codesStatus.textContent = `${word("chrome_recovery_codes_remaining")}: ${remaining} / ${total}`;
        codesStatus.hidden = false;
        genCodes.textContent = word("chrome_recovery_codes_replace");
        genCodes.dataset.key = "chrome_recovery_codes_replace";
        revokeCodes.hidden = false;
      } else {
        codesStatus.hidden = true;
        genCodes.textContent = word("chrome_recovery_codes_generate");
        genCodes.dataset.key = "chrome_recovery_codes_generate";
        revokeCodes.hidden = true;
      }
      genCodes.hidden = !recent && !canStepUp;
      paintRevealed();
    } else {
      codesBox.hidden = true;
    }
    if (!recent) say("chrome_ways_stale");
    else if (recoveryPrerequisite === "contact" || recoveryPrerequisite === "notifier") say("chrome_recovery_needs_contact");
    const isRecoverable = recoverable ?? (ways.length >= 2 || codesLeft);
    if (isRecoverable) {
      if (holdRevealed && revealedCodes && revealedCodes.length > 0) recoverySatisfied = true;
      else {
        recoverySatisfied = false;
        settleRecovery(true);
      }
    } else {
      recoverySatisfied = false;
    }
    const linked = new Set(ways.filter((w) => w.kind === "provider").map((w) => w.provider));
    const options = [];
    if (cfg.auth?.passkeys !== "off" && supportsPasskeys()) {
      const passkey = document.createElement("button");
      passkey.className = "shell-way-passkey";
      passkey.append(stroke(document, "", ACCOUNT_ICONS.plus), said("span", "", "chrome_device"));
      passkey.type = "button";
      passkey.addEventListener("click", () => change(async () => {
        await enrollPasskey(service);
      }));
      options.push(passkey);
    }
    addOverlays.clear();
    addFallbacks.clear();
    for (const provider of (cfg.auth.providers ?? []).filter((p) => !linked.has(p))) {
      // Named by the provider's own name, which no language translates, as
      // the sign-in panel names it; the email broker by its localized words.
      const go = document.createElement("button");
      go.className = "shell-way-provider";
      const shown = provider === "email" ? said("span", "", providerKey(provider)) : document.createElement("span");
      if (provider !== "email") shown.textContent = providerName(provider);
      go.append(stroke(document, "", ACCOUNT_ICONS.plus), shown);
      go.type = "button";
      go.dataset.provider = provider;
      const startAdd = async () => {
        const here = `${location.pathname}${location.search}`;
        const res = await fetch(`${service}/oidc/${encodeURIComponent(provider)}/start`, {
          method: "POST",
          credentials: "same-origin",
          headers: { accept: "application/json" },
          body: new URLSearchParams({ add: "", return: here }),
        });
        if (!res.ok) {
          const error = new Error(`${res.status} POST ${service}/oidc/${provider}/start`);
          error.status = res.status;
          error.body = await res.json();
          throw error;
        }
        location.href = (await res.json()).to;
      };
      go.addEventListener("click", () => change(startAdd));
      if (cfg.auth.credential?.[provider] !== undefined && "IdentityCredential" in globalThis) {
        const container = document.createElement("span");
        container.className = "shell-provider-wrap";
        container.dataset.provider = provider;
        const frame = providerFrame(cfg, provider, "add", word(providerKey(provider)));
        container.append(go, frame);
        addOverlays.set(provider, { control: go, frame });
        addFallbacks.set(provider, () => change(startAdd));
        options.push(container);
        continue;
      }
      options.push(go);
    }
    add.replaceChildren(said("span", "shell-way-add-title", "chrome_way_add"), ...options);
    add.hidden = (!recent && !canStepUp) || options.length === 0;
    toAdd.hidden = add.hidden;
    onStatus?.({ ways, recent, recovery: ask, recoverable, recoveryCodes, pendingRecovery });
  }

  async function load() {
    const res = await fetch(`${service}/ways`, { method: "POST", credentials: "same-origin" });
    if (res.status === 401) {
      section.hidden = true;
      return null;
    }
    if (!res.ok) throw new Error(`${res.status} POST ${service}/ways`);
    const answer = await res.json();
    paint(answer);
    return answer;
  }

  later.addEventListener("click", async () => changed(await at("/later"), "/later"));
  toAdd.addEventListener("click", () => {
    add.scrollIntoView?.({ block: "nearest" });
    add.querySelector("button")?.focus();
  });
  const transitionRecovery = async (what) => {
    if (changing) return;
    changing = true;
    section.setAttribute("aria-busy", "true");
    note.hidden = true;
    try {
      await postJson(`${service}${what}`, {});
      await load();
    } catch (error) {
      if (error?.status === 401 || error?.status === 409) {
        say("chrome_ways_stale");
        return;
      }
      console.error(error);
      say("chrome_recovery_failed");
      return;
    } finally {
      changing = false;
      section.removeAttribute("aria-busy");
    }
  };
  requestDelay.addEventListener("click", () => transitionRecovery("/recovery/request"));
  cancelPending.addEventListener("click", () => transitionRecovery("/recovery/cancel"));
  let rotatingCodes = false;
  genCodes.addEventListener("click", () => change(async () => {
    rotatingCodes = true;
    try {
      const res = await postJson(`${service}/ways/recovery-codes`, {});
      revealedCodes = res.codes ?? [];
      paintRevealed();
    } finally {
      rotatingCodes = false;
    }
  }));
  revokeCodes.addEventListener("click", () => change(async () => {
    revealedCodes = null;
    recoverySatisfied = false;
    await postJson(`${service}/ways/recovery-codes/revoke`, {});
  }));
  copyCodes.addEventListener("click", () => {
    if (revealedCodes?.length) void navigator.clipboard?.writeText(revealedCodes.join("\n"));
  });
  downloadCodes.addEventListener("click", () => {
    if (!revealedCodes?.length) return;
    const blob = new Blob([revealedCodes.join("\n") + "\n"], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "recovery-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  async function requestRecovery() {
    const epoch = ++openEpoch;
    isOpen = true;
    show(true);
    const answer = await load();
    if (!isOpen || epoch !== openEpoch) {
      throw new DOMException("cancelled", "AbortError");
    }
    if (!answer) {
      const error = new Error("not signed in");
      error.status = 401;
      throw error;
    }
    const isRecoverable = answer.recoverable ?? (answer.ways.length >= 2 || (recoveryCodesEnabled && (answer.recoveryCodes?.remaining ?? 0) > 0));
    if (isRecoverable) return;
    await new Promise((resolve, reject) => recoveryWaiters.push({ resolve, reject }));
  }
  const closed = () => {
    isOpen = false;
    openEpoch += 1;
    const resolved = holdRevealed && recoverySatisfied;
    recoverySatisfied = false;
    revealedCodes = null;
    revealedBox.hidden = true;
    revealedList.replaceChildren();
    settleRecovery(resolved);
  };
  // A provider's frame, adding, says when it is ready, if it fell back, or what came of it.
  const onMessage = (e) => {
    if (e.origin !== location.origin || !section.isConnected) return;
    if (e.data?.ready === true && typeof e.data.provider === "string") {
      const overlay = addOverlays.get(e.data.provider);
      if (overlay && (!overlay.frame.contentWindow || !e.source || e.source === overlay.frame.contentWindow)) {
        markOverlayReady(overlay.frame, overlay.control);
      }
      return;
    }
    if (e.data?.fallback === "redirect" && e.data?.add === true && typeof e.data.provider === "string") {
      const overlay = addOverlays.get(e.data.provider);
      if (overlay && (!overlay.frame.contentWindow || !e.source || e.source === overlay.frame.contentWindow)) {
        void addFallbacks.get(e.data.provider)?.();
      }
      return;
    }
    if (typeof e.data?.way !== "string") return;
    if (e.data.way === "taken") say("chrome_way_taken");
    // A provider already its way, added in another tab, is in the list read anew.
    else if (e.data.way === "added" || e.data.way === "held") {
      load().catch((error) => {
        if (disposed) return;
        console.error(error);
        say("chrome_recovery_failed");
      });
    }
    else say("chrome_ways_stale");
  };
  let disposed = false;
  globalThis.addEventListener?.("message", onMessage);
  const dispose = () => {
    disposed = true;
    globalThis.removeEventListener?.("message", onMessage);
  };
  // Back from a provider's redirect, what came of adding or syncing it.
  const back = /^#ways=(added|taken|held|revoked|synced)$/.exec(globalThis.location?.hash ?? "");
  if (back) {
    globalThis.history?.replaceState?.(globalThis.history.state, "", `${location.pathname}${location.search}`);
    if (back[1] !== "synced") show(true);
  }
  load().then((answer) => {
    if (disposed) return;
    if (back?.[1] === "taken") say("chrome_way_taken");
    if (back?.[1] === "revoked") say("chrome_ways_stale");
    if (autoRemind && answer?.recovery && answer.recent) show(true);
  }).catch((error) => {
    if (disposed) return;
    console.error(error);
    say("chrome_recovery_failed");
  });
  return { section, load, requestRecovery, closed, dispose, busy: () => rotatingCodes };
}

// Numbers each delete question, so its answers can name it by id.
let deleteQuestions = 0;

/** Shared centered dialog for ways to sign in, recovery controls, and
 * (when mounted from a signed-in user's account menu) account deletion,
 * whose confirmation takes the dialog over while asked. `who` names the
 * person it is open for, read as it opens. */
function createAccountDialog(cfg, chrome, upgraded, { includeDangerZone = false, holdRevealed = false, autoRemind = true, onStatus, who } = {}) {
  const initialLocale = document.documentElement.lang || cfg.i18n?.default;
  const word = (key, loc = initialLocale) => chrome(key, loc);
  const said = (tag, cls, key) => {
    const el = worded(document, tag, cls, key);
    el.textContent = word(key);
    return el;
  };
  const dialog = document.createElement("dialog");
  dialog.className = "shell-account-dialog shell-recovery-dialog";
  const head = document.createElement("div");
  head.className = "shell-dialog-head";
  const badge = document.createElement("span");
  badge.className = "shell-dialog-badge";
  badge.append(stroke(document, "", ACCOUNT_ICONS.shieldCheck));
  const heading = said("h2", "shell-dialog-title", "chrome_account_security");
  const signedIn = document.createElement("p");
  signedIn.className = "shell-dialog-who";
  signedIn.hidden = true;
  const whoName = document.createElement("strong");
  signedIn.append(said("span", "", "chrome_signed_in_as"), " ", whoName);
  const titles = document.createElement("div");
  titles.className = "shell-dialog-titles";
  titles.append(heading, signedIn);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "shell-signin-close";
  close.setAttribute("data-label-key", "chrome_close");
  close.setAttribute("aria-label", word("chrome_close"));
  close.append(stroke(document, "", ACCOUNT_ICONS.close), said("span", "shell-sr", "chrome_close"));
  head.append(badge, titles, close);

  let ways = null;
  let closedFn = null;
  let dropBtn = null;
  let cancelDropBtn = null;
  let observer = null;
  const relocalize = () => {
    const loc = document.documentElement.lang || cfg.i18n?.default;
    for (const el of dialog.querySelectorAll("[data-key]")) {
      el.textContent = word(el.getAttribute("data-key"), loc);
    }
    for (const el of dialog.querySelectorAll("[data-label-key]")) {
      el.setAttribute("aria-label", word(el.getAttribute("data-label-key"), loc));
    }
    for (const el of dialog.querySelectorAll("[data-title-key]")) {
      el.setAttribute("title", word(el.getAttribute("data-title-key"), loc));
    }
  };
  const resetDelete = () => {
    dropBtn?.removeAttribute("data-confirm");
    if (cancelDropBtn) cancelDropBtn.hidden = true;
  };
  const show = (expanded) => {
    if (expanded) {
      relocalize();
      const name = who?.() ?? "";
      whoName.textContent = name;
      signedIn.hidden = name === "";
      if (!dialog.isConnected) document.body.append(dialog);
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
      return;
    }
    if (ways?.busy?.()) return;
    resetDelete();
    closedFn?.();
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    dialog.removeAttribute("open");
    dialog.remove();
  };

  ways = waysSection(cfg, chrome, show, upgraded, { holdRevealed, autoRemind, onStatus });
  closedFn = ways.closed;
  dialog.append(head, ways.section);

  if (includeDangerZone) {
    const danger = document.createElement("section");
    danger.className = "shell-danger-zone";
    const dangerTitle = said("h3", "shell-danger-title shell-sr", "chrome_danger_zone");
    const about = document.createElement("div");
    about.className = "shell-danger-about";
    about.append(said("strong", "", "chrome_delete_account"), said("span", "", "chrome_delete_hint"));
    // The question the first press asks, shown in the dialog's place until
    // it is answered or taken back.
    const step = document.createElement("div");
    step.className = "shell-delete-step";
    const back = document.createElement("button");
    back.type = "button";
    back.className = "shell-delete-back";
    back.setAttribute("data-label-key", "chrome_back");
    back.setAttribute("aria-label", word("chrome_back"));
    back.append(stroke(document, "", ACCOUNT_ICONS.back));
    const question = document.createElement("div");
    question.className = "shell-delete-question";
    const asks = said("h2", "shell-delete-title", "chrome_delete_title");
    const warns = said("p", "shell-delete-body", "chrome_delete_body");
    asks.id = `shell-delete-title-${++deleteQuestions}`;
    warns.id = `shell-delete-body-${deleteQuestions}`;
    question.append(asks, warns);
    step.append(back, question);
    // The answers carry the question, since the focus lands on one of them.
    const questionIds = `${asks.id} ${warns.id}`;
    const actions = document.createElement("div");
    actions.className = "shell-danger-actions";
    dropBtn = document.createElement("button");
    dropBtn.type = "button";
    dropBtn.className = "shell-delete";
    dropBtn.setAttribute("data-auth-action", "delete-account");
    dropBtn.append(said("span", "shell-delete-ask", "chrome_delete_start"), said("span", "shell-delete-confirm", "chrome_delete_confirm"));
    cancelDropBtn = said("button", "shell-delete-cancel", "chrome_delete_keep");
    cancelDropBtn.type = "button";
    cancelDropBtn.hidden = true;
    cancelDropBtn.setAttribute("aria-describedby", questionIds);
    const takeBack = () => {
      resetDelete();
      dropBtn?.focus();
    };
    cancelDropBtn.addEventListener("click", takeBack);
    back.addEventListener("click", takeBack);
    if (typeof MutationObserver === "function") {
      observer = new MutationObserver(() => {
        if (!cancelDropBtn || !dropBtn) return;
        const asked = dropBtn.hasAttribute("data-confirm");
        cancelDropBtn.hidden = !asked;
        if (asked) dropBtn.setAttribute("aria-describedby", questionIds);
        else dropBtn.removeAttribute("aria-describedby");
        // Asked, the safe answer holds the focus, not the button that now deletes.
        if (asked) cancelDropBtn.focus();
      });
      observer.observe(dropBtn, { attributes: true, attributeFilter: ["data-confirm"] });
    }
    actions.append(dropBtn, cancelDropBtn);
    danger.append(dangerTitle, about, step, actions);
    dialog.append(danger);
  }

  close.addEventListener("click", () => show(false));
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    show(false);
  });

  return {
    dialog,
    open: async () => {
      show(true);
      await ways.load();
    },
    close: () => show(false),
    requestRecovery: () => ways.requestRecovery(),
    dispose: () => {
      observer?.disconnect();
      ways.closed();
      ways.dispose();
      dialog.remove();
    },
  };
}

/** Standalone recovery modal used when an app sets nav: "none" and invokes {op: "identity", recovery: {}}. */
export async function openRecoveryDialog(cfg, chrome, upgraded) {
  const modal = createAccountDialog(cfg, chrome, upgraded, {
    includeDangerZone: false,
    holdRevealed: true,
    autoRemind: false,
  });
  try {
    await modal.requestRecovery();
  } finally {
    modal.dispose();
  }
}

export function renderSession(session, cfg, store, chrome, served = null, upgraded) {
  // A guest is shown once it has written — before that it is a visitor's
  // Sign in — and only where the app declares a way in: without one there is
  // nothing to keep it with, and signing out only mints another.
  if (session.user.guest) {
    if (offersSignin(cfg)) return renderSignin(cfg, served, session);
    const none = document.createElement("span");
    none.className = "shell-me";
    return none;
  }

  // Under the handle, the address a provider vouched for, else how this
  // device signed in.
  const label = session.user.email ? { text: session.user.email } : session.passkey ? { key: "chrome_device" } : { text: "" };
  // A prompt offered while signed out must not sign in over this account.
  for (const frame of document.querySelectorAll("body > iframe.shell-provider-prompt")) frame.remove();
  const box = accountBox(document, cfg, session.user, label);
  box.dataset.auth = "user";
  if (document.body) document.body.dataset.auth = "user";
  // Written here as well as by localizeStrip, which runs from show(), past a
  // currentRoute() that throws on an address the app has no route for, while
  // the strip outlives that banner beside the mount: the only way out of a
  // session may not be a control with no word on it.
  const show = wirePanel(box);
  const securityBtn = box.querySelector(":scope > .shell-signin-panel > .shell-account-security");
  const badge = box.querySelector(".shell-account-badge");
  let accountDialog = null;
  if (cfg.auth?.service) {
    accountDialog = createAccountDialog(cfg, chrome, upgraded, {
      includeDangerZone: true,
      holdRevealed: false,
      autoRemind: true,
      // The chip's name, which a rename keeps current.
      who: () => box.querySelector(".shell-chip-who .handle")?.textContent ?? "",
      onStatus: (answer) => {
        if (badge) badge.hidden = !Boolean(answer?.recovery || answer?.pendingRecovery);
      },
    });
    securityBtn?.addEventListener("click", () => {
      show(false);
      accountDialog.open().catch((error) => console.error(error));
    });
  } else if (securityBtn) {
    securityBtn.hidden = true;
  }
  box._requestRecovery = accountDialog
    ? accountDialog.requestRecovery
    : async () => {
      throw new DOMException("recovery requires auth service", "NotSupportedError");
    };
  box._dispose = () => {
    accountDialog?.dispose?.();
  };
  for (const el of box.querySelectorAll("[data-key]")) el.textContent = chrome(el.getAttribute("data-key"), cfg.i18n?.default);

  // The strip is one of the places a person appears, so a rename has to reach
  // it the way it reaches a byline: read live, not stamped from the token,
  // whose claims are fixed for the session.
  const self = cfg.auth?.self;
  if (self?.name !== undefined) {
    const paint = async () => {
      const [row] = await store.query(self.name.table, undefined, {
        filter: `id=eq.${session.user.id}`,
      });
      const called = row?.[self.name.column];
      if (!called) return;
      box.querySelector(".shell-chip-who .handle").replaceWith(ownName(document, session.user.handle, called));
      // The passkey manager shows the name the person chose, not the handle
      // their passkey was made under.
      signalName(session, called);
    };
    store.subscribe(self.name.table, paint);
    paint();
  }
  return box;
}
