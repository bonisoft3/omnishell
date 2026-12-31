import { prepareHostDomOwnership } from "./dom-ownership.js";
import { evaluateRole } from "./jessie.js";
import { scriptURL } from "./script-url.js";

// These modules deliberately share the host's authority, the screen's store
// among it, handed to each mount. Only the manifest selects them; markup cannot
// introduce executable paths.
// A single-file page compiles its hatches into its own module and hands them
// over as `hostDomModules`, by src: a dynamic import of a path would go to a
// network the page does not have. Given the map, every hatch must be in it.
/**
 * @typedef {{default: (screen: HTMLElement, environment: {signal: AbortSignal, callbacks: Record<string, Function>}) => Function, callbacks?: Record<string, string>}} Hatch
 * @typedef {{nativeScreens: Record<string, Record<string, {module: Hatch, dom?: object}>>}} Registry
 * @param {{screen?: string, hatches?: string[]}} route
 * @param {string} appBase
 * @param {Record<string, unknown>} declarations
 * @param {{fixtures?: boolean, mountHostDom?: boolean, hostDomModules?: Record<string, Hatch | Registry>, readAsset?: (url: URL) => Promise<string>}} [options]
 */
export async function hostDomScreen(route, appBase, declarations, { fixtures = false, mountHostDom = !fixtures, hostDomModules, readAsset } = {}) {
  const names = route.hatches ?? [];
  if (new Set(names).size !== names.length) throw new Error("screen repeats a host-DOM hatch");
  const entries = names.map((name) => {
    if (!Object.hasOwn(declarations, name)) throw new Error(`undeclared host-DOM hatch: ${name}`);
    const hatch = declarations[name];
    if (!hatch.note || !/^shell\/hatches\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.m?js$/.test(hatch.src)) {
      throw new Error(`invalid host-DOM hatch: ${name}`);
    }
    return { src: hatch.src, url: new URL(String(scriptURL(new URL(hatch.src, appBase)))) };
  });
  const load = ({ src, url }) => {
    if (!hostDomModules) return import(url.href);
    if (!Object.hasOwn(hostDomModules, src)) throw new Error(`host-DOM hatch ${src} is not compiled into this page`);
    return hostDomModules[src];
  };
  const selected = Object.fromEntries(names.map(name => [name, declarations[name]]));
  // Rendering a document needs ownership without evaluating browser modules.
  const loaded = mountHostDom ? await Promise.all(entries.map(load)) : [];
  if (!mountHostDom && selected.native_components) {
    const entry = entries[names.indexOf("native_components")];
    if (hostDomModules) loaded.push(await load(entry));
    else {
      if (!readAsset) throw Error("Missing native ownership reader");
      loaded.push({ nativeScreens: JSON.parse(await readAsset(new URL("ownership.json", entry.url))) });
    }
  }
  const modules = loaded.flatMap(module => {
    if (!("nativeScreens" in module)) {
      if (!mountHostDom) throw Error("Missing native ownership registry");
      return [module];
    }
    if (!Object.hasOwn(module.nativeScreens, route.screen)) throw Error("Missing compiled controls for " + route.screen);
    return Object.entries(module.nativeScreens[route.screen]).flatMap(([name, control]) => {
      if (Object.hasOwn(selected, name)) throw Error("Duplicate control owner: " + name);
      selected[name] = {dom: control.dom};
      return mountHostDom ? [control.module] : [];
    });
  });
  for (const module of modules) {
    if (typeof module.default !== "function") throw new TypeError("host-DOM hatch must export a mount function");
  }
  const callbacks = await Promise.all(modules.map(async module => {
    const result = Object.create(null);
    if (module.callbacks !== undefined && (!module.callbacks || typeof module.callbacks !== "object" || Array.isArray(module.callbacks))) throw new TypeError("host-DOM callbacks must be a source map");
    for (const [name, source] of Object.entries(module.callbacks ?? {})) {
      if (typeof source !== "string") throw new TypeError(`host-DOM callback ${name} must be source text`);
      result[name] = await evaluateRole(source, "callback");
    }
    return Object.freeze(result);
  }));
  let mounted = [];
  const stop = () => {
    const errors = [];
    for (const { controller, cleanup } of mounted.splice(0).reverse()) {
      controller.abort();
      try { cleanup?.(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "host-DOM cleanup failed");
  };
  return {
    prepare: (screen, options) => prepareHostDomOwnership(screen, selected, options),
    stop,
    start(screen, environment) {
      if (mounted.length) return;
      try {
        for (const [index, module] of modules.entries()) {
          const entry = { controller: new AbortController(), cleanup: undefined };
          mounted.push(entry);
          const cleanup = module.default(screen, { ...environment, callbacks: callbacks[index], signal: entry.controller.signal });
          if (typeof cleanup !== "function") throw new TypeError("host-DOM mount must return a cleanup function");
          entry.cleanup = cleanup;
        }
      } catch (error) {
        try { stop(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], "host-DOM mount failed"); }
        throw error;
      }
    },
  };
}
