import flagdEvaluator from "./vendor/flagd.js";
import { NOOP_PROVIDER, OpenFeature, OpenFeatureEventEmitter, ProviderEvents } from "./vendor/openfeature.js";

const details = {
  boolean: "getBooleanDetails",
  number: "getNumberDetails",
  object: "getObjectDetails",
  string: "getStringDetails",
};
const spare = [];
let next = 0;

export function hasClientFlags(rows, expected) {
  const keys = new Set(rows.map(row => row.id));
  return expected.every(key => keys.has(key));
}

export function clientFlagProvider(expected, subject) {
  const domain = spare.pop() ?? `pronto.flags.${++next}`;
  let flags;
  let stale = false;
  const events = new OpenFeatureEventEmitter();
  const resolve = (key, defaultValue) => {
    if (!flags) throw new Error("client flags have not synced");
    const flag = flags.get(key);
    if (!flag) throw new Error(`FLAG_NOT_FOUND: ${key}`);
    if (typeof defaultValue !== typeof flag.value) throw new Error(`TYPE_MISMATCH: ${key}`);
    return flag.evaluate(key, subject());
  };
  const provider = {
    metadata: { name: "pronto-client-flags" },
    events,
    resolveBooleanEvaluation: resolve,
    resolveNumberEvaluation: resolve,
    resolveObjectEvaluation: resolve,
    resolveStringEvaluation: resolve,
  };
  const client = OpenFeature.getClient(domain);
  // Bind after the first snapshot so the SDK never answers from an empty provider.
  let bound = false;
  return {
    update(rows) {
      const fresh = new Map();
      for (const { id, definition, evaluators } of rows) {
        const evaluate = flagdEvaluator(JSON.stringify({ flags: { [id]: definition }, $evaluators: evaluators }));
        fresh.set(id, { evaluate, value: definition.variants[definition.defaultVariant] });
      }
      for (const key of expected) if (!fresh.has(key)) throw new Error(`FLAG_NOT_FOUND: ${key}`);
      flags = fresh;
      if (bound) events.emit(ProviderEvents.ConfigurationChanged);
      else {
        OpenFeature.setProvider(domain, provider);
        bound = true;
        if (stale) events.emit(ProviderEvents.Stale);
      }
    },
    connected(online) {
      if (stale === !online) return;
      stale = !online;
      if (bound) events.emit(online ? ProviderEvents.Ready : ProviderEvents.Stale);
    },
    snapshot() {
      if (!flags) throw new Error("client flags have not synced");
      const values = [], variants = [];
      for (const [key, { value }] of flags) {
        const result = client[details[typeof value]](key, value);
        if (result.errorCode || result.reason === "ERROR") throw new Error(`${key}: ${result.errorCode}: ${result.errorMessage}`);
        values.push([key, result.value]);
        variants.push([key, result.variant]);
      }
      return { values: Object.fromEntries(values), variants: Object.fromEntries(variants) };
    },
    get status() { return bound ? client.providerStatus : "NOT_READY"; },
    close() {
      if (bound) OpenFeature.setProvider(domain, NOOP_PROVIDER);
      flags = undefined;
      spare.push(domain);
    },
  };
}

export function evaluateFlagRows(rows, expected, subject) {
  const provider = clientFlagProvider(expected, () => subject);
  try {
    provider.update(rows);
    return provider.snapshot();
  } finally {
    provider.close();
  }
}
