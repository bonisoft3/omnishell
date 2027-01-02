// Whether the server answers for this page. The browser vouches only for having
// a network, not for a way through it.

/** The entry at the page's own address, or null when nothing answered. */
export async function askEntry() {
  try {
    return await fetch(location.href, { cache: "no-store", headers: { accept: "text/html" } });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return null;
  }
}

/** Only the server's word opens what was asked of it, and it gave none. */
export class Unreached extends Error {}

const asked = new WeakMap();

/** What `askEntry` heard for the worker's kept copy, asked once as it boots;
 * undefined for a document from the network, itself the answer. */
export function bootEntry(doc = globalThis.document) {
  if (!doc?.querySelector?.('meta[name="pronto-kept"]')) return undefined;
  if (!asked.has(doc)) asked.set(doc, askEntry());
  return asked.get(doc);
}
// Asked on import, beside what else a boot fetches: a kept page's rows wait for
// the answer, and asked when they are wanted it would cost a round trip.
bootEntry();

/** Whether this page opened with no answer, so stands on what the device keeps.
 * It holds for the page's life: going live is a reload. */
export const unreached = async () => {
  const entry = bootEntry();
  return entry === undefined ? globalThis.navigator?.onLine === false : await entry === null;
};

/** What a failed request throws where its answer is needed. */
export const unanswered = async (error) =>
  error instanceof TypeError && await unreached() ? new Unreached("the server gave no answer", { cause: error }) : error;
