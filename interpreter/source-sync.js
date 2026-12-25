// A development door's files, followed as the Electric shape it serves them in
// (`sources` in the shell's config): the paths a save changed reach the page
// that runs them. A release has no such shape.

const RETRY_MS = 1000;

const shown = () => document.hidden
  ? new Promise((resolve) => document.addEventListener("visibilitychange", resolve, { once: true })).then(shown)
  : Promise.resolve();

/** Hands `take` each batch of changed paths, and calls `lost` when the shape is
 * another's: the stack was relaunched. A hidden page holds no request, since
 * a browser opens few to one origin, and asks for what it missed when shown. */
export async function followSources(url, take, lost) {
  let handle, offset = "now";
  while (true) {
    await shown();
    const hidden = new AbortController();
    const hide = () => { if (document.hidden) hidden.abort(); };
    document.addEventListener("visibilitychange", hide);
    let res, messages;
    try {
      const query = new URLSearchParams({ table: "source", offset, ...(handle && { handle, live: "true" }) });
      res = await fetch(`${url}?${query}`, { cache: "no-store", signal: hidden.signal });
      messages = res.ok ? await res.json() : [];
    } catch (error) {
      if (hidden.signal.aborted) continue;
      // Nothing answered: the door is restarting.
      if (!(error instanceof TypeError)) throw error;
    } finally {
      document.removeEventListener("visibilitychange", hide);
    }
    if (res?.status === 409) return lost();
    if (!messages || !res.ok) {
      if (res && res.status < 500) throw new Error(`${res.status} following ${url}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      continue;
    }
    handle = res.headers.get("electric-handle");
    offset = res.headers.get("electric-offset");
    const paths = [...new Set(messages.flatMap((m) => m.value ? [m.value.path] : []))];
    if (paths.length) await take(paths);
  }
}

const reads = (sheet, paths) =>
  (sheet.href !== null && new URL(sheet.href).origin !== location.origin) ? false
    : (sheet.href !== null && paths.includes(new URL(sheet.href).pathname)) ||
      [...sheet.cssRules].some((rule) => rule instanceof CSSImportRule && rule.styleSheet !== null && reads(rule.styleSheet, paths));

/** Loads again every stylesheet on the page that is, or imports, one of
 * `paths`. The older one stays until the newer has loaded. */
export function refreshStyles(paths) {
  return Promise.all([...document.styleSheets].filter((sheet) => reads(sheet, paths)).map((sheet) => {
    const old = sheet.ownerNode;
    const next = old.cloneNode(true);
    next.removeAttribute("id");
    return new Promise((resolve, reject) => {
      next.addEventListener("load", () => {
        const { id } = old;
        old.remove();
        if (id) next.id = id;
        resolve();
      }, { once: true });
      next.addEventListener("error", () => {
        next.remove();
        reject(new Error(`failed to load ${paths.join(", ")}`));
      }, { once: true });
      old.after(next);
      next.disabled = old.disabled;
    });
  }));
}
