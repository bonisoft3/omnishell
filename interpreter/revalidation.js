let firstVisitLoad;

function warmAssets() {
  const paths = urls => urls.map(href => new URL(href))
    .filter(url => url.origin === location.origin && /\/_immutable-[0-9a-f]{64}-[^/]*$/.test(url.pathname))
    .map(url => url.pathname);
  const hints = paths(Array.from(document.querySelectorAll('link[rel="modulepreload"]'), link => link.href));
  const resources = performance.getEntriesByType("resource").filter(entry => !entry.workerStart && !(entry.responseStatus >= 400));
  const documentAssets = Array.from(document.querySelectorAll('link[rel="stylesheet"], script[src]'), el => el.href || el.src);
  const required = new Set(paths([...documentAssets, ...resources.filter(entry => entry.initiatorType !== "link").map(entry => entry.name)]));
  const assets = new Set([...required, ...hints, ...paths(resources.map(entry => entry.name))]);
  return { assets: [...assets], hints: hints.filter(path => !required.has(path)) };
}

export async function revalidateNavigation(url, confirmation = {}) {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  if (firstVisitLoad) await firstVisitLoad;
  const warm = firstVisitLoad || !workers.controller ? warmAssets() : undefined;
  const worker = workers.controller ?? (await workers.ready).active;
  worker.postMessage({ type: "pronto:revalidate", url, ...confirmation, ...warm });
}

// Custom app boots register the worker too; the shell owns the first-visit
// handoff so they share the same revalidation as worker-controlled navigations.
export function firstNavigationHandoff() {
  if (!navigator.serviceWorker || navigator.serviceWorker.controller) return;
  firstVisitLoad = document.readyState === "complete" ? Promise.resolve()
    : new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
  const url = location.href;
  return () => revalidateNavigation(url);
}

export async function purgeEntries(restart = false) {
  const worker = navigator.serviceWorker?.controller ?? (await navigator.serviceWorker?.getRegistration?.())?.active;
  if (!worker) return;
  const channel = new MessageChannel();
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("entry-cache purge was not acknowledged")), 5000);
      channel.port1.onmessage = ({ data }) => {
        if (data?.type === "pronto:entries-purged") resolve();
        else reject(new Error("invalid entry-cache purge acknowledgement"));
      };
      worker.postMessage({ type: "pronto:purge-entries", ...(restart ? { restart: location.href } : {}) }, [channel.port2]);
    });
  } finally {
    clearTimeout(timer);
    channel.port1.close();
    channel.port2.close();
  }
}

export async function checkpointRelease(imports) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(imports)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Redirecting entries and their destinations must see the same committed rows and receipts.
export async function openRouteCheckpoints(imports) {
  const release = await checkpointRelease(imports);
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("pronto-public-checkpoints", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("routes").createIndex("visit", ["release", "visit"]);
      request.result.createObjectStore("visits");
      request.result.createObjectStore("releases");
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }).catch(error => {
    if (!["SecurityError", "InvalidStateError", "QuotaExceededError"].includes(error.name)) throw error;
    reportError(error);
    return null;
  });
  if (!db) return null;
  let closed = false;
  const close = () => { closed = true; db.close(); };
  db.onversionchange = close;
  return {
    close,
    read(path, { pointerOnly = false } = {}) {
      if (closed) return;
      return new Promise((resolve, reject) => {
        const tx = db.transaction(["routes", "visits"]);
        const request = tx.objectStore("routes").get([release, path]);
        let value;
        request.onsuccess = () => {
          const visit = request.result?.visit;
          if (!visit) return;
          if (pointerOnly) value = visit;
          else {
            const get = tx.objectStore("visits").get([release, visit]);
            get.onsuccess = () => { value = { visit, collections: get.result }; };
          }
        };
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error);
      });
    },
    write(visit, paths, checkpoint) {
      if (closed) return;
      return new Promise((resolve, reject) => {
        const tx = db.transaction(["routes", "visits", "releases"], "readwrite");
        const routes = tx.objectStore("routes");
        const visits = tx.objectStore("visits");
        const key = [release, visit];
        if (paths.length) {
          // Documents may still run the previous release during a handoff.
          const releases = tx.objectStore("releases");
          const get = releases.get("retained");
          get.onsuccess = () => {
            const retained = [release, ...(get.result ?? []).filter(id => id !== release)];
            for (const old of retained.slice(2)) {
              const range = IDBKeyRange.bound([old], [old, []]);
              routes.delete(range);
              visits.delete(range);
            }
            releases.put(retained.slice(0, 2), "retained");
          };
        }
        if (Object.keys(checkpoint).length === 0) {
          visits.delete(key);
          const entries = routes.index("visit").openKeyCursor(key);
          entries.onsuccess = () => {
            const cursor = entries.result;
            if (cursor) { routes.delete(cursor.primaryKey); cursor.continue(); }
          };
        } else {
          const previous = visits.get(key);
          previous.onsuccess = () => {
            if (paths.length || previous.result) visits.put({ ...previous.result, ...checkpoint }, key);
          };
          for (const path of paths) {
            const routeKey = [release, path];
            const prior = routes.get(routeKey);
            routes.put({ release, visit }, routeKey);
            prior.onsuccess = () => {
              const old = prior.result?.visit;
              if (!old || old === visit) return;
              const count = routes.index("visit").count([release, old]);
              count.onsuccess = () => { if (!count.result) visits.delete([release, old]); };
            };
          }
        }
        tx.oncomplete = () => resolve(release);
        tx.onabort = () => {
          if (tx.error?.name !== "QuotaExceededError") { reject(tx.error); return; }
          close();
          reportError(tx.error);
          resolve();
        };
      });
    },
  };
}

// The Mecha eager-shape snapshot contract. A shorter key marks a complete
// shape, so an acquired empty table survives a restart too.
export function browserShapeSnapshots(cfg, app, release) {
  if (typeof indexedDB === "undefined" || cfg.sql || globalThis.__omnishellSql || globalThis.__omnishellStorage?.sql) return;
  const offline = new Set(Object.keys(cfg.schema ?? {}).filter(t => cfg.schema[t].durability === "offline"));
  if (!offline.size) return;
  release ??= JSON.stringify([cfg.schema, cfg.access, cfg.auth?.guests]);
  const database = "pronto-offline-shapes:" + app;
  let opening;
  function open() {
    return opening ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(database, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("shapes");
      req.onerror = () => { opening = undefined; reject(req.error); };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = db.onversionchange = () => { db.close(); opening = undefined; };
        resolve(db);
      };
    });
  }
  async function transact(mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("shapes", mode);
      tx.onabort = () => reject(tx.error);
      try {
        const result = run(tx.objectStore("shapes"));
        tx.oncomplete = () => resolve(result?.());
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }
  const range = prefix => IDBKeyRange.bound(prefix, [...prefix, []]);
  const eligible = (table, subject) => offline.has(table) && (subject || (cfg.access?.[table]?.scope === "public" && cfg.auth?.guests !== false));
  const acquiring = new Map();
  const acquisition = (table, subject) => JSON.stringify([table, subject]);
  let wiped = false;
  const empty = () => ({ ready: false, rows: [] });
  return {
    async load(table, subject) {
      if (wiped || !eligible(table, subject)) return empty();
      // A new eager subscription starts at the beginning of its shape.
      // Replace the previous acquisition only once the new one is complete.
      acquiring.set(acquisition(table, subject), new Map());
      if (navigator.onLine) return empty();
      const key = [subject, release, table];
      return transact("readonly", store => {
        const ready = store.get(key);
        const rows = store.getAll(IDBKeyRange.bound(key, [...key, []], true));
        return () => ({ ready: ready.result === true, rows: ready.result ? rows.result : [] });
      });
    },
    async applyBatch(table, subject, ops, ready) {
      if (wiped || !eligible(table, subject)) return;
      const key = [subject, release, table];
      const initial = acquiring.get(acquisition(table, subject));
      if (initial) {
        for (const op of ops) {
          if (op.type === "delete") initial.delete(op.key);
          else initial.set(op.key, op);
        }
        if (!ready) return;
        ops = initial.values();
      }
      await transact("readwrite", store => {
        if (initial) store.delete(range(key));
        for (const op of ops) {
          const row = [...key, op.key];
          if (op.type === "delete") store.delete(row);
          else store.put(op.value, row);
        }
        if (ready) store.put(true, key);
      });
      if (initial && acquiring.get(acquisition(table, subject)) === initial) acquiring.delete(acquisition(table, subject));
    },
    async truncate(table, subject) {
      if (!wiped && eligible(table, subject)) acquiring.set(acquisition(table, subject), new Map());
    },
    async close() {
      (await opening)?.close();
      opening = undefined;
      acquiring.clear();
    },
    async wipe(subject) {
      wiped = true;
      acquiring.clear();
      await transact("readwrite", store => { if (subject) store.delete(range([subject])); else store.clear(); });
    },
  };
}
