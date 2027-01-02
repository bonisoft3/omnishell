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

// The shell owns the first-visit handoff, so every boot shares the same
// revalidation as worker-controlled navigations.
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
// A visit with no subject (`subject()` null) holds public rows and lives where
// every release, and the worker's entry retention, reads it
// (offline-first-sw.js). A subject's visit holds its own rows too, so it lives
// apart, keyed by that subject, and is restored for that subject only; the
// worker sees only that some account kept the path (`path` index).
export async function openRouteCheckpoints(imports, subject = () => null) {
  const release = await checkpointRelease(imports);
  const visitor = await openVisits(release, "pronto-public-checkpoints", path => [release, path]);
  if (!visitor) return null;
  const account = await openVisits(release, "pronto-account-checkpoints", (path, owner) => [release, owner, path], true);
  if (!account) { visitor.close(); return null; }
  const scope = () => {
    const owner = subject();
    return owner === null ? [visitor, undefined] : [account, owner];
  };
  return {
    close() { visitor.close(); account.close(); },
    read(path, options) { const [visits, owner] = scope(); return visits.read(path, owner, options); },
    write(visit, paths, checkpoint) { const [visits, owner] = scope(); return visits.write(visit, paths, checkpoint, owner); },
  };
}

// Everything any release kept on this device for `subject`: its visits and
// eager snapshots, opened by name whether or not the running release keeps
// either, and past a store that stopped writing.
export async function forgetAccountRows(app, subject) {
  // A host with no IndexedDB kept nothing here.
  if (typeof indexedDB === "undefined") return;
  await inExisting("pronto-account-checkpoints", ["routes", "visits"], tx => {
    const visits = tx.objectStore("visits");
    const cursor = tx.objectStore("routes").openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (!at) return;
      if (at.key[1] === subject) {
        visits.delete([at.value.release, at.value.visit]);
        at.delete();
      }
      at.continue();
    };
  });
  await inExisting("pronto-offline-shapes:" + app, ["shapes"], tx => {
    tx.objectStore("shapes").delete(IDBKeyRange.bound([subject], [subject, []]));
  });
}

async function inExisting(name, stores, run) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => open.error.name === "AbortError" ? resolve(null) : reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  if (!db) return;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, "readwrite");
      run(tx);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function openVisits(release, name, routeKey, byPath = false) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const routes = request.result.createObjectStore("routes");
      routes.createIndex("visit", ["release", "visit"]);
      if (byPath) routes.createIndex("path", ["release", "path"]);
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
    read(path, owner, { pointerOnly = false } = {}) {
      if (closed) return;
      return new Promise((resolve, reject) => {
        const tx = db.transaction(["routes", "visits"]);
        const request = tx.objectStore("routes").get(routeKey(path, owner));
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
    write(visit, paths, checkpoint, owner) {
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
            const at = routeKey(path, owner);
            const prior = routes.get(at);
            routes.put(byPath ? { release, visit, path } : { release, visit }, at);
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
// shape, so an acquired empty table survives a restart too. `unreached` is
// reach.js's: the kept rows are read only where nothing answers.
export function browserShapeSnapshots(cfg, app, release, unreached) {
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
    /** Whether a table was opened on its kept rows. */
    opened: false,
    async load(table, subject) {
      if (wiped || !eligible(table, subject)) return empty();
      // A new eager subscription starts at the beginning of its shape.
      // Replace the previous acquisition only once the new one is complete.
      acquiring.set(acquisition(table, subject), new Map());
      if (!await unreached()) return empty();
      const key = [subject, release, table];
      return transact("readonly", store => {
        const ready = store.get(key);
        const rows = store.getAll(IDBKeyRange.bound(key, [...key, []], true));
        return () => {
          if (ready.result) this.opened = true;
          return { ready: ready.result === true, rows: ready.result ? rows.result : [] };
        };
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
    // A signed-out subject's half-done acquisitions, once its store is
    // closed; its stored rows are forgetAccountRows'.
    drop(subject) {
      for (const key of acquiring.keys()) if (JSON.parse(key)[1] === subject) acquiring.delete(key);
    },
  };
}
