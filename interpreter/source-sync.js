// A development door's files, followed as the Electric shape it serves them in
// (`sources` in the shell's config): the paths a save changed reach the page
// that runs them. A release has no such shape.

const RETRY_MS = 1000;

const shown = () => document.hidden
  ? new Promise((resolve) => document.addEventListener("visibilitychange", resolve, { once: true })).then(shown)
  : Promise.resolve();

/** Hands `take` each batch of changed paths, and calls `lost` when the shape is
 * another's: the stack was relaunched. A hidden page holds no request, since
 * a browser opens few to one origin, and asks for what it missed when shown:
 * where to ask from is learned at once, held by nobody. */
export async function followSources(url, take, lost) {
  let handle, offset = "now";
  while (true) {
    if (handle) await shown();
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

let panel, asked = 0, shownText = "[]";

/** Lists what lint finds in the saved files over the page, which stays as it
 * is: the panel is in the top layer, above an open dialog, and takes no focus.
 * Dismissed, it returns when the findings change. */
export async function showFindings(url) {
  const turn = ++asked;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} reading ${url}`);
  const text = await res.text();
  if (turn !== asked || text === shownText) return;
  shownText = text;
  panel?.remove();
  const findings = JSON.parse(text);
  if (findings.length === 0) return;

  panel = document.createElement("div");
  panel.dataset.prontoFindings = "";
  panel.popover = "manual";
  panel.style.cssText = "all:initial;position:fixed;inset:auto 0 0 0;width:auto;max-height:40vh;overflow:auto;box-sizing:border-box;padding:12px 16px;border-top:3px solid #e5484d;background:#1b1b1f;color:#f4f4f5;font:13px/1.5 ui-monospace,monospace";
  // Its own tree, so the app's styles do not reach it.
  const root = panel.attachShadow({ mode: "open" });
  const add = (parent, tag, content, style = "") => {
    const el = document.createElement(tag);
    el.textContent = content;
    el.style.cssText = style;
    parent.append(el);
    return el;
  };
  const region = add(root, "section", "");
  region.setAttribute("role", "status");
  const dismiss = add(region, "button", "Dismiss", "float:right;font:inherit;color:inherit;background:none;border:1px solid currentColor;border-radius:4px;padding:4px 10px;cursor:pointer");
  dismiss.type = "button";
  dismiss.addEventListener("click", () => panel.remove());
  add(region, "strong", `Lint: ${findings.length} ${findings.length === 1 ? "problem" : "problems"}`);
  const list = add(region, "ul", "", "margin:8px 0 0;padding:0;list-style:none");
  for (const { path, message } of findings) {
    const item = add(list, "li", "", "margin:0 0 6px;overflow-wrap:anywhere");
    add(item, "span", path, "color:#ff9592");
    add(item, "div", message, "white-space:pre-wrap");
  }
  document.body.append(panel);
  panel.showPopover();
}
