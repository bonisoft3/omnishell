// The data-plane fragment grammar's parsers. Filters, caps, reads and selects
// are PostgREST fragments authored in markup; the store adapters' predicates,
// clause and dependency builders, the interpreter's synthesized rows, and the
// deno-side checkers all import these functions rather than keeping a private
// parse of the same sentences.

/** A binding as the renderer spells it: one grammar, read by the renderer to
 * fill it, and by every lint that asks whether a text is one. The bracketed
 * form indexes by a row's value rather than by a name written here — what a
 * column holding a message key needs, since the key is the row's to say. */
export const PLACEHOLDER = /\{([\w.]+(?:\[\w+\])?)\}/;
/** The same grammar over a whole text. */
export const PLACEHOLDERS = new RegExp(PLACEHOLDER.source, "g");

/** The widths data-image-src offers the browser. Each is a paid transformation
 * at the edge, so a release hands the adapter this list and it refuses any other. */
export const IMAGE_WIDTHS = [320, 640, 960];

/** The attributes the browser fetches the moment an element is in the
 * document. */
const LOADS = ["src", "srcset", "poster"];

/** A child region binds after its parent's row is in the document, so a URL
 * it has yet to bind would be fetched as written — `{image_url}`, a 404 on the
 * console. Its template waits in the stash the binding reads
 * (screen.js's bindElementAttributes), and the attribute is set when the region binds. */
export function holdUnboundLoads(root) {
  for (const el of [root, ...root.querySelectorAll(LOADS.map((a) => `[${a}]`).join(","))]) {
    for (const name of LOADS) {
      const value = el.getAttribute(name);
      if (value === null || !PLACEHOLDER.test(value)) continue;
      (el._prontoAttrs ??= {})[name] = value;
      el.removeAttribute(name);
    }
  }
}

/** What `binding` answers for a key the row does not carry: the caller's to
 * judge, since a pending optimistic row and a seed are allowed to lack one. */
export const ABSENT = Symbol("absent");

/**
 * The value a `{param.x}` or row-path placeholder names. A route param the
 * route does not bind is the markup's mistake. A row path is the whole dotted
 * key where the row answers it (fixture rows answer every key), else a walk
 * into embedded objects, where a null embed binds blank: it is how PostgREST
 * answers when RLS hides the joined row.
 */
export function binding(expr, row, params) {
  if (expr.startsWith("param.")) {
    const name = expr.slice("param.".length);
    if (!params || !(name in params)) throw new Error(`unknown route param {${expr}}`);
    return params[name];
  }
  const r = row ?? {};
  if (expr in r) return r[expr];
  let v = r;
  for (const seg of expr.split(".")) {
    if (v == null) return undefined;
    if (!(seg in Object(v))) return ABSENT;
    v = v[seg];
  }
  return v;
}

/** A filter with its placeholders filled by `resolve`. Each value is
 * URI-encoded because the filter lands in a query string and parseFilter
 * splits on `&` and decodes. */
export function fillFilter(template, resolve) {
  return template.replace(PLACEHOLDERS, (_, expr) => encodeURIComponent(String(resolve(expr) ?? "")));
}

/**
 * The row cap a filter carries, as a number; undefined when it carries none.
 *
 * Slicing locally is equivalent to letting PostgREST do it because the shape
 * is the whole table — mecha subscribes `params: {table}` with no `where` — so
 * the collection holds every row the reader may see, in the same order, and
 * the cap falls in the same place. `offset` is not read here: paging by
 * offset over a set that is arriving asynchronously is not the same question,
 * and stays the server's.
 */
export function parseLimit(filter) {
  const m = /(?:^|&)limit=(\d+)(?:&|$)/.exec(filter ?? "");
  return m === null ? undefined : Number(m[1]);
}

/**
 * A filter as descriptors rather than closures, so one parse serves both
 * readings of it: the predicates a snapshot read filters with, and the where
 * clauses a live query is built from. null means untranslatable — the region
 * reads through PostgREST.
 *
 * Only the PostgREST filter subset the SPEC's binding grammar emits is
 * translated; anything beyond it (fts, embed-path filters) is server-computed.
 */
export function parseFilterSpec(filter) {
  if (!filter) return [];
  const spec = [];
  for (const part of filter.split("&")) {
    const eq = part.indexOf("=");
    const col = part.slice(0, eq);
    const expr = part.slice(eq + 1);
    // A cap is not a predicate: parseLimit reads it, and both read paths
    // apply it after ordering. Offset stays the server's (routeOf).
    if (col === "limit" && /^\d+$/.test(expr)) continue;
    if (col === "offset" && /^\d+$/.test(expr)) {
      spec.push({ col: "offset", op: "offset", value: expr });
      continue;
    }
    if (col.includes(".")) return null; // embed-path filter — server-computed
    if (expr.startsWith("eq.")) spec.push({ col, op: "eq", value: decodeURIComponent(expr.slice(3)) });
    else if (expr.startsWith("in.(")) {
      const values = membershipValues(decodeURIComponent(expr));
      if (values === null) return null;
      spec.push({ col, op: "in", values });
    }
    else if (expr.startsWith("neq.")) spec.push({ col, op: "neq", value: decodeURIComponent(expr.slice(4)) });
    // Pattern match, PostgREST's spelling: `*` is the wildcard (`%` is
    // accepted too, since the wire form allows either) and `_` matches one
    // character. `ilike` folds case; `like` does not.
    else if (/^i?like\./.test(expr)) {
      const at = expr.indexOf(".");
      spec.push({ col, op: expr.slice(0, at), value: decodeURIComponent(expr.slice(at + 1)) });
    }
    // Cursor comparisons. The bound arrives as the text the program wrote;
    // parseFilter compares it through the column's carrier, which is where a
    // bound that is not one is refused.
    else if (/^(lt|lte|gt|gte)\./.test(expr)) {
      const at = expr.indexOf(".");
      spec.push({ col, op: expr.slice(0, at), value: decodeURIComponent(expr.slice(at + 1)) });
    }
    else if (expr === "is.true") spec.push({ col, op: "true" });
    else if (expr === "is.false") spec.push({ col, op: "false" });
    else if (expr === "is.null") spec.push({ col, op: "null" });
    else if (expr === "not.is.null") spec.push({ col, op: "notnull" });
    else return null; // untranslatable — the region reads via PostgREST
  }
  return spec;
}

/**
 * How the store serves a read, as far as its markup decides it: "server" for a
 * fragment PostgREST computes (an fts, an embed-path filter, a select outside
 * the grammar), "snapshot" for one the client filters but the view engine
 * cannot state, "whole" for the table itself, and "view" for a read the engine
 * maintains. The store adds the program's half — who may read the table and
 * its embeds, and whether the engine orders by the order's columns — and
 * pronto's derive reads this one to decide which tables a browser can load on
 * demand, so the two cannot disagree about which reads are views.
 *
 * @param {{col: string, op: string, value?: string}[] | null} spec parseFilterSpec's answer
 * @param {unknown[] | null} embeds parseSelect's answer
 * @param {number | undefined} limit parseLimit's answer
 * @returns {"server" | "snapshot" | "whole" | "view"}
 */
export function routeOf(spec, embeds, limit) {
  // null is "server-computed", never "nothing to do" — for both of these.
  if (spec === null || embeds === null) return "server";
  // Paging over a set that is still arriving is a different question: offset stays the server's.
  if (spec.some((s) => s.op === "offset")) return "server";
  // A boolean the schema defaults is absent on an unconfirmed optimistic row,
  // which the snapshot predicate admits and a column comparison would not.
  if (spec.some((s) => s.op === "true" || s.op === "false")) return "snapshot";
  // A cursor reads client-side but is not maintained: the engine's clause
  // vocabulary has no lt/gt, and an unstatable clause would widen to every
  // row.
  if (spec.some((s) => s.op === "lt" || s.op === "lte" || s.op === "gt" || s.op === "gte")) return "snapshot";
  // A pattern is a predicate the engine's clause vocabulary cannot state, and
  // an unstatable clause would silently widen to "every row".
  if (spec.some((s) => s.op === "like" || s.op === "ilike")) return "snapshot";
  // No predicate, no embed, no cap: the collection already is that set, kept
  // current by the stream a view would be fed from (data-sync.js maintainedView).
  if (spec.length === 0 && embeds.length === 0 && limit === undefined) return "whole";
  return "view";
}

/**
 * The delete subset of the filter grammar: the descriptors a DELETE's WHERE
 * can state exactly. A limit is refused outright — a DELETE has no ordering
 * to cap against, so honoring the rest of the filter would silently widen the
 * deletion's scope — and any op beyond eq/is would delete more or fewer rows
 * than the region shows.
 */
export function deleteSpec(filter) {
  if (parseLimit(filter) !== undefined) throw new Error(`delete filter carries a limit: ${filter}`);
  const spec = parseFilterSpec(filter);
  if (spec === null || spec.length === 0) throw new Error(`untranslatable delete filter: ${filter}`);
  for (const p of spec) {
    if (!["eq", "true", "false", "null"].includes(p.op)) {
      throw new Error(`unsupported delete filter op: ${p.col}=${p.op}`);
    }
  }
  return spec;
}

/**
 * A read spec — `table?fragment` — split into the shape store.query takes.
 * The fragment is filter parts and `order=`, in this grammar: `order` rides
 * apart from the filter, whose parts recombine in authored order. A bare
 * table name reads whole — no filter, no order — and `filter`/`order` are
 * absent rather than empty, so the spec keys a maintained view exactly as a
 * region's own read does.
 */
export function parseReadSpec(value) {
  const at = value.indexOf("?");
  const table = at === -1 ? value : value.slice(0, at);
  if (table === "") throw new Error(`read spec names no table: "${value}"`);
  const parts = at === -1 ? [] : value.slice(at + 1).split("&").filter(Boolean);
  const order = parts.find((p) => p.startsWith("order="));
  const filter = parts.filter((p) => !p.startsWith("order=")).join("&");
  /** @type {{table: string, filter?: string, order?: string}} */
  const out = { table };
  if (filter !== "") out.filter = filter;
  if (order !== undefined) out.order = order.slice("order=".length);
  return out;
}

/**
 * Embed tables named in a select fragment ("*,task_list(name,color)",
 * "*,note_label!inner(label!inner(name))") join a region's dependency set —
 * its result can only change when one of its tables does. A hint must not
 * swallow the table name: capturing "inner" instead would leave a hinted
 * region deaf to the very tables it joins. Hints stack — two tables joined by
 * more than one foreign key need a relationship hint *and* !inner
 * ("follow!followed_id!inner(…)"), so the run of hints repeats.
 */
export function embedTables(select) {
  return [...(select ?? "").matchAll(/([a-z_][a-z0-9_]*)(?:![a-z_][a-z0-9_]*)*\(/g)].map((m) => m[1]);
}

/**
 * A select as PostgREST reads it: columns and embeds, to any depth. An embed
 * is `alias:rel!hint(...)`, or `...rel!hint(...)` spread into its parent; a
 * column is `*`, or `alias:name` with JSON path steps (`->k`, `->>0`), an
 * aggregate (`.sum()`, a bare `count()`) and a cast (`::type`), each kept as
 * written. Whitespace may surround an item. Null for anything else.
 *
 * @returns {{cols: string[], embeds: Embed[]} | null}
 * @typedef {{alias: string, rel: string, hints: string[], spread: boolean, cols: string[], embeds: Embed[]}} Embed
 */
export function parseEmbeds(select) {
  if (select === undefined) return { cols: [], embeds: [] };
  let at = 0;
  const match = (re) => {
    const m = re.exec(select.slice(at));
    if (m === null) return null;
    at += m[0].length;
    return m[0];
  };
  const name = () => match(/^[A-Za-z_][A-Za-z0-9_]*/);
  const space = () => match(/^\s*/);
  const take = (token) => {
    if (!select.startsWith(token, at)) return false;
    at += token.length;
    return true;
  };
  const embed = (alias, rel, spread) => {
    const hints = [];
    while (take("!")) {
      const hint = name();
      if (hint === null) return null;
      hints.push(hint);
    }
    if (!take("(")) return null;
    space();
    const inner = select[at] === ")" ? { cols: [], embeds: [] } : list();
    if (inner === null || !take(")")) return null;
    return { alias, rel, hints, spread, ...inner };
  };
  // What may follow a column's name: path steps, an aggregate, a cast.
  const column = () => {
    while (select.startsWith("->", at)) {
      if (!take("->>")) take("->");
      if (name() === null && match(/^-?\d+/) === null) return false;
    }
    if (take(".") && match(/^(count|sum|avg|max|min)\(\)/) === null) return false;
    return !take("::") || name() !== null;
  };
  const list = () => {
    const cols = [], embeds = [];
    do {
      space();
      const from = at;
      if (take("*")) cols.push("*");
      else if (take("...")) {
        const rel = name();
        const spread = rel === null ? null : embed(rel, rel, true);
        if (spread === null) return null;
        embeds.push(spread);
      } else {
        const first = name();
        if (first === null) return null;
        const rel = select.startsWith("::", at) || !take(":") ? first : name();
        if (rel === null) return null;
        const count = rel === "count" && take("()");
        if (!count && (select[at] === "!" || select[at] === "(")) {
          const e = embed(first, rel, false);
          if (e === null) return null;
          embeds.push(e);
        } else {
          if (!column()) return null;
          cols.push(select.slice(from, at));
        }
      }
      space();
    } while (take(","));
    return { cols, embeds };
  };
  const top = list();
  return top === null || at !== select.length ? null : top;
}

/**
 * The tables a select's embeds read, for waking. An embed names a table, or a
 * foreign-key column of its parent (`home:home_id(name)`), which the schema's
 * `ref` resolves; each nested embed resolves against the table it hangs under.
 *
 * @param {Record<string, {fields: {name: string, ref?: string}[]}>} [schema]
 */
export function embedDeps(select, table, schema) {
  const tree = parseEmbeds(select);
  if (tree === null) throw new ProgramError(`select outside the grammar: ${select}`);
  const out = new Set();
  const walk = (parent, embeds) => {
    for (const e of embeds) {
      const target = schema?.[parent]?.fields.find((f) => f.name === e.rel)?.ref ?? e.rel;
      out.add(target);
      walk(target, e.embeds);
    }
  };
  walk(table, tree.embeds);
  return [...out];
}

/** A LIKE pattern as regex source: metacharacters escaped, wildcards restored. */
const likeSource = (pattern) =>
  pattern.replace(/[.*+?^${}()|[\]\\%_]/g, (c) =>
    c === "*" || c === "%" ? "\u0000*" : c === "_" ? "\u0000?" : `\\${c}`,
  ).replace(/\u0000\*/g, ".*").replace(/\u0000\?/g, ".");

/**
 * A filter as row predicates. `compare(col, a, b)` is the column's value order
 * — a carrier's canonical string is not ordered like its value, `"10" < "9"` —
 * and answers undefined for a column it has no type for, which keeps `<`.
 *
 * @param {(col: string, a: unknown, b: unknown) => number | undefined} [compare]
 */
export function parseFilter(filter, compare = () => undefined) {
  const spec = parseFilterSpec(filter);
  if (spec === null) return null;
  const ordered = (col, value, admits) => {
    // The bound is the program's own text: a value that is not the column's
    // carrier is a broken filter, and it says so here, once, naming the
    // column — not per row, from inside a region's render.
    try {
      compare(col, value, value);
    } catch (err) {
      throw new Error(`filter ${col}: ${err.message}`);
    }
    return (row) => {
      if (row[col] == null) return false;
      const typed = compare(col, row[col], value);
      return admits(typed === undefined ? (row[col] < value ? -1 : row[col] > value ? 1 : 0) : typed);
    };
  };
  return spec.map(({ col, op, value, values }) => {
    if (op === "in") return (row) => row[col] != null && values.includes(String(row[col]));
    if (op === "eq") return (row) => String(row[col]) === value;
    if (op === "neq") return (row) => String(row[col]) !== value;
    if (op === "like" || op === "ilike") {
      const isCollation =
        col === "search_key" ||
        col === "search_name" ||
        col.endsWith("_search_key") ||
        col.endsWith("_search_name");
      if (isCollation) {
        const fold = (s) =>
          String(s ?? "")
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .toLowerCase()
            .replaceAll("ı", "i")
            .replaceAll("þ", "th")
            .replaceAll("Þ", "th")
            .replaceAll("æ", "ae")
            .replaceAll("Æ", "ae");
        const re = new RegExp(`^${likeSource(fold(value))}$`, "s");
        return (row) => row[col] != null && re.test(fold(row[col]));
      }
      const re = new RegExp(`^${likeSource(value)}$`, op === "ilike" ? "is" : "s");
      return (row) => row[col] != null && re.test(String(row[col]));
    }
    if (op === "true") return (row) => row[col] === true;
    // An optimistic insert omits DB-defaulted columns; every boolean the
    // schema defaults defaults to false, so a missing column on an
    // unconfirmed row must not hide it (the offline-captured note has to
    // render on the wall). Synced rows always carry every column.
    if (op === "false") return (row) => row[col] === false || (row.$hasPendingWrites === true && row[col] === undefined);
    if (op === "offset") return () => true;
    if (op === "null") return (row) => row[col] == null;
    if (op === "notnull") return (row) => row[col] != null;
    if (op === "lt") return ordered(col, value, (d) => d < 0);
    if (op === "lte") return ordered(col, value, (d) => d <= 0);
    if (op === "gt") return ordered(col, value, (d) => d > 0);
    return ordered(col, value, (d) => d >= 0);
  });
}

/**
 * The locally joinable select subset: "*" plus flat unhinted embeds, each
 * resolvable through the base row's `<alias>_id` column against the embedded
 * table's synced collection (pronto's FK naming convention). Anything else —
 * !hints, nested embeds, column lists on the base — is server-computed.
 *
 * A flat FK embed comes back as {alias, table, cols}.
 *
 * PostgREST spells one of these two ways: `label(name)`, where the relation is
 * named for its table, and `author:app_user(handle)`, where it is named for
 * the foreign key. Both are the same join — the alias is what the row binds
 * under and what `<alias>_id` is derived from, the table is which collection
 * to look in — and only the second can express two embeds of one table.
 *
 * null means server-computed: a hint (`!inner`), a nested embed, or anything
 * else this cannot state as a flat lookup.
 */
export function parseSelect(select) {
  if (select === undefined) return [];
  const rel = "(?:[a-z_][a-z0-9_]*:)?[a-z_][a-z0-9_]*";
  if (!new RegExp(`^\\*(,${rel}\\([a-z0-9_,]*\\))*$`).test(select)) return null;
  return [...select.matchAll(/(?:([a-z_][a-z0-9_]*):)?([a-z_][a-z0-9_]*)\(([a-z0-9_,]*)\)/g)].map((m) => ({
    alias: m[1] ?? m[2],
    table: m[2],
    cols: m[3].split(",").filter(Boolean),
  }));
}

/** A flat inner join anchored by an equality on an embedded relation.
 * Keep snapshot routing unchanged: only the maintained engine can acquire
 * reverse FK demand without mistaking the currently visible rows for a full set.
 */
export function parseInnerRead(filter, select) {
  if (!select?.includes("!inner")) return null;
  const embeds = parseSelect(select.replaceAll("!inner(", "("));
  if (embeds === null || embeds.length !== select.split("!inner(").length - 1 ||
      new Set(embeds.map(e => e.alias)).size !== embeds.length || embeds.some(e => e.alias === "row")) return null;
  const clauses = [];
  for (const part of (filter ?? "").split("&").filter(Boolean)) {
    const at = part.indexOf("=");
    const path = part.slice(0, at).split(".");
    const alias = path.length === 2 ? path[0] : "row";
    if (path.length > 2 || (path.length === 2 && !embeds.some(e => e.alias === alias))) return null;
    const spec = parseFilterSpec(`${path.at(-1)}${part.slice(at)}`);
    if (spec?.length !== 1 || spec[0].op !== "eq") return null;
    clauses.push({ ...spec[0], alias });
  }
  return clauses.some(s => s.alias !== "row") ? { embeds, clauses } : null;
}

/** A transition value in every #Machine spelling — a bare target string, one
 * candidate object, or an ordered candidate list — as the list. */
export function machineCandidates(value) {
  if (typeof value === "string") return [{ target: value }];
  return Array.isArray(value) ? value : [value];
}

/**
 * One walk of a #Machine's value positions, shared by the interpreter (which
 * modules to load), the checkers (which references must resolve, which raises
 * must be handled), and the path walker (which arrows exist).
 *
 * `refs` are positions that are ALWAYS references (guards, non-numeric after
 * keys, and the `{type, params}` object form except where it names a leaf the
 * terminal answers itself);
 * `assignStrings` are dual positions — a string here is a reference exactly
 * when it names a declared module, and a literal otherwise.
 */
/** Leaf types the terminal answers itself in the assign position, so no module
 * is looked up and no checker demands one for them there. */
export const RESERVED_LEAVES = new Set(["event"]);

/** What a machine may read off the event that fired it (machine.cue #EventRef). */
export const EVENT_FIELDS = new Set([
  "value", "checked", "valueAsNumber", "key", "pointerX", "pointerY",
  "scrollY", "scrollX", "atEnd", "atStart",
]);

export const SCROLL_EVENTS = new Set(["scroll", "scrollend"]);

/** Event leaves whose value the terminal has to MEASURE. Reading one costs a
 * synchronous layout, so a chart says whether it wants that by reading it: a
 * click carries clientX in every browser, and measuring on all of them would
 * put a reflow in front of every gesture in every app. */
const POINTER_FIELDS = new Set(["pointerX", "pointerY"]);

export function machineShape(machine) {
  let pointer = false;
  const refs = new Set();
  const assignStrings = new Set();
  const raises = new Set();
  const handled = new Set();
  const arrows = [];
  const effects = [];
  const invokes = [];
  const collectInvokes = (state, node) => {
    for (const spec of Array.isArray(node.invoke) ? node.invoke : node.invoke ? [node.invoke] : []) invokes.push({ state, spec });
  };
  collectInvokes("", machine);
  const walkActions = (actions) => {
    const list = Array.isArray(actions) ? actions : (actions ? [actions] : []);
    for (const act of list) {
      if (act.raise !== undefined) raises.add(act.raise);
      for (const v of Object.values(act.assign ?? {})) {
        if (typeof v === "string") assignStrings.add(v);
        else if (v !== null && typeof v === "object" && !RESERVED_LEAVES.has(v.type)) refs.add(v.type);
        else if (v !== null && typeof v === "object" && POINTER_FIELDS.has(v.params?.field)) pointer = true;
      }
      const rawEffects = Array.isArray(act.effect) ? act.effect : (act.effect ? [act.effect] : []);
      for (const eff of rawEffects) {
        effects.push(eff);
        for (const v of Object.values(eff.values ?? {})) {
          if (typeof v === "string") assignStrings.add(v);
          else if (v !== null && typeof v === "object" && !RESERVED_LEAVES.has(v.type)) refs.add(v.type);
          else if (v !== null && typeof v === "object" && POINTER_FIELDS.has(v.params?.field)) pointer = true;
        }
      }
    }
  };
  const walk = (state, key, value) => {
    machineCandidates(value).forEach((c, index) => {
      arrows.push({ state, key, index });
      if (c.guard !== undefined) refs.add(typeof c.guard === "string" ? c.guard : c.guard.type);
      if (c.raise !== undefined) raises.add(c.raise);
      for (const v of Object.values(c.assign ?? {})) {
        if (typeof v === "string") assignStrings.add(v);
        else if (v !== null && typeof v === "object" && !RESERVED_LEAVES.has(v.type)) refs.add(v.type);
        else if (v !== null && typeof v === "object" && POINTER_FIELDS.has(v.params?.field)) pointer = true;
      }
      const rawEffects = Array.isArray(c.effect) ? c.effect : (c.effect ? [c.effect] : []);
      for (const eff of rawEffects) {
        effects.push(eff);
        for (const v of Object.values(eff.values ?? {})) {
          if (typeof v === "string") assignStrings.add(v);
          else if (v !== null && typeof v === "object" && !RESERVED_LEAVES.has(v.type)) refs.add(v.type);
          else if (v !== null && typeof v === "object" && POINTER_FIELDS.has(v.params?.field)) pointer = true;
        }
      }
      if (c.actions) walkActions(c.actions);
    });
  };
  for (const [key, value] of Object.entries(machine.on ?? {})) {
    handled.add(key.split("@")[0]);
    walk("*", key, value);
  }
  if (machine.onDone !== undefined) {
    walk("*", "onDone", machine.onDone);
  }
  const walkState = (name, s) => {
    collectInvokes(name, s);
    for (const [key, value] of Object.entries(s.on ?? {})) {
      handled.add(key.split("@")[0]);
      walk(name, key, value);
    }
    for (const [delay, value] of Object.entries(s.after ?? {})) {
      if (!/^\d+$/.test(delay)) refs.add(delay);
      walk(name, `after:${delay}`, value);
    }
    if (s.always !== undefined) {
      walk(name, "always", s.always);
    }
    if (s.onDone !== undefined) {
      walk(name, "onDone", s.onDone);
    }
    walkActions(s.entry);
    walkActions(s.exit);
    if (s.states) {
      for (const [subName, subState] of Object.entries(s.states)) {
        walkState(`${name}.${subName}`, subState);
      }
    }
  };
  for (const [name, s] of Object.entries(machine.states ?? {})) {
    walkState(name, s);
  }
  return {
    refs: [...refs],
    assignStrings: [...assignStrings],
    raises: [...raises],
    handled: [...handled],
    arrows,
    pointer,
    effects,
    invokes,
  };
}

/* --- where a screen's language comes from ------------------------------- */

/** The locales an app declares, as tag -> {path}. A locale is a KEY, so pt-BR
 * and pt cannot be given two disagreeing names, and the segment is the app's to
 * state — the tag lowercased only where it states none.
 *
 * The return is annotated because an empty object literal infers as `{}`, which
 * a caller indexing by tag cannot use — the deno-side checkers type-check under
 * `build` and would refuse every read of it.
 *
 * @returns {Record<string, {path: string}>}
 */
export function localeTable(i18n) {
  /** @type {Record<string, {path: string}>} */
  const out = {};
  for (const [tag, spec] of Object.entries(i18n?.locales ?? {})) {
    out[tag] = { path: String(spec?.path ?? tag).toLowerCase() };
  }
  return out;
}

/** Segment -> tag, for the router's first question. The DEFAULT locale is
 * included: its segment addresses no document and exists so the server can
 * redirect a reader who guessed the symmetrical spelling. */
export function localeByPath(i18n) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [tag, spec] of Object.entries(localeTable(i18n))) out[spec.path] = tag;
  return out;
}

/** The best declared locale for a list of preferred tags, most-wanted first —
 * `Accept-Language` on a server, `navigator.languages` in a browser. An exact
 * tag wins over its own language, so a reader asking for `pt-BR` is not handed
 * `pt-PT` while `pt-BR` is declared. Undefined rather than a guess when nothing
 * matches, because the caller's default is a better answer than a near one. */
export function negotiateLocale(i18n, preferred) {
  const tags = Object.keys(localeTable(i18n));
  for (const want of preferred ?? []) {
    const lower = String(want).toLowerCase();
    const exact = tags.find((t) => t.toLowerCase() === lower);
    if (exact) return exact;
    const base = lower.split("-")[0];
    const sameLanguage = tags.find((t) => t.toLowerCase().split("-")[0] === base);
    if (sameLanguage) return sameLanguage;
  }
  return undefined;
}

/** THE order, in one place. A localized route is told by its path and asks
 * nothing else; a plain one takes the most explicit thing it carries. The
 * router (shell.js) is the one caller and holds no row, so a slot row's own
 * `locale` is applied by the screen that binds it (screen.js), and only where
 * the address decided nothing.
 *
 * Accept-Language is a standing need and loses to present intent: a link
 * someone was handed, or a choice made in this app. */
export function resolveLocale(i18n, sources = {}) {
  const table = localeTable(i18n);
  const known = (tag) => typeof tag === "string" && tag !== "" && Object.hasOwn(table, tag);
  if (known(sources.path)) return sources.path;
  if (known(sources.query)) return sources.query;
  if (known(sources.row)) return sources.row;
  return negotiateLocale(i18n, sources.preferred) ?? i18n?.default;
}

/** Which way a tag's script reads. The engine already carries CLDR's answer,
 * so nothing here is a list of languages that would go stale the day an app
 * declares one more. `getTextInfo()` is the spelling TC39 settled on; the
 * `textInfo` getter is what shipped first and is still what an older WebKit
 * answers. An engine offering neither cannot be asked, and "ltr" is not a safe
 * thing to assume — it renders Hebrew backwards and calls it an answer.
 *
 * The one caller that holds no Intl is CUE, which is why the emitter resolves
 * the entry document's direction against terminal.cue's #RtlLanguages instead;
 *
 * @param {string} [tag]
 * @returns {string}
 */
export function directionOf(tag) {
  const locale = new Intl.Locale(tag);
  const info = locale.getTextInfo?.() ?? locale.textInfo;
  if (info === undefined || info.direction === undefined) {
    throw new Error(`cannot tell which way ${tag} reads: Intl.Locale offers neither getTextInfo() nor textInfo`);
  }
  return info.direction;
}

/* --- a route's address ---------------------------------------------------
 *
 * Every internal link is composed here, from the route table and the locale
 * the page is in, so no author ever spells a path: markup names a route
 * (data-route) and its :params (data-param-<name>), and the same markup
 * addresses /regras and /es/reglas. It sits in this leaf module rather than in
 * the interpreter because the router, the binder, the storybook and the
 * deno-side checkers all compose one way or serve two tables.
 */

/** A broken invariant rather than an outage: no retry repairs it, and the
 * network-error dressing would say the store is down when the program is
 * wrong. Everything under this is rethrown past the interpreter's outage
 * guard. */
export class ProgramError extends Error {}
export class ClientFlagsPending extends ProgramError {}

/** A file or a read the server did not answer: nothing arrived, or a server
 * failed it, as a door does mid-deploy (a 5xx). An outage rather than a
 * program: asked again, it may answer. */
export class Unanswered extends Error {}

// A data-order whose closed map is malformed, or whose column named an order
// the map does not carry.
export class OrderError extends ProgramError {}

/**
 * A region's order: either the literal one, or a closed map of them chosen by a
 * column.
 *
 * `data-order="pos.asc"` is the order. `{"by":"{sort}","of":{...}}` states EVERY
 * order the region can be read in, in the file, and lets a column pick among
 * them — so a sortable header is a form writing a key, and the reader can still
 * finish reading what the screen can do. The order itself never interpolates:
 * a column naming a column is reflection, and the set of reads a screen has
 * would stop being enumerable.
 */
export function parseOrder(spec, table) {
  // Structural, not a probe: a value that opens a map and fails to parse is a
  // broken declaration, never quietly the literal order "{...".
  if (!spec.trimStart().startsWith("{")) return { literal: spec };
  let declared;
  try {
    declared = JSON.parse(spec);
  } catch {
    throw new OrderError(`region "${table}": data-order opens a map and is not JSON`);
  }
  const { by, of: of_, ...rest } = declared ?? {};
  if (
    typeof by !== "string" || of_ === null || typeof of_ !== "object" || Array.isArray(of_) ||
    Object.keys(rest).length > 0 || Object.keys(of_).length === 0 ||
    Object.values(of_).some((o) => typeof o !== "string")
  ) {
    throw new OrderError(
      `region "${table}": data-order is ${spec}; a closed order map is {"by": "{column}", "of": {"<key>": "<order>"}}`,
    );
  }
  return { by, of: of_ };
}

/** A route's pattern in one locale. A route with no translated spellings is
 * the same in every language. */
export function routePattern(route, locale) {
  return route.paths === undefined ? route.path : route.paths[locale];
}

/** Where a route lives, in one locale. The default locale is served
 * unprefixed — its prefixed spelling is an alias the server redirects — and
 * every other locale wears the segment it declares.
 *
 * Undefined when the address cannot be composed from data the row holds, and
 * the caller drops the attribute rather than writing a broken one. That is the
 * same answer URL_ATTRS and BOOL_ATTRS already give for an empty binding, and
 * what the renderer's URL check gives for a refused one: a reader's data must
 * not take the screen down. A NAME the app got wrong still throws, because
 * that is the author's mistake and no row can fix it. */
/**
 * The address a negotiated or `?lang=` arrival is restated to: the route's
 * canonical spelling, with every other query parameter and the fragment the
 * reader arrived with. A provider's return address (`/print?order=…`) names
 * what the screen reads; respelling the path must not drop it.
 */
export function restatedHref(canonical, search, hash = "") {
  const target = new URL(canonical, "https://address.invalid");
  for (const [name, value] of new URLSearchParams(search)) {
    if (name !== "lang") target.searchParams.append(name, value);
  }
  return `${target.pathname}${target.search}${hash}`;
}

const homeSource = Symbol("homeSource");

export function routeHref(cfg, screen, params, locale, options = {}) {
  const route = cfg.routes?.find((r) => r.screen === screen);
  if (route === undefined) throw new ProgramError(`data-route names "${screen}", which is no route of this app`);
  const source = route[homeSource];
  if (source) {
    const name = optionalParam(source, locale);
    if (name && params?.[name] !== undefined && params[name] !== "") {
      return routeAddress(cfg, source, params, locale, options);
    }
  }
  return routeAddress(cfg, route, params, locale, options);
}

export function routeAddress(cfg, route, params, locale, { explicitLocale = false, fragment = "" } = {}) {
  const { screen } = route;
  const pattern = routePattern(route, locale);
  if (pattern === undefined) throw new ProgramError(`route "${screen}" has no pattern in ${locale}`);
  // The two ways a param can have no value are not the same thing. No
  // data-param-<name> at all is the author naming a route whose shape they did
  // not supply, and no row can put that right. One that IS written and carries
  // nothing is the row saying there is nowhere to go — the first month has no
  // month before it — and the link simply has no address.
  let unaddressed = false;
  // An optional segment left empty, or not named at all, is simply not there.
  const filled = pattern.replace(/:(\w+)(\?)?/g, (_, name, optional) => {
    if (params === undefined || !(name in params)) {
      if (optional) return "";
      throw new ProgramError(`route "${screen}" takes a ${name}; no data-param-${name} gives it one`);
    }
    const value = params[name];
    if (value === "" || value === undefined) {
      if (!optional) unaddressed = true;
      return "";
    }
    return encodeURIComponent(value);
  }).replace(/\/+$/, "") || "/";
  if (unaddressed) return undefined;
  const hash = fragment === "" ? "" : `#${encodeURIComponent(fragment)}`;
  // An app declaring no locales has one language and no prefixes at all.
  if (cfg.i18n === undefined) return mounted(cfg, filled + hash);
  if (locale === cfg.i18n.default) {
    return mounted(cfg, (explicitLocale ? `${filled}?lang=${encodeURIComponent(locale)}` : filled) + hash);
  }
  const declared = localeTable(cfg.i18n)[locale];
  if (declared === undefined) throw new ProgramError(`locale "${locale}" is not one this app declares`);
  return mounted(cfg, `/${declared.path}${filled === "/" ? "" : filled}${hash}`);
}

/** The data-param-<name> values an element carries. Read off the attributes
 * rather than the dataset, so a :param spelled `note_id` survives the
 * camel-casing the dataset would impose on it. */
export function routeParams(el) {
  const out = {};
  for (const attr of el.attributes ?? []) {
    if (attr.name.startsWith("data-param-")) out[attr.name.slice("data-param-".length)] = attr.value;
  }
  return out;
}

/** An app address under the path the app is mounted at (cfg.prefix), where it
 * is mounted under one; the shell takes the prefix off again before matching.
 * The address is the app's, never one already mounted: an app route may begin
 * with the prefix's own name. */
export function mounted(cfg, href) {
  const prefix = cfg.prefix ?? "";
  if (prefix === "" || !href.startsWith("/")) return href;
  // The path alone decides; a query or fragment rides along untouched.
  const end = href.search(/[?#]/);
  const path = end === -1 ? href : href.slice(0, end);
  const rest = end === -1 ? "" : href.slice(end);
  return `${prefix}${path === "/" ? "" : path}${rest}`;
}

/** The placeholder naming the site's own address. Its leading dot is an empty
 * first segment, which no column, embed or table is named by, so a row that
 * embeds `site.url` keeps its own. */
export const SITE_URL = ".site.url";

/** That address: the origin the screen is drawn for and the path the app is
 * mounted under, with no trailing slash. */
export function siteUrl(cfg) {
  if (typeof cfg?.origin !== "string") throw new ProgramError(`{${SITE_URL}} is bound where no origin was given`);
  return `${cfg.origin}${cfg.prefix ?? ""}`;
}

/** What a screen needs from the app it belongs to, in one place.
 *
 * Four callers reach interpretScreen — the shell, the storybook, the test
 * harness and the machine walk — and a set spelled at each of them is a set
 * three of them can lack a field of, silently, until a screen that needs it
 * renders somewhere nobody looked. A caller states only what only it knows:
 * whether handlers run, whether units mount, where a navigation goes.
 *
 * `messages` and `locale` ride along rather than being read from cfg: the
 * catalogues are fetched asynchronously and the locale is resolved per
 * navigation, so neither is a property of the configuration alone.
 *
 * @template {object} T
 * The app-config fields are `any` because each caller's own signature is what
 * types them — the harness knows its Unit, the shell knows its Route — and this
 * only decides WHICH fields travel, not what they hold.
 *
 * @param {{hostDom?: any, units?: any, kinetic?: any, routes?: any, i18n?: any, schema?: any, cortex?: any} | undefined} cfg
 * @param {T} [over]
 * @returns {{hostDom: any, units: any, kinetic: any, routes: any, i18n: any, schema: any} & T}
 */
export function screenEnv(cfg, over = /** @type {T} */ ({})) {
  return {
    hostDom: cfg?.hostDom ?? {},
    units: cfg?.units ?? {},
    kinetic: cfg?.kinetic ?? {},
    actors: cfg?.actors ?? {},
    chartBindings: cfg?.cortex?.actors ?? {},
    routes: cfg?.routes,
    i18n: cfg?.i18n,
    schema: cfg?.schema,
    prefix: cfg?.prefix,
    endowments: cfg?.endowments,
    iceServers: cfg?.iceServers,
    ...over,
  };
}


/** The params a pattern cannot do without. A trailing `:name?` segment is
 * optional: an address without it binds "" to the name, and routeHref leaves
 * it out when the param is empty, so one route answers at `/` and at `/mine`
 * and the strip can list both. Its values are the ones the route's entries
 * name (entryValues), so `/` does not swallow `/about`, nor `/anything`. */
export function requiredParams(pattern) {
  return pattern.split("/").filter((s) => s.startsWith(":") && !s.endsWith("?")).map((s) => s.slice(1));
}
export const optionalSegment = (s) => s.startsWith(":") && s.endsWith("?");
/** What a route's optional params may be bound to, by name: every value its
 * strip entries (nav.entries) give them. */
export function entryValues(route) {
  const values = {};
  for (const entry of route.nav?.entries ?? []) {
    for (const [name, value] of Object.entries(entry.params ?? {})) (values[name] ??= new Set()).add(value);
  }
  return values;
}

// Route patterns may contain :name segments, each matching exactly one
// non-empty path segment; matched values arrive decoded as route params. The
// query string is folded in under its own names, so `?q=x` reaches a screen as
// {param.q}.
function matchRoute(pattern, path, allowed = {}) {
  const [spelled, queryString] = path.split("?");
  // The door takes one trailing slash (pronto's #routeRegexp).
  const segments = (address) => address.replace(/(?<=.)\/$/, "").split("/");
  const ps = segments(pattern);
  const xs = segments(spelled);
  if (ps.length !== xs.length && !(ps.length === xs.length + 1 && optionalSegment(ps[ps.length - 1]))) return null;
  const params = {};
  // The query is read FIRST so the pattern's own captures land over it: a
  // :param is part of the address and a query is what rode along beside it, so
  // /note/7?id=9 is note 7. Refusing the pair instead would let any pasted URL
  // take the screen down, which is not a visitor's to do.
  if (queryString) {
    for (const [k, v] of new URLSearchParams(queryString)) params[k] = v;
  }
  for (let i = 0; i < ps.length; i++) {
    // Only the last segment may be optional: what followed one could not be
    // told from it, and the door (pronto's #addresses) expands only that one.
    if (optionalSegment(ps[i]) && i === ps.length - 1) {
      const name = ps[i].slice(1, -1);
      const value = xs[i] ? decodeURIComponent(xs[i]) : "";
      if (value !== "" && !allowed[name]?.has(value)) return null;
      params[name] = value;
    } else if (ps[i].startsWith(":") && xs[i]) params[ps[i].slice(1)] = decodeURIComponent(xs[i]);
    else if (ps[i] !== xs[i]) return null;
  }
  return params;
}

/** An address without the path the app is mounted under, where it is mounted
 * under one (cfg.prefix): a project site serves it at /<repo>/, and the routes
 * are written from the root. routeHref puts the prefix back. */
function unprefixed(cfg, pathname) {
  const prefix = cfg.prefix ?? "";
  if (prefix === "" || pathname === prefix) return prefix === "" ? pathname : "/";
  return pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : pathname;
}

export function acceptedLanguages(header = '') {
  return header.split(',')
    .map(value => { const [tag, q = 'q=1'] = value.trim().split(';'); return { tag: tag.trim(), q: Number(q.trim().replace(/^q\s*=\s*/, '')) }; })
    .filter(({ tag, q }) => tag && Number.isFinite(q) && q > 0 && q <= 1)
    .sort((a, b) => b.q - a.q).map(({ tag }) => tag);
}

/** The language an address is in, and what is left of it once a locale prefix
 * is taken off. Separate from routeAt because the chrome is drawn before any
 * route is mounted — the gate, the strip — and has to ask the same resolution
 * order: a second order is how an address and a screen come to disagree. */
export function localeAt(cfg, pathname, search, preferred) {
  // Segment -> tag, so the first segment is asked of a map rather than guessed
  // from the shape of the word: anything the app does not declare is already a
  // slug of the default language.
  const byPath = localeByPath(cfg.i18n);
  const [, first, ...rest] = unprefixed(cfg, pathname).split("/");
  const prefixed = Object.hasOwn(byPath, first);
  const path = prefixed ? byPath[first] : undefined;
  const query = new URLSearchParams(search).get("lang") ?? undefined;
  return {
    rel: prefixed ? `/${rest.join("/")}` : unprefixed(cfg, pathname),
    path,
    query,
    // One resolver, so a row and an address cannot disagree about the language
    // a screen is in. navigator.languages is the browser's Accept-Language,
    // and loses to anything the reader was handed.
    locale: resolveLocale(cfg.i18n, { path, query, preferred }),
    // The language the ADDRESS is written in, which only the prefix decides:
    // /regras is Portuguese whatever ?lang= asks for, and the ask is honoured
    // by redirecting to /es/reglas rather than by matching it here.
    written: path ?? cfg.i18n?.default,
  };
}

/** What an address says, or null where it names no screen. The locale is part
 * of the answer: the first render is then correct rather than corrected, and
 * the screen never discovers its own language. `preferred` is the browser's
 * Accept-Language, passed in so this function decides nothing from ambient
 * state and can be asked about an address the terminal is not at. */
export function routeAt(cfg, pathname, search, preferred) {
  const { rel, path, query, locale, written } = localeAt(cfg, pathname, search, preferred);
  for (const r of cfg.routes) {
    const params = matchRoute(routePattern(r, written), rel + search, entryValues(r));
    if (params === null) continue;
    if (r[homeSource]) {
      const name = optionalParam(r[homeSource], written);
      if (name) params[name] = "";
    }
    // `lang` is the wire's name for a locale and dies at this boundary;
    // `locale` is the model's. It is set only where the ADDRESS decided — a
    // prefix, or a ?lang= naming a locale the app declares — which is what
    // leaves a row free to decide on a plain route, and what keeps an app
    // declaring no locales at all from carrying the key.
    delete params.lang;
    if (path !== undefined || (query !== undefined && locale === query)) params.locale = locale;
    return { route: r, params, locale, written };
  }
  return null;
}

function optionalParam(route, locale) {
  const last = routePattern(route, locale)?.split("/").at(-1);
  return last && optionalSegment(last) ? last.slice(1, -1) : undefined;
}

/** The route table as one entry serves it, where that entry names its own home
 * screen: one config can back several entries (a host each, say), and each
 * entry's `/` is its own. The home screen gains a route at `/` ahead of every
 * other, so `/` renders it and a link to it is `/`; its own route stays, so an
 * address already handed out still arrives. A route whose pattern was `/` is
 * shadowed there, so it leaves the strip rather than link to the home. Done to
 * the table once, at load, so the router, the links, the strip and the preloads
 * read one answer. No home leaves the table as it is. */
export function withHome(cfg, home) {
  if (home === undefined || home === null || home === "") return cfg;
  const route = cfg.routes?.find((r) => r.screen === home);
  if (route === undefined) throw new ProgramError(`home names "${home}", which is no route of this app`);
  if (requiredParams(route.path).length > 0) {
    throw new ProgramError(`home names "${home}", whose route takes params and so has no address of its own`);
  }
  const root = { ...route, path: "/", [homeSource]: route };
  if (route.paths !== undefined) root.paths = Object.fromEntries(Object.keys(route.paths).map((locale) => [locale, "/"]));
  const atRoot = (r) => (r.paths ? Object.values(r.paths) : [r.path]).every(pattern => pattern === "/");
  const offStrip = (r) => ({ ...r, nav: { ...r.nav, strip: false } });
  return {
    ...cfg,
    routes: [root, ...cfg.routes.map((r) => (r === route || atRoot(r) ? offStrip(r) : r))],
  };
}

export function entryHome(cfg) {
  return cfg.routes?.[0]?.[homeSource]?.screen;
}

export function entryConfig(cfg, document, home) {
  const declared = document.documentElement.getAttribute("data-home");
  if (declared !== null && home != null && declared !== home) {
    throw new ProgramError(`entry declares home "${declared}", but boot requested "${home}"`);
  }
  return withHome(cfg, declared ?? home);
}

export const COALESCE_CONTROLS = new Set(["select", "order", "limit", "offset"]);
const COALESCE_AGGREGATE = /\b(?:count|sum|avg|max|min)\(\)/;
const PROGRESSIVE_READ_PREFIX = "<!--pronto-read:";
const PROGRESSIVE_READ_SUFFIX = "-->";

export function progressiveReadsComment(reads) {
  if (reads.size === 0) return "";
  const json = JSON.stringify(Object.fromEntries(reads))
    .replace(/--/g, "\\u002d\\u002d")
    .replace(/>/g, "\\u003e");
  return `${PROGRESSIVE_READ_PREFIX}${json}${PROGRESSIVE_READ_SUFFIX}`;
}

export function takeProgressiveReads(buf) {
  const reads = new Map();
  let cursor = 0;
  for (;;) {
    const start = buf.indexOf(PROGRESSIVE_READ_PREFIX, cursor);
    if (start < 0) break;
    const end = buf.indexOf(PROGRESSIVE_READ_SUFFIX, start + PROGRESSIVE_READ_PREFIX.length);
    if (end < 0) {
      return { reads, rest: buf.slice(start) };
    }
    const obj = JSON.parse(buf.slice(start + PROGRESSIVE_READ_PREFIX.length, end));
    for (const [k, v] of Object.entries(obj)) reads.set(k, v);
    cursor = end + PROGRESSIVE_READ_SUFFIX.length;
  }
  const tailStart = Math.max(cursor, buf.length - PROGRESSIVE_READ_PREFIX.length);
  return { reads, rest: buf.slice(tailStart) };
}

export function stripProgressiveReads(html) {
  return html.replace(/<!--pronto-read:[\s\S]*?-->/g, "");
}

const TXID = { name: "txid", type: "int64" };

/** The value order of one table's columns, for parseFilter and compareBy:
 * undefined for a column the schema does not type. The comparator is the
 * store's, bound to the carrier table the shell was served.
 *
 * @param {(field: object, a: unknown, b: unknown) => number | void} compare
 *
 * @returns {(col: string, a: unknown, b: unknown) => number | undefined}
 */
export function columnOrder(compare, fields = []) {
  const byName = new Map(fields.map((f) => [f.name, f]));
  byName.set(TXID.name, TXID);
  return (col, a, b) => {
    const field = byName.get(col);
    return field === undefined ? undefined : compare(field, a, b);
  };
}

/** @param {(col: string, a: unknown, b: unknown) => number | undefined} [compare] */
export function compareBy(order, compare = () => undefined) {
  const keys = (order ?? "").split(",").filter(Boolean).map((k) => {
    const [col, dir, mod] = k.split(".");
    const sign = dir === "desc" ? -1 : 1;
    const nullSign = mod === "nullsfirst" ? -1 : mod === "nullslast" ? 1 : sign;
    return { col, sign, nullSign };
  });
  return (a, b) => {
    for (const { col, sign, nullSign } of keys) {
      const x = a[col];
      const y = b[col];
      if (x == null && y == null) continue;
      if (x == null) return nullSign;
      if (y == null) return -nullSign;
      const typed = compare(col, x, y);
      if (typed !== undefined) {
        if (typed !== 0) return typed * sign;
        continue;
      }
      if (x < y) return -sign;
      if (x > y) return sign;
    }
    return 0;
  };
}

export function preservesRows(select) {
  const tree = parseEmbeds(select ?? "*");
  if (tree === null || tree.cols.some((c) => COALESCE_AGGREGATE.test(c))) return false;
  const walk = (embeds) =>
    embeds.every((e) =>
      !e.hints.includes("inner") && !e.cols.some((c) => COALESCE_AGGREGATE.test(c)) &&
      walk(e.embeds)
    );
  return walk(tree.embeds);
}

function membershipValues(v) {
  if (!v.startsWith("in.(") || !v.endsWith(")")) return null;
  const inner = v.slice(4, -1);
  if (inner === "") return null;
  const items = [];
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === '"') {
      let val = "";
      i++;
      while (i < inner.length && inner[i] !== '"') {
        if (inner[i] === "\\" && i + 1 < inner.length) i++;
        val += inner[i++];
      }
      if (inner[i] !== '"') return null;
      i++;
      if (i < inner.length && inner[i] !== ",") return null;
      if (inner[i] === ",") i++;
      items.push(val);
    } else {
      const next = inner.indexOf(",", i);
      const token = next < 0 ? inner.slice(i) : inner.slice(i, next);
      if (token === "" || /[()"\\]/.test(token)) return null;
      items.push(token);
      i = next < 0 ? inner.length : next + 1;
    }
  }
  return items.length === 0 || inner.endsWith(",") ? null : items;
}

export function normalizeFilterValue(v) {
  const items = membershipValues(v);
  return items !== null && new Set(items).size === 1 ? `eq.${items[0]}` : v;
}

function limitCapKey(url) {
  const offsetRaw = url.searchParams.get("offset");
  if (offsetRaw !== null && offsetRaw !== "0") return null;
  if ([...COALESCE_CONTROLS].some((k) => url.searchParams.getAll(k).length > 1)) return null;
  const limitRaw = url.searchParams.get("limit");
  if (limitRaw !== null && (!/^\d+$/.test(limitRaw) || Number(limitRaw) <= 0)) return null;
  const limit = limitRaw === null ? Infinity : Number(limitRaw);
  const selectRaw = url.searchParams.get("select");
  if (!preservesRows(selectRaw ?? "*")) return null;
  const filters = [];
  for (const [k, rawV] of url.searchParams) {
    if (COALESCE_CONTROLS.has(k)) continue;
    filters.push([k, normalizeFilterValue(rawV)]);
  }
  filters.sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  const sig = JSON.stringify([url.pathname, selectRaw, url.searchParams.get("order"), filters]);
  return { sig, limit };
}

const canonicalUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Normalize before duplicate checks and outbox delivery so every retry names
// the same row, including when PostgreSQL would have supplied a default.
export function uuidCreateRow(fields, key, row, mint) {
  if (fields?.find(f => f.name === key)?.type !== "uuid") return row;
  const value = row[key];
  if (value == null) return { ...row, [key]: mint() };
  if (typeof value !== "string" || !canonicalUuid.test(value.toLowerCase())) {
    throw new ProgramError(`invalid UUID for ${key}`);
  }
  return value === value.toLowerCase() ? row : { ...row, [key]: value.toLowerCase() };
}

export function canCoalesceSchemaEq(schema, carriers) {
  return (table, col, val) => {
    const fields = schema?.[table]?.fields;
    if (!fields) return false;
    const field = fields.find((f) => f.name === col);
    if (!field || carriers?.aliases?.[field.type] !== undefined) return false;
    if (field.type === "text" || field.type === "string") return true;
    if (field.type === "uuid") return canonicalUuid.test(val);
    return false;
  };
}

function coalesceCandidate(url, canCoalesceEq) {
  if (url.searchParams.has("offset") || url.searchParams.has("limit")) return null;
  const selectRaw = url.searchParams.get("select");
  if (!preservesRows(selectRaw ?? "*")) return null;
  const tree = parseEmbeds(selectRaw ?? "*");
  if (tree === null || !tree.cols.includes("*")) return null;
  if (tree.cols.some((c) => c.includes(":")) || tree.embeds.some((e) => e.spread)) return null;
  const shadowed = new Set(tree.embeds.map((e) => e.alias));
  const table = url.pathname.startsWith("/crud/") ? url.pathname.slice(6) : url.pathname.slice(1);
  const fixed = [];
  const eqs = [];
  const seen = new Set();
  for (const [k, rawV] of url.searchParams) {
    if (COALESCE_CONTROLS.has(k)) continue;
    if (k.includes(".") || seen.has(k)) return null;
    seen.add(k);
    const v = normalizeFilterValue(rawV);
    if (v.startsWith("eq.") && !shadowed.has(k)) {
      const val = v.slice(3);
      if (val !== "" && !/[\r\n\0]/.test(val) && !/^0\d+$/.test(val) && (canCoalesceEq === undefined || canCoalesceEq(table, k, val))) {
        eqs.push([k, val]);
        continue;
      }
    }
    fixed.push([k, v]);
  }
  if (eqs.length === 0) return null;
  fixed.sort(([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv));
  eqs.sort(([a], [b]) => a.localeCompare(b));
  const eqCols = eqs.map(([k]) => k);
  const eqVals = eqs.map(([, v]) => v);
  const orders = url.searchParams.getAll("order");
  const sig = JSON.stringify([url.pathname, selectRaw, orders, fixed, eqCols]);
  return { sig, eqCols, eqVals, key: eqVals.join("\u0000") };
}

// Per-item nested regions queued in the same microtask ask `/crud` for one key
// each; coalescing them into one `in.(...)` or widest-limit read keeps a
// list's child wave to one query per table while answering each caller's own
// slice and order.
export function coalesceReads(readRows, canCoalesceEq) {
  let queue = [];
  let scheduled = false;
  const resolveGroup = (group, rows) => {
    for (const caller of group.callers) caller.resolve([...rows]);
    for (const { group: narrow, limit } of group.narrower ?? []) {
      const sliced = Number.isFinite(limit) ? rows.slice(0, limit) : rows;
      for (const caller of narrow.callers) caller.resolve([...sliced]);
    }
  };
  const rejectGroup = (group, err) => {
    for (const caller of group.callers) caller.reject(err);
    for (const { group: narrow } of group.narrower ?? []) {
      for (const caller of narrow.callers) caller.reject(err);
    }
  };
  const flush = () => {
    const batch = queue;
    queue = [];
    scheduled = false;
    const byHref = new Map();
    for (const item of batch) {
      let group = byHref.get(item.url.href);
      if (group === undefined) {
        group = {
          raw: item.raw,
          url: item.url,
          callers: [],
          narrower: [],
          candidate: coalesceCandidate(item.url, canCoalesceEq),
          cap: limitCapKey(item.url),
        };
        byHref.set(item.url.href, group);
      }
      group.callers.push(item);
    }
    const byCap = new Map();
    for (const group of byHref.values()) {
      if (group.cap === null) continue;
      const list = byCap.get(group.cap.sig) ?? [];
      list.push(group);
      byCap.set(group.cap.sig, list);
    }
    const capWidest = new Map();
    for (const [sig, list] of byCap.entries()) {
      list.sort((a, b) => (b.cap.limit === a.cap.limit ? 0 : b.cap.limit > a.cap.limit ? 1 : -1));
      const widest = list[0];
      for (let i = 1; i < list.length; i++) {
        widest.narrower.push({ group: list[i], limit: list[i].cap.limit });
      }
      capWidest.set(sig, widest);
    }
    const activeGroups = [];
    for (const group of byHref.values()) {
      if (group.cap === null) {
        activeGroups.push(group);
        continue;
      }
      const widest = capWidest.get(group.cap.sig);
      if (widest !== undefined) {
        capWidest.delete(group.cap.sig);
        activeGroups.push(widest);
      }
    }
    const buckets = new Map();
    const singles = [];
    for (const group of activeGroups) {
      const c = group.candidate;
      if (c === null) {
        singles.push(group);
        continue;
      }
      let bucket = buckets.get(c.sig);
      if (bucket === undefined) {
        bucket = { eqCols: c.eqCols, groups: [] };
        buckets.set(c.sig, bucket);
      }
      bucket.groups.push({ group, eqVals: c.eqVals, key: c.key });
    }
    for (const bucket of buckets.values()) {
      if (bucket.groups.length < 2) {
        singles.push(bucket.groups[0].group);
        continue;
      }
      const { eqCols, groups } = bucket;
      const colSets = eqCols.map((_, idx) => new Set(groups.map((g) => g.eqVals[idx])));
      const byCol = new Map(eqCols.map((col, idx) => [col, colSets[idx]]));
      const first = groups[0].group;
      const batchUrl = new URL(first.url.href);
      const nextParams = new URLSearchParams();
      for (const [k, v] of first.url.searchParams) {
        const set = byCol.get(k);
        if (set !== undefined && set.size > 1) {
          const list = [...set].map((val) => `"${val.replace(/[\\"]/g, "\\$&")}"`).join(",");
          nextParams.append(k, `in.(${list})`);
        } else {
          nextParams.append(k, v);
        }
      }
      batchUrl.search = nextParams.toString();
      const target = typeof first.raw === "string" && first.raw.startsWith("/")
        ? batchUrl.pathname + batchUrl.search
        : first.raw instanceof URL ? batchUrl : batchUrl.href;
      Promise.resolve(target).then(readRows).then((rows) => {
        const partitioned = new Map(groups.map(({ key }) => [key, []]));
        for (const row of rows) {
          let rowKey = "";
          let valid = true;
          for (let i = 0; i < eqCols.length; i++) {
            const v = row?.[eqCols[i]];
            if (v === null || v === undefined) {
              valid = false;
              break;
            }
            const s = String(v);
            if (!colSets[i].has(s)) {
              valid = false;
              break;
            }
            rowKey += (i === 0 ? "" : "\u0000") + s;
          }
          if (!valid) {
            throw new Error(`coalesced read on ${batchUrl.pathname} returned a row whose (${eqCols.join(",")}) value did not match any requested eq filter`);
          }
          const dest = partitioned.get(rowKey);
          if (dest !== undefined) dest.push(row);
        }
        for (const { group, key } of groups) {
          const matched = partitioned.get(key) ?? [];
          resolveGroup(group, matched);
        }
      }).catch((err) => {
        for (const { group } of groups) {
          rejectGroup(group, err);
        }
      });
    }
    for (const group of singles) {
      Promise.resolve(group.raw).then(readRows).then((rows) => {
        resolveGroup(group, rows);
      }, (err) => {
        rejectGroup(group, err);
      });
    }
  };
  return (raw) =>
    new Promise((resolve, reject) => {
      const url = raw instanceof URL ? raw : new URL(String(raw), "https://read.invalid");
      queue.push({ raw, url, resolve, reject });
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
      }
    });
}

/** Missing outputs remain unknown; an empty declaration promises no writes. */
export function parseMutationWrites(value) {
  if (value === null || value === undefined) return null;
  if (value.trim() === "") return [];
  const names = value.split(",").map((name) => name.trim());
  if (names.some((name) => !/^[a-z_][a-z0-9_]*$/.test(name)) || new Set(names).size !== names.length) {
    throw new ProgramError("data-mutation-writes must name distinct tables");
  }
  return names;
}

/** Validate the whole result before applying any part of an automatic fold. */
export function assertMutationWrites(result, outputs, ownTable) {
  if (outputs === null) return;
  if (result?.then || result?.effects?.length) {
    throw new ProgramError("a declared mutation fold must return updates without effects or continuations");
  }
  for (const update of result?.updates ?? []) {
    const table = update.entity ?? ownTable;
    if (!outputs.includes(table)) throw new ProgramError(`mutation fold writes undeclared table: ${table}`);
  }
}
