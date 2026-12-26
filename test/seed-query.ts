import { parseEmbeds, parseFilter, parseLimit, PLACEHOLDER } from "../interpreter/fragment.js";
import type { Cluster, Row } from "./screen-harness.ts";

type Embed = { alias: string; rel: string; hints: string[]; spread: boolean; cols: string[]; embeds: Embed[] };
type Select = { cols: string[]; embeds: Embed[] };
type Query = { filter?: string; select?: string; order?: string | null };
type Predicate = (row: Row) => boolean;
type AggFn = "count" | "sum" | "avg" | "min" | "max";
type SelectCol =
  | { kind: "star" }
  | { kind: "col"; name: string }
  | { kind: "agg"; alias: string; fn: AggFn; col: string | null };
type OrderTerm = { col: string; sign: number; nulls?: string };

const AGG_FNS = new Set<AggFn>(["count", "sum", "avg", "min", "max"]);
const NUMERIC_SCHEMA_TYPES = new Set([
  "int", "int2", "int4", "int8", "int32", "int64", "integer", "smallint", "bigint",
  "numeric", "decimal", "real", "float", "float4", "float8", "double", "double precision",
  "number", "money",
]);
const UNORDERABLE_SCHEMA_TYPES = new Set(["boolean", "bool", "json", "jsonb"]);

function parseSelectCol(item: string): SelectCol | null {
  if (item === "*") return { kind: "star" };
  if (/^[a-z_][a-z0-9_]*$/i.test(item)) return { kind: "col", name: item };
  const bareCount = /^(?:([a-z_][a-z0-9_]*):)?count\(\)$/i.exec(item);
  if (bareCount !== null) return { kind: "agg", alias: bareCount[1] ?? "count", fn: "count", col: null };
  const colAgg = /^(?:([a-z_][a-z0-9_]*):)?([a-z_][a-z0-9_]*)\.(count|sum|avg|min|max)\(\)$/i.exec(item);
  if (colAgg === null) return null;
  const fn = colAgg[3].toLowerCase() as AggFn;
  if (!AGG_FNS.has(fn)) return null;
  return { kind: "agg", alias: colAgg[1] ?? fn, fn, col: colAgg[2] };
}

function compareValues(x: unknown, y: unknown, { sign, nulls }: OrderTerm): number {
  if (x == null && y == null) return 0;
  const missing = nulls === "nullsfirst" ? -1 : nulls === "nullslast" ? 1 : sign;
  if (x == null) return missing;
  if (y == null) return -missing;
  if ((x as never) < (y as never)) return -sign;
  if ((x as never) > (y as never)) return sign;
  return 0;
}

/** The tables a seed read's embeds depend on, covering both `cluster.relations` and `cluster.schema`. */
export function seedEmbedDeps(select: string | undefined, table: string, cluster: Cluster): string[] {
  const tree = parseEmbeds(select) as Select | null;
  if (tree === null) throw new Error(`select outside the grammar: ${select}`);
  const out = new Set<string>();
  const walk = (parent: string, embeds: Embed[]) => {
    for (const e of embeds) {
      const target =
        cluster.relations?.[parent]?.[e.rel]?.target ??
        cluster.schema?.[parent]?.fields.find((f) => f.name === e.rel)?.ref ??
        e.rel;
      out.add(target);
      walk(target, e.embeds);
    }
  };
  walk(table, tree.embeds);
  return [...out];
}

/** Parameter planning needs a filter's values even when the authored read
 * omits them. Only its candidate projection adds those fields; its joins and
 * the mounted read's projection stay as declared. */
export function selectWithFields(select: string | undefined, columns: string[]): string {
  const tree = parseEmbeds(select) as Select | null;
  if (tree === null) throw new Error(`select outside the grammar: ${select}`);
  if (select === undefined) tree.cols.push("*");
  for (const column of columns) {
    const steps = column.split(".");
    const leaf = steps.pop()!;
    let node: Select = tree;
    for (const alias of steps) {
      const embedded = node.embeds.find((e) => e.alias === alias);
      if (embedded === undefined) throw new Error(`filter relationship "${column}" is not selected`);
      node = embedded;
    }
    if (!node.cols.includes("*") && !node.cols.includes(leaf)) node.cols.push(leaf);
  }
  const serialize = (node: Select): string => [
    ...node.cols,
    ...node.embeds.map((e) => `${e.spread ? "..." : e.alias === e.rel ? "" : `${e.alias}:`}${e.rel}${e.hints.map((h) => `!${h}`).join("")}(${serialize(e)})`),
  ].join(",");
  return serialize(tree);
}

const CONDITION = /([a-z_][a-z0-9_]*)\.(not\.)?(?:(in\.\((?:"(?:[^"\\]|\\.)*"|[^"()])*\))|((?!in\.)[a-z]+\.)(?:"((?:[^"\\]|\\.)*)"|([^",)][^,)]*)?))/iy;
const GROUP = /(not\.)?(and|or)\(/y;
const BOUND_CONDITION = new RegExp(PLACEHOLDER.source, "y");

/** A PostgREST logic tree, `or(a.eq.1,not.and(b.gt.2,c.is.null))`, as a row
 * predicate and the columns it reads; null outside the grammar. The browser
 * never evaluates one: parseFilterSpec refuses it, which sends the read to the
 * server. A comparison with null is unknown as in SQL, so `not` cannot turn a
 * missing value into a match; a condition still to be bound, `and=({conds})`,
 * is unknown too. `encoded` is the clause as the query string carries it, where a
 * bound value is encoded, so its braces are text and not a placeholder. */
function parseLogicTree(encoded: string): { cols: string[]; pred: Predicate } | null {
  type Truth = boolean | null;
  type Node = (row: Row) => Truth;
  const cols: string[] = [];
  const unbound = PLACEHOLDER.test(encoded);
  const text = decodeURIComponent(encoded.replaceAll("+", " "));
  let at = 0;
  const take = (re: RegExp) => {
    re.lastIndex = at;
    const m = re.exec(text);
    if (m !== null) at = re.lastIndex;
    return m;
  };
  const negated = (not: string | undefined, node: Node): Node => not === undefined ? node : (row) => {
    const v = node(row);
    return v === null ? null : !v;
  };
  const group = (open: RegExpExecArray): Node | null => {
    const nodes: Node[] = [];
    for (let next = ","; next !== ")"; next = text[at++]) {
      const node = next === "," ? tree() : null;
      if (node === null) return null;
      nodes.push(node);
    }
    const settles = open[2] === "or";
    return negated(open[1], (row) => {
      const values = nodes.map((n) => n(row));
      return values.includes(settles) ? settles : values.includes(null) ? null : !settles;
    });
  };
  const condition = (): Node | null => {
    if (unbound && take(BOUND_CONDITION) !== null) return () => null;
    const m = take(CONDITION);
    if (m === null) return null;
    const [, col, not, membership, op, quoted, plain] = m;
    const expr = membership ?? op + (quoted?.replace(/\\(.)/g, "$1") ?? plain ?? "");
    const preds = parseFilter(`${col}=${encodeURIComponent(expr)}`) as Predicate[] | null;
    if (preds === null) return null;
    cols.push(col);
    return negated(not, (row) => op !== "is." && row[col] == null ? null : preds.every((p) => p(row)));
  };
  const tree = (): Node | null => {
    const open = take(GROUP);
    return open === null ? condition() : group(open);
  };
  const open = take(GROUP);
  const root = open && group(open);
  return root === null || at !== text.length ? null : { cols, pred: (row) => root(row) === true };
}

/** The seed answers the server's declared to-one joins and aggregate selects.
 * A query this model cannot resolve fails before looking at rows, including an
 * empty seed. */
export function seedQuery(
  tables: Record<string, Row[]>,
  cluster: Cluster,
  table: string,
  query: Query = {},
  visible: (table: string, row: Row) => boolean = () => true,
): Row[] {
  const of = (name: string) => {
    if (tables[name] === undefined) throw new Error(`no table "${name}" in this store`);
    return tables[name];
  };
  const column = (name: string, col: string) => {
    if (!/^[a-z_][a-z0-9_]*$/i.test(col)) throw new Error(`column outside the grammar for ${name}: ${col}`);
    const fields = cluster.schema?.[name]?.fields;
    const known = fields === undefined
      ? col === (cluster.keys?.[name] ?? "id") || of(name).some((r) => Object.hasOwn(r, col))
      : fields.some((f) => f.name === col);
    if (!known) throw new Error(`unknown column ${name}.${col}`);
  };
  const parsed = parseEmbeds(query.select) as Select | null;
  if (parsed === null) throw new Error(`select outside the grammar for ${table}: ${query.select}`);

  const filters = new Map<string, Predicate[]>();
  const filterCols: { path: string; leaf: string }[] = [];
  for (const clause of (query.filter ? query.filter.split("&") : [])) {
    const match = /^([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*)=(.+)$/i.exec(clause);
    if (match === null) throw new Error(`filter outside the grammar for ${table}: ${query.filter}`);
    const path = match[1].split(".");
    const leaf = path.pop()!;
    if (path.length === 0 && (leaf === "limit" || leaf === "offset")) {
      if (!/^\d+$/.test(match[2])) throw new Error(`filter outside the grammar for ${table}: ${query.filter}`);
      continue;
    }
    let cols = [leaf];
    let preds: Predicate[] | null;
    if (leaf === "and" || leaf === "or") {
      const not = path.at(-1) === "not" ? `${path.pop()}.` : "";
      const tree = parseLogicTree(`${not}${leaf}${match[2]}`);
      cols = tree?.cols ?? [];
      preds = tree && [tree.pred];
    } else {
      preds = parseFilter(`${leaf}=${match[2]}`) as Predicate[] | null;
    }
    if (preds === null) throw new Error(`filter outside the grammar for ${table}: ${query.filter}`);
    const key = path.join(".");
    filterCols.push(...cols.map((col) => ({ path: key, leaf: col })));
    filters.set(key, [...(filters.get(key) ?? []), ...preds]);
  }

  const orderTerms = (query.order ?? "").split(",").filter(Boolean).map((term): OrderTerm => {
    const match = /^([a-z_][a-z0-9_]*)(?:\.(asc|desc))?(?:\.(nullsfirst|nullslast))?$/i.exec(term);
    if (match === null) throw new Error(`order outside the grammar for ${table}: ${query.order}`);
    return { col: match[1], sign: match[2] === "desc" ? -1 : 1, nulls: match[3] };
  });

  const offset = Number(/(?:^|&)offset=(\d+)(?:&|$)/.exec(query.filter ?? "")?.[1] ?? 0);
  const limit = parseLimit(query.filter);

  const rootParsedCols = parsed.cols.map((raw) => {
    const col = parseSelectCol(raw);
    if (col === null) throw new Error(`select outside the grammar for ${table}: ${query.select}`);
    return col;
  });
  const aggCols = rootParsedCols.filter((c): c is Extract<SelectCol, { kind: "agg" }> => c.kind === "agg");
  if (aggCols.length > 0) {
    if (parsed.embeds.length > 0 || rootParsedCols.some((c) => c.kind === "star")) {
      throw new Error(`select outside the grammar for ${table}: ${query.select}`);
    }
    of(table);
    const plainCols = rootParsedCols
      .filter((c): c is Extract<SelectCol, { kind: "col" }> => c.kind === "col")
      .map((c) => c.name);
    const seenKeys = new Set<string>();
    const plainSet = new Set(plainCols);
    for (const c of plainCols) {
      if (seenKeys.has(c)) throw new Error(`duplicate select alias ${table}.${c}`);
      seenKeys.add(c);
      column(table, c);
    }
    const fieldTypes = new Map((cluster.schema?.[table]?.fields ?? []).map((f) => [f.name, f.type.toLowerCase().trim()]));
    for (const a of aggCols) {
      if (seenKeys.has(a.alias)) throw new Error(`duplicate select alias ${table}.${a.alias}`);
      seenKeys.add(a.alias);
      if (a.col !== null) {
        column(table, a.col);
        const ftype = fieldTypes.get(a.col);
        if (ftype !== undefined && ftype !== "unknown") {
          if ((a.fn === "sum" || a.fn === "avg") && !NUMERIC_SCHEMA_TYPES.has(ftype)) {
            throw new Error(`non-numeric column ${table}.${a.col} for ${a.fn}() (declared ${ftype})`);
          }
          if ((a.fn === "min" || a.fn === "max") && UNORDERABLE_SCHEMA_TYPES.has(ftype)) {
            throw new Error(`unorderable column ${table}.${a.col} for ${a.fn}() (declared ${ftype})`);
          }
        }
      }
    }
    for (const path of filters.keys()) {
      if (path !== "") throw new Error(`filter relationship "${path}" is not selected on ${table}`);
    }
    for (const { leaf } of filterCols) column(table, leaf);
    for (const term of orderTerms) {
      if (!plainSet.has(term.col)) throw new Error(`order outside aggregate query for ${table}: ${term.col}`);
    }

    const rootPreds = filters.get("") ?? [];
    const matched = of(table).filter((row) => visible(table, row) && rootPreds.every((p) => p(row)));
    const toFiniteNumber = (value: unknown, col: string): number => {
      if (typeof value === "number") {
        if (Number.isFinite(value)) return value;
      } else if (typeof value === "string" && value.trim() !== "") {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
      }
      throw new Error(`non-numeric value for aggregate on ${table}.${col}: ${JSON.stringify(value)}`);
    };
    const computeAgg = (agg: Extract<SelectCol, { kind: "agg" }>, groupRows: Row[]): unknown => {
      if (agg.fn === "count") {
        return agg.col === null ? groupRows.length : groupRows.filter((r) => r[agg.col!] != null).length;
      }
      const vals = groupRows.map((r) => r[agg.col!]).filter((v) => v != null);
      if (vals.length === 0) return null;
      if (agg.fn === "sum" || agg.fn === "avg") {
        let sum = 0;
        for (const v of vals) sum += toFiniteNumber(v, agg.col!);
        return agg.fn === "sum" ? sum : sum / vals.length;
      }
      const numericCol = NUMERIC_SCHEMA_TYPES.has(fieldTypes.get(agg.col!) ?? "");
      let best = vals[0];
      let bestNum = numericCol ? toFiniteNumber(best, agg.col!) : 0;
      for (let i = 1; i < vals.length; i++) {
        const v = vals[i];
        if (numericCol) {
          const num = toFiniteNumber(v, agg.col!);
          if (agg.fn === "min" ? num < bestNum : num > bestNum) {
            best = v;
            bestNum = num;
          }
        } else if (agg.fn === "min" ? (v as never) < (best as never) : (v as never) > (best as never)) {
          best = v;
        }
      }
      return best;
    };

    let outRows: Row[];
    if (plainCols.length === 0) {
      outRows = [Object.fromEntries(aggCols.map((a) => [a.alias, computeAgg(a, matched)]))];
    } else if (matched.length === 0) {
      outRows = [];
    } else {
      const groups = new Map<string, { keyRow: Row; rows: Row[] }>();
      for (const row of matched) {
        const groupKey = JSON.stringify(plainCols.map((c) => {
          const v = row[c];
          return v == null ? ["null", null] : [typeof v, v];
        }));
        let entry = groups.get(groupKey);
        if (entry === undefined) {
          entry = { keyRow: Object.fromEntries(plainCols.map((c) => [c, row[c] ?? null])), rows: [] };
          groups.set(groupKey, entry);
        }
        entry.rows.push(row);
      }
      outRows = [...groups.values()].map(({ keyRow, rows: gRows }) => ({
        ...keyRow,
        ...Object.fromEntries(aggCols.map((a) => [a.alias, computeAgg(a, gRows)])),
      }));
    }

    outRows.sort((a, b) => {
      for (const term of orderTerms) {
        const d = compareValues(a[term.col], b[term.col], term);
        if (d !== 0) return d;
      }
      return 0;
    });
    return outRows.slice(offset, limit === undefined ? undefined : offset + limit);
  }

  const used = new Set<string>();
  const compile = (name: string, tree: Select, path: string): ((row: Row) => Row | null) => {
    of(name);
    for (const rawCol of tree.cols) {
      const col = parseSelectCol(rawCol);
      if (col === null || col.kind === "agg") {
        throw new Error(`select outside the grammar for ${name}: ${query.select}`);
      }
      if (col.kind === "col") column(name, col.name);
    }
    for (const { path: fp, leaf } of filterCols) {
      if (fp === path) column(name, leaf);
    }
    used.add(path);
    const aliases = new Set<string>();
    const joins = tree.embeds.map((e) => {
      if (e.spread || e.hints.some((h) => h !== "inner") || e.hints.length > 1) {
        throw new Error(`select outside the grammar for ${name}: ${query.select}`);
      }
      if (aliases.has(e.alias)) throw new Error(`duplicate embed alias ${name}.${e.alias}`);
      aliases.add(e.alias);
      const declared = cluster.relations?.[name]?.[e.rel];
      let rel: { from: string; target: string; to: string };
      if (declared !== undefined) {
        rel = { from: declared.from, target: declared.target, to: declared.to ?? (cluster.keys?.[declared.target] ?? "id") };
      } else {
        const refs = (cluster.schema?.[name]?.fields ?? []).filter((f) => f.ref !== undefined);
        const candidates = refs.filter((f) => f.name === e.rel || f.ref === e.rel);
        if (candidates.length !== 1) throw new Error(`embed "${e.rel}" on ${name} has ${candidates.length} declared relationships`);
        const ref = candidates[0];
        rel = { from: ref.name, target: ref.ref!, to: cluster.keys?.[ref.ref!] ?? "id" };
      }
      column(name, rel.from);
      const project = compile(rel.target, e, path === "" ? e.alias : `${path}.${e.alias}`);
      column(rel.target, rel.to);
      return { e, rel, project };
    });
    return (row) => {
      if (!visible(name, row) || !(filters.get(path) ?? []).every((p) => p(row))) return null;
      const out = tree.cols.includes("*") || (path === "" && query.select === undefined)
        ? { ...row }
        : Object.fromEntries(tree.cols.map((c) => [c, row[c]]));
      for (const { e, rel, project } of joins) {
        const matches = row[rel.from] == null
          ? []
          : of(rel.target).filter((r) => visible(rel.target, r) && r[rel.to] != null && String(r[rel.to]) === String(row[rel.from]));
        if (matches.length > 1) {
          throw new Error(`to-one embed "${e.rel}" on ${name} matched ${matches.length} rows of ${rel.target}.${rel.to}=${row[rel.from]}`);
        }
        const joined = matches.length === 0 ? null : project(matches[0]);
        if (joined === null && e.hints.includes("inner")) return null;
        out[e.alias] = joined;
      }
      return out;
    };
  };
  const project = compile(table, parsed, "");
  for (const path of filters.keys()) {
    if (!used.has(path)) throw new Error(`filter relationship "${path}" is not selected on ${table}`);
  }
  for (const term of orderTerms) column(table, term.col);
  const rows = of(table).map((row) => ({ row, out: project(row) })).filter((r) => r.out !== null);
  rows.sort((a, b) => {
    for (const term of orderTerms) {
      const d = compareValues(a.row[term.col], b.row[term.col], term);
      if (d !== 0) return d;
    }
    return 0;
  });
  return rows.slice(offset, limit === undefined ? undefined : offset + limit).map(({ out }) => out!);
}
