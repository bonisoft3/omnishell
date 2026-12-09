// The consent choice and the landing's ad clicks as the rows the server's
// conversions read (pronto's pronto_consent and pronto_attribution, through
// their RPCs). pronto_consent is insert-only evidence, so a choice goes only
// when it is new for the session owner: not on a reload that finds it
// already recorded, but again for a guest promoted to a person. A click goes
// only while advertising is granted, once per owner: granted as this tab holds
// it and as the device stores it at the moment the click leaves, so a
// withdrawal stops the clicks after it.

import { storedChoice } from "./consent.js";

export const RECORDED_KEY = "pronto-consent-recorded";
export const LANDING_CLICKS_KEY = "pronto-landing-clicks";

const CLICK_KINDS = ["gclid", "gbraid", "wbraid", "fbclid"];
// What pronto's record_attribution takes.
const MAX_CLICK_ID = 512;
const MAX_LANDING = 2048;

/** The ad-network click ids a landing URL carries, values byte-exact (fbclid
 * is case-sensitive). */
export const landingClicks = (url, now) =>
  (url.origin + url.pathname).length > MAX_LANDING ? [] : CLICK_KINDS.filter(kind => {
    const id = url.searchParams.get(kind) ?? "";
    return id !== "" && id.length <= MAX_CLICK_ID && !/[\u0000-\u001f\u007f]/.test(id);
  }).map(kind => ({
    kind,
    click_id: url.searchParams.get(kind),
    landing: url.origin + url.pathname,
    clicked_at: new Date(now).toISOString(),
  }));

/** Persist ad clicks across client/document navigations until the first write
 *  mints a guest session and flushes them.
 * @param {URL} url
 * @param {number} now
 * @param {{ getItem?(k: string): string | null, setItem?(k: string, v: string): void } | null} [storage]
 * @returns {ReturnType<typeof landingClicks>}
 */
export const persistLandingClicks = (url, now, storage = null) => {
  const raw = storage?.getItem?.(LANDING_CLICKS_KEY);
  /** @type {ReturnType<typeof landingClicks>} */
  const previous = raw ? JSON.parse(raw) : [];
  const incoming = landingClicks(url, now);
  if (incoming.length === 0) return previous;
  const byKind = new Map(previous.map(c => [c.kind, c]));
  for (const click of incoming) byKind.set(click.kind, click);
  const merged = [...byKind.values()];
  storage?.setItem?.(LANDING_CLICKS_KEY, JSON.stringify(merged));
  return merged;
};

const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
};

/**
 * @param {object} opts
 * @param {(url: string, init: {method: string, headers: Record<string, string>, body: string}) => Promise<unknown>} opts.http authorized fetch
 * @param {ReturnType<typeof landingClicks>} opts.clicks
 * @param {() => Promise<string>} [opts.owner] the session's owner, once it has one
 * @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void }} [opts.storage]
 *   the device's stored choice, read when a choice is recorded, and the last
 *   choice recorded, kept across page loads
 * @param {() => {user_agent: string, page: string}} [opts.context] the browser's
 *   user agent and page (origin and path) when a choice is sent: a website
 *   conversion's context where no ad click gives one
 */
export function createRecorder({ http, clicks, owner = async () => "session", storage = memory(), context = () => ({}) }) {
  let held = null;
  const sentClicks = new Set();
  const post = (rpc, body) => http(`/crud/rpc/${rpc}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  // Mode none's statement is the app's; any other grant is one only while the
  // device stores it.
  const granted = () => held.record.advertising === "granted" &&
    (held.source === "none" || storedChoice(storage, held.record.version)?.advertising === "granted");
  const flush = async () => {
    if (held === null) return;
    const who = await owner();
    if (who == null) return;
    // Another tab may have answered since this one heard a choice: what the
    // device stores now is what is recorded. Mode none's statement is no answer.
    const stored = held.source === "none" ? null : storedChoice(storage, held.record.version);
    if (stored !== null) held = { record: stored, source: "bar", context: held.context };
    // gpc, renewal and none are no answer: each load stamps a new time, which
    // is no new choice. The server orders choices as they arrive.
    const identity = {
      owner: who,
      version: held.record.version,
      advertising: held.record.advertising,
      source: held.source,
      at: held.source === "bar" ? held.record.at : null,
    };
    if (storage.getItem(RECORDED_KEY) !== JSON.stringify(identity)) {
      await post("record_consent", { advertising: identity.advertising, version: identity.version, source: identity.source, chosen_at: held.record.at, ...(held.context ?? context()) });
      storage.setItem(RECORDED_KEY, JSON.stringify(identity));
    }
    // This run's clicks follow this run's choice: a grant heard meanwhile
    // sends them in its own run, once its row has reached the server.
    if (identity.advertising !== "granted") return;
    for (const click of clicks) {
      const key = JSON.stringify([who, click.kind, click.click_id]);
      if (sentClicks.has(key)) continue;
      // A click is sent only while this browser stores a grant, and under the
      // session this run recorded the choice for: after a sign-in or sign-out
      // the new session's own run records its choice, then its clicks.
      if (!granted() || (await owner()) !== who) return;
      try {
        await post("record_attribution", click);
      } catch (err) {
        // The server's choice for the sending session is no grant: nothing to send.
        if (/^403 .*advertising is not granted/s.test(err?.message ?? "")) return;
        throw err;
      }
      sentClicks.add(key);
    }
  };
  // Serialized, so a choice and a session opening at once send each row once.
  // The queue moves on past a failure; the caller's promise is a separate one,
  // so a caller that discards it leaves an unhandled rejection for the shell's
  // error surface, and the unrecorded choice is retried on the next load.
  let tail = Promise.resolve();
  const queued = () => {
    const run = tail.then(flush);
    tail = run.catch(() => {});
    return run.then(() => {});
  };
  return {
    choice(record, source) {
      held = { record, source, context: context() };
      return queued();
    },
    sessionOpened: queued,
  };
}
