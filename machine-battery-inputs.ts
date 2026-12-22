import fc from "npm:fast-check@4.11.0";
import { type EntityDef, type FieldBounds, type FieldDef, arbitraryField, arbitraryRow, arbitraryShape, boundsOf } from "./arbitrary.ts";
import type { CallSite } from "./check-battery.ts";
import { parseFilterSpec, SCROLL_EVENTS } from "./interpreter/fragment.js";

type Input = { state: unknown; event: unknown };
const coordinate = fc.integer({ min: 0, max: 1000 });
const pointer = fc.record({ pointerX: coordinate, pointerY: coordinate });
const scroll = fc.record({ scrollY: coordinate, scrollX: coordinate, atEnd: fc.boolean(), atStart: fc.boolean() });
const isScrollEvent = (type: string) => SCROLL_EVENTS.has(type);
const keys = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "Escape", " ", "Tab", "a"];

function records(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(records);
  if (value === null || typeof value !== "object") return [];
  return [value as Record<string, unknown>, ...Object.values(value).flatMap(records)];
}

function assertBounds(value: unknown, bounds: FieldBounds, path: string): void {
  const bad = () => { throw new Error(`${path}: value outside declared bounds`); };
  if (bounds.enumValues && !bounds.enumValues.includes(value as string)) bad();
  if (bounds.kind === "string" && typeof value !== "string") bad();
  if (bounds.kind === "boolean" && typeof value !== "boolean") bad();
  if (bounds.kind === "integer" && !Number.isSafeInteger(value)) bad();
  if (typeof value === "number" && (!Number.isFinite(value) || value < (bounds.intMin ?? -Infinity) || value > (bounds.intMax ?? Infinity))) bad();
  if (typeof value === "string" && (value.length < (bounds.sizeMin ?? 0) || value.length > (bounds.sizeMax ?? Infinity) || (bounds.regex && !new RegExp(bounds.regex).test(value)))) bad();
  if (bounds.kind === "array") {
    if (!Array.isArray(value) || value.length > (bounds.maxItems ?? Infinity)) bad();
    for (const [index, item] of (value as unknown[]).entries()) assertBounds(item, bounds.items ?? {}, `${path}[${index}]`);
  }
  if (bounds.kind === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) bad();
    if (bounds.fields) {
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length !== Object.keys(bounds.fields).length) bad();
      for (const [key, child] of Object.entries(bounds.fields)) {
        if (!Object.hasOwn(record, key)) bad();
        assertBounds(record[key], child, `${path}.${key}`);
      }
    }
  }
}

function assertField(value: unknown, field: FieldDef, path: string): void {
  const type = field.type;
  if (field.required === false && ((value === null && ["int", "int32", "int64"].includes(type ?? "")) || (value === "" && ["string", "text"].includes(type ?? "")))) return;
  const integer = type === "int" || type === "int32";
  if (integer ? !Number.isInteger(value) || Number(value) < -2147483648 || Number(value) > 2147483647
    : type === "double" ? typeof value !== "number" || !Number.isFinite(value)
    : type === "bool" ? typeof value !== "boolean"
    : type !== "json" && type !== "geojson" ? typeof value !== "string" : value === undefined) {
    throw new Error(`${path}: value outside declared ${type} domain`);
  }
  assertBounds(value, boundsOf(field), path);
}

function fixedFields(entity: EntityDef, site: CallSite) {
  for (const [index, seed] of (entity.seed ?? []).entries()) {
    for (const field of entity.fields ?? []) assertField(seed[field.name], field, `${entity.table}.seed[${index}].${field.name}`);
  }
  const clauses = parseFilterSpec(site.filter ?? "") ?? [];
  const equalities = clauses.filter((part: { op: string; value?: string }) => part.op === "eq" && !part.value?.includes("{"));
  const fixed = Object.fromEntries(equalities.map((part) => {
    const field = entity.fields?.find((field) => field.name === part.col);
    if (!field) throw new Error(`${entity.table}: equality filter names undeclared field ${part.col}`);
    const text = String(part.value);
    let value: unknown = text;
    if (field.type === "bool") {
      if (text !== "true" && text !== "false") throw new Error(`${part.col}: invalid boolean equality literal`);
      value = text === "true";
    } else if (["int", "int32", "double"].includes(field.type ?? "")) {
      if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(text)) throw new Error(`${part.col}: invalid numeric equality literal`);
      value = Number(text);
      if (String(value) !== text) throw new Error(`${part.col}: numeric equality literal does not match the canonical row value`);
    } else if (field.type !== "string" && field.type !== "text") {
      throw new Error(`${part.col}: unsupported ${field.type} equality literal in battery domain`);
    }
    assertField(value, field, `${entity.table}.${part.col} equality`);
    return [part.col, value];
  }));
  for (const part of equalities) {
    if (String(fixed[part.col]) !== part.value) throw new Error(`${part.col}: conflicting equality literals`);
  }
  return fixed;
}

function correlations(entity: EntityDef, row: Record<string, unknown>, fixed: Record<string, unknown>) {
  const streams = Object.values(row).map(value => records(value).flatMap(record => Object.values(record).filter((value): value is string => typeof value === "string")));
  const strings = [...new Set(Array.from({ length: Math.max(0, ...streams.map(values => values.length)) }, (_, index) => streams.flatMap(values => index < values.length ? [values[index]] : [])).flat())];
  const fields = (entity.fields ?? []).filter((field) => field.type === "string" && !(field.name in fixed) && Object.keys(boundsOf(field)).length === 0);
  const lists = (entity.fields ?? []).filter((field) => field.type === "json" && field.bounds?.kind === "array" && field.bounds.items?.kind === "string")
    .map((field) => ({ name: field.name, domain: arbitraryShape(field.bounds!) }));
  return strings.flatMap((value) => {
    const together = { ...row, ...Object.fromEntries(fields.map((field) => [field.name, value])) };
    const selections = Object.fromEntries(lists.filter(({ domain }) => domain.canShrinkWithoutContext([value])).map(({ name }) => [name, [value]]));
    return [together, ...(Object.keys(selections).length ? [{ ...together, ...selections }] : []), ...fields.map((field) => ({ ...row, [field.name]: value }))];
  });
}

function originsOf(site: CallSite, row: Record<string, unknown>) {
  return (site.origins ?? []).flatMap((template) => {
    if (!template.includes("{")) return [template];
    const names = [...template.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    return records(row).flatMap((record) => names.every((name) => typeof record[name] === "string" || typeof record[name] === "number")
      ? [template.replace(/\{([^}]+)\}/g, (_, name) => String(record[name]))] : []);
  });
}

// Correlations add witnesses inside the declared field domain; they do not
// assert that independently generated projections are reachable store states.
export function machineInputs(inputs: fc.Arbitrary<Input>, entity: EntityDef, site: CallSite): fc.Arbitrary<Input> {
  const fixed = fixedFields(entity, site);
  return inputs.chain(({ state, event }) => {
    const held = state as { items: Record<string, unknown>[] };
    const row = { ...held.items[0], ...fixed };
    const correlated = correlations(entity, row, fixed);
    const rowArb = correlated.length === 0 ? fc.constant(row) : fc.oneof(fc.constant(row), fc.constantFrom(...correlated));
    return rowArb.chain((current) => {
      const [type, selectedFrom] = (site.event ?? String((event as Record<string, unknown>).type)).split("@");
      const origins = originsOf(site, current);
      const from = selectedFrom === undefined ? origins.length ? fc.option(fc.constantFrom(...origins), { nil: undefined }) : fc.constant(undefined) : fc.constant(selectedFrom);
      const modifiers = fc.oneof({ weight: 8, arbitrary: fc.constant([false, false, false, false]) }, { weight: 2, arbitrary: fc.constant([true, false, false, false]) }, { weight: 1, arbitrary: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean()) });
      return fc.tuple(from, fc.constantFrom(...keys), modifiers, type.startsWith("pointer") ? pointer : isScrollEvent(type) ? scroll : fc.constant({})).map(([from, key, flags, point]) => ({
        state: { ...held, items: [current] },
        event: {
          ...(event as Record<string, unknown>), type, ...point, ...(from === undefined ? {} : { from }),
          ...(type.startsWith("key") ? { key, modified: flags.some(Boolean), shiftKey: flags[0], altKey: flags[1], ctrlKey: flags[2], metaKey: flags[3] } : {}),
        },
      }));
    });
  });
}

function keyGesture(key: string, shiftKey = false) {
  return { key, shiftKey, altKey: false, ctrlKey: false, metaKey: false, modified: shiftKey };
}

function* gestureWitnesses(type: string) {
  if (type.startsWith("pointer")) {
    for (const point of [0, 500, 1000]) yield { pointerX: point, pointerY: point };
  } else if (isScrollEvent(type)) {
    yield { scrollY: 0, scrollX: 0, atStart: true, atEnd: false };
    yield { scrollY: 500, scrollX: 0, atStart: false, atEnd: false };
    yield { scrollY: 1000, scrollX: 0, atStart: false, atEnd: true };
    yield { scrollY: 0, scrollX: 0, atStart: true, atEnd: true };
  } else if (type.startsWith("key")) {
    for (const key of keys) {
      for (const shiftKey of [false, true]) yield keyGesture(key, shiftKey);
    }
  } else yield {};
}

export function* machineWitnesses(entity: EntityDef, site: CallSite): Generator<Input> {
  const fixed = fixedFields(entity, site);
  const [type, selectedFrom] = (site.event ?? "mutation").split("@");
  const params = site.guards?.find(({ accepts }) => accepts)?.ref.params ?? site.params;
  const sequence = type === "keydown" && typeof params?.keys === "string" ? [...params.keys] : [];
  const prefix = entity.fields?.find(field => field.name === "prefix" && field.type === "string" && !(field.name in fixed));
  const key = sequence.pop();
  const typed = sequence.join("");
  const canType = key && prefix && arbitraryField(prefix, boundsOf(prefix)).canShrinkWithoutContext(typed);
  for (const seed of [...entity.seed ?? [], ...fc.sample(arbitraryRow(entity), { seed: 0, numRuns: 8 })]) {
    const row = { ...seed, ...fixed };
    for (const current of [row, ...correlations(entity, row, fixed)]) {
      const origins = selectedFrom !== undefined ? [selectedFrom] : originsOf(site, current);
      for (const from of [undefined, ...new Set(origins)]) {
        if (selectedFrom !== undefined && from === undefined) continue;
        const base = { type, ...(from === undefined ? {} : { from }) };
        if (type === "input" && typeof params?.value === "string") {
          yield { state: { items: [current] }, event: { ...base, value: params.value } };
        }
        // The final key of a typeahead sequence only selects its item after the preceding keys.
        if (key) {
          const item = canType ? { ...current, prefix: typed } : current;
          yield { state: { items: [item] }, event: { ...base, ...keyGesture(key) } };
        }
        for (const gesture of gestureWitnesses(type)) {
          yield { state: { items: [current] }, event: { ...base, ...gesture } };
        }
      }
    }
  }
}
