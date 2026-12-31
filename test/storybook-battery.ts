import { parseHTML } from "npm:linkedom@0.18.15";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FuelMeter } from "./fuel-meter.ts";
import { controlProperties } from "../server/linkedom-controls.ts";
import {
  extractRegions,
  generateIsolatedFrames,
  generatePairwiseFrames,
  type PosedFrame,
} from "./storybook-injector.ts";
import type { Machine } from "./canonical.ts";

export type TableRows = Record<string, Record<string, unknown>[]>;

async function loadAppSeeds(appDir: string): Promise<TableRows> {
  const seedsPath = join(appDir, ".pronto", "seeds.json");
  try {
    const raw = await Deno.readTextFile(seedsPath);
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) {
      return parsed as TableRows;
    }
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) throw err;
  }
  return {};
}
import {
  appMessages,
  appChartBindings,
  appKinetic,
  appUnits,
  appRoutes,
  appI18n,
  appSchema,
  topLayer,
  type Catalogs,
} from "./screen-harness.ts";
import { screenEnv } from "../interpreter/fragment.js";
import { drawStrip, hasStrip, offersSignin, signinBox } from "../interpreter/chrome.js";
import { resolveMachineMarkup } from "../interpreter/lint.ts";
import { cssRules, hasSurfaceRules, mergeSheets, routeSheet, unstyledWidgets, type VRoot } from "./visibility.ts";

export type BatteryAppReport = {
  app: string;
  screensChecked: number;
  machinesPosed: number;
  totalFrames: number;
  totalFuelSpent: number;
  mutationsDispatched: number;
  success: boolean;
  errors: string[];
};

export type BatteryOptions = {
  fuelLimitPerFrame?: number;
  maxScreens?: number;
  includePairwise?: boolean;
};

// The types the runtime delivers as JSON numbers; int64, bigint and decimal arrive as strings.
const NUMERIC = new Set(["int", "int32", "integer", "double"]);

function makeProxyRow(
  base: Record<string, unknown>,
  table: string,
  seeds: TableRows,
  schema: Awaited<ReturnType<typeof appSchema>>,
): Record<string, unknown> {
  const seedRow = seeds[table]?.[0] ?? {};
  const defaults = Object.fromEntries((schema?.[table]?.fields ?? [])
    .filter((field) => Object.hasOwn(field, "default"))
    .map((field) => [field.name, field.default]));
  const merged: Record<string, unknown> = { ...defaults, ...seedRow, ...base };
  // A column the schema declares numeric reads as a number: a plural refuses text for its
  // count, and "Sample trust" broke every frame of a screen counting a rating.
  const numeric = new Set((schema?.[table]?.fields ?? [])
    .filter((field) => NUMERIC.has(String(field.type)))
    .map((field) => field.name));
  return new Proxy(merged, {
    get: (target, prop) => {
      if (typeof prop !== "string") return undefined;
      if (prop in target) return target[prop];
      if (prop === "id") return `${table}_0001`;
      if (prop === "locale" || prop.endsWith("_locale")) return "en";
      if (prop === "currency" || prop.endsWith("_currency")) return "USD";
      if (prop === "timeZone" || prop.endsWith("_timezone") || prop.endsWith("_tz")) return "UTC";
      if (prop.startsWith("cur_") || prop.startsWith("chk_") || prop.startsWith("exp_") || prop.startsWith("is_")) return "false";
      if (prop.endsWith("_date") || prop === "date" || prop.endsWith("_at") || prop === "at" || prop.endsWith("_time") || prop === "time") return "2026-09-24T00:00:00Z";
      if (numeric.has(prop)) return 1;
      return `Sample ${prop}`;
    },
    has: () => true,
  });
}

function createProxyMessages(
  discovered: Catalogs,
): Catalogs {
  const defaultCatalog = discovered.en ?? Object.values(discovered)[0] ?? {};
  const proxyCatalog = new Proxy(defaultCatalog, {
    get: (target, key) => {
      if (typeof key !== "string") return undefined;
      return target[key] ?? key;
    },
  });

  return new Proxy(discovered, {
    get: (target, locale) => {
      if (typeof locale !== "string") return undefined;
      if (locale in target) {
        return new Proxy(target[locale], {
          get: (cat, k) => (typeof k === "string" ? (cat[k] ?? proxyCatalog[k]) : undefined),
        });
      }
      return proxyCatalog;
    },
  });
}

export async function runStorybookBatteryForApp(
  appUrl: URL,
  options: BatteryOptions = {},
): Promise<BatteryAppReport> {
  const fuelLimit = options.fuelLimitPerFrame ?? 3000;
  const appDir = fileURLToPath(appUrl);
  const appName = basename(appDir);

  const report: BatteryAppReport = {
    app: appName,
    screensChecked: 0,
    machinesPosed: 0,
    totalFrames: 0,
    totalFuelSpent: 0,
    mutationsDispatched: 0,
    success: true,
    errors: [],
  };

  const seeds = await loadAppSeeds(appDir);

  const discoveredMessages = await appMessages(appUrl);
  const messages = createProxyMessages(discoveredMessages);
  const units = await appUnits(appUrl);
  const kinetic = await appKinetic(appUrl);
  const schema = await appSchema(appUrl);
  const routes = await appRoutes(appUrl);
  const i18n = await appI18n(appUrl);

  const chartBindings = await appChartBindings(appUrl);
  const { loadShell } = await import("../load-shell.ts");
  const shellCfg = await loadShell(appDir, { inlineSeed: false }) as {
    routes?: { nav?: unknown }[];
    auth?: unknown;
  };
  const stripGuest = offersSignin(shellCfg);
  const stripEnabled = (shellCfg.routes ?? []).every((r) => r.nav !== undefined) &&
    hasStrip(shellCfg, null, stripGuest);
  // The source-only battery exercises machine bridges before native controls are compiled.
  const screens = new Map(routes.map(route => [
    route.screen,
    route.hatches?.includes("native_components")
      ? { ...route.files, html: `shell/screens/${route.screen}.html` }
      : route.files,
  ] as const));
  const designPath = join(appDir, "shell/design.css");
  const designCss = await Deno.stat(designPath).then(() => Deno.readTextFile(designPath), (e) => {
    if (e instanceof Deno.errors.NotFound) return null;
    throw e;
  });
  const { interpretScreen } = await import("../interpreter/screen.js");

  for (const [screenName, files] of [...screens].sort(([a], [b]) => a.localeCompare(b))) {
    report.screensChecked++;
    const htmlPath = join(appDir, files.html);
    const html = resolveMachineMarkup(await Deno.readTextFile(htmlPath), chartBindings, screenName);
    const css = await Deno.readTextFile(join(appDir, files.css));
    const fileMap: Record<string, string> = { [files.html]: html, [files.css]: css };
    // Every page carries the program's design layer first: the nav's chrome
    // (Sign in and its ways, sign-out) is styled there, not by any screen.
    const sharedSheets = designCss === null ? [] : [cssRules(designCss)];
    for (const sh of files.shared ?? []) {
      if (!sh.endsWith(".css")) continue;
      const shText = await Deno.readTextFile(join(appDir, sh));
      fileMap[sh] = shText;
      sharedSheets.push(cssRules(shText));
    }
    const screenSheet = mergeSheets(...sharedSheets, routeSheet({ screen: screenName, files }, fileMap));
    const reportedUnstyled = new Set<string>();

    const { document: domDoc } = parseHTML(html);
    const machineEls = domDoc.querySelectorAll("[data-machine]");

    const paramMatches = [...html.matchAll(/\{param\.(\w+)\}/g)].map((m) => m[1]);
    const params = {
      id: "fixture-id",
      slug: "fixture-slug",
      code: "fixture-code",
      tag: "fixture-tag",
      ...Object.fromEntries(paramMatches.map((p) => [p, `fixture-${p}`])),
    };

    const framesToTest: { frame: PosedFrame; regionTable: string }[] = [];

    for (let elIdx = 0; elIdx < machineEls.length; elIdx++) {
      const el = machineEls[elIdx];
      const rawMachine = el.getAttribute("data-machine");
      if (!rawMachine) continue;

      let parsedMachine: Machine | Machine[];
      try {
        parsedMachine = JSON.parse(rawMachine);
      } catch (err) {
        throw new SyntaxError(`Corrupted data-machine attribute in ${htmlPath}: ${rawMachine}`, {
          cause: err,
        });
      }

      const machineList = Array.isArray(parsedMachine) ? parsedMachine : [parsedMachine];
      const table = el.getAttribute("data-live") ?? "item";
      const defaults = Object.fromEntries((schema?.[table]?.fields ?? [])
        .filter((field) => Object.hasOwn(field, "default"))
        .map((field) => [field.name, field.default]));
      const baseRow = { ...defaults, ...(seeds[table]?.[0] ?? { id: `${table}_0001` }) };

      for (const m of machineList) {
        report.machinesPosed++;
        const regions = extractRegions(m);

        const isolated = generateIsolatedFrames(regions, baseRow);
        for (const f of isolated) {
          const curKeys = Object.keys(f.row).filter((k) => k.startsWith("cur_"));
          if (curKeys.length > 0) {
            const activeCur = `cur_${f.state}`;
            if (curKeys.includes(activeCur)) {
              for (const k of curKeys) {
                f.row[k] = k === activeCur ? "true" : "false";
              }
            }
          }
          framesToTest.push({
            frame: f,
            regionTable: table,
          });
        }

        if (options.includePairwise && regions.length >= 2) {
          const pairwise = generatePairwiseFrames(regions[0], regions[1], baseRow);
          for (const f of pairwise) {
            framesToTest.push({
              frame: f,
              regionTable: table,
            });
          }
        }
      }
    }

    if (framesToTest.length === 0) {
      const states = ["populated", "empty", "loading"];
      for (const st of states) {
        framesToTest.push({
          frame: {
            name: `${screenName}-${st}`,
            targetRegion: "screen",
            state: st,
            row: { id: "seed_0001", state: st },
            visualInvariants: {},
          },
          regionTable: "item",
        });
      }
    }

    for (const { frame, regionTable } of framesToTest) {
      report.totalFrames++;

      const fuel = new FuelMeter({
        limit: fuelLimit,
        fireCost: 10,
        transitionCost: 25,
        mutationCost: 50,
      });

      const mutations: Record<string, unknown>[] = [];
      const testStore = {
        query: async (tbl: string, _order: unknown, opts: { singleton?: boolean }) => {
          fuel.spend("fire", 1, `query_${tbl}`);
          const tblSeeds = seeds[tbl] ?? [];
          const rows = tblSeeds.map((s: Record<string, unknown>) => makeProxyRow(s, tbl, seeds, schema));

          if (tbl === regionTable && frame.row && typeof frame.row === "object") {
            const targetRow = makeProxyRow(frame.row, tbl, seeds, schema);
            const list = [targetRow, ...rows];
            return opts?.singleton ? [list[0]] : list;
          }
          if (rows.length > 0) {
            return opts?.singleton ? [rows[0]] : rows;
          }
          const fallback = makeProxyRow({}, tbl, seeds, schema);
          return [fallback];
        },
        subscribe: () => () => {},
        create: async (_tbl: string, row: Record<string, unknown>) => {
          report.mutationsDispatched++;
          mutations.push({ op: "create", row });
          throw new Error("storybook is read-only");
        },
        update: async (_tbl: string, row: Record<string, unknown>) => {
          report.mutationsDispatched++;
          mutations.push({ op: "update", row });
          throw new Error("storybook is read-only");
        },
        put: async (_tbl: string, row: Record<string, unknown>) => {
          report.mutationsDispatched++;
          mutations.push({ op: "put", row });
          throw new Error("storybook is read-only");
        },
        write: async () => {
          report.mutationsDispatched++;
          throw new Error("storybook is read-only");
        },
        drop: async () => {
          report.mutationsDispatched++;
          throw new Error("storybook is read-only");
        },
        patch: async () => {
          report.mutationsDispatched++;
          throw new Error("storybook is read-only");
        },
        remove: async () => {
          report.mutationsDispatched++;
          throw new Error("storybook is read-only");
        },
        removeWhere: async () => {
          report.mutationsDispatched++;
          throw new Error("storybook is read-only");
        },
      };

      const { document: frameDoc } = parseHTML(
        "<!doctype html><html><head></head><body><div id=shell></div></body></html>",
      );
      controlProperties(frameDoc);
      topLayer(frameDoc, (frameDoc.defaultView as unknown as { Event: new (t: string, i: object) => object }).Event);

      const prevDoc = (globalThis as Record<string, unknown>).document;
      const prevFetch = (globalThis as Record<string, unknown>).fetch;

      const mount = frameDoc.getElementById("shell");
      if (stripEnabled && mount) {
        const nav = drawStrip(frameDoc, shellCfg);
        if (stripGuest) nav.append(signinBox(frameDoc, shellCfg));
        mount.before(nav);
      }

      const route = {
        screen: screenName,
        path: `/${screenName}`,
        files: { html: `${screenName}.html`, css: `${screenName}.css`, handlers: [] },
        states: [frame.state],
      };

      let handle: { stop?: () => void } | undefined;
      try {
        (globalThis as Record<string, unknown>).document = frameDoc;
        (globalThis as Record<string, unknown>).fetch = (url: unknown) => {
          const u = String(url);
          if (u.endsWith(".html")) return Promise.resolve(new Response(html));
          if (u.endsWith(".css")) return Promise.resolve(new Response(css));
          if (u.endsWith("/auth/oidc")) return Promise.resolve(Response.json({ passkeys: "signup", providers: ["google", "apple"] }));
          return Promise.reject(new Error(`unexpected fetch ${u}`));
        };

        const env = screenEnv(
          {
            units,
            kinetic,
            routes,
            i18n,
            schema,
            cortex: { actors: chartBindings },
          },
          {
            handlers: false,
            fixtures: true,
            units,
            origin: "http://localhost:8080",
            messages,
            routes,
            i18n,
            timeZone: "UTC",
          },
        );

        handle = await interpretScreen(mount, "http://localhost:8080/shell/", route, testStore, params, env);

        if (
          hasSurfaceRules(screenSheet) ||
          frameDoc.querySelector("nav button, button[class], input[class], select[class], textarea[class]") !== null
        ) {
          for (const w of unstyledWidgets(frameDoc as unknown as VRoot, screenSheet)) {
            const desc = `<${w.localName}${w.getAttribute("id") ? `#${w.getAttribute("id")}` : ""}${
              w.getAttribute("class") ? `.${w.getAttribute("class")!.trim().split(/\s+/).join(".")}` : ""
            }>`;
            if (!reportedUnstyled.has(desc)) {
              reportedUnstyled.add(desc);
              report.success = false;
              report.errors.push(`Screen "${screenName}" has unstyled widget ${desc}`);
            }
          }
        }

        fuel.spend("transition", 1, `posed_${frame.name}`);
        report.totalFuelSpent += fuel.current;

        if (mutations.length > 0) {
          report.success = false;
          report.errors.push(
            `Frame "${frame.name}" in screen "${screenName}" dispatched ${mutations.length} mutations`,
          );
        }

        if (fuel.remaining <= 0) {
          report.success = false;
          report.errors.push(
            `Frame "${frame.name}" in screen "${screenName}" exceeded fuel budget (${fuel.current}/${fuel.limit})`,
          );
        }
      } catch (err) {
        report.success = false;
        report.errors.push(
          `Frame "${frame.name}" in screen "${screenName}" threw error: ${String(err)}`,
        );
      } finally {
        handle?.stop?.();
        (globalThis as Record<string, unknown>).document = prevDoc;
        (globalThis as Record<string, unknown>).fetch = prevFetch;
      }
    }
  }

  return report;
}
