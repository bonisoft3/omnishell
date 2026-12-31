// omnishell markup check: every screen says something this grammar admits,
// about entities the program declares.
//
//   omnishell check markup <appDir>
//   omnishell check markup --self-test
//
// The rules are interpreter/lint.ts's, stated beside the vocabulary they judge
// because the plugin publishing a grammar publishes what a well-formed
// sentence in it is. This is that ownership exercised over one app: the
// screens declared by route files are read, every rule is applied to each, and
// the finding is the rule's own sentence.
//
// A rule needs more than the markup — which columns a table has, what
// witnesses a single row, which tier owns it, which values a column admits,
// which routes there are to link to — and the emitted shell.yaml carries all
// of it under `schema:` and `routes:`. Those keys are what make this rung
// standalone: the rules run here, against what the app emitted, so a terminal
// consumed on its own brings them along.
//
// The handler set is read from shell/handlers/ rather than from the routes,
// because a chart's reference is DERIVED into a route's file list: grading
// the references against that list would grade them against themselves. What
// the app ships is the answer, and a module declared and not shipped is
// check-handlers' finding.
//
// What this does NOT do is judge a VALUE. A rule here asks whether the markup
// could bind, write or admit something — never whether a row's contents
// satisfy the program's constraints, which is the store's rung.
//
// Findings print as {severity, path, message} JSON (SPEC.md lint format);
// exit 1 when any finding is reported.

import { DOMParser } from "npm:linkedom@0.18.15";
import { loadShell } from "./load-shell.ts";
import { parseMarkup } from "./interpreter/markup.js";
import {
  behaviorLint,
  type Entity,
  formatBindings,
  formatLint,
  hatchLint,
  type HatchSite,
  hatchSites,
  kindedRegions,
  kindLint,
  conversionLinkLint,
  linkLint,
  type LinkRoute,
  machineLint,
  copyLint,
  pasteLint,
  scrollLint,
  machineRegions,
  resolveMachineMarkup,
  machineWrites,
  comparisonBindings,
  parallelLint,
  scanScreen,
  slotRegions,
  templateArity,
  undeclaredSlot,
  unhandledRaises,
  type UnitPorts,
  unknownColumns,
  unwitnessedControls,
  unwitnessedSlot,
  type Write,
  writeLint,
} from "./interpreter/lint.ts";
import { nativeButtonCommand, resolveCommands } from "./interpreter/action-binding.js";
import { lintCommandMachine } from "./interpreter/command-lint.js";
import { parseFilterSpec } from "./interpreter/fragment.js";

type Finding = { severity: string; path: string; message: string };

/** Whether a run's findings fail the verb. Nothing this check reports is a
 * fact about the checker — a screen either says something the grammar admits
 * or does not — so every finding here is an error. The band is stated anyway,
 * because the verb gate is the loop's vocabulary and not this file's to
 * redefine. check-handlers bands the same way. */
export const fails = (findings: Finding[]) => findings.some((f) => f.severity !== "advisory");

const said = (err: unknown) => err instanceof Error ? err.message : String(err);

/** shell.yaml's `schema:`: the entity projection these rules judge against.
 * `enum` is the closed value set a column's constraint states — the program's
 * constraint language is the only thing that knows it, so it arrives derived
 * rather than parsed here. */
type SchemaField = {
  name: string;
  type: string;
  pk?: boolean;
  unique?: boolean;
  default?: string | number | boolean | null;
  defaulted?: boolean;
  enum?: string[];
  secret?: boolean;
  outputOnly?: boolean;
  immutable?: boolean;
};
type SchemaEntity = {
  durability: string;
  fields: SchemaField[];
  uniques?: { name: string; cols: string[]; where?: string }[];
};
type ComponentCommand = { name: string; target: string; completion?: { success: string; failure: string } };
type Shell = { blobs?: boolean; auth?: {entry?: {redirect?:string}}; conversions?: { links?: Record<string, string> }; cortex?: { actors?: Record<string, unknown> }; schema?: Record<string, SchemaEntity>; routes?: (LinkRoute & { hatches?: string[]; commands?: Record<string, {source: string; target: string; completion?: ComponentCommand["completion"]}>; files?: { html?: string } })[]; hostDom?: Record<string, { dom?: { effects?: { commands?: ComponentCommand[] } } }>; units?: Record<string, UnitPorts>; actors?: Record<string, import("./interpreter/lint.ts").ObservationBinding> };


/** The schema entry as the rules take it: they are written against a whole
 * entity, whose table is the key it is filed under. */
const entityOf = (table: string, e: SchemaEntity): Entity => ({
  table,
  durability: e.durability,
  fields: e.fields,
  uniques: e.uniques,
});

/** The values a column admits, or null where it admits an open set — read off
 * the emitted schema, which is where the program's constraint language put
 * them. */
const enumsOf = (e: SchemaEntity) => (col: string): string[] | null =>
  e.fields.find((f) => f.name === col)?.enum ?? null;

/**
 * One screen's findings, in the order the rules are stated: what a region
 * reads, what a slot binds, what a format resolves, what a template admits,
 * what a chart names and writes, where a caret may follow, what a control
 * reaches, and what a hatch is fed and may raise. `sites` collects the
 * screen's mounts for the app-wide rule over every unit's raises.
 *
 * A reader that refuses the markup outright — a data-machine off a region, a
 * data-filter anchored to no table — is itself a finding: every rule after it
 * would be judging a screen nobody could read.
 */
export function screenFindings(
  path: string,
  html: string,
  schema: Record<string, SchemaEntity>,
  available: Set<string>,
  routes: LinkRoute[],
  units: Record<string, UnitPorts> = {},
  sites: HatchSite[] = [],
  selectedHostDom: Set<string> = new Set(),
  actors: NonNullable<Shell["actors"]> = {},
  serverRoutes: ReadonlySet<string> = new Set(),
  commands: (ComponentCommand & { hatch: string })[] = [],
  screenCommandMaps: NonNullable<Shell["routes"]>[number]["commands"][] = [],
  serverPrefixes: readonly string[] = [],
): Finding[] {
  const out: Finding[] = [];
  const report = (message: string) => out.push({ severity: "error", path, message });
  // A table the markup reads and the schema does not declare: the emitted
  // pair disagrees, and every rule about that region would be judging it
  // against nothing. Said once per table however many rules ask — the screen
  // names a table the app does not have, which is one defect and not one per
  // question asked about it.
  const missing = new Set<string>();
  const declared = (table: string): SchemaEntity | undefined => {
    const e = schema[table];
    if (e === undefined && !missing.has(table)) {
      missing.add(table);
      report(`reads "${table}", which the emitted schema does not declare`);
    }
    return e;
  };
  /** A reader's own refusal, reported rather than thrown. */
  const read = <T>(f: () => T): T | undefined => {
    try {
      return f();
    } catch (err) {
      report(said(err));
      return undefined;
    }
  };

  const markup = read(() => parseMarkup(new DOMParser().parseFromString("<html></html>", "text/html"), html));
  let commandSources: Set<string> | undefined;
  for (const declarations of screenCommandMaps) {
    const sources = new Set<string>();
    if (markup && declarations) read(() => {
      const screen = markup.querySelector("section.screen");
      if (!screen) throw Error("Screen commands require a screen section");
      for (const {source, target, event, completion} of resolveCommands(screen, screen, declarations, nativeButtonCommand)) {
        lintCommandMachine(JSON.parse(target.getAttribute("data-machine")), event, completion);
        sources.add(source.id);
      }
    });
    commandSources = commandSources === undefined ? sources : new Set([...commandSources].filter(id => sources.has(id)));
  }
  if (markup && commands.length) {
    for (const { hatch, name, target, completion } of commands) {
      const machine = markup.getElementById(target)?.getAttribute("data-machine");
      try {
        if (!machine) throw new Error("target has no machine on this screen");
        lintCommandMachine(JSON.parse(machine), "command-" + name, completion);
      } catch (err) {
        report(`${hatch}.commands.${name} targeting #${target}: ${said(err)}`);
      }
    }
  }
  const scanned = read(() => scanScreen(html));
  for (const { table, filter } of scanned?.filters ?? []) {
    const e = declared(table);
    if (e === undefined) continue;
    const bad = unknownColumns(filter, e.fields.map((f) => f.name));
    if (bad.length > 0) report(`data-filter="${filter}" names ${bad.join(", ")} — not fields of "${table}"`);
  }

  for (const slot of read(() => slotRegions(html)) ?? []) {
    const e = declared(slot.table);
    if (e === undefined) continue;
    const why = unwitnessedSlot(slot.filter, entityOf(slot.table, e), slot.select);
    if (why !== null) {
      report(
        `slot region "${slot.table}" (filter ${JSON.stringify(slot.filter ?? "")}) may bind more than one row: ${why}`,
      );
    }
    const unsaid = undeclaredSlot(slot);
    if (unsaid !== null) {
      report(`slot region "${slot.table}" (filter ${JSON.stringify(slot.filter ?? "")}) ${unsaid}`);
    }
  }

  for (const b of read(() => formatBindings(html)) ?? []) {
    // Read straight off the schema rather than through declared(): a region's
    // table is a table this screen reads, so an undeclared one is already the
    // rules above's to report, and asking here would only move the sentence.
    const e = b.table === undefined ? undefined : schema[b.table];
    const why = formatLint(b, e === undefined ? undefined : entityOf(b.table as string, e));
    if (why !== null) report(why);
  }

  for (const kinded of read(() => kindedRegions(html)) ?? []) {
    const e = declared(kinded.table);
    if (e === undefined) continue;
    const why = kindLint(kinded.whens, entityOf(kinded.table, e), enumsOf(e), kinded.projects);
    if (why !== null) report(`region "${kinded.table}": ${why}`);
  }

  // Every region on the screen that writes the same table is judged together:
  // one region's spelling is only inconsistent against another's.
  const writes = new Map<string, Write[]>();
  const grouped = new Set<string>();
  for (const region of read(() => machineRegions(html)) ?? []) {
    // machineRegions refuses what is not JSON, so a chart reaching here parses.
    const chart = JSON.parse(region.machine);
    const why = machineLint(chart, available, { table: region.table, durabilityOf: (t) => schema[t]?.durability, actors, columnsOf: (t) => schema[t]?.fields.map((f) => f.name) });
    if (why !== null) report(`data-machine: ${why}`);
    for (const how of behaviorLint(chart, region.table, region.emptyRow, (t) => schema[t]?.fields)) report(`data-machine: ${how}`);
    writes.set(region.table, [...(writes.get(region.table) ?? []), ...machineWrites(chart, region.emptyRow)]);
    // The group's own rule, run once per group rather than once per chart.
    const group = region.parallel.join(" ");
    if (region.parallel.length > 1 && !grouped.has(group)) {
      grouped.add(group);
      const parallel = parallelLint(region.parallel.map((c) => JSON.parse(c)));
      if (parallel !== null) report(`region "${region.table}": ${parallel}`);
    }
  }
  for (const [table, cols] of writes) {
    const e = declared(table);
    if (e === undefined) continue;
    const why = writeLint(cols, entityOf(table, e));
    if (why !== null) report(`region "${table}": ${why}`);
  }

  // After the machine rules: a control's cover depends on what its region's
  // machine answers, and an unparseable machine is that pass's finding.
  for (const why of read(() => secretControls(html, schema)) ?? []) report(why);
  for (const why of read(() => behaviorControls(html, schema)) ?? []) report(why);
  for (const why of read(() => templateArity(html)) ?? []) report(why);
  for (const why of read(() => comparisonBindings(html)) ?? []) report(why);
  for (const why of read(() => unwitnessedControls(html, selectedHostDom, commandSources)) ?? []) report(why);
  for (const why of read(() => scrollLint(html)) ?? []) report(why);
  for (const why of read(() => copyLint(html)) ?? []) report(why);
  for (const why of read(() => pasteLint(html)) ?? []) report(why);
  for (const why of read(() => linkLint(html, routes, serverRoutes, serverPrefixes)) ?? []) report(why);
  const mounts = read(() => hatchSites(html)) ?? [];
  sites.push(...mounts);
  for (const why of hatchLint(mounts, units)) report(why);
  return out;
}

/** A form's control for a secret field (pronto's #Field.secret) is a password:
 * the browser's own word for a value it keeps no draft of, offers no history
 * for and shows no one, which the terminal clears once the submit settles and
 * seals before it leaves (screen.js). */
export function secretControls(html: string, schema: Record<string, SchemaEntity>): string[] {
  const doc = new DOMParser().parseFromString(`<html><body>${html}</body></html>`, "text/html");
  const out: string[] = [];
  for (const form of doc.querySelectorAll("form[data-entity]")) {
    const table = form.getAttribute("data-entity") as string;
    const secret = new Set((schema[table]?.fields ?? []).filter((f) => f.secret).map((f) => f.name));
    for (const control of form.querySelectorAll("[name]")) {
      const name = control.getAttribute("name") as string;
      if (!secret.has(name)) continue;
      const type = (control.getAttribute("type") ?? "").toLowerCase();
      if (control.tagName.toLowerCase() !== "input" || type !== "password") {
        out.push(`form "${table}": "${name}" is a secret field, so its control is <input type="password">, not <${control.tagName.toLowerCase()}${type ? ` type="${type}"` : ""}>`);
      }
    }
  }
  return out;
}

/** A form is a client's write, held to its fields' behaviour (pronto's
 * #Field.outputOnly and #Field.immutable, AIP-203's words): it carries no
 * control for an output-only field, which the server sets and clears of a
 * client's value, and an update form none for an immutable one, which is set
 * when its row is created and never changed. */
export function behaviorControls(html: string, schema: Record<string, SchemaEntity>): string[] {
  const doc = new DOMParser().parseFromString(`<html><body>${html}</body></html>`, "text/html");
  const out: string[] = [];
  for (const form of doc.querySelectorAll("form[data-entity]")) {
    const table = form.getAttribute("data-entity") as string;
    const update = form.getAttribute("data-action") === "update";
    const fields = schema[table]?.fields ?? [];
    for (const control of form.querySelectorAll("[name]")) {
      const name = control.getAttribute("name") as string;
      const field = fields.find((f) => f.name === name);
      if (field?.outputOnly) {
        out.push(`form "${table}": "${name}" is outputOnly, so no control writes it: the server sets it, and clears a value a client sends`);
      } else if (field?.immutable && update) {
        out.push(`form "${table}": "${name}" is immutable, so no update form writes it: it is set when its row is created and never changed`);
      }
    }
  }
  return out;
}

/** The rule the schema states about itself: a partial unique witnesses a
 * slot's cardinality through its predicate, so a predicate this grammar
 * cannot read witnesses nothing — and the slot rule above would report the
 * region instead of the declaration that disarmed it. */
export function schemaFindings(schema: Record<string, SchemaEntity>): Finding[] {
  const out: Finding[] = [];
  for (const [table, e] of Object.entries(schema)) {
    for (const u of e.uniques ?? []) {
      if (u.where !== undefined && parseFilterSpec(u.where) === null) {
        out.push({
          severity: "error",
          path: "shell/shell.json",
          message: `"${table}" uniques "${u.name}" where "${u.where}" is outside the translatable fragment subset`,
        });
      }
    }
  }
  return out;
}

/** The Jessie modules the app ships, by basename. An app shipping none is a
 * true answer: a screen whose regions are all bindings declares no module. */
async function shippedModules(appDir: URL): Promise<Set<string>> {
  const available = new Set<string>();
  try {
    for await (const f of Deno.readDir(new URL("shell/handlers/", appDir))) {
      if (f.isFile && f.name.endsWith(".js")) available.add(f.name.slice(0, -".js".length));
    }
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
  }
  return available;
}

export type Checked = { findings: Finding[]; checked: number };

async function serverHatchRoutes(appDir: URL): Promise<Set<string>> {
  const file = new URL(".pronto/edge-hatches.json", appDir);
  let manifest: string;
  try {
    manifest = await Deno.readTextFile(file);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return new Set();
    throw error;
  }
  const entries = JSON.parse(manifest);
  if (!Array.isArray(entries) || entries.some((hatch) => typeof hatch?.edge?.route !== "string")) {
    throw new Error(`Invalid edge hatch manifest: ${file.pathname}`);
  }
  return new Set(entries.map((hatch) => hatch.edge.route));
}

export async function checkApp(appDir: URL): Promise<Checked> {
  let shell: Shell;
  try {
    shell = await loadShell(appDir, { inlineSeed: false }) as Shell;
  } catch (err) {
    // The one file this check cannot do without. Unreadable or malformed, it
    // is a finding in the format the verb reads rather than a stack trace: a
    // run that cannot read the schema has graded nothing.
    return { findings: [{ severity: "error", path: ".pronto/shell/index.json", message: said(err) }], checked: 0 };
  }
  const schema = shell.schema;
  const routes = shell.routes;
  if (schema === undefined || routes === undefined) {
    // Emitted keys, so an absence is a file that is not a shell.yaml rather
    // than an app that declares no entities or goes nowhere — and every rule
    // below would pass over a screen it cannot judge.
    return {
      findings: [{
        severity: "error",
        path: "shell/shell.json",
        message: `no ${schema === undefined ? "schema" : "routes"}: in shell.json; run plugins/pronto/write.ts`,
      }],
      checked: 0,
    };
  }

  const [available, serverRoutes] = await Promise.all([shippedModules(appDir), serverHatchRoutes(appDir)]);
  if (shell.auth?.entry?.redirect) serverRoutes.add(shell.auth.entry.redirect);
  const serverPrefixes = shell.blobs === true ? ["/blobs/"] : [];
  const findings = schemaFindings(schema);
  const paths = new Map<string, string>();
  for (const route of routes) {
    if (!route.files?.html) throw new Error(`screen ${route.screen} declares no HTML file`);
    paths.set(route.screen, route.files.html);
  }

  const ownership: Record<string, NonNullable<Shell["hostDom"]>> = shell.hostDom?.native_components
    ? JSON.parse(await Deno.readTextFile(new URL("shell/hatches/native/ownership.json", appDir)))
    : {};
  const units = shell.units ?? {};
  const sites: HatchSite[] = [];
  const links = Object.keys(shell.conversions?.links ?? {});
  const linked = new Set<string>();
  for (const [name, path] of [...paths].sort(([a], [b]) => a.localeCompare(b))) {
    const screenRoutes = routes.filter(route => route.screen === name);
    const selectedHostDom = new Set(Object.keys(shell.hostDom ?? {}).filter(hatch =>
      screenRoutes.length > 0 && screenRoutes.every(route => route.hatches?.includes(hatch))));
    const hatches = new Set(screenRoutes.flatMap(route => route.hatches ?? []));
    const controls = hatches.has("native_components") ? ownership[name] : undefined;
    if (selectedHostDom.has("native_components") && !controls) throw Error("Missing compiled controls for " + name);
    for (const owner of Object.keys(controls ?? {})) {
      if (selectedHostDom.has("native_components")) selectedHostDom.add(owner);
      hatches.add(owner);
    }
    const commands = [...hatches].flatMap(hatch =>
      ((controls?.[hatch] ?? shell.hostDom?.[hatch])?.dom?.effects?.commands ?? []).map(command => ({ ...command, hatch })));
    const html = await Deno.readTextFile(new URL(path, appDir));
    const conversion = conversionLinkLint(html, links);
    for (const why of conversion.findings) findings.push({ severity: "error", path, message: why });
    for (const n of conversion.named) linked.add(n);
    findings.push(
      ...screenFindings(
        path,
        resolveMachineMarkup(html, shell.cortex?.actors, name),
        schema,
        available,
        routes,
        units,
        sites,
        selectedHostDom,
        shell.actors,
        serverRoutes,
        commands,
        [...new Map(screenRoutes.map(route => [JSON.stringify(route.commands), route.commands])).values()],
        serverPrefixes,
      ),
    );
  }
  for (const why of unhandledRaises(sites, units)) findings.push({ severity: "error", path: "shell/shell.json", message: why });
  // A declared conversion no link names is one Google expects and never hears.
  for (const name of links.filter((n) => !linked.has(n))) {
    findings.push({ severity: "error", path: "shell/shell.json", message: `link conversion "${name}" is declared, and no screen's <a data-conversion="${name}"> reports it` });
  }
  return { findings, checked: paths.size };
}

/**
 * The check's own claims, as sentences; empty is a pass. Returned rather than
 * printed so the caller owns the stream — check-machines' self-test says why.
 */
export async function selfTest(): Promise<{ failures: string[] }> {
  const failures: string[] = [];

  // The orchestration, against a fixture app carrying one screen per rule.
  // Every rule is a unit test of its own beside this file; what is proven here
  // is that each one is REACHED, with the entity the markup names and the
  // values the schema states.
  const fixture = new URL("./test/fixtures/markup/", import.meta.url);
  const run = await checkApp(fixture);
  const got = run.findings.map((f) => `${f.path.split("/").pop()}: ${f.message}`);
  const want = [
    // The schema's own, before any screen: the partial unique that witnesses
    // nothing because nothing can read its predicate.
    'shell.json: "note" uniques "one-pinned" where "title=fts.rain" is outside the translatable fragment subset',
    "arity.html: template[data-item] in [data-live=\"note\"] holds 2 elements",
    'behavior.html: data-machine: "ledger.stamp" is outputOnly, and an assign writes it',
    'behavior.html: data-machine: "ledger.code" is immutable, and an effect\'s update writes it',
    'behavior.html: form "ledger": "stamp" is outputOnly, so no control writes it',
    'behavior.html: form "ledger": "code" is immutable, so no update form writes it',
    'columns.html: data-filter="colour=eq.blue" names colour — not fields of "note"',
    "control.html: <button class=\"act\"> is wired to nothing",
    'format.html: data-text-format="number" reads {title}, which is text on "note"',
    'format.html: data-text-format="number" reads {body}, which is text on "detail"',
    'hatch.html: data-hatch="ghost" names no unit in shell.json',
    'hatch.html: data-hatch="oracle" is fed the row of "note", which its ports do not read (reads: detail)',
    'hatch.html: data-hatch="oracle" handles "echo", which its ports do not raise (raises: answer, verdict)',
    'hatch.html: data-hatch="oracle" binds no data-prop-body, a key of its memo',
    'hatch.html: data-hatch="oracle" sits in a region that does not read "detail", its memo (reads: note)',
    'kinds.html: region "note": data-when="kind=eq.quote": "quote" is not a declarable kind (note, link)',
    'link.html: <a href="/note/um"> writes an internal path by hand',
    'link.html: <a href="#/note/um"> writes an internal path by hand',
    'link.html: data-route="ghost" names no route in shell.json',
    'link.html: data-route="detail" fills no :id of "/note/:id"',
    'link.html: data-param-id on data-route="sound" names no :param of "/"',
    'machine.html: data-machine: "missing" name no module under shell/handlers/',
    'nested.html: slot region "detail" (filter "id=eq.{id}") is nested and declares no empty treatment',
    'parallel.html: region "note": the charts over "state" and "mark" both write "mark"',
    'refuses.html: data-machine on a tag with no data-live',
    'slot.html: slot region "note" (filter "kind=eq.note") may bind more than one row',
    'unknown.html: reads "ghost", which the emitted schema does not declare',
    'writes.html: region "note": "step" is written in 2 spellings',
    'shell.json: unit "oracle" raises "verdict", which no data-hatch mount handles',
  ];
  const orchestrated = got.length === want.length && want.every((w, i) => got[i].startsWith(w));
  if (!orchestrated) {
    failures.push(`the fixture app's findings: ${JSON.stringify(got, null, 2)}`);
  }
  // The sound screen is the half that would go dark if a reader's refusal
  // stopped the walk: a count, so a fixture that grows is not silently
  // half-read.
  if (run.checked !== 17) {
    failures.push(`the fixture app carries 17 screens, read ${run.checked}`);
  }

  // An app whose shell.yaml carries no schema is not an app with no rules to
  // apply: the run says so instead of grading every screen against nothing.
  const bare = await checkApp(new URL("./test/fixtures/handlers/", import.meta.url));
  if (bare.checked !== 0 || !bare.findings.some((f) => f.message.includes("no schema:"))) {
    failures.push(`a shell.yaml with no schema: ${JSON.stringify(bare.findings.map((f) => f.message))}`);
  }

  // The verb gate.
  const gate: [Finding[], boolean][] = [
    [[], false],
    [[{ severity: "advisory", path: "t", message: "m" }], false],
    [[{ severity: "error", path: "t", message: "m" }], true],
  ];
  for (const [given, want] of gate) {
    if (fails(given) !== want) failures.push(`the verb gate on ${JSON.stringify(given.map((f) => f.severity))}`);
  }

  return { failures };
}

// What the `check markup` leaf of the command line is: runtime/cli.ts resolves
// the permissions this needs and hands over what followed the subcommand.
export async function run(args: string[]): Promise<void> {
  if (args[0] === "--self-test") {
    const { failures } = await selfTest();
    for (const f of failures) console.error(`FAIL ${f}`);
    console.error(failures.length === 0 ? "check-markup self-test: passed" : `check-markup self-test: ${failures.length} failed`);
    Deno.exit(failures.length === 0 ? 0 : 1);
  }
  const appDir = args[0];
  if (appDir === undefined) {
    console.error("usage: check-markup.ts <appDir> | --self-test");
    Deno.exit(1);
  }
  const { findings, checked } = await checkApp(new URL(`${appDir.replace(/\/*$/, "")}/`, `file://${Deno.cwd()}/`));
  console.log(JSON.stringify(findings, null, 2));
  // What was covered, not just what was wrong: an app whose screens are all
  // sound prints the same empty findings as one whose screens were never read.
  console.error(`check-markup: ${checked} screen(s) read; ${findings.length} finding(s).`);
  Deno.exit(fails(findings) ? 1 : 0);
}

if (import.meta.main) await run(Deno.args);
