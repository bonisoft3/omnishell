import { createMilestoneLift, loadMilestone } from "./kinetic-milestones.js";
import { parseMarkup } from "./markup.js";
// Kinetic Host: Fixed-step deterministic tick engine, snapshot history,
// and time-travel controller for Omnishell.
// Decouples kinetic simulation ticks from display rendering refresh rates.

export { prngStep, createPrng } from "./prng.js";
import { GameInputs } from "./vendor/game-inputs.js";
export { GameInputs };

export function lerp(a, b, alpha) {
  return a + (b - a) * alpha;
}

export function lerpAngle(a, b, alpha) {
  let diff = (b - a) % (Math.PI * 2);
  if (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > Math.PI) diff -= Math.PI * 2;
  return a + diff * alpha;
}

const MAX_FRAME_MS = 250.0;

/** A snapshot as one string: object keys sorted, so two equal states that
 * built their objects in a different order still agree. */
export function canonical(value) {
  return JSON.stringify(value, (_, v) => (v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
    : v));
}

/** cyrb53: a 53-bit hash of a string, a checksum and not a defence. */
export function checksum(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function createKineticHost(options) {
  const engine = options.engine;
  if (!engine) throw new Error("createKineticHost: engine is required");
  for (const m of ["initState", "advanceFrame", "saveState", "loadState"]) {
    if (typeof engine[m] !== "function") {
      throw new Error(`createKineticHost: engine.${m} is required`);
    }
  }

  const rateHz = options.rateHz ?? engine.rateHz ?? 60;
  if (!Number.isInteger(rateHz) || rateHz <= 0) {
    throw new RangeError(`createKineticHost: rateHz must be positive integer, got ${rateHz}`);
  }
  let currentRateHz = rateHz;
  let tickDurationMs = 1000.0 / currentRateHz;

  const historyLimit = options.historyLimit ?? 1000;
  if (!Number.isInteger(historyLimit) || historyLimit < 1) {
    throw new RangeError(`createKineticHost: invalid historyLimit ${historyLimit}`);
  }

  // Sync test (GGPO's SyncTestSession): at each selected tick, roll back this many
  // frames, load that snapshot, re-simulate the logged commands, and hold
  // each frame's checksum to the forward run's. Off at 0.
  const syncFrames = options.syncTest ?? 0;
  if (!Number.isInteger(syncFrames) || syncFrames < 0 || syncFrames >= historyLimit) {
    throw new RangeError(`createKineticHost: syncTest must be an integer in [0, ${historyLimit}), got ${syncFrames}`);
  }
  const sums = new Map();

  const seed = options.seed !== undefined ? options.seed : 0x1337;
  if (options.schedule && !options.cancel) {
    throw new Error("createKineticHost: cancel function is required when schedule is provided");
  }
  const onRender = options.onRender ?? (() => {});
  const onStep = options.onStep ?? null;
  const onCommit = options.onCommit ?? null;
  const onFault = options.onFault ?? null;
  const onBranch = options.onBranch ?? null;
  const onReset = options.onReset ?? null;
  // Whether the controls' PLAY may run the host now; its caller always may.
  const playable = options.playable ?? (() => true);
  // Whether their step may take a frame past the newest.
  const steppable = options.steppable ?? (() => true);
  // `milestones: {width, encode, decode, onLift, snapshots}` lifts the engine's
  // milestones (kinetic-milestones.js): a host steps one seat with all its
  // input here, so every committed frame is confirmed as it is taken.
  const lifting = options.milestones ?? null;
  const lift = (from) => lifting && createMilestoneLift({ engine, width: lifting.width, onLift: lifting.onLift, snapshots: lifting.snapshots, from });
  let lifter = lift(0);
  const getInput = options.getInput ?? (() => ({}));
  const schedule = options.schedule ?? (typeof requestAnimationFrame === "function" ? requestAnimationFrame : null);
  const cancel = options.cancel ?? (typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null);

  let initOptions = options.initOptions ?? {};
  let currentState = engine.initState(seed, initOptions);
  let previousState = currentState;
  let currentTick = 0;
  let displayTick = 0;
  let isPlaying = false;

  const snapshots = new Map();
  const inputLog = new Map();

  const minTick = () => snapshots.keys().next().value;

  function commitSnapshot(tick, snap, input) {
    snapshots.set(tick, snap);
    if (input !== undefined) inputLog.set(tick, { ...input });
    if (syncFrames) sums.set(tick, checksum(canonical(snap)));

    if (snapshots.size > historyLimit) {
      const oldest = minTick();
      snapshots.delete(oldest);
      inputLog.delete(oldest);
      sums.delete(oldest);
    }
  }

  /** The sync test over the frames up to `tick`, which fails on the first
   * frame whose re-simulation the forward run disagrees with. */
  function syncTest(tick) {
    const from = tick - syncFrames;
    if (!snapshots.has(from) || (options.syncTestAt && !options.syncTestAt(tick))) return;
    let state = engine.loadState(snapshots.get(from));
    for (let t = from + 1; t <= tick; t++) {
      state = engine.advanceFrame(state, inputLog.get(t));
      const again = checksum(canonical(engine.saveState(state)));
      if (again !== sums.get(t)) {
        throw new Error(`kinetic sync test: frame ${t}, re-simulated from ${from}, has checksum ${again}; the forward run had ${sums.get(t)}`);
      }
    }
  }

  function recordSnapshot(tick, state, input) {
    const snap = engine.saveState(state);
    commitSnapshot(tick, snap, input);
    return snap;
  }

  recordSnapshot(0, currentState, {});

  let accumulator = 0;
  let lastTime = null;
  let animId = null;
  let controlsSyncFn = null;

  function stepOnce(input) {
    const next = engine.advanceFrame(currentState, input);
    if (lifter) {
      lifter.observe(currentTick + 1, next, lifting.encode(input));
      lifter.confirm(currentTick + 1);
    }
    const snap = engine.saveState(next);
    onStep?.(next, currentTick + 1);
    previousState = currentState;
    currentTick++;
    commitSnapshot(currentTick, snap, input);
    if (syncFrames) syncTest(currentTick);
    currentState = engine.loadState(snap);
    displayTick = currentTick;
    onCommit?.(currentState, currentTick);
    return currentState;
  }

  function pump(elapsedMs) {
    if (!isPlaying) return;
    accumulator += Math.min(MAX_FRAME_MS, elapsedMs);
    // A commit may pause the host, which zeroes what is still due; the tick
    // is spent first, so that zero stands and the render takes no alpha < 0.
    while (isPlaying && accumulator >= tickDurationMs) {
      const input = getInput();
      accumulator -= tickDurationMs;
      stepOnce(input);
    }
    const alpha = accumulator / tickDurationMs;
    onRender(previousState, currentState, alpha, currentTick, false);
    controlsSyncFn?.();
  }

  function tickLoop(now) {
    if (lastTime === null) lastTime = now;
    const elapsed = now - lastTime;
    lastTime = now;

    try {
      pump(elapsed);
    } catch (err) {
      isPlaying = false;
      animId = null;
      controlsSyncFn?.();
      onFault?.(err);
      throw err;
    }

    if (isPlaying && schedule) {
      animId = schedule(tickLoop);
    } else {
      animId = null;
    }
  }

  return {
    start() {
      if (animId) return;
      if (!schedule) {
        throw new Error("createKineticHost.start: schedule function (e.g. requestAnimationFrame) is required");
      }
      lastTime = null;
      accumulator = 0;
      isPlaying = true;
      animId = schedule(tickLoop);
    },

    stop() {
      isPlaying = false;
      if (animId && cancel) {
        cancel(animId);
      }
      animId = null;
      controlsSyncFn?.();
    },

    pause() {
      isPlaying = false;
      if (animId && cancel) {
        cancel(animId);
      }
      animId = null;
      accumulator = 0;
      controlsSyncFn?.();
    },

    play() {
      if (isPlaying && animId) return;
      if (displayTick < currentTick) {
        this.seek(currentTick);
      }
      isPlaying = true;
      lastTime = null;
      accumulator = 0;
      if (!animId && schedule) {
        animId = schedule(tickLoop);
      }
      controlsSyncFn?.();
    },

    togglePlay() {
      if (isPlaying) this.pause();
      else this.play();
      return isPlaying;
    },

    setRateHz(newRate) {
      if (!Number.isInteger(newRate) || newRate <= 0) {
        throw new RangeError(`setRateHz: rate must be positive integer, got ${newRate}`);
      }
      currentRateHz = newRate;
      tickDurationMs = 1000.0 / currentRateHz;
      accumulator = 0;
    },

    getRateHz() {
      return currentRateHz;
    },

    pump(elapsedMs) {
      try {
        pump(elapsedMs);
      } catch (err) {
        this.pause();
        onFault?.(err);
        throw err;
      }
    },

    stepTick(cmd, { render = true } = {}) {
      this.pause();
      if (displayTick < currentTick) {
        throw new RangeError(`stepTick: display ${displayTick} is behind head ${currentTick}; play() or branch() first`);
      }
      try {
        const input = cmd !== undefined ? cmd : getInput();
        const next = stepOnce(input);
        if (render) {
          onRender(previousState, next, 1.0, currentTick, false);
          controlsSyncFn?.();
        }
        return next;
      } catch (err) {
        onFault?.(err);
        throw err;
      }
    },

    seek(tick) {
      if (!Number.isInteger(tick)) {
        throw new RangeError(`seek: tick must be an integer, got ${tick}`);
      }
      const min = this.getMinTick();
      const max = currentTick;
      if (tick < min || tick > max) {
        throw new RangeError(`seek: tick ${tick} out of bounds [${min}, ${max}]`);
      }

      const snapshot = snapshots.get(tick);
      if (!snapshot) {
        throw new Error(`seek: missing snapshot for tick ${tick}`);
      }

      displayTick = tick;
      const restored = engine.loadState(snapshot);
      const isHistorical = displayTick < currentTick;

      onRender(restored, restored, 1.0, displayTick, isHistorical);
      controlsSyncFn?.();
      return restored;
    },

    stepBackward(n = 1) {
      this.pause();
      return this.seek(Math.max(this.getMinTick(), displayTick - n));
    },

    stepForward(n = 1) {
      this.pause();
      if (displayTick < currentTick) {
        return this.seek(Math.min(currentTick, displayTick + n));
      }
      return this.stepTick();
    },

    branch(tick) {
      lifter?.rewind(tick);
      onBranch?.(tick);
      this.pause();
      const restored = this.seek(tick);
      currentTick = displayTick;
      currentState = restored;
      previousState = restored;

      for (const k of [...snapshots.keys()]) {
        if (k > currentTick) {
          snapshots.delete(k);
          inputLog.delete(k);
          sums.delete(k);
        }
      }
      controlsSyncFn?.();
      return currentState;
    },

    getCurrentTick() {
      return currentTick;
    },

    getDisplayTick() {
      return displayTick;
    },

    getMinTick() {
      return minTick();
    },

    isPlaying() {
      return isPlaying;
    },

    getInputLog(tick) {
      return inputLog.get(tick);
    },

    getState() {
      if (displayTick < currentTick) {
        const snap = snapshots.get(displayTick);
        if (!snap) {
          throw new Error(`getState: missing snapshot for displayTick ${displayTick}`);
        }
        return engine.loadState(snap);
      }
      return engine.loadState(engine.saveState(currentState));
    },

    getStats() {
      return {
        currentTick,
        displayTick,
        minTick: this.getMinTick(),
        maxTick: currentTick,
        historyCount: snapshots.size,
        historyLimit,
        isPlaying,
        rateHz: currentRateHz
      };
    },

    reset(newSeed = seed, newOptions = initOptions) {
      onReset?.();
      const fresh = engine.initState(newSeed, newOptions);
      const snap = engine.saveState(fresh);
      this.stop();
      initOptions = newOptions;
      currentTick = 0;
      displayTick = 0;
      accumulator = 0;
      lastTime = null;
      isPlaying = false;
      snapshots.clear();
      inputLog.clear();
      sums.clear();
      currentState = engine.loadState(snap);
      previousState = currentState;
      commitSnapshot(0, snap, {});
      lifter = lift(0);
      onRender(currentState, currentState, 1.0, 0, false);
      controlsSyncFn?.();
      return currentState;
    },

    /** The race at lifted milestone `rows[i]` (of a run begun at `seed`),
     * its snapshot or the replay of every milestone's commands up to it, held
     * to the row's checksum: the head, and the ring's only frame. */
    loadMilestone(rows, i, newSeed = seed, newOptions = initOptions) {
      if (!lifting) throw new Error("loadMilestone: this host lifts no milestones");
      const at = loadMilestone(engine, { seed: newSeed, initOptions: newOptions, decode: lifting.decode }, rows, i);
      const snap = engine.saveState(at);
      this.stop();
      initOptions = newOptions;
      currentTick = rows[i].frame;
      displayTick = currentTick;
      accumulator = 0;
      lastTime = null;
      snapshots.clear();
      inputLog.clear();
      sums.clear();
      currentState = engine.loadState(snap);
      previousState = currentState;
      commitSnapshot(currentTick, snap, {});
      lifter = lift(currentTick);
      onRender(currentState, currentState, 1.0, currentTick, false);
      controlsSyncFn?.();
      return currentState;
    },

    mountControls(container) {
      if (!container) throw new Error("mountControls: container element is required");
      container.replaceChildren(parseMarkup(container.ownerDocument, `
        <div class="kinetic-controls">
          <div class="kc-playback">
            <button type="button" class="kc-btn kc-play">PAUSE</button>
            <button type="button" class="kc-btn kc-prev" title="Step Back">◀</button>
            <button type="button" class="kc-btn kc-next" title="Step Forward">▶</button>
          </div>

          <div class="kc-timeline">
            <span class="kc-min-tick">0</span>
            <input type="range" class="kc-scrubber" min="0" max="0" value="0">
            <span class="kc-cur-tick">T: 0</span>
          </div>

          <div class="kc-status">
            <span class="kc-live-badge">LIVE</span>
            <span class="kc-rate-badge">${currentRateHz} Hz</span>
          </div>
        </div>
      `));

      const btnPlay = container.querySelector(".kc-play");
      const btnPrev = container.querySelector(".kc-prev");
      const btnNext = container.querySelector(".kc-next");
      const scrubber = container.querySelector(".kc-scrubber");
      const lblMin = container.querySelector(".kc-min-tick");
      const lblCur = container.querySelector(".kc-cur-tick");
      const badgeLive = container.querySelector(".kc-live-badge");

      const updateUI = () => {
        const stats = this.getStats();
        lblMin.textContent = String(stats.minTick);
        lblCur.textContent = `T: ${stats.displayTick}`;
        scrubber.min = String(stats.minTick);
        scrubber.max = String(stats.maxTick);
        scrubber.value = String(stats.displayTick);
        btnPlay.disabled = !stats.isPlaying && !playable();
        btnNext.disabled = stats.displayTick === stats.maxTick && !steppable();

        if (stats.isPlaying) {
          btnPlay.textContent = "PAUSE";
          btnPlay.classList.add("playing");
          btnPlay.classList.remove("paused");
        } else {
          btnPlay.textContent = "PLAY";
          btnPlay.classList.add("paused");
          btnPlay.classList.remove("playing");
        }

        if (stats.displayTick < stats.maxTick) {
          badgeLive.textContent = "TIME-TRAVEL";
          badgeLive.classList.add("historical");
          badgeLive.classList.remove("live");
        } else {
          badgeLive.textContent = "LIVE";
          badgeLive.classList.add("live");
          badgeLive.classList.remove("historical");
        }
      };

      controlsSyncFn = updateUI;

      btnPlay.addEventListener("click", () => {
        this.togglePlay();
        updateUI();
      });

      btnPrev.addEventListener("click", () => {
        this.stepBackward(1);
        updateUI();
      });

      btnNext.addEventListener("click", () => {
        this.stepForward(1);
        updateUI();
      });

      scrubber.addEventListener("input", (e) => {
        const val = parseInt(e.target.value, 10);
        this.pause();
        this.seek(val);
        updateUI();
      });

      updateUI();

      return () => {
        controlsSyncFn = null;
        container.replaceChildren();
      };
    }
  };
}

// Touch, the input mapper's third source: docs/kinetic.md "Touch" is the
// contract.

export const TOUCH_ZONE = "data-touch-zone";
export const TOUCH_PREFIX = "touch:";

// What makes a zone a key to the browser: touch-action alone stops its pan
// and zoom (a pointerdown's preventDefault does not), so the platform sets
// it rather than each app's stylesheet.
const ZONE_CSS = `[${TOUCH_ZONE}] { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }`;
const zoned = new WeakSet();
function adoptZoneStyle(doc) {
  if (zoned.has(doc)) return;
  const sheet = new doc.defaultView.CSSStyleSheet();
  sheet.replaceSync(ZONE_CSS);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  zoned.add(doc);
}

/** The zones under a pointer event: the topmost element's nearest zone
 * within `root`; a sliding pointer enters no `data-touch-tap` zone. */
function zonesUnder(root) {
  return (ev, sliding) => {
    const hit = root.ownerDocument.elementFromPoint(ev.clientX, ev.clientY)?.closest(`[${TOUCH_ZONE}]`);
    if (!hit || !root.contains(hit) || (sliding && hit.hasAttribute("data-touch-tap"))) return [];
    return hit.getAttribute(TOUCH_ZONE).split(/\s+/).filter(Boolean);
  };
}

/**
 * The touch tracker of `root`, one per root however many mappers read it:
 * each `listen(press)` hears `press(code, down, ev)` once a zone is first
 * held and once it is last let go, and returns its unlisten.
 * @param {Element} root
 * @param {{zonesAt?: (ev: PointerEvent, sliding: boolean) => string[]}} [opts]
 */
export function attachTouch(root, { zonesAt = zonesUnder(root) } = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  adoptZoneStyle(doc);
  /** @type {Set<(code: string, down: boolean, ev: Event) => void>} */
  const listeners = new Set();
  /** @type {Map<number, string[]>} */
  const pointers = new Map();
  /** @type {Map<string, number>} */
  const held = new Map();
  let shown = "";

  const show = () => {
    const now = [...held.keys()].join(" ");
    if (now === shown) return;
    shown = now;
    root.setAttribute("data-touch-held", now);
  };
  const press = (zone, down, ev) => {
    for (const listener of listeners) listener(TOUCH_PREFIX + zone, down, ev);
  };
  const hold = (zone, ev) => {
    const n = (held.get(zone) ?? 0) + 1;
    held.set(zone, n);
    if (n === 1) press(zone, true, ev);
  };
  const letGo = (zone, ev) => {
    const n = held.get(zone) - 1;
    if (n > 0) return held.set(zone, n);
    held.delete(zone);
    press(zone, false, ev);
  };
  // Entered before left, so a slide between two zones that share one keeps
  // it held throughout.
  const place = (id, zones, ev) => {
    const was = pointers.get(id);
    for (const zone of zones) if (!was.includes(zone)) hold(zone, ev);
    for (const zone of was) if (!zones.includes(zone)) letGo(zone, ev);
    pointers.set(id, zones);
    show();
  };
  const lift = (id, ev) => {
    place(id, [], ev);
    pointers.delete(id);
  };

  const down = (ev) => {
    const zones = zonesAt(ev, false);
    if (zones.length === 0) return;
    if (ev.cancelable) ev.preventDefault();
    root.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, []);
    place(ev.pointerId, zones, ev);
  };
  const move = (ev) => {
    if (pointers.has(ev.pointerId)) place(ev.pointerId, zonesAt(ev, true), ev);
  };
  const up = (ev) => {
    if (pointers.has(ev.pointerId)) lift(ev.pointerId, ev);
  };
  // What GameInputs releases its keys on.
  const releaseAll = (ev) => {
    for (const id of [...pointers.keys()]) lift(id, ev);
  };
  const hidden = (ev) => {
    if (doc.hidden) releaseAll(ev);
  };

  const wired = [
    [root, "pointerdown", down, { passive: false }],
    [root, "pointermove", move, { passive: true }],
    [root, "pointerup", up, { passive: true }],
    [root, "pointercancel", up, { passive: true }],
    [root, "lostpointercapture", up, { passive: true }],
    [win, "blur", releaseAll, false],
    [doc, "visibilitychange", hidden, false],
  ];
  for (const [target, type, fn, opts] of wired) target.addEventListener(type, fn, opts);
  return {
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    detach() {
      for (const [target, type, fn, opts] of wired) target.removeEventListener(type, fn, opts);
    },
  };
}

export const MOUSE_PREFIX = "mouse:";
const MOUSE_BUTTON = `${MOUSE_PREFIX}button:`;
export const MOUSE_MOTION = `${MOUSE_PREFIX}motion:`;
// What was pressed or moved and not polled yet is to be forgotten.
const MOUSE_DROP = `${MOUSE_PREFIX}drop`;
// PointerEvent.buttons' bits, by the button each stands for.
const BUTTON_BITS = [1, 4, 2, 8, 16];

/**
 * Follows the mouse over `el`: button n is the key `mouse:button:<n>`, and
 * motion the axes `mouse:motion:x` and `:y`, in CSS pixels, right and down
 * positive (docs/kinetic.md "Mouse"). A press on `el` asks for the pointer
 * lock, under which every move is motion; without it, motion is a drag that
 * went down on `el`. Nothing is read while `reads()` is false, and with `locks`
 * false the pointer stays free.
 * @param {HTMLElement} el
 * @param {{reads?: () => boolean, locks?: boolean}} [options]
 */
export function attachMouse(el, { reads = () => true, locks = true } = {}) {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  /** @type {Set<(code: string, value: any, ev: any) => void>} */
  const listeners = new Set();
  /** @type {Set<number>} */
  const held = new Set();
  // The buttons last seen down: one pressed while nothing was read, or let go
  // of by us, is no press until it has been up.
  let seen = 0;
  // Where a drag was last seen; null until it is seen.
  let at = null;
  let dragging = false;
  // Whether a lock is still wanted, which a grant can come too late for.
  let wanted = false;
  let asking = false;
  let detached = false;

  const tell = (code, value, ev) => {
    for (const listener of listeners) listener(code, value, ev);
  };
  const locked = () => doc.pointerLockElement === el;
  const lock = () => {
    if (!locks || locked() || el.requestPointerLock === undefined) return;
    wanted = true;
    if (asking) return;
    asking = true;
    // A refusal is an outcome, not a failure: the drag is what it leaves.
    el.requestPointerLock()?.catch?.(() => {});
  };
  const buttons = (mask, ev) => {
    const pressed = reads() ? mask & ~seen : 0;
    seen = mask;
    BUTTON_BITS.forEach((bit, n) => {
      const down = (pressed & bit) !== 0;
      if (held.has(n) ? (mask & bit) !== 0 : !down) return;
      if (down) held.add(n);
      else held.delete(n);
      tell(MOUSE_BUTTON + n, down, ev);
    });
  };
  const letGo = (ev) => {
    for (const n of held) tell(MOUSE_BUTTON + n, false, ev);
    held.clear();
    dragging = false;
    at = null;
  };

  const down = (ev) => {
    if (ev.pointerType !== "mouse") return;
    // A touch zone inside the mount is the touch tracker's, whatever presses it.
    if (!reads() || ev.target.closest(`[${TOUCH_ZONE}]`)) {
      seen = ev.buttons;
      return;
    }
    dragging = true;
    at = { x: ev.clientX, y: ev.clientY };
    // A pointerdown is the first button down, whatever was seen before.
    seen = 0;
    buttons(ev.buttons, ev);
    lock();
  };
  const move = (ev) => {
    if (ev.pointerType !== "mouse" || !(dragging || locked())) return;
    const was = at;
    at = { x: ev.clientX, y: ev.clientY };
    // One let go outside the window is known by the move that returns.
    if (ev.buttons === 0 && !locked()) return letGo(ev);
    // A button pressed or let go while another is held is a pointermove.
    buttons(ev.buttons, ev);
    if (!reads()) return;
    const [dx, dy] = locked() ? [ev.movementX, ev.movementY] : was === null ? [0, 0] : [at.x - was.x, at.y - was.y];
    if (dx !== 0) tell(`${MOUSE_MOTION}x`, dx, ev);
    if (dy !== 0) tell(`${MOUSE_MOTION}y`, dy, ev);
  };
  const up = (ev) => {
    if (ev.pointerType !== "mouse") return;
    // A pointerup is the last button up.
    seen = 0;
    letGo(ev);
  };
  // Nothing done before the focus went is a command once it is back.
  const blurred = (ev) => {
    release(ev);
    tell(MOUSE_DROP, null, ev);
  };
  const hidden = (ev) => {
    if (doc.hidden) blurred(ev);
  };
  const LOCK_EVENTS = ["pointerlockchange", "pointerlockerror"];
  // The pointer reappears where the lock took it, which is no motion. A
  // refusal moves nothing, and the drag goes on from where it was.
  const lockTurned = (ev) => {
    if (ev.type === "pointerlockchange") at = null;
    asking = false;
    if (locked() && !wanted) doc.exitPointerLock();
    if (detached) unhear();
  };
  const unhear = () => {
    for (const type of LOCK_EVENTS) doc.removeEventListener(type, lockTurned);
  };
  const menu = (ev) => {
    if (reads()) ev.preventDefault();
  };

  // The middle button's autoscroll.
  const pressed = (ev) => {
    if (ev.button === 1) menu(ev);
  };

  const wired = [
    [el, "pointerdown", down],
    [el, "mousedown", pressed],
    [el, "contextmenu", menu],
    [win, "pointermove", move],
    [win, "pointerup", up],
    [win, "pointercancel", up],
    [win, "blur", blurred],
    [doc, "visibilitychange", hidden],
  ];
  for (const type of LOCK_EVENTS) doc.addEventListener(type, lockTurned);
  for (const [target, type, fn] of wired) target.addEventListener(type, fn);
  const release = (ev = undefined) => {
    wanted = false;
    letGo(ev);
    if (locked()) doc.exitPointerLock();
  };
  return {
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Asks for the lock on a gesture made elsewhere, as on a menu's Resume. */
    take() {
      if (win.navigator.userActivation?.isActive) lock();
    },
    /** Lets go of every button, the drag and the lock. */
    release: () => release(),
    detach() {
      release();
      detached = true;
      for (const [target, type, fn] of wired) target.removeEventListener(type, fn);
      // A request still out is heard to its end.
      if (!asking) unhear();
    },
  };
}

// The inputs nothing is typed into: a game's keys stay the game's there.
const UNTYPED = ["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"];

/** Whether a key goes to a field its reader types into, or a select, which is
 * picked from by typing. The path sees into an open shadow root. */
const inField = (ev) => {
  const el = ev.composedPath()[0];
  return el?.isContentEditable || (el?.localName === "input" ? !UNTYPED.includes(el.type) : ["select", "textarea"].includes(el?.localName));
};

/** The key of an action that polls what is typed, a character a frame. */
export const KEYBOARD_TYPED = "keyboard:typed";

/**
 * Creates a unified kinetic input manager with virtual action bindings,
 * edge latching, blur clearing, macOS meta key handling, Gamepad API support,
 * with `touch`, an attachTouch tracker's zones as `touch:<zone>` keys, and
 * with `mouse`, an attachMouse tracker's buttons as keys and its motion as an
 * action that polls a number, the whole pixels moved since the last poll. An
 * action bound to `keyboard:typed` polls the next character typed, or "".
 * A key pressed in a field is the field's until it is pressed anew, and the
 * rest are the game's wherever the focus goes.
 * @param {object} options
 * @param {HTMLElement|Document} [options.element]
 * @param {Record<string, string[]>} [options.bindings]
 * @param {boolean} [options.preventDefaults=true]
 * @param {() => boolean} [options.reads] whether the input is being read: a
 *   bound key keeps its default while it is not, so Enter presses a focused button.
 * @param {boolean} [options.gamepad=true]
 * @param {ReturnType<typeof attachTouch>} [options.touch]
 * @param {ReturnType<typeof attachMouse> | null} [options.mouse]
 */
export function createKineticInput(options = {}) {
  const inputs = new GameInputs(options.element, {
    preventDefaults: options.preventDefaults ?? true,
    gamepad: options.gamepad !== false,
  });
  if (options.reads !== undefined && options.preventDefaults !== false) Object.defineProperty(inputs, "preventDefaults", { get: options.reads });

  const fieldKeys = new Set();
  const ofField = (ev) => {
    if (ev?.type === "keydown" && !ev.repeat) fieldKeys[inField(ev) ? "add" : "delete"](ev.code);
    return fieldKeys.has(ev?.code);
  };
  const handle = inputs._handleKeyEvent;
  inputs._handleKeyEvent = (code, down, ev) => ofField(ev) || handle.call(inputs, code, down, ev);

  const bindings = options.bindings || {};
  const latched = new Set();
  // The actions that poll a value and not whether a key is down, each with the
  // one source it is bound to and what it has yet to poll of it.
  /** @type {Map<string, {code: string, poll: () => number | string, drop: () => void, add?: (moved: number) => void, stop?: () => void}>} */
  const values = new Map();
  const motion = (code) => {
    let moved = 0;
    return {
      code,
      add: (by) => {
        moved += by;
      },
      poll: () => {
        // The fraction of a pixel waits for the next poll; no -0 is polled.
        const whole = Math.trunc(moved) || 0;
        moved -= whole;
        return whole;
      },
      drop: () => {
        moved = 0;
      },
    };
  };
  const typing = () => {
    const typed = [];
    const type = (ev) => {
      if (ev.repeat || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey || ev.key.length !== 1 || ofField(ev)) return;
      if (options.reads?.() ?? true) typed.push(ev.key);
    };
    const win = options.element?.ownerDocument?.defaultView ?? window;
    win.addEventListener("keydown", type);
    return {
      code: KEYBOARD_TYPED,
      poll: () => typed.shift() ?? "",
      drop: () => {
        typed.length = 0;
      },
      stop: () => win.removeEventListener("keydown", type),
    };
  };
  const press = (code, down, ev) => inputs._handleKeyEvent(code, down, ev);
  const forget = () => {
    latched.clear();
    for (const value of values.values()) value.drop();
  };
  const unlisten = [
    options.touch?.listen(press),
    options.mouse?.listen((code, value, ev) => {
      if (code === MOUSE_DROP) return forget();
      if (typeof value === "boolean") return press(code, value, ev);
      for (const source of values.values()) if (source.code === code) source.add(value);
    }),
  ];

  /** @returns {Record<string, string[]>} */
  const getBindings = () => ({ ...inputs.getBindings(), ...Object.fromEntries([...values].map(([action, { code }]) => [action, [code]])) });

  function registerBinding(action, ...keys) {
    const all = [...getBindings()[action] ?? [], ...keys];
    const source = all.find((code) => code === KEYBOARD_TYPED || code.startsWith(MOUSE_MOTION));
    if (source !== undefined) {
      if (all.some((code) => code !== source)) throw new Error(`kinetic input: ${action} is bound to ${source}, which polls a value, and to other keys`);
      if (!values.has(action)) values.set(action, source === KEYBOARD_TYPED ? typing() : motion(source));
      return;
    }
    inputs.bind(action, ...keys);
    inputs.down.on(action, () => {
      latched.add(action);
    });
  }

  for (const [action, keys] of Object.entries(bindings)) {
    registerBinding(action, ...(Array.isArray(keys) ? keys : [keys]));
  }

  return {
    inputs,
    bind: registerBinding,
    unbind: (action) => {
      values.get(action)?.stop?.();
      values.delete(action);
      inputs.unbind(action);
    },
    getBindings,
    isDown: (action) => !!inputs.state[action],
    wasPressed: (action) => (inputs.pressCount[action] || 0) > 0 || latched.has(action),
    poll: () => {
      /** @type {Record<string, any>} */
      const state = {};
      for (const action in inputs.state) {
        state[action] = !!inputs.state[action] || latched.has(action);
      }
      latched.clear();
      for (const [action, value] of values) state[action] = value.poll();
      inputs.tick();
      return state;
    },
    /** Drops what was done and not polled; what is held stays held. */
    forget,
    clear: () => {
      forget();
      inputs.drop();
    },
    destroy: () => {
      for (const stop of unlisten) stop?.();
      for (const value of values.values()) value.stop?.();
      inputs.destroy();
    },
  };
}
