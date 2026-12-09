// The terminal's own measurement: page views and the actions a reader takes,
// batched to the door's /e (pronto's events/shape.ts is the event and its
// bounds). Events are loss-tolerant by design, unlike consent: a send that
// fails counts its events on `dropped` and never reaches the shell, because a dead
// collector must not break the app. Nothing else here swallows an error, and
// no browser identifier is minted: the owner is the session's.
//
// An owner still pending at pagehide is the guest minted at boot, on its way
// while the screen already shows. It cannot be waited for there, and it is not
// guessed: the event is kept, as made, under KEPT in the tab's storage, and the
// tab's next load sends it as from that load's owner when that owner is a
// guest, the first one it can name. One whose next owner is a person is
// dropped: the guest it was from was never minted, and the person may be an
// account another tab signed in, whom the event must not name.

export const FLUSH_AT = 20;
export const FLUSH_MS = 5000;
export const MAX_EVENTS = 100;
export const MAX_BYTES = 64 * 1024;
export const KEPT = "pronto-events-kept";
const FRAME_BYTES = '{"batch":[]}'.length;
const size = (event) => new TextEncoder().encode(JSON.stringify(event)).length + 1;

/** The events cut into batches the door accepts. */
function batches(events) {
  const out = [];
  let batch = [];
  let bytes = FRAME_BYTES;
  for (const event of events) {
    const next = size(event);
    if (batch.length > 0 && (batch.length === MAX_EVENTS || bytes + next > MAX_BYTES)) {
      out.push(batch);
      batch = [];
      bytes = FRAME_BYTES;
    }
    batch.push(event);
    bytes += next;
  }
  if (batch.length > 0) out.push(batch);
  return out;
}

/**
 * @param {object} opts
 * @param {(batch: Record<string, unknown>[]) => Promise<unknown>} opts.post sends one batch to /e, rejecting on a refusal
 * @param {() => Promise<{anonymous_id: string, user_id: string | null}>} opts.owner who an event is from, taken when it happens
 * @param {() => number} opts.now
 * @param {() => string} opts.uuid
 * @param {(url: string, body: Blob) => boolean} [opts.beacon] navigator.sendBeacon, for pagehide
 * @param {{ addEventListener(t: string, f: () => void): void, removeEventListener(t: string, f: () => void): void }} [opts.target] where pagehide is heard
 * @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} opts.storage where pagehide keeps what it cannot name, read back at creation and sent from start()
 * @param {{ setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout }} [opts.timers]
 */
export function createEventSender({ post, owner, now, uuid, beacon, target, storage, flags, timers = globalThis }) {
  let buffer = [];
  let timer = null;
  const sender = { dropped: 0 };
  // A refusal is kept on the entry: it is a bug, surfaced when the batch
  // settles, not a send failure.
  const ask = (entry) => (entry.ready = owner().then(
    (who) => {
      if (entry.kept && who.user_id !== null) entry.dropped = true;
      else entry.event = { message_id: entry.made.message_id, type: entry.made.type, name: entry.made.name, ...who, at: entry.made.at, properties: entry.made.properties, ...(entry.made.flags && { flags: entry.made.flags }) };
    },
    (error) => void (entry.error = error),
  ));
  const deliver = () => {
    if (buffer.length >= FLUSH_AT) void sender.flush();
    else if (buffer.length > 0) timer ??= timers.setTimeout(() => void sender.flush(), FLUSH_MS);
  };
  // An event made here asks its owner now, so it is from who the session was
  // when it happened, not when it was sent.
  const add = (type, name, properties) => {
    const variants = flags?.();
    const entry = { made: { message_id: uuid(), type, name, at: new Date(now()).toISOString(), properties, ...(variants && { flags: { ...variants } }) }, event: null, error: null, ready: null };
    ask(entry);
    buffer.push(entry);
    deliver();
  };
  // A flush's entries stay here while it waits on their owners, so a pagehide
  // meanwhile still beacons or keeps them; the flush then sends none of them.
  let waiting = new Set();
  const take = () => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
    const taken = buffer;
    buffer = [];
    return taken;
  };
  // The events whose owner resolved go out; each whose owner failed, or that
  // its owner drops, is counted dropped, and the first owner error is thrown
  // after, for the shell's error surface. Those still pending are returned to
  // the caller.
  const settle = (taken) => {
    const events = taken.filter((e) => e.event !== null).map((e) => e.event);
    const failed = taken.filter((e) => e.error !== null);
    sender.dropped += failed.length + taken.filter((e) => e.dropped).length;
    const pending = taken.filter((e) => e.event === null && e.error === null && !e.dropped).map((e) => e.made);
    return { events, first: failed[0], pending };
  };
  const hide = () => {
    const claimed = [...waiting];
    waiting = new Set();
    const { events, first, pending } = settle([...claimed, ...take()]);
    for (const batch of batches(events)) {
      if (!beacon("/e", new Blob([JSON.stringify({ batch })], { type: "application/json" }))) sender.dropped += batch.length;
    }
    if (pending.length > 0) storage.setItem(KEPT, JSON.stringify([...JSON.parse(storage.getItem(KEPT) ?? "[]"), ...pending]));
    if (first) throw first.error;
  };
  target?.addEventListener("pagehide", hide);
  const api = Object.assign(sender, {
    hide,
    page: (path, referrer) => add("page", path, { path, referrer }),
    track: (name, properties) => add("track", name, properties),
    async flush() {
      const taken = take();
      for (const e of taken) waiting.add(e);
      await Promise.all(taken.map((e) => e.ready ?? ask(e)));
      const mine = taken.filter((e) => waiting.delete(e));
      const { events, first } = settle(mine);
      for (const batch of batches(events)) {
        // The one sanctioned swallow: page events are loss-tolerant, and a
        // dead collector must never break the app.
        try {
          await post(batch);
        } catch {
          sender.dropped += batch.length;
        }
      }
      if (first) throw first.error;
    },
    // What an earlier load kept is held from creation, ahead of what this one
    // makes, and asks its owner when the shell starts the sender: the shell's
    // owner reads a session declared after the sender, and an owner asked at
    // the flush, seconds later, could be an account signed in since.
    start() {
      for (const entry of buffer) if (entry.ready === null) ask(entry);
      deliver();
    },
    close() {
      target?.removeEventListener("pagehide", hide);
      return sender.flush();
    },
  });
  const kept = storage.getItem(KEPT);
  if (kept !== null) {
    storage.removeItem(KEPT);
    for (const made of JSON.parse(kept)) buffer.push({ made, kept: true, event: null, error: null, ready: null });
  }
  return api;
}

/** The params a route's path names (`/kids/:id/:tab?` names id and tab),
 * which the page's path already holds: never the query's, which carry anything
 * a link was given. */
const pathParams = (params, pattern) =>
  Object.fromEntries(
    pattern.split("/").filter((s) => s.startsWith(":")).map((s) => s.replace(/^:|\?$/g, ""))
      .filter((name) => Object.hasOwn(params, name)).map((name) => [name, params[name]]),
  );

/** A form action as a track: its route's path params and the names of the
 * fields it declares, never what was typed into them. */
export const actionTrack = ({ screen, action, fields, params }, pattern) => ({
  name: `${screen}.${action}`,
  properties: { params: pathParams(params, pattern), fields },
});

/** A `pronto:intent` event's type as a track, with its route's path params. */
export const intentTrack = (type, params, pattern) => ({
  name: `intent.${type.slice("intent:".length)}`,
  properties: { params: pathParams(params, pattern) },
});

/** Who an event is from, taken at this call: the session held now, or the
 * guest then pending; with neither yet, wait for store open and fall back to
 * `visitorId()` when the browser is still an unminted visitor.
 * @param {object} opts
 * @param {any} opts.session
 * @param {Promise<any> | null} opts.pending
 * @param {Promise<any>} opts.opened
 * @param {() => Promise<any>} opts.current
 * @param {(s: any) => string | null} opts.idOf
 * @param {() => string} [opts.visitorId]
 */
export function ownerOf({ session, pending, opened, current, idOf, visitorId = undefined }) {
  return (async () => {
    let held = session ?? (pending ? await pending : null);
    if (held === null) {
      await opened;
      held = await current();
    }
    const id = held === null ? null : idOf(held);
    if (id === null) {
      if (typeof visitorId === "function") return { anonymous_id: visitorId(), user_id: null };
      throw new Error("an event needs a session to name its owner");
    }
    return { anonymous_id: id, user_id: held.user?.guest ? null : id };
  })();
}

/** A page's address as a referrer: origin and path, never the query or
 * fragment. An opaque origin (an app's `android-app://<package>/`) keeps its
 * scheme and host; an address URL cannot parse is no referrer. */
export const referrerOf = (url) => {
  if (!URL.canParse(url)) return "";
  const { protocol, host, origin, pathname } = new URL(url);
  if (origin !== "null") return origin + pathname;
  return host === "" ? protocol : `${protocol}//${host}`;
};
